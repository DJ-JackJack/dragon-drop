/**
 * What changed between two sets of derived layers (climate, coasts, lakes, snow, rock). After a small edit the server
 * recomputes everything, but only a small part of the picture actually differs: the editor repaints just that part
 * instead of the whole map (which cost about two seconds of frozen screen on a 2048 map).
 */
import type { Derived } from "./climate.ts";
import type { Rect } from "./geom.ts";
import type { RiverPath } from "./hydrology.ts";
import { RIVER_REACH } from "./riverPaint.ts";

/** "none": nothing a pixel depends on changed; "all": not comparable (a different size); otherwise the box around every changed cell. */
export type DerivedChange = Rect | "none" | "all";

const PLANES = ["temp", "moist", "seaDist", "landDist", "lakes", "snow", "rock", "volcanic", "ground", "groundW"] as const;

export function derivedChange(a: Derived, b: Derived): DerivedChange {
  return derivedChanges(a, b).repaint;
}

/**
 * What changed, twice: `planes`, the box round every changed cell of the layers (what a `derived_patch` carries), and `repaint`, that and the rivers
 * that appeared, went or moved (what the picture needs painted again). A moved river counts from its first changed point to its end, before and after:
 * the stretch above is the same, and below it the water's streaks follow the distance from the head, which a change above moves.
 */
export function derivedChanges(a: Derived, b: Derived): { planes: DerivedChange; repaint: DerivedChange } {
  if (a.W !== b.W || a.H !== b.H) return { planes: "all", repaint: "all" };
  const { W, H } = a;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  let zero: Uint8Array | null = null;
  for (const name of PLANES) {
    // the stone and volcanic layers only exist when a region has them
    const optional = name === "rock" || name === "volcanic" || name === "ground" || name === "groundW";
    const pa = a[name] ?? (optional ? (zero ??= new Uint8Array(W * H)) : undefined);
    const pb = b[name] ?? (optional ? (zero ??= new Uint8Array(W * H)) : undefined);
    if (!pa || !pb) return { planes: "all", repaint: "all" };
    for (let y = 0; y < H; y++) {
      const o = y * W;
      // first and last differing cell of the row, scanning in from both ends: unchanged rows are read once, changed rows stop early
      let l = 0;
      while (l < W && pa[o + l] === pb[o + l]) l++;
      if (l === W) continue;
      let r = W - 1;
      while (r > l && pa[o + r] === pb[o + r]) r--;
      if (l < x0) x0 = l;
      if (r > x1) x1 = r;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  const planes: DerivedChange = x1 < 0 ? "none" : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  // rivers are painted into the map: a river that appeared, went or moved changes the pixels round it
  for (const bb of changedRiverBoxes(a.rivers ?? [], b.rivers ?? [])) {
    if (bb.x1 < bb.x0) continue; // (an empty box)
    if (bb.x0 < x0) x0 = Math.max(0, bb.x0);
    if (bb.y0 < y0) y0 = Math.max(0, bb.y0);
    if (bb.x1 > x1) x1 = Math.min(W - 1, bb.x1);
    if (bb.y1 > y1) y1 = Math.min(H - 1, bb.y1);
  }
  return { planes, repaint: x1 < 0 ? "none" : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 } };
}

function riverSignature(r: RiverPath): string {
  const n = r.pts.length;
  let s = 0, w = 0;
  for (let k = 0; k < n; k += 2) s += r.pts[k] + r.pts[k + 1] * 3.1;
  for (const v of r.widths) w += v;
  return `${n}:${r.pts[0]}:${r.pts[1]}:${r.pts[n - 2]}:${r.pts[n - 1]}:${s.toFixed(2)}:${w.toFixed(2)}`;
}

function riverBounds(r: RiverPath, from = 0) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let k = 2 * from; k < r.pts.length; k += 2) {
    if (r.pts[k] < x0) x0 = r.pts[k];
    if (r.pts[k] > x1) x1 = r.pts[k];
    if (r.pts[k + 1] < y0) y0 = r.pts[k + 1];
    if (r.pts[k + 1] > y1) y1 = r.pts[k + 1];
  }
  const m = RIVER_REACH + 2;
  if (x0 === Infinity) return { x0: 0, y0: 0, x1: -1, y1: -1 }; // (no points: nothing)
  return { x0: Math.floor(x0 - m), y0: Math.floor(y0 - m), x1: Math.ceil(x1 + m), y1: Math.ceil(y1 + m) };
}

/** The rivers of `a` that `b` doesn't have (by shape and size). */
function notIn(a: RiverPath[], b: RiverPath[]): RiverPath[] {
  const have = new Map<string, number>();
  for (const r of b) { const s = riverSignature(r); have.set(s, (have.get(s) ?? 0) + 1); }
  const out: RiverPath[] = [];
  for (const r of a) {
    const s = riverSignature(r), n = have.get(s) ?? 0;
    if (n > 0) have.set(s, n - 1); else out.push(r);
  }
  return out;
}

/**
 * Width changes smaller than this (map px) don't count as a change for repainting. A river's width is scaled by the whole map's runoff, so any edit that
 * changes the rain a little moves every river's width by about 0.01 px: counting that, a small sculpt stroke on a 2048 map marked half the map for
 * repainting (over 2 s) for about 60 edge pixels that moved by up to 17 shades and 4,000 by 1 or 2, left as they are until that part is repainted.
 * (Measured 2026-11-26, docs/BRUSH-SPEED.md stage 3; set it to 0 for exact repaints.)
 */
export const RIVER_WIDTH_UNSEEN = 0.05;

/** How many points two rivers share from their heads (the same place, and a width within RIVER_WIDTH_UNSEEN). */
function sameFromHead(a: RiverPath, b: RiverPath): number {
  const n = Math.min(a.pts.length, b.pts.length) >> 1;
  let k = 0;
  while (k < n && a.pts[2 * k] === b.pts[2 * k] && a.pts[2 * k + 1] === b.pts[2 * k + 1] && Math.abs(a.widths[k] - b.widths[k]) <= RIVER_WIDTH_UNSEEN) k++;
  return k;
}

/**
 * The boxes the rivers that appeared, went or moved need painted again: a river that is in both, from the same head, from its first changed point to
 * its end in both; one that came or went, all of it.
 */
function changedRiverBoxes(a: RiverPath[], b: RiverPath[]): ReturnType<typeof riverBounds>[] {
  const went = notIn(a, b), came = notIn(b, a), boxes: ReturnType<typeof riverBounds>[] = [];
  const byHead = new Map<string, RiverPath[]>();
  for (const r of went) { const k = `${r.pts[0]},${r.pts[1]}`; const l = byHead.get(k); if (l) l.push(r); else byHead.set(k, [r]); }
  for (const r of came) {
    const old = byHead.get(`${r.pts[0]},${r.pts[1]}`)?.shift();
    if (!old) { boxes.push(riverBounds(r)); continue; }
    const same = sameFromHead(old, r);
    if (same === old.pts.length >> 1 && same === r.pts.length >> 1) continue; // (only widths, by less than can be seen)
    const from = Math.max(0, same - 1);
    boxes.push(riverBounds(old, from), riverBounds(r, from));
  }
  for (const l of byHead.values()) for (const r of l) boxes.push(riverBounds(r));
  return boxes;
}
