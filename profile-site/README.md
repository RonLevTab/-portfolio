# Profile site

One template, many people. Each profile is a `profile.json` (plus optional images); the build
turns it into a single self-contained `index.html` with the full motion design: the loading
veil, the sticky stack, the season map with its lap and halftone, the timeline, the paddock
calendar and the sign-off.

```
python profile-site/build.py          # build every profile
python profile-site/build.py ron      # build one
```

Needs Python 3 with `jinja2`. The output lands in `dist/<name>/index.html`, with the profile's
`assets/` folder copied beside it. Open it in a browser; it loads three.js, Lenis and the fonts
from their CDNs, so it needs a connection.

## Layout

| Path | What it is |
|---|---|
| `template/page.html.j2` | the page markup, filled from the profile |
| `template/style.css`, `template/tokens.css` | every style; tokens are the palette and type scale |
| `template/main.js` | the motion engine and every block's behaviour |
| `template/lib/scene.js` | the WebGL hero scene (portrait + helmet), used when `hero.scene` is `true` |
| `template/lib/data.js` | the circuit, the map vectors and the 8,004 halftone dots |
| `profiles/<name>/profile.json` | one person's content |
| `profiles/<name>/assets/` | that person's images (optional; a profile may point at a URL instead) |
| `dist/<name>/` | the built page, committed so a finished version is always on hand |
| `HELMET_PROMPTS.md` | the image prompts for an AI head-helmet, to replace Kimi's racing helmet in a 3D hero |

## Adding a profile

Copy `profiles/ron/` (no 3D scene, local images) or `profiles/kimi/` (3D scene, remote
images), rename it, edit the JSON, build. What the fields do:

- `assetBase` — where relative image paths resolve from: `./assets` for a local folder, or a URL.
- `tokens` — optional CSS variable overrides, e.g. `{"--raw-color-cyan-400": "#2563eb"}` to change the accent.
- `brand` — masthead logo (plus an optional `wordmark` set beside it), the footer mark (`footerMask` is used as a mask, filled with the accent).
- `veil` — the loading screen: `mask` is the silhouette that fills up, `name` the line under it.
- `nav`, `navCta`, `socials` — links in the masthead, the menu sheet and the footer.
- `hero.scene` — `true` runs the WebGL portrait and helmet (it needs the depth, normal and alpha maps and a helmet `.glb` under `hero/scene/`, see Kimi). `false` stands `hero.subject` (a transparent cut-out PNG) on the animated contour field.
- `hero.next`, `hero.stats` — the two bracketed panels on the right.
- `season` — heading (`|` splits the lines), intro, and the three rows of the plate. `map` is optional: leave it out for the race circuit, or give `{"type": "network", "nodes": [{"x", "y", "label", "side", "hub"}]}` (1440x800 artboard units) for a node-to-node trace the lap pulse runs along.
- `hero.helmet` — optional, for a hero without a 3D scene: a transparent PNG the width of `hero.subject`, bottom-aligned with it and taller by its own `height` (so a helmet may rise above the head), with the helmet already placed over the face. It covers the face while the figure rises, burns away from `top` to `bottom` (fractions of the plate's height), then shows only around the cursor; on touch screens it sweeps over the head by itself. Skipped under reduced motion.
- `hero.idAbove` — puts the small id label above the name instead of beside it.
- `timeline.entries` — rows alternate `centre` and `side` (`align` left or right). A centre row carries `lead` + `copy` (`width` is the copy column in design px). An entry with no `image` draws a labelled plate from `plate` and `plateSub`.
- `paddock` — the news block: report, button, portrait (a cut-out, sized by its `aspect`), the meeting lines, four stat rows and five calendar `rounds` (`mark` is a short result, `live` or `ring`; the live one gets the bracket and pulse).
- `footer` — heading, copyright, button, and an optional `figure`: a helmet plate over a body plate (`helmet`, `body`), or one photographed plate (`single`, `width`, `height`) that fades into the panel at its edges.

Text is real content only: every figure on a profile should be something the person can stand behind.
