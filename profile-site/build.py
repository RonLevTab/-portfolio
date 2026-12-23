"""Builds one self-contained page per profile.

    python profile-site/build.py            # every profile
    python profile-site/build.py ron kimi   # just these

Reads  profile-site/profiles/<name>/profile.json (+ an optional assets/ folder)
Writes profile-site/dist/<name>/index.html      (+ a copy of that assets/ folder)

The template is the same for every profile; a profile only supplies content and
images. See README.md for the fields.
"""

import base64
import json
import shutil
import sys
from pathlib import Path

from jinja2 import Environment, FileSystemLoader, StrictUndefined

ROOT = Path(__file__).resolve().parent
TEMPLATE = ROOT / "template"
PROFILES = ROOT / "profiles"
DIST = ROOT / "dist"


def read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def build(name: str) -> Path:
    profile_dir = PROFILES / name
    profile = json.loads(read(profile_dir / "profile.json"))
    base = profile["assetBase"].rstrip("/")

    def asset(path: str) -> str:
        if path.startswith(("http:", "https:", "data:", "/", "./", "../")):
            return path
        return f"{base}/{path}"

    # The quoted modules go in before the page script that reads them; the
    # page script defines ASSET_BASE_URL first, so the scene can use it.
    script = read(TEMPLATE / "main.js")
    script = script.replace("/*@DATA@*/", read(TEMPLATE / "lib" / "data.js"))
    script = script.replace("/*@SCENE@*/", read(TEMPLATE / "lib" / "scene.js"))

    # CSS masks are fetched in CORS mode, so a local mask would fail on a page opened
    # from disk: local mask images go into the page as data URIs.
    def inline(path: str) -> str:
        local = profile_dir / "assets" / path
        if not path.startswith(("http:", "https:", "data:")) and local.is_file():
            kind = "image/svg+xml" if local.suffix == ".svg" else f"image/{local.suffix.lstrip('.')}"
            return f"data:{kind};base64,{base64.b64encode(local.read_bytes()).decode()}"
        return asset(path)

    env = Environment(loader=FileSystemLoader(TEMPLATE), autoescape=False, undefined=StrictUndefined)
    env.globals["a"] = asset
    env.globals["inline"] = inline
    html = env.get_template("page.html.j2").render(
        p=_Profile(profile),
        head=read(TEMPLATE / "head.html"),
        tokens=read(TEMPLATE / "tokens.css"),
        style=read(TEMPLATE / "style.css"),
        script=script,
        # </script> inside a string would close the tag early.
        profile_json=json.dumps(profile, ensure_ascii=False).replace("</", "<\\/"),
    )

    out_dir = DIST / name
    out_dir.mkdir(parents=True, exist_ok=True)
    out = out_dir / "index.html"
    out.write_text(html, encoding="utf-8")
    if (profile_dir / "assets").is_dir():
        shutil.copytree(profile_dir / "assets", out_dir / "assets", dirs_exist_ok=True)
    return out


class _Profile(dict):
    """Dot access for the template, with missing optional keys reading as None."""

    OPTIONAL = {"deck", "note", "tokens", "href", "wordmark", "cover", "fallback", "id", "footerLogoW", "figure", "body", "subject", "position", "idAbove", "map", "single", "helmet", "line", "reach", "season", "timeline", "track", "link", "links", "video", "aspect", "sound", "outro"}

    def __getattr__(self, key):
        if key in self:
            return _wrap(self[key])
        if key in self.OPTIONAL:
            return None
        raise AttributeError(key)


def _wrap(value):
    if isinstance(value, dict):
        return _Profile(value)
    if isinstance(value, list):
        return [_wrap(v) for v in value]
    return value


if __name__ == "__main__":
    names = sys.argv[1:] or sorted(p.name for p in PROFILES.iterdir() if (p / "profile.json").exists())
    for n in names:
        print(f"built {build(n).relative_to(ROOT.parent)}")
