"""Cuts the rendered film into one silent loop and one poster per project."""
import subprocess
from pathlib import Path

FILM = Path(__file__).resolve().parent.parent / "proj/loops/renders/loops.mp4"
OUT = Path(r"C:\Users\ronle\Desktop\BUAS\Linkdin\Portfolio\portfolio-profiles\profile-site\profiles\ron\assets\work\loops")
OUT.mkdir(parents=True, exist_ok=True)
# (site name, second within its 8 s slot that makes the best still)
SCENES = [("petaron", 2.4), ("core", 0.8), ("npec", 2.2), ("volume", 6.5), ("quote-review", 4), ("quote-compare", 0.8),
          ("proof-move", 4), ("call-summary", 6.5), ("portal-remark", 6.5), ("region", 4), ("iris", 0.8), ("orli", 0.8)]
for i, (name, still) in enumerate(SCENES):
    start = 8 * i
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", str(start), "-t", "8", "-i", str(FILM), "-an",
                    "-c:v", "libx264", "-crf", "28", "-preset", "slow", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
                    str(OUT / f"{name}.mp4")], check=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", str(start + still), "-i", str(FILM), "-frames:v", "1",
                    "-q:v", "4", str(OUT / f"{name}.jpg")], check=True)
for f in sorted(OUT.iterdir()):
    print(f.name, f.stat().st_size // 1024, "KB")
