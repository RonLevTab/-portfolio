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
- `season` — heading (`|` splits the lines), intro, and the three rows of the plate. `map` is optional: leave it out for the race circuit, or give `{"type": "network", "nodes": [{"x", "y", "label", "side", "hub"}]}` (1440x800 artboard units) for a node-to-node trace the lap pulse runs along. `closed: true` runs it on from the last node back to the first, a full cycle. `map.dots: "field"` swaps the circuit's halftone for an abstract dot field that depicts nothing. `line` puts one sentence on the plate in place of the three `rows`.
- `hero.trailer.deck` — optional, `true` when `href` is a slide deck in the profile's assets: the link then opens it in a pop-up over the page instead of leaving it. Ron's pitch is `assets/pitch/` (`go back` bottom left closes it, `download PDF` bottom right, arrows and swipe between); rebuild it from the deck editor's export with `profiles/ron/pitch-src/build_pitch.py`.
- `hero.glitch` — optional, `true` for a hero without a 3D scene: around the cursor the cut-out drops into a pixelated, accent-tinted copy of itself (slipping rows, scanlines, a glowing blocky edge) that heals behind it. On load the whole figure starts glitched and resolves from the top; on touch screens that opening reveal is the only glitch. Made from `hero.subject` alone, no extra image. Skipped under reduced motion.
- `hero.idAbove` — puts the small id label above the name instead of beside it.
- `timeline.entries` — rows alternate `centre` and `side` (`align` left or right). A centre row carries `lead` + `copy` (`width` is the copy column in design px). An entry with no `image` draws a labelled plate from `plate` and `plateSub`. A side row may carry `lead` + `copy` too. `copyBeside: true` sets the copy past a centre plate rather than over its edge, for bright images. `year` is optional (left out, the plate carries no label). `video` plays a silent loop on the plate while it is on screen, with `image` as its poster (Ron's are made in `profiles/ron/loops-src/`); `link` (`label`, `href`), or `links` for several, adds links under the copy. `timeline.frame: "rect"` frames every plate as a plain rectangle at the loops' shape, one per tall row, with the rail passing behind.
- `paddock` — the news block: report, button, portrait (a cut-out, sized by its `aspect`), the meeting lines, four stat rows and five calendar `rounds` (`mark` is a short result, `live` or `ring`; the live one gets the bracket and pulse).
- `footer` — heading, copyright, button, an optional `note` (`statement` + `line`, set in the panel's middle from 1024px wide), and an optional `figure`: a helmet plate over a body plate (`helmet`, `body`), or one photographed plate (`single`, `width`, `height`) that fades into the panel at its edges.

Text is real content only: every figure on a profile should be something the person can stand behind.
