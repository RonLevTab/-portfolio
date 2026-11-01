"""Build the Petaron pitch as a plain web page on Ron's site.

Reads   pitch-src/deck.json + pitch-src/slides/<id>.html (the slides as exported from the deck editor)
Writes  assets/pitch/index.html (one page, every slide a 1920x1080 <section>, scaled to the window)

The slides keep their inline styles; this only swaps the editor's asset urls for local files,
turns its <x-icon> tags into inline svg and drops the speaker notes.
Run: python build_pitch.py   (then python build.py at profile-site/ to copy it into dist)
"""
import json
import re
from pathlib import Path

HERE = Path(__file__).parent
OUT = HERE.parent / "assets" / "pitch" / "index.html"

# the editor's asset ids, by the file they were uploaded from
BLOBS = {
    "d364d0136c4e50aac85a17ff07beb077": "img/mail.webp",
    "75ece87daedf4c9b61fee058d7fc544c": "img/queue.webp",
    "7b005c1839e62859e693efc1c2dfa119": "img/traced.webp",
    "80b45120c4d2dd8bbe98820a6e442d0e": "img/approve.webp",
    "2163e458c768e3d4e5f5f6c7a0d195cf": "img/features.webp",
    "0b71c08a38c5968e3aa941e7897abe7f": "img/update.webp",
    "0b42b2ed4f4ad78d13a511f8cd3a4dbe": "img/split.webp",
    "53c06c80183d11896a51a9c71548030d": "img/learn.webp",
    "7f0e71d951cd2b583f33df4ddc31aead": "img/founders.webp",
    "b59a8f07108594aec24a456d0f92da14": "img/mark.webp",
}

ICONS = {
    "Verified": '<path d="M12 2l2.4 1.8 3-.2.9 2.9 2.5 1.7-1 2.8 1 2.8-2.5 1.7-.9 2.9-3-.2L12 22l-2.4-1.8-3 .2-.9-2.9-2.5-1.7 1-2.8-1-2.8 2.5-1.7.9-2.9 3 .2z"/><path d="M8.5 12.2l2.3 2.3 4.7-4.8"/>',
    "Chart": '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    "Lock": '<rect x="4.5" y="10.5" width="15" height="10" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>',
}


def icon(m):
    name, style = m[1], m[2]
    return (
        f'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" '
        f'stroke-linecap="round" stroke-linejoin="round" style="{style}" aria-hidden="true">{ICONS[name]}</svg>'
    )


def slide(html):
    html = re.sub(r"<aside>.*?</aside>", "", html, flags=re.S)
    # thanks: the editor showed the logo lockup cropped to its mark; use the mark itself
    html = re.sub(
        r'<img src="/_blob/f09381c73aa36fd265416201d76a18a7"[^>]*>',
        '<img src="img/mark.webp" alt="Petaron logo" style="width:84px;height:62px;object-fit:contain">',
        html,
    )
    html = re.sub(r"/_blob/([0-9a-f]{32})", lambda m: BLOBS[m[1]], html)
    html = re.sub(r'<x-icon name="(\w+)" style="([^"]*)"></x-icon>', icon, html)
    html = re.sub(r'\sdata-crop="[^"]*"', "", html)
    return html.replace("<section ", '<section class="slide" ', 1)


deck = json.loads((HERE / "deck.json").read_text(encoding="utf-8"))
slides = "\n".join(slide((HERE / "slides" / f"{sid}.html").read_text(encoding="utf-8")) for sid in deck["order"])
fonts = "&".join(f["href"].split("?", 1)[1].replace("&display=swap", "") for f in deck["faces"].values())

page = (HERE / "page.html").read_text(encoding="utf-8")
page = page.replace("{{FONTS}}", f"https://fonts.googleapis.com/css2?{fonts}&display=swap")
page = page.replace("{{SLIDES}}", slides).replace("{{COUNT}}", str(len(deck["order"])))
OUT.write_text(page, encoding="utf-8")
print("wrote", OUT, len(deck["order"]), "slides")
