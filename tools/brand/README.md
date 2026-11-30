# Dragon Drop's logo and icons

The person's own design (2026-11-30), from their hand-drawn sketches:

- **The full logo** (`out/logo.svg`, `out/logo-dark.svg`, and 1200 px PNGs for the store page): a dragon's eye as the D of "Dragon", a long tail rising from
  it, claws below, "ragon" and "Drop" in calligraphic lettering. Drawn by hand, redrawn from that sketch with an AI image generator (Google Gemini, in
  several rounds the person directed), then traced here into a vector file (`trace_logo.py`, from `logo-source.jpg`), with the words moved a little away
  from the eye.
- **The app icon** (`out/icon.svg`, `out/icon-512.png`; the app's `apps/desktop/assets/icon.ico` and `icon.png`, the editor's `public/favicon.svg` and
  `public/icon-192.png`): the person's sketch for small sizes, drawn here as code (`make_icon.py`): a calligraphic D whose back is the gold eye with a
  slit pupil, and a gold drop about to fall from the underside of its bottom stroke, on a navy tile. The full logo can't be the small icon: its tall,
  fine-lined mark becomes a squiggle below about 48 pixels.
- **The top bar's mark** (`out/mark-dark.svg`, the editor's `public/mark.svg`): the icon without its tile, cream ink for the dark bar. `out/mark-ink.svg`
  is the same in black ink for light backgrounds.

## Making them again

With Python (Pillow) and the repository's Playwright (Chromium), in a work folder `W`:

```
python tools/brand/make_icon.py W/v8
python tools/brand/trace_logo.py tools/brand/logo-source.jpg W/traced
node tools/brand/render.mjs W .
```

`make_icon.py` writes the icon in a few variants (the drop just fallen or still hanging, in gold or ink); the app uses `tile-dark-hanging-gold.svg`.
`render.mjs` renders it at each icon size (16 to 512 px, each drawn at its size, not shrunk) and the full logo as 1200 px pictures into `W/final`, and a
preview sheet of each in place (taskbar, desktop, browser tab, top bar). The `.ico` is the 16, 24, 32, 48, 64, 128 and 256 px pictures together
(Pillow: `save(..., format="ICO", sizes=..., append_images=...)`).
