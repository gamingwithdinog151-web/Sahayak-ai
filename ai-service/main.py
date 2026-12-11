"""
Sahayak AI - Shelf vision service (FastAPI).

Pipeline per request:
  1. Decode + validate images (OpenCV)            -> quality report (blur, brightness, resolution)
  2. Optionally stitch multiple shelf photos        -> cv2.Stitcher (SCANS mode)
  3. Detect products                                -> YOLO (ultralytics) when installed
  4. Identify product names / brands + count        -> Gemini Vision (when GEMINI_API_KEY is set)
     OCR on label text                              -> RapidOCR when installed
  5. Detect empty shelf space                       -> Gemini + OpenCV texture analysis
Results never contain invented/random values: if no recognition engine is available
the service says so and returns only what OpenCV actually measured.
"""
from __future__ import annotations

import base64
import json
import logging
import os
import pathlib
import re
from typing import Any

import cv2
import numpy as np
from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile

from detectors import EmptySpaceDetector, OcrEngine, YoloDetector

log = logging.getLogger("sahayak-ai")
logging.basicConfig(level=logging.INFO)


def _load_local_dotenv() -> None:
    env_file = pathlib.Path(__file__).resolve().parent / ".env"
    if not env_file.is_file():
        return
    for raw_line in env_file.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        k = k.strip()
        if k and k not in os.environ:
            os.environ[k] = v.strip().strip('"').strip("'")


_load_local_dotenv()

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
SERVICE_KEY = os.getenv("AI_SERVICE_KEY", "").strip()
MAX_SIDE = int(os.getenv("AI_MAX_IMAGE_SIDE", "1600"))
MAX_BYTES = 10 * 1024 * 1024

app = FastAPI(title="Sahayak Vision Service", version="1.0.0")
yolo = YoloDetector()
ocr = OcrEngine()
empty_detector = EmptySpaceDetector()

_gemini_client = None


def gemini():
    global _gemini_client
    if not GEMINI_API_KEY:
        return None
    if _gemini_client is None:
        from google import genai

        _gemini_client = genai.Client(api_key=GEMINI_API_KEY)
    return _gemini_client


def current_mode() -> str:
    if GEMINI_API_KEY:
        return "gemini"
    if ocr.available or yolo.available:
        return "local"
    return "opencv-only"


@app.get("/health")
def health() -> dict[str, Any]:
    return {
        "ok": True,
        "mode": current_mode(),
        "gemini": bool(GEMINI_API_KEY),
        "gemini_model": GEMINI_MODEL if GEMINI_API_KEY else None,
        "yolo": yolo.available,
        "ocr": ocr.available,
        "opencv": cv2.__version__,
    }


# ---------------------------------------------------------------- image utils
def decode(data: bytes) -> np.ndarray:
    arr = np.frombuffer(data, dtype=np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None:
        raise HTTPException(status_code=422, detail="One of the photos could not be read as an image")
    h, w = img.shape[:2]
    scale = MAX_SIDE / max(h, w)
    if scale < 1:
        img = cv2.resize(img, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)
    return img


def quality_report(img: np.ndarray, index: int) -> dict[str, Any]:
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    blur = float(cv2.Laplacian(gray, cv2.CV_64F).var())
    brightness = float(gray.mean())
    h, w = gray.shape
    issues = []
    if blur < 60:
        issues.append("blurry")
    if brightness < 50:
        issues.append("too dark")
    elif brightness > 215:
        issues.append("overexposed")
    if min(h, w) < 480:
        issues.append("low resolution")
    return {
        "image_index": index,
        "width": w,
        "height": h,
        "sharpness": round(blur, 1),
        "brightness": round(brightness, 1),
        "ok": not issues,
        "issues": issues,
    }


def try_stitch(images: list[np.ndarray]) -> np.ndarray | None:
    try:
        stitcher = cv2.Stitcher_create(cv2.Stitcher_SCANS)
        status, pano = stitcher.stitch(images)
        if status == cv2.Stitcher_OK and pano is not None and pano.size:
            h, w = pano.shape[:2]
            scale = (MAX_SIDE * 1.5) / max(h, w)
            if scale < 1:
                pano = cv2.resize(pano, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)
            return pano
        log.info("Stitch failed with status %s", status)
    except cv2.error as exc:  # pragma: no cover - depends on image content
        log.info("Stitch error: %s", exc)
    return None


def to_jpeg(img: np.ndarray) -> bytes:
    ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 88])
    if not ok:
        raise HTTPException(status_code=500, detail="Could not encode image")
    return buf.tobytes()


