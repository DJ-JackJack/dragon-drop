"""The person's icon (their sketch, 2026-11-30): a calligraphic D whose top and bottom strokes sweep out to the left past its back, the back being the eye (a
gold almond with a slit pupil, its points touching the top and the bottom strokes), and a drop falling from the eye's lower point. The D is one brush stroke:
thin at both ends, thickest round the right side. Variants: the drop in ink or in gold. Writes mark-<v>.svg, tile-light-<v>.svg, tile-dark-<v>.svg."""
import math, os, sys

out = sys.argv[1]
INK, GOLD, CREAM, NAVY, PARCH = "#141414", "#D4A537", "#F3E9D2", "#14213D", "#F7F1E3"


def cubic(c, t):
    p0, p1, p2, p3 = c
    u = 1 - t
    return tuple(u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * cc + t * t * t * d for a, b, cc, d in zip(p0, p1, p2, p3))


def brush(curves, width, n=50):
    """A brush stroke along a chain of cubics, its width width(s) at each place s (0 at the start, 1 at the end)."""
    pts = []
    for k, c in enumerate(curves):
        pts += [cubic(c, i / n) for i in range(0 if k == 0 else 1, n + 1)]
    m = len(pts) - 1
    left, right = [], []
    for i, (x, y) in enumerate(pts):
        a, b = pts[max(0, i - 1)], pts[min(m, i + 1)]
        dx, dy = b[0] - a[0], b[1] - a[1]
        l = math.hypot(dx, dy) or 1
        nx, ny = -dy / l, dx / l
        w = width(i / m) / 2
        left.append((x + nx * w, y + ny * w))
        right.append((x - nx * w, y - ny * w))
    return "M" + " L".join(f"{x:.1f} {y:.1f}" for x, y in left + right[::-1]) + " Z"


# the D, clockwise from the tip of its top stroke (far left) round the right side to the tip of its bottom stroke (far left again, with a small wave)
D = [
    ((30, 80), (58, 60), (108, 48), (150, 50)),
    ((150, 50), (204, 52), (232, 92), (232, 126)),
    ((232, 126), (232, 166), (202, 196), (150, 198)),
    ((150, 198), (118, 200), (100, 186), (78, 188)),
    ((78, 188), (58, 190), (44, 198), (30, 190)),
]
# thin at the tips, thickest round the right side (a broad nib held at an angle)
WIDTH = lambda s: 3 + 21 * math.sin(math.pi * s) ** 0.7
EX, ET, EB = 88, 58, 190  # the eye: its middle line, top and bottom points (touching the D's strokes)


def mark(stroke, gold, slit, drop, tip_y):
    body = f'<path d="{brush(D, WIDTH)}" fill="{stroke}"/>'
    body += f'<path d="M{EX} {ET} C{EX + 35} {ET + 34} {EX + 35} {EB - 34} {EX} {EB} C{EX - 35} {EB - 34} {EX - 35} {ET + 34} {EX} {ET} Z" fill="{gold}" stroke="{stroke}" stroke-width="9" stroke-linejoin="round"/>'
    pt, pb = ET + 24, EB - 24
    body += f'<path d="M{EX} {pt} C{EX + 11} {pt + 26} {EX + 11} {pb - 26} {EX} {pb} C{EX - 11} {pb - 26} {EX - 11} {pt + 26} {EX} {pt} Z" fill="{slit}"/>'
    # the drop: right of the eye's lower point, under the D's bottom stroke (its underside is at about y 207 there): just fallen, or still hanging from it
    DX = EX + 30
    body += f'<path d="M{DX} {tip_y} C{DX + 6} {tip_y + 11} {DX + 17} {tip_y + 17} {DX + 17} {tip_y + 29} A17 17 0 0 1 {DX - 17} {tip_y + 29} C{DX - 17} {tip_y + 17} {DX - 6} {tip_y + 11} {DX} {tip_y} Z" fill="{drop}"/>'
    return body


def svg(body, bg=None):
    # (the mark's box is about x 27..236, y 46..253: its middle at 131, 149)
    if bg:
        return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><rect width="256" height="256" rx="56" fill="{bg}"/><g transform="translate(128 128) scale(0.86) translate(-131 -149)">{body}</g></svg>\n'
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><g transform="translate(128 128) scale(1.02) translate(-131 -149)">{body}</g></svg>\n'


os.makedirs(out, exist_ok=True)
names = []
VARIANTS = {
    # name: (the drop's tip y, its colour on the light tile, on the navy tile)
    "fallen-ink": (213, INK, CREAM),
    "fallen-gold": (213, GOLD, GOLD),
    "hanging-ink": (198, INK, CREAM),
    "hanging-gold": (198, GOLD, GOLD),
}
for v, (tip_y, drop_light, drop_dark) in VARIANTS.items():
    for name, text in {
        f"mark-{v}.svg": svg(mark(INK, GOLD, INK, drop_light, tip_y)),
        f"tile-light-{v}.svg": svg(mark(INK, GOLD, INK, drop_light, tip_y), PARCH),
        f"tile-dark-{v}.svg": svg(mark(CREAM, GOLD, NAVY, drop_dark, tip_y), NAVY),
    }.items():
        with open(os.path.join(out, name), "w", encoding="utf-8", newline="\n") as fh:
            fh.write(text)
        names.append(name)
print(",".join(n for n in names if n.startswith("tile")))
