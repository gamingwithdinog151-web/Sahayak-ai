"""Verification tests for the FastAPI vision service."""
import cv2
import numpy as np
from fastapi.testclient import TestClient

from main import app


def make_shelf_png() -> bytes:
    img = np.full((600, 900, 3), 24, dtype=np.uint8)
    # Draw shelf planks and brightly colored product packs
    cv2.rectangle(img, (40, 260), (860, 276), (95, 80, 60), -1)
    cv2.rectangle(img, (40, 500), (860, 516), (95, 80, 60), -1)
    colors = [(58, 63, 227), (45, 194, 242), (204, 120, 56), (95, 166, 31)]
    for i in range(4):
        x1 = 70 + i * 110
        cv2.rectangle(img, (x1, 130), (x1 + 85, 258), colors[i % len(colors)], -1)
        cv2.rectangle(img, (x1 + 10, 150), (x1 + 75, 178), (245, 245, 245), -1)
    # Leave a low-texture empty gap on the right half of shelf 1 & 2
    for i in range(3):
        x1 = 70 + i * 120
        cv2.rectangle(img, (x1, 360), (x1 + 92, 498), colors[(i + 1) % len(colors)], -1)
        cv2.putText(img, "PARLE", (x1 + 12, 420), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 255), 2)
    ok, buf = cv2.imencode(".png", img)
    assert ok
    return buf.tobytes()


client = TestClient(app)

h = client.get("/health")
assert h.status_code == 200, h.text
assert h.json()["ok"] is True

png = make_shelf_png()
catalog = '[{"name":"Parle-G Gold Biscuits 70g","brand":"Parle","category":"Biscuits & Snacks"},{"name":"Maggi 2-Minute Masala 70g","brand":"Nestle","category":"Noodles & Pasta"}]'

# Real pipeline mode (no invented detections)
res_real = client.post(
    "/analyze",
    files=[("images", ("shelf.png", png, "image/png"))],
    data={"catalog": catalog, "stitch": "false", "demo_mode": "false"},
)
assert res_real.status_code == 200, res_real.text
body_real = res_real.json()
assert body_real["quality"][0]["width"] == 900
assert isinstance(body_real["empty_spaces"], list)

# Explicit demo vision mode (deterministic, mapped to catalog)
res_demo = client.post(
    "/analyze",
    files=[("images", ("shelf.png", png, "image/png"))],
    data={"catalog": catalog, "stitch": "false", "demo_mode": "true"},
)
assert res_demo.status_code == 200, res_demo.text
body_demo = res_demo.json()
assert body_demo["mode"] == "demo"
assert len(body_demo["items"]) == 2
assert body_demo["items"][0]["source"] == "demo"
assert "DEMO VISION MODE" in " ".join(body_demo["notes"])
print("AI service tests passed:", {"real_mode": body_real["mode"], "demo_items": len(body_demo["items"])})