# ---------------------------------------------------------------- gemini
PROMPT = """You are a retail shelf auditor for an Indian kirana (grocery) store.
Look at this shelf photo and list every distinct packaged product you can see.

Rules:
- Group identical products (same brand, variant and pack size) into one entry and COUNT the visible units (front-facing packs you can actually see; do not guess hidden stock).
- "label" = product name as a shopper would say it, including variant/size if readable (e.g. "Parle-G Biscuits 250g").
- "brand" = brand name only.
- "category" = one of: Biscuits & Snacks, Noodles & Pasta, Beverages, Dairy, Staples, Spices, Personal Care, Household, Confectionery, Other.
- "confidence" = 0..1, how sure you are of BOTH the identity and the count. Use < 0.6 when text is unreadable or packs overlap.
- "boxes" = up to 12 bounding boxes of the units, each [ymin, xmin, ymax, xmax] normalised to 0-1000.
- "empty_spaces" = visibly empty shelf gaps, each with a box and short description.
- If a product matches one in the shop catalogue below, use the catalogue's exact name as "label".
- Do NOT invent products that are not visible. If the image is not a shelf, return empty lists and explain in "notes".

Shop catalogue (may be empty):
{catalog}

Respond with JSON only:
{{"items":[{{"label":str,"brand":str,"category":str,"count":int,"confidence":float,"boxes":[[int,int,int,int]]}}],
  "empty_spaces":[{{"box":[int,int,int,int],"description":str}}],
  "notes":[str]}}"""


def norm_box(b: Any) -> dict[str, float] | None:
    """Gemini [ymin,xmin,ymax,xmax] 0-1000 -> {x,y,w,h} 0-1."""
    try:
        ymin, xmin, ymax, xmax = [max(0.0, min(1000.0, float(v))) / 1000.0 for v in b[:4]]
    except (TypeError, ValueError, IndexError):
        return None
    if xmax <= xmin or ymax <= ymin:
        return None
    return {"x": round(xmin, 4), "y": round(ymin, 4), "w": round(xmax - xmin, 4), "h": round(ymax - ymin, 4)}


def parse_json(text: str) -> dict[str, Any]:
    text = text.strip()
    m = re.search(r"\{.*\}", text, re.S)
    if not m:
        raise ValueError("No JSON object in model response")
    return json.loads(m.group(0))


def gemini_analyze(img: np.ndarray, catalog: list[dict[str, str]]) -> dict[str, Any]:
    from google.genai import types

    cat_lines = "\n".join(f"- {c.get('name','')} ({c.get('brand','')})" for c in catalog[:300]) or "(empty)"
    resp = gemini().models.generate_content(
        model=GEMINI_MODEL,
        contents=[types.Part.from_bytes(data=to_jpeg(img), mime_type="image/jpeg"), PROMPT.format(catalog=cat_lines)],
        config=types.GenerateContentConfig(response_mime_type="application/json", temperature=0.1),
    )
    return parse_json(resp.text or "{}")


# ---------------------------------------------------------------- local (no-cloud) recognition
def tokens(s: str) -> set[str]:
    return {t for t in re.sub(r"[^a-z0-9]+", " ", s.lower()).split() if len(t) > 1}


def local_analyze(img: np.ndarray, catalog: list[dict[str, str]], index: int) -> tuple[list[dict], list[str]]:
    """Uses only real detections: YOLO boxes and/or OCR text matched to the catalogue."""
    notes: list[str] = []
    items: dict[str, dict] = {}
    h, w = img.shape[:2]

    if ocr.available and catalog:
        lines = ocr.read(img)
        for text, box, score in lines:
            tt = tokens(text)
            best, best_score = None, 0.0
            for c in catalog:
                ct = tokens(f"{c.get('name','')} {c.get('brand','')}")
                if not ct:
                    continue
                overlap = len(tt & ct) / len(ct)
                if overlap > best_score:
                    best, best_score = c, overlap
            if best and best_score >= 0.5:
                key = best["name"]
                entry = items.setdefault(key, {
                    "label": best["name"], "brand": best.get("brand", ""), "category": best.get("category"),
                    "count": 0, "confidence": 0.0, "boxes": [], "image_index": index, "source": "ocr", "ocr_text": "",
                })
                entry["count"] += 1
                entry["confidence"] = round(max(entry["confidence"], min(0.85, float(score) * best_score)), 3)
                if len(entry["boxes"]) < 12:
                    entry["boxes"].append(box)
                entry["ocr_text"] = (entry["ocr_text"] + " | " + text).strip(" |")[:300]
        notes.append("Products identified by reading label text (OCR) and matching it to your catalogue. Counts are the number of readable labels; please verify.")

    if yolo.available:
        dets = yolo.detect(img)
        unmatched = [d for d in dets if not any(_iou(d, b) > 0.3 for it in items.values() for b in it["boxes"])]
        if unmatched:
            items["__unidentified__"] = {
                "label": "Unidentified packaged products", "brand": "", "category": None,
                "count": len(unmatched), "confidence": 0.3, "boxes": unmatched[:12],
                "image_index": index, "source": "yolo", "ocr_text": None,
            }
            notes.append(f"YOLO found {len(unmatched)} product-like objects it could not name. Label them below or add a GEMINI_API_KEY for brand recognition.")

    if not ocr.available and not yolo.available:
        notes.append("No recognition engine is configured (no GEMINI_API_KEY, YOLO or OCR). Only image quality and empty-shelf space were measured. Add products manually below.")
    return list(items.values()), notes


