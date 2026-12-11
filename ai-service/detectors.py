"""Optional detectors. Each one reports `available=False` when its dependency is not installed."""
from __future__ import annotations

import logging
import os

import cv2
import numpy as np

log = logging.getLogger("sahayak-ai")


class YoloDetector:
    """Class-agnostic product proposals from an Ultralytics YOLO model.

    Set YOLO_MODEL to a SKU-110K (retail shelf) checkpoint for best results;
    the default COCO model only finds generic objects such as bottles and boxes.
    """

    def __init__(self) -> None:
        self.model = None
        self.available = False
        if os.getenv("YOLO_ENABLED", "true").lower() != "true":
            return
        try:
            from ultralytics import YOLO  # type: ignore

            self.model = YOLO(os.getenv("YOLO_MODEL", "yolov8n.pt"))
            self.available = True
        except Exception as exc:  # noqa: BLE001
            log.info("YOLO not available: %s", exc)

    def detect(self, img: np.ndarray) -> list[dict]:
        if not self.model:
            return []
        h, w = img.shape[:2]
        conf = float(os.getenv("YOLO_CONFIDENCE", "0.35"))
        res = self.model.predict(img, conf=conf, verbose=False)[0]
        out = []
        for b in res.boxes.xyxy.tolist():
            x1, y1, x2, y2 = b
            out.append({"x": round(x1 / w, 4), "y": round(y1 / h, 4), "w": round((x2 - x1) / w, 4), "h": round((y2 - y1) / h, 4)})
        return out


class OcrEngine:
    def __init__(self) -> None:
        self.engine = None
        self.available = False
        try:
            from rapidocr_onnxruntime import RapidOCR  # type: ignore

            self.engine = RapidOCR()
            self.available = True
        except Exception as exc:  # noqa: BLE001
            log.info("OCR not available: %s", exc)

    def read(self, img: np.ndarray) -> list[tuple[str, dict, float]]:
        if not self.engine:
            return []
        h, w = img.shape[:2]
        result, _ = self.engine(img)
        lines = []
        for pts, text, score in result or []:
            xs = [p[0] for p in pts]
            ys = [p[1] for p in pts]
            box = {"x": round(min(xs) / w, 4), "y": round(min(ys) / h, 4), "w": round((max(xs) - min(xs)) / w, 4), "h": round((max(ys) - min(ys)) / h, 4)}
            lines.append((str(text), box, float(score)))
        return lines

    def read_region(self, img: np.ndarray, box: dict) -> str | None:
        h, w = img.shape[:2]
        x1, y1 = int(box["x"] * w), int(box["y"] * h)
        x2, y2 = int((box["x"] + box["w"]) * w), int((box["y"] + box["h"]) * h)
        crop = img[max(0, y1):y2, max(0, x1):x2]
        if crop.size == 0:
            return None
        text = " ".join(t for t, _, _ in self.read(crop))
        return text[:300] or None


class EmptySpaceDetector:
    """Finds large low-texture regions (likely empty shelf) using edge density on a grid."""

    def detect(self, img: np.ndarray, cols: int = 10, rows: int = 6) -> list[dict]:
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        gray = cv2.GaussianBlur(gray, (5, 5), 0)
        edges = cv2.Canny(gray, 50, 150)
        h, w = gray.shape
        ch, cw = h // rows, w // cols
        if ch == 0 or cw == 0:
            return []
        overall = edges.mean() / 255.0
        if overall < 0.01:  # almost featureless photo: not a shelf, don't report gaps
            return []
        empty = np.zeros((rows, cols), dtype=bool)
        for r in range(rows):
            for c in range(cols):
                cell = edges[r * ch:(r + 1) * ch, c * cw:(c + 1) * cw]
                std = gray[r * ch:(r + 1) * ch, c * cw:(c + 1) * cw].std()
                empty[r, c] = (cell.mean() / 255.0) < overall * 0.25 and std < 18
        boxes = []
        for r in range(rows):
            c = 0
            while c < cols:
                if empty[r, c]:
                    start = c
                    while c < cols and empty[r, c]:
                        c += 1
                    if c - start >= 2:  # require a run of 2+ cells
                        boxes.append({"x": round(start * cw / w, 4), "y": round(r * ch / h, 4), "w": round((c - start) * cw / w, 4), "h": round(ch / h, 4)})
                else:
                    c += 1
        return boxes[:12]
