"""Trace the approved logo (a picture) into an SVG: the black ink and the gold are found apart (ink: dark and grey; gold: warm and saturated), each softened a
little, and their outlines followed at half the ink's value (marching squares, between pixels), simplified and written as paths filled even-odd (so the
letters' and the D's insides stay open). The words (right of the eye, from the eye's height down) are moved right a little, so the "r" has room.
Writes logo-light.svg (black ink) and logo-dark.svg (cream ink) into the folder given."""
import os, sys
from PIL import Image, ImageFilter

src, out = sys.argv[1], sys.argv[2]
WORDS_X, WORDS_Y, NUDGE = 316, 590, 7
img = Image.open(src).convert("RGB")
W, H = img.size
px = img.load()
ink = Image.new("L", (W, H), 0)
gold = Image.new("L", (W, H), 0)
ip, gp = ink.load(), gold.load()
for y in range(H):
    for x in range(W):
        r, g, b = px[x, y]
        hi, lo = max(r, g, b), min(r, g, b)
        sat = (hi - lo) / hi if hi else 0
        if r >= g >= b and sat > 0.38 and hi > 95:
            gp[x, y] = min(255, int((sat - 0.38) * 900))
        else:
            lum = 0.299 * r + 0.587 * g + 0.114 * b
            ip[x, y] = 255 if lum < 70 else 0 if lum > 170 else int((170 - lum) * 2.55)
ink = ink.filter(ImageFilter.GaussianBlur(1.0))
# (the gold is grown under the black, which is drawn over it: where the two blend in the picture there is then no gap)
gold = gold.filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.GaussianBlur(1.0))


def contours(field, t=128):
    """Closed outlines where the field crosses t, between pixel centres (marching squares with linear interpolation)."""
    f = field.load()
    w, h = field.size
    segs = {}

    def edge_point(x0, y0, x1, y1):
        a, b = f[x0, y0], f[x1, y1]
        k = (t - a) / (b - a) if b != a else 0.5
        return (round(x0 + (x1 - x0) * k + 0.5, 3), round(y0 + (y1 - y0) * k + 0.5, 3))

    for y in range(h - 1):
        for x in range(w - 1):
            tl, tr, br, bl = f[x, y] >= t, f[x + 1, y] >= t, f[x + 1, y + 1] >= t, f[x, y + 1] >= t
            c = tl * 8 + tr * 4 + br * 2 + bl
            if c in (0, 15):
                continue
            top = lambda: edge_point(x, y, x + 1, y)
            right = lambda: edge_point(x + 1, y, x + 1, y + 1)
            bottom = lambda: edge_point(x, y + 1, x + 1, y + 1)
            left = lambda: edge_point(x, y, x, y + 1)
            pairs = {
                1: [(left, bottom)], 2: [(bottom, right)], 3: [(left, right)], 4: [(right, top)], 5: [(left, top), (right, bottom)], 6: [(bottom, top)],
                7: [(left, top)], 8: [(top, left)], 9: [(top, bottom)], 10: [(top, right), (bottom, left)], 11: [(top, right)], 12: [(right, left)],
                13: [(right, bottom)], 14: [(bottom, left)],
            }[c]
            for a, b in pairs:
                pa, pb = a(), b()
                segs.setdefault(pa, []).append(pb)
                segs.setdefault(pb, []).append(pa)
    loops, seen = [], set()
    for start in list(segs):
        if start in seen:
            continue
        loop, cur, prev = [start], start, None
        seen.add(start)
        while True:
            nxt = [p for p in segs[cur] if p != prev and p not in seen]
            if not nxt:
                break
            prev, cur = cur, nxt[0]
            seen.add(cur)
            loop.append(cur)
        if len(loop) >= 6:
            loops.append(loop)
    return loops


def simplify(pts, tol):
    if len(pts) < 4:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        (ax, ay), (bx, by) = pts[a], pts[b]
        dx, dy = bx - ax, by - ay
        l = (dx * dx + dy * dy) ** 0.5 or 1e-9
        far, fd = -1, tol
        for i in range(a + 1, b):
            d = abs(dx * (pts[i][1] - ay) - dy * (pts[i][0] - ax)) / l
            if d > fd:
                far, fd = i, d
        if far >= 0:
            keep[far] = True
            stack += [(a, far), (far, b)]
    return [p for p, k in zip(pts, keep) if k]


def smooth(lp, rounds=2, k=2):
    n = len(lp)
    for _ in range(rounds):
        lp = [(sum(lp[(i + j) % n][0] for j in range(-k, k + 1)) / (2 * k + 1), sum(lp[(i + j) % n][1] for j in range(-k, k + 1)) / (2 * k + 1)) for i in range(n)]
    return lp


def path(loops, shift):
    parts = []
    for lp in loops:
        lp = smooth(lp)
        xs = [p[0] for p in lp]
        ys = [p[1] for p in lp]
        dx = NUDGE if shift and min(xs) >= WORDS_X and min(ys) >= WORDS_Y else 0
        # (a closed loop is simplified as two halves, split at the point farthest from its start: its ends meet, so one line would have no length)
        far = max(range(len(lp)), key=lambda i: (lp[i][0] - lp[0][0]) ** 2 + (lp[i][1] - lp[0][1]) ** 2)
        s = simplify(lp[: far + 1], 0.3)[:-1] + simplify(lp[far:] + [lp[0]], 0.3)[:-1]
        parts.append("M" + " L".join(f"{x + dx:.2f} {y:.2f}" for x, y in s) + " Z")
    return " ".join(parts)


ink_loops, gold_loops = contours(ink), contours(gold)
allp = [p for lp in ink_loops + gold_loops for p in lp]
x0, y0 = min(p[0] for p in allp) - 12, min(p[1] for p in allp) - 12
x1, y1 = max(p[0] for p in allp) + 12 + NUDGE, max(p[1] for p in allp) + 12
vb = f"{x0:.0f} {y0:.0f} {x1 - x0:.0f} {y1 - y0:.0f}"
gxs = [p[0] for lp in gold_loops for p in lp]
gys = [p[1] for lp in gold_loops for p in lp]
# (the pupil: an ink loop inside the gold, and narrow: the black ring's own inner edge, the hole the gold shows through, is about as wide as the gold)
inside_gold = lambda lp: min(p[0] for p in lp) > min(gxs) and max(p[0] for p in lp) < max(gxs) and min(p[1] for p in lp) > min(gys) and max(p[1] for p in lp) < max(gys) and (max(p[0] for p in lp) - min(p[0] for p in lp)) < 0.6 * (max(gxs) - min(gxs))
slit_loops = [lp for lp in ink_loops if inside_gold(lp)]
ink_loops = [lp for lp in ink_loops if not inside_gold(lp)]
print("slit loops", len(slit_loops))
ink_d, gold_d, slit_d = path(ink_loops, True), path(gold_loops, True), path(slit_loops, True)
os.makedirs(out, exist_ok=True)
for name, colour, pupil in (("logo-light.svg", "#141414", "#141414"), ("logo-dark.svg", "#F3E9D2", "#0B1222")):
    with open(os.path.join(out, name), "w", encoding="utf-8", newline="\n") as f:
        f.write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}"><path d="{gold_d}" fill="#D4A537" fill-rule="evenodd"/><path d="{ink_d}" fill="{colour}" fill-rule="evenodd"/><path d="{slit_d}" fill="{pupil}" fill-rule="evenodd"/></svg>\n')
print("ink loops", len(ink_loops), "gold loops", len(gold_loops), "viewBox", vb, "size", os.path.getsize(os.path.join(out, "logo-light.svg")))