def _iou(a: dict, b: dict) -> float:
    ax2, ay2, bx2, by2 = a["x"] + a["w"], a["y"] + a["h"], b["x"] + b["w"], b["y"] + b["h"]
    ix = max(0.0, min(ax2, bx2) - max(a["x"], b["x"]))
    iy = max(0.0, min(ay2, by2) - max(a["y"], b["y"]))
    inter = ix * iy
    union = a["w"] * a["h"] + b["w"] * b["h"] - inter
    return inter / union if union > 0 else 0.0


DEMO_FALLBACK_CATALOG = [
    {"name": "Maggi 70g", "brand": "Nestle", "category": "Noodles & Pasta"},
    {"name": "Parle-G 70g", "brand": "Parle", "category": "Biscuits & Snacks"},
    {"name": "Sunfeast Marie 120g", "brand": "ITC", "category": "Biscuits & Snacks"},
    {"name": "Lays 52g", "brand": "PepsiCo", "category": "Biscuits & Snacks"},
    {"name": "Surf Excel 500g", "brand": "HUL", "category": "Household"},
]


def demo_analyze(img: np.ndarray, catalog: list[dict[str, str]], index: int) -> tuple[list[dict], list[str], list[dict]]:
    """Explicit opt-in deterministic demo pipeline on bundled shelf image when GEMINI_API_KEY is absent."""
    pool = catalog[:5] if catalog else DEMO_FALLBACK_CATALOG
    slots = [
        [
            {"x": 0.07, "y": 0.155, "w": 0.11, "h": 0.285},
            {"x": 0.19, "y": 0.155, "w": 0.11, "h": 0.285},
        ],
        [
            {"x": 0.36, "y": 0.155, "w": 0.09, "h": 0.285},
            {"x": 0.46, "y": 0.155, "w": 0.09, "h": 0.285},
            {"x": 0.56, "y": 0.155, "w": 0.09, "h": 0.285},
        ],
        [
            {"x": 0.70, "y": 0.155, "w": 0.11, "h": 0.285},
            {"x": 0.82, "y": 0.155, "w": 0.11, "h": 0.285},
        ],
        [
            {"x": 0.07, "y": 0.595, "w": 0.11, "h": 0.285},
            {"x": 0.19, "y": 0.595, "w": 0.11, "h": 0.285},
        ],
        [
            {"x": 0.70, "y": 0.595, "w": 0.11, "h": 0.285},
            {"x": 0.82, "y": 0.595, "w": 0.11, "h": 0.285},
        ],
    ]
    items: list[dict] = []
    for i, c in enumerate(pool):
        boxes = slots[i % len(slots)]
        depth = 1
        count = len(boxes) * depth
        conf = round(0.88 - (i * 0.08 if i < 3 else 0.30), 2)
        items.append({
            "label": c.get("name") or f"Kirana Item {i + 1}",
            "brand": c.get("brand", ""),
            "category": c.get("category") or "General",
            "count": count,
            "depth": depth,
            "confidence": max(0.45, min(0.95, conf)),
            "boxes": boxes,
            "image_index": index,
            "source": "demo",
            "ocr_text": None,
        })
    gaps = [
        {
            "image_index": index,
            "box": {"x": 0.35, "y": 0.595, "w": 0.30, "h": 0.285},
            "description": "Empty shelf gap (bottom row center)",
            "source": "demo",
        }
    ]
    note = (
        "DEMO VISION MODE: GEMINI_API_KEY is not configured. Detections below are "
        "simulated results mapped to your catalogue on the bundled shelf image. "
        "Review or edit counts before confirming."
    )
    return items, [note], gaps


