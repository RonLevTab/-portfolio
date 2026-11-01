"""Copies and crops every source the project loops show into loops/assets."""
import subprocess
from pathlib import Path

import fitz
from PIL import Image

HERE = Path(__file__).resolve().parent
A = HERE / "loops/assets"
A.mkdir(parents=True, exist_ok=True)
SRC = HERE / "src"
BUAS = Path(r"C:\Users\ronle\Desktop\BUAS")
S02 = BUAS / "s02-RonLevTabuchov221846"
NPEC = BUAS / "npec-unzip/2024-25b-fai2-adsai-RonLevTabuchov221846-main/datalab_tasks"
BRAG = Path(r"C:\Users\ronle\Desktop\PetaRon\AI_Agent_Logistics\brag-output")


def fit(src, dst, width, max_h=None, box=None):
    im = Image.open(src).convert("RGB")
    if box:
        im = im.crop(box)
    if im.width > width:
        im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    if max_h and im.height > max_h:
        im = im.crop((0, 0, im.width, max_h))
    im.save(A / dst, quality=88)
    return im.size


def ff(*args):
    subprocess.run(["ffmpeg", "-v", "error", "-y", *args], check=True)


# Petaron: the dashboard redesign film, review page to approve, cropped to the plate
ff("-ss", "17.6", "-t", "8.4", "-i", str(BRAG / "2026-10-25-dashboard-redesign/v2/brag.mp4"),
   "-vf", "crop=1512:1080:204:0,scale=1420:-2", "-an", "-c:v", "libx264", "-crf", "18", "-pix_fmt", "yuv420p",
   str(A / "petaron.mp4"))

# CORE: six slides of the final deck
for n in (1, 3, 5, 10, 11, 12):
    fit(SRC / f"core/slide-{n:02d}.png", f"core-{n:02d}.jpg", 1600)

# NPEC: the petri dish, the U-Net prediction, the labelled skeleton, the robot
fit(NPEC / "task1/val_Frank_220220_im3.png", "npec-dish.jpg", 1600)
fit(NPEC / "task6/task5_test_image_prediction_Ron_221846_model_4.png", "npec-mask.jpg", 1600)
fit(NPEC / "task6/labeled_roots_with_skeleton.png", "npec-roots.jpg", 1200, box=(150, 266, 1080, 946))
ff("-ss", "1", "-t", "3.2", "-i", str(NPEC / "task9/Videos/PID_CV.mp4"),
   "-vf", "crop=1560:1080:192:0,scale=1420:-2", "-an", "-c:v", "libx264", "-crf", "20", "-pix_fmt", "yuv420p",
   str(A / "npec-robot.mp4"))

# Chatbot research: the poster
# (the chatbot poster stays a still on the site)

# Volume estimation: the six debug steps
for i in range(1, 7):
    name = ["", "original", "detections", "segmentation", "depth_map", "depth_overlay", "final_result"][i]
    fit(S02 / f"Volume Estimation - CV/results/debug/Image (16)/{i}_{name}.png", f"volume-{i}.jpg", 1100)

# Quote comparison: the real report, page one
pdf = fitz.open(S02 / "Quote Comparison Agent/real_comparison_en5.pdf")
pdf[0].get_pixmap(dpi=170).save(str(A / "qc-page.png"))
fit(A / "qc-page.png", "qc-page.jpg", 1400)
(A / "qc-page.png").unlink()

# The two websites, top of the page
fit(SRC / "iris_full.png", "iris-page.jpg", 1410, max_h=3348)
fit(SRC / "orli_full.png", "orli-page.jpg", 1405, max_h=4200)
print("ok", sorted(p.name for p in A.iterdir()))