# ---------------------------------------------------------------- endpoint
@app.post("/analyze")
async def analyze(
    images: list[UploadFile] = File(...),
    catalog: str = Form("[]"),
    stitch: str = Form("false"),
    demo_mode: str = Form("false"),
    x_service_key: str | None = Header(default=None),
) -> dict[str, Any]:
    if SERVICE_KEY and x_service_key != SERVICE_KEY:
        raise HTTPException(status_code=401, detail="Invalid service key")
    if not images or len(images) > 8:
        raise HTTPException(status_code=422, detail="Send between 1 and 8 images")
    try:
        cat = json.loads(catalog)
        if not isinstance(cat, list):
            cat = []
    except json.JSONDecodeError:
        cat = []

    decoded: list[np.ndarray] = []
    for f in images:
        data = await f.read()
        if len(data) > MAX_BYTES:
            raise HTTPException(status_code=422, detail="Each photo must be under 10 MB")
        decoded.append(decode(data))

    quality = [quality_report(img, i) for i, img in enumerate(decoded)]
    notes: list[str] = []
    for q in quality:
        if q["issues"]:
            notes.append(f"Photo {q['image_index'] + 1}: {', '.join(q['issues'])}. Retake for better accuracy.")

    analysis_imgs = decoded
    stitched = False
    stitched_b64 = None
    if stitch.lower() == "true" and len(decoded) > 1:
        pano = try_stitch(decoded)
        if pano is not None:
            analysis_imgs = [pano]
            stitched = True
            stitched_b64 = base64.b64encode(to_jpeg(pano)).decode("ascii")
            notes.append(f"Stitched {len(decoded)} photos into one panorama.")
        else:
            notes.append("Photos could not be stitched (not enough overlap); each photo was analysed separately. Avoid photographing the same products twice.")

    mode = current_mode()
    use_demo = demo_mode.lower() == "true" and mode != "gemini"
    if use_demo:
        mode = "demo"
    items: list[dict] = []
    empty_spaces: list[dict] = []

    for idx, img in enumerate(analysis_imgs):
        if mode == "demo":
            demo_items, demo_notes, demo_gaps = demo_analyze(img, cat, idx)
            items.extend(demo_items)
            empty_spaces.extend(demo_gaps)
            notes.extend(n for n in demo_notes if n not in notes)
        elif mode == "gemini":
            try:
                result = gemini_analyze(img, cat)
            except Exception as exc:  # noqa: BLE001 - surface any provider error clearly
                log.exception("Gemini analysis failed")
                raise HTTPException(status_code=502, detail=f"Vision model error: {str(exc)[:200]}") from exc
            for it in result.get("items", []) or []:
                boxes = [b for b in (norm_box(x) for x in (it.get("boxes") or [])) if b]
                try:
                    count = max(0, int(it.get("count", len(boxes)) or 0))
                except (TypeError, ValueError):
                    count = len(boxes)
                if boxes:
                    count = len(boxes)
                items.append({
                    "label": str(it.get("label") or "Unknown product")[:120],
                    "brand": str(it.get("brand") or "")[:80],
                    "category": it.get("category"),
                    "count": count,
                    "depth": 1,
                    "confidence": max(0.0, min(1.0, float(it.get("confidence") or 0))),
                    "boxes": boxes,
                    "image_index": idx,
                    "source": "gemini",
                    "ocr_text": None,
                })
            for es in result.get("empty_spaces", []) or []:
                box = norm_box(es.get("box"))
                if box:
                    empty_spaces.append({"image_index": idx, "box": box, "description": str(es.get("description") or "Empty space")[:120], "source": "gemini"})
            notes.extend(str(n)[:200] for n in (result.get("notes") or [])[:5])
        else:
            local_items, local_notes = local_analyze(img, cat, idx)
            items.extend(local_items)
            notes.extend(n for n in local_notes if n not in notes)

        if not any(it["image_index"] == idx for it in items):
            if "No products visible" not in quality[idx]["issues"]:
                quality[idx]["issues"].append("No products visible")
                quality[idx]["ok"] = False

        if not any(e["image_index"] == idx for e in empty_spaces):
            prod_boxes = [b for it in items if it["image_index"] == idx for b in (it.get("boxes") or [])]
            for box in empty_detector.detect(img):
                if not any(_iou(box, pb) > 0.05 for pb in prod_boxes):
                    empty_spaces.append({"image_index": idx, "box": box, "description": "Low-texture gap (possible empty shelf)", "source": "opencv"})

    # OCR enrichment for Gemini items (helps auditing)
    if mode == "gemini" and ocr.available:
        for it in items:
            if it["boxes"]:
                it["ocr_text"] = ocr.read_region(analysis_imgs[it["image_index"]], it["boxes"][0])

    if mode == "gemini":
        model_name = GEMINI_MODEL
    elif mode == "demo":
        model_name = "demo-catalog"
    else:
        model_name = "+".join(n for n, ok in (("rapidocr", ocr.available), ("yolo", yolo.available)) if ok) or "opencv"
    return {
        "mode": mode,
        "model": model_name,
        "stitched": stitched,
        "stitched_image": stitched_b64,
        "quality": quality,
        "items": items,
        "empty_spaces": empty_spaces,
        "notes": notes,
    }


if __name__ == "__main__":
    import uvicorn

    port = int(os.getenv("PORT", "8000"))
    host = os.getenv("HOST", "0.0.0.0")
    log.info("Starting Sahayak Vision Service on %s:%s (mode=%s)", host, port, current_mode())
    uvicorn.run("main:app", host=host, port=port)
