/**
 * Follow this line: a feature shaped along a line the DM drew on a world map (map px): a mountain range, hills, a ridge, a valley, a gorge, a cliff or a coast,
 * made to look as though it belongs where it is (the person, 2026-11-29: "keeping the feature looking natural and blended into its surroundings"):
 * - heights are measured from the ground that is there. A range, a ridge or hills rise from it, less where the ground already stands above its surroundings, so a
 *   range drawn across old mountains merges with them instead of doubling them. A valley or a gorge cuts below its banks with a floor that always falls, so water
 *   runs along it and never below the sea. A cliff lifts one side above the other, its high ground sloping gently away behind. A coast makes land on one side
 *   and sea on the other, with bays and headlands, a beach rising gently where the ground is low and the seabed falling away;
 * - the feature wanders a little off the drawn line, and its width and height vary along it; raised features taper at their ends;
 * - every change fades into the ground at its edges, and raised features are weathered afterwards (eroded in their own box only).
 * The sizes come from the kind and the map's scale (km), held to the line's length and never steeper than such land is. The Make it buttons and Claude's
 * `shape_along_line` both use it, as one command: one undo step, held to a locked area by the session. Pure.
 */
import type { MapDoc } from "./doc.ts";
import { type Point, type Rect, clipRect } from "./geom.ts";
import { erodeTerrain } from "./hydrology.ts";
import { Simplex2D, clamp, mulberry32, smoothstep, subSeed } from "./noise.ts";
import { addMountainRange, wideBlur } from "./terrain.ts";

export const LINE_SHAPE_KINDS = ["range", "hills", "ridge", "valley", "gorge", "cliff", "coast"] as const;
export type LineShapeKind = (typeof LINE_SHAPE_KINDS)[number];
/** Left and right as you go along the line from its first point; auto: the side that is already higher (a cliff) or has more land (a coast); other: the side auto wouldn't choose. */
export type LineSide = "left" | "right" | "auto" | "other";

export const LINE_SHAPE_NAMES: Record<LineShapeKind, string> = {
  range: "Mountain range", hills: "Hills", ridge: "Ridge", valley: "Valley", gorge: "Gorge", cliff: "Cliff", coast: "Coast",
};

export interface LineShapeParams {
  kind: LineShapeKind;
  /** The line, map px (at least two points). */
  points: Point[];
  /** How wide, map px: a range's or ridge's half-width at its core (foothills reach about three times as far), the spread of hills, a valley's or gorge's half-width,
   * how far a cliff's high ground reaches back, how far a coast reaches inland (and twice that out to sea). Default from the kind and the map's scale. */
  widthPx?: number;
  /** Metres: how high a range, ridge or hills rise above the ground round them, how deep a valley or gorge cuts below its banks, a cliff's height, how high a
   * coast's new land rises inland. Default from the kind and the width. */
  heightM?: number;
  /** A cliff's high side; a coast's land side. Default auto. */
  side?: LineSide;
  /** Times the usual size when the width and height aren't given (0.5 small, 1, 2 large). */
  scale?: number;
  /** 0..1 how far it strays from the drawn line (default 0.4). */
  wander?: number;
  /** 0..1 how rough (default by kind). */
  roughness?: number;
  seed: number;
}

/** What a kind looks like when nothing else is said: its width (km) and height, the narrowest it may be (px), the most of the line's length its width may be,
 * the steepest its height may make it (height over width), and how rough it is. */
interface KindLook { widthKm: number; heightM: number; minPx: number; maxOfLine: number; slope: number; rough: number }
const LOOK: Record<LineShapeKind, KindLook> = {
  range: { widthKm: 10, heightM: 2200, minPx: 3, maxOfLine: 0.08, slope: 0.3, rough: 0.6 },
  hills: { widthKm: 8, heightM: 420, minPx: 3, maxOfLine: 0.12, slope: 0.1, rough: 0.4 },
  ridge: { widthKm: 4, heightM: 800, minPx: 1.5, maxOfLine: 0.05, slope: 0.35, rough: 0.7 },
  valley: { widthKm: 6, heightM: 350, minPx: 2, maxOfLine: 0.08, slope: 0.15, rough: 0.4 },
  gorge: { widthKm: 1.2, heightM: 300, minPx: 1.2, maxOfLine: 0.03, slope: 0.9, rough: 0.5 },
  cliff: { widthKm: 8, heightM: 450, minPx: 3, maxOfLine: 0.15, slope: 0.2, rough: 0.5 },
  coast: { widthKm: 12, heightM: 80, minPx: 4, maxOfLine: 0.2, slope: 0.05, rough: 0.5 },
};

/** The widest a feature may be (map px). */
export const LINE_SHAPE_MAX_PX = 200;

export interface ResolvedLineShape {
  kind: LineShapeKind;
  points: Point[];
  widthPx: number;
  heightM: number;
  /** A cliff's high side or a coast's land side, as chosen. */
  side?: "left" | "right";
  wander: number;
  roughness: number;
  seed: number;
  lengthPx: number;
}

const lineLen = (pts: readonly Point[]) => { let l = 0; for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return l; };

/** The sizes and side a feature will have (what the defaults come to), or why it can't be made. */
export function resolveLineShape(doc: MapDoc, p: LineShapeParams): ResolvedLineShape | { error: string } {
  const look = LOOK[p.kind];
  if (!look) return { error: `There is no "${String(p.kind)}" to make along a line: ${LINE_SHAPE_KINDS.join(", ")}.` };
  let pts = (p.points ?? []).filter((q) => Array.isArray(q) && Number.isFinite(q[0]) && Number.isFinite(q[1])).map((q) => [q[0], q[1]] as Point);
  pts = pts.filter((q, i) => i === 0 || Math.hypot(q[0] - pts[i - 1][0], q[1] - pts[i - 1][1]) > 1e-6);
  if (pts.length < 2) return { error: "Draw a line of at least two points to follow." };
  const W = doc.height.w, H = doc.height.h;
  if (!pts.some(([x, y]) => x >= 0 && y >= 0 && x < W && y < H)) return { error: "The line is outside the map." };
  const L = lineLen(pts);
  if (L < 3) return { error: "That line is too short: draw it at least a few map pixels long." };
  const km = Math.max(1e-6, doc.meta.kmPerPx), sc = clamp(p.scale ?? 1, 0.25, 4);
  const widthPx = clamp(p.widthPx ?? clamp((look.widthKm * sc) / km, look.minPx, Math.max(look.minPx, L * look.maxOfLine)), 0.75, Math.min(LINE_SHAPE_MAX_PX, Math.max(W, H) / 3));
  const heightM = p.heightM !== undefined ? clamp(p.heightM, 1, 9000) : Math.max(15, Math.min(look.heightM * Math.sqrt(sc), widthPx * km * 1000 * look.slope));
  const out: ResolvedLineShape = {
    kind: p.kind, points: pts, widthPx, heightM, wander: clamp(p.wander ?? 0.4, 0, 1), roughness: clamp(p.roughness ?? look.rough, 0, 1), seed: p.seed | 0, lengthPx: L,
  };
  if (p.kind === "cliff" || p.kind === "coast") out.side = chooseSide(doc, pts, widthPx, p.kind, p.side ?? "auto");
  return out;
}

/** The unit normal to the left of each segment (left as you go along the line; the map's y runs down, so going east, left is north). */
function leftNormal(ax: number, ay: number, bx: number, by: number): [number, number] {
  const l = Math.hypot(bx - ax, by - ay) || 1;
  return [(by - ay) / l, -(bx - ax) / l];
}

/** The side a cliff's high ground or a coast's land goes on: the one asked for, or (auto) the side already higher / with more land, or (other) the side auto wouldn't choose. */
function chooseSide(doc: MapDoc, pts: Point[], w: number, kind: "cliff" | "coast", side: LineSide): "left" | "right" {
  if (side === "left" || side === "right") return side;
  const { w: W, h: H, data } = doc.height, sea = doc.meta.seaLevel;
  const at = (x: number, y: number) => (x >= 0 && y >= 0 && x < W && y < H ? data[Math.floor(y) * W + Math.floor(x)] : NaN);
  let land = 0, high = 0;
  const L = lineLen(pts), step = Math.max(L / 200, w / 2);
  let walked = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i], l = Math.hypot(bx - ax, by - ay), [nx, ny] = leftNormal(ax, ay, bx, by);
    for (let t = (step - (walked % step)) % step; t <= l; t += step) {
      const x = ax + ((bx - ax) * t) / l, y = ay + ((by - ay) * t) / l;
      for (const f of [0.3, 0.6, 1]) {
        const a = at(x + nx * w * f, y + ny * w * f), b = at(x - nx * w * f, y - ny * w * f);
        if (Number.isFinite(a) && Number.isFinite(b)) { high += a - b; land += (a > sea ? 1 : 0) - (b > sea ? 1 : 0); }
      }
    }
    walked += l;
  }
  const left = kind === "coast" && land !== 0 ? land > 0 : high >= 0;
  return (side === "other" ? !left : left) ? "left" : "right";
}

const COMPASS = ["east", "south-east", "south", "south-west", "west", "north-west", "north", "north-east"];
/** Which way (a compass point, north up) the given side of the line mostly faces: "land to the north-west". */
export function lineSideDirection(pts: readonly Point[], side: "left" | "right"): string {
  let sx = 0, sy = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i], l = Math.hypot(bx - ax, by - ay), [nx, ny] = leftNormal(ax, ay, bx, by);
    sx += nx * l; sy += ny * l;
  }
  if (side === "right") { sx = -sx; sy = -sy; }
  const a = Math.atan2(sy, sx); // (y runs down: south is +y)
  return COMPASS[((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8];
}

/** Chaikin corner cutting: a line of clicked points becomes a smooth curve (ends kept). */
function chaikin(pts: Point[]): Point[] {
  if (pts.length < 3) return pts;
  const out: Point[] = [pts[0]];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
    out.push([ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25], [ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75]);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** Points along the line `ds` apart (its ends included). */
function densify(pts: Point[], ds: number): Point[] {
  const out: Point[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i], l = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.round(l / ds));
    for (let k = 1; k <= n; k++) out.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
  }
  return out;
}

/** For each pixel of a box within `reach` of a polyline: the distance to it, signed (+ on the left), how far along it the nearest point is, and how far past an end. */
interface Field { d: Float32Array; sd: Float32Array; s: Float32Array; past: Float32Array; len: number }
function lineField(path: Point[], rect: Rect, reach: number): Field {
  const n = rect.w * rect.h;
  const d = new Float32Array(n).fill(Infinity), sd = new Float32Array(n), s = new Float32Array(n), past = new Float32Array(n);
  const cum = [0];
  for (let k = 1; k < path.length; k++) cum.push(cum[k - 1] + Math.hypot(path[k][0] - path[k - 1][0], path[k][1] - path[k - 1][1]));
  const last = path.length - 2;
  // segments sorted into square buckets by their box widened by the reach, so a pixel only looks at those that can be near it
  const G = Math.max(4, Math.ceil(reach)), gw = Math.ceil(rect.w / G), gh = Math.ceil(rect.h / G);
  const buckets: number[][] = Array.from({ length: gw * gh }, () => []);
  for (let k = 0; k <= last; k++) {
    const [ax, ay] = path[k], [bx, by] = path[k + 1];
    const x0 = Math.max(0, Math.floor((Math.min(ax, bx) - reach - rect.x) / G)), x1 = Math.min(gw - 1, Math.floor((Math.max(ax, bx) + reach - rect.x) / G));
    const y0 = Math.max(0, Math.floor((Math.min(ay, by) - reach - rect.y) / G)), y1 = Math.min(gh - 1, Math.floor((Math.max(ay, by) + reach - rect.y) / G));
    for (let gy = y0; gy <= y1; gy++) for (let gx = x0; gx <= x1; gx++) buckets[gy * gw + gx].push(k);
  }
  const r2 = reach * reach;
  for (let y = 0; y < rect.h; y++) {
    const py = rect.y + y + 0.5, by0 = Math.floor(y / G) * gw;
    for (let x = 0; x < rect.w; x++) {
      const px = rect.x + x + 0.5, b = buckets[by0 + Math.floor(x / G)];
      if (!b.length) continue;
      let best = r2, bk = -1, bu = 0;
      for (const k of b) {
        const ax = path[k][0], ay = path[k][1], vx = path[k + 1][0] - ax, vy = path[k + 1][1] - ay, l2 = vx * vx + vy * vy || 1e-9;
        const u = ((px - ax) * vx + (py - ay) * vy) / l2, uc = u < 0 ? 0 : u > 1 ? 1 : u;
        const qx = ax + vx * uc - px, qy = ay + vy * uc - py, dd = qx * qx + qy * qy;
        if (dd < best) { best = dd; bk = k; bu = u; }
      }
      if (bk < 0) continue;
      const i = y * rect.w + x, ax = path[bk][0], ay = path[bk][1], vx = path[bk + 1][0] - ax, vy = path[bk + 1][1] - ay, sl = Math.hypot(vx, vy);
      const dist = Math.sqrt(best), cross = vx * (py - ay) - vy * (px - ax);
      d[i] = dist;
      sd[i] = cross > 0 ? -dist : dist; // (cross > 0 is to the right going along, the map's y running down)
      s[i] = cum[bk] + sl * Math.min(1, Math.max(0, bu));
      past[i] = bk === 0 && bu < 0 ? -bu * sl : bk === last && bu > 1 ? (bu - 1) * sl : 0;
    }
  }
  return { d, sd, s, past, len: cum[cum.length - 1] };
}

/** How far each kind reaches from its line, in widths (foothills, spurs, a coast's sea side). */
/** How far a coast reaches either side of its line (widths): the sea on its land side is made land until it meets the land there, and the land on its sea side
 * sea until it meets the sea, but no further than this. */
const COAST_REACH = 3;
const REACH: Record<LineShapeKind, number> = { range: 6.5, hills: 2.8, ridge: 3.4, valley: 1.4, gorge: 1.3, cliff: 1.2, coast: COAST_REACH + 1.2 };

/** Distances (px) from every cell of a box to the nearest cell where `mask` is set (3-4 chamfer, two passes); far where none is in the box. */
function distanceToMask(mask: Uint8Array, w: number, h: number): Float32Array {
  const INF = 1e9, d = new Float32Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = mask[i] ? 0 : INF;
  const a = 1, b = Math.SQRT2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    let v = d[i];
    if (x > 0) v = Math.min(v, d[i - 1] + a);
    if (y > 0) { v = Math.min(v, d[i - w] + a); if (x > 0) v = Math.min(v, d[i - w - 1] + b); if (x < w - 1) v = Math.min(v, d[i - w + 1] + b); }
    d[i] = v;
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x;
    let v = d[i];
    if (x < w - 1) v = Math.min(v, d[i + 1] + a);
    if (y < h - 1) { v = Math.min(v, d[i + w] + a); if (x < w - 1) v = Math.min(v, d[i + w + 1] + b); if (x > 0) v = Math.min(v, d[i + w - 1] + b); }
    d[i] = v;
  }
  return d;
}

/**
 * A coast along the line: the edge wanders (bays and headlands), the sea on the land side becomes land (a low plain rising gently from both shores) as far as
 * the land already there, the land on the sea side becomes sea (a shelf deepening from both shores) as far as the sea already there, each at most COAST_REACH
 * widths from the line and fading out past its ends. Land and sea that are already on their own side are left as they are.
 */
function shapeCoast(next: Float32Array, ground: Float32Array, rect: Rect, f: Field, o: { w: number; Hm: number; sea: number; sign: number; wander: number; rough: number; deep: number; nX: Simplex2D; nY: Simplex2D }) {
  const { w, Hm, sea, sign, nX, nY } = o, rw = rect.w, rh = rect.h, n = rw * rh, Dmax = w * COAST_REACH;
  const sdw = new Float32Array(n).fill(NaN), isLand = new Uint8Array(n), isSea = new Uint8Array(n);
  for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
    const i = y * rw + x;
    if (ground[i] > sea) isLand[i] = 1; else isSea[i] = 1;
    if (!Number.isFinite(f.d[i]) || f.d[i] > Dmax) continue;
    const gx = rect.x + x, gy = rect.y + y;
    sdw[i] = f.sd[i] * sign + (nX.fbm(gx, gy, Math.max(3, w * 1.6), 5) * (0.3 + 0.55 * o.wander) + nY.fbm(gx, gy, Math.max(1.5, w * 0.4), 4) * 0.22 * (0.5 + o.rough)) * w;
  }
  const toLand = distanceToMask(isLand, rw, rh), toSea = distanceToMask(isSea, rw, rh);
  // which cells change: reached from the line through cells of the wrong kind on their side
  const reach = (wantLand: boolean) => {
    const on = new Uint8Array(n), queue: number[] = [];
    // (only near land or sea of the right kind: a coast drawn out over open sea doesn't build a slab of land there, it joins the land it reaches)
    // (only between the line and the land or sea of the right kind: the way from the line to it no longer than the reach)
    const ok = (i: number) => Number.isFinite(sdw[i]) && (wantLand ? sdw[i] > 0 && isSea[i] && sdw[i] + toLand[i] <= Dmax : sdw[i] < 0 && isLand[i] && toSea[i] - sdw[i] <= Dmax) && f.past[i] < w;
    for (let i = 0; i < n; i++) if (ok(i) && Math.abs(sdw[i]) < 1.5) { on[i] = 1; queue.push(i); }
    for (let q = 0; q < queue.length; q++) {
      const i = queue[q], x = i % rw, y = (i / rw) | 0;
      for (const j of [x > 0 ? i - 1 : -1, x < rw - 1 ? i + 1 : -1, y > 0 ? i - rw : -1, y < rh - 1 ? i + rw : -1]) {
        if (j >= 0 && !on[j] && ok(j)) { on[j] = 1; queue.push(j); }
      }
    }
    return on;
  };
  const fill = reach(true), cut = reach(false);
  // how high the land near by stands and how deep the sea near by is, so new land and new sea look like their neighbours
  const rad = Math.max(2, Math.round(w * 2));
  const landRise = new Float32Array(n), seaDepth = new Float32Array(n);
  for (let i = 0; i < n; i++) { landRise[i] = isLand[i] ? ground[i] - sea : 0; seaDepth[i] = isSea[i] ? sea - ground[i] : 0; }
  const riseSum = wideBlur(landRise, rw, rh, rad), landShare = wideBlur(Float32Array.from(isLand), rw, rh, rad);
  const depthSum = wideBlur(seaDepth, rw, rh, rad), seaShare = wideBlur(Float32Array.from(isSea), rw, rh, rad);
  for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
    const i = y * rw + x;
    if (fill[i]) {
      // a shore wherever the new land ends: the new coast, the reach's edge, past the line's ends (where it meets the land already there, it simply carries on)
      const r = Math.min(sdw[i], Dmax - sdw[i] - toLand[i], w - f.past[i]);
      if (r <= 0) continue;
      const near = landShare[i] > 0.02 ? riseSum[i] / landShare[i] : Hm, rise = Math.max(Hm, near * 0.8);
      const ramp = smoothstep(0, w * 1.2, Math.min(r, toLand[i] + w * 0.25));
      const lump = (0.35 * near + 0.1 * Hm) * (0.5 + o.rough) * nX.fbm(rect.x + x, rect.y + y, Math.max(2, w * 0.6), 4) * smoothstep(0, w, r);
      next[i] = Math.max(sea + 0.6, sea + 0.6 + (rise - 0.6) * ramp + lump);
    } else if (cut[i]) {
      const r = Math.min(-sdw[i], Dmax + sdw[i] - toSea[i], w - f.past[i]);
      if (r <= 0) continue;
      const near = seaShare[i] > 0.02 ? depthSum[i] / seaShare[i] : o.deep, depth = clamp(near * 0.8, o.deep * 0.5, o.deep * 3);
      const ramp = smoothstep(0, w * 1.2, Math.min(r, toSea[i] + w * 0.4));
      next[i] = Math.min(ground[i], sea - 0.6 - (depth - 0.6) * ramp);
    }
  }
}

/** A smooth number in -1..1 that changes along the line (by arc length), for wander and variation. */
const along1 = (n: Simplex2D, s: number, scale: number, salt: number) => n.fbm(s, salt * 7.31, scale, 3);

/**
 * Shape the feature into the map (doc.height, in place): see the top of this file. Returns the box that changed, and what the defaults came to;
 * an `error` (nothing changed) for a line that can't be followed.
 */
export function shapeAlongLine(doc: MapDoc, p: LineShapeParams): { rect: Rect | null; resolved?: ResolvedLineShape; error?: string } {
  const res = resolveLineShape(doc, p);
  if ("error" in res) return { rect: null, error: res.error };
  const { kind, widthPx: w, heightM: Hm, wander, roughness: rough, seed } = res;
  const { w: W, h: H, data } = doc.height, sea = doc.meta.seaLevel;
  const nW = new Simplex2D(subSeed(seed, 41)), nV = new Simplex2D(subSeed(seed, 42)), nX = new Simplex2D(subSeed(seed, 43)), nY = new Simplex2D(subSeed(seed, 44));

  // the course: smoothed, then wandering a little off the drawn line (less for a coast and a cliff, whose own edges wander)
  let pts = res.points;
  if (pts.length < 400) pts = chaikin(pts);
  if (pts.length < 100) pts = chaikin(pts);
  const ds = clamp(w * 0.5, 0.75, 8);
  const dense = densify(pts, ds), cumD = [0];
  for (let k = 1; k < dense.length; k++) cumD.push(cumD[k - 1] + Math.hypot(dense[k][0] - dense[k - 1][0], dense[k][1] - dense[k - 1][1]));
  const wanderAmp = wander * w * (kind === "coast" || kind === "cliff" ? 0.4 : 0.9);
  const path: Point[] = dense.map(([x, y], k) => {
    const a = dense[Math.max(0, k - 1)], b = dense[Math.min(dense.length - 1, k + 1)], [nx, ny] = leftNormal(a[0], a[1], b[0], b[1]);
    const off = along1(nW, cumD[k], w * 6, 1) * wanderAmp;
    return [x + nx * off, y + ny * off];
  });
  const L = cumD[cumD.length - 1] || 1;

  // the box: the course and as far as the kind reaches
  const reach = w * REACH[kind] + 2;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of path) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const rect = clipRect({ x: Math.floor(x0 - reach), y: Math.floor(y0 - reach), w: Math.ceil(x1 - x0 + 2 * reach) + 2, h: Math.ceil(y1 - y0 + 2 * reach) + 2 }, W, H);
  if (!rect) return { rect: null, resolved: res };
  const rw = rect.w, rh = rect.h, n = rw * rh;
  const ground = new Float32Array(n);
  for (let y = 0; y < rh; y++) ground.set(data.subarray((rect.y + y) * W + rect.x, (rect.y + y) * W + rect.x + rw), y * rw);
  const next = Float32Array.from(ground);
  const taper = (t: number, e: number) => smoothstep(0, e, t) * smoothstep(1, 1 - e, t);

  if (kind === "range" || kind === "ridge" || kind === "hills") {
    const rise = new Float32Array(n);
    if (kind === "hills") {
      // hills: rounded bumps strewn along the course and either side of it, lumpy, lower toward the ends
      const max = new Float32Array(n), sum = new Float32Array(n), rnd = mulberry32(subSeed(seed, 45));
      const step = Math.max(1, w * 0.6);
      for (let at = 0; at <= L; at += step) {
        let k = 0;
        while (k < cumD.length - 2 && cumD[k + 1] < at) k++;
        const u = cumD[k + 1] > cumD[k] ? (at - cumD[k]) / (cumD[k + 1] - cumD[k]) : 0;
        const cx = path[k][0] + (path[k + 1][0] - path[k][0]) * u, cy = path[k][1] + (path[k + 1][1] - path[k][1]) * u;
        const [nx, ny] = leftNormal(path[k][0], path[k][1], path[k + 1][0], path[k + 1][1]), tp = 0.3 + 0.7 * taper(at / L, 0.15);
        for (let b = rnd() < 0.5 ? 1 : 2; b > 0; b--) {
          const off = (rnd() * 2 - 1) * w * 0.8, slide = (rnd() - 0.5) * w * 0.5;
          const bx = cx + nx * off - ny * slide, by = cy + ny * off + nx * slide, r = w * (0.35 + 0.45 * rnd()), hh = Hm * (0.45 + 0.55 * rnd()) * tp;
          const ex = Math.ceil(r * 2.6);
          for (let y = Math.max(0, Math.floor(by - ex - rect.y)); y < Math.min(rh, Math.ceil(by + ex - rect.y)); y++) {
            for (let x = Math.max(0, Math.floor(bx - ex - rect.x)); x < Math.min(rw, Math.ceil(bx + ex - rect.x)); x++) {
              const dd = Math.hypot(rect.x + x + 0.5 - bx, rect.y + y + 0.5 - by) / r;
              if (dd > 2.6) continue;
              const v = hh * Math.exp(-dd * dd), i = y * rw + x;
              sum[i] += v;
              if (v > max[i]) max[i] = v;
            }
          }
        }
      }
      for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
        const i = y * rw + x;
        if (!sum[i]) continue;
        const lump = (0.75 + 0.5 * (0.5 + 0.5 * nX.fbm(rect.x + x, rect.y + y, Math.max(2, w * 0.5), 3))) * (0.85 + 0.3 * rough * nY.ridged(rect.x + x, rect.y + y, Math.max(2, w * 0.3), 4));
        rise[i] = Math.max(0, (max[i] + 0.3 * (sum[i] - max[i])) * lump);
      }
    } else {
      // a range or a ridge: the range builder's crest and foothills (and a range's spurs), along the course, rising to its middle and tapering at its ends
      const every = Math.max(1, Math.round(w / ds)), course: Point[] = [], heights: number[] = [], widths: number[] = [];
      for (let k = 0; k < path.length; k += every) {
        const t = cumD[k] / L, tp = taper(t, kind === "range" ? 0.22 : 0.15);
        course.push([path[k][0] - rect.x, path[k][1] - rect.y]);
        heights.push(Hm * (kind === "range" ? 0.18 + 0.82 * tp : 0.1 + 0.9 * tp) * (0.88 + 0.24 * (0.5 + 0.5 * along1(nV, cumD[k], w * 4, 2))));
        widths.push(w * (kind === "range" ? 0.55 + 0.45 * tp : 0.6 + 0.4 * tp) * (0.88 + 0.24 * (0.5 + 0.5 * along1(nV, cumD[k], w * 5, 3))));
      }
      const lastK = path.length - 1;
      if ((lastK % every) !== 0) {
        course.push([path[lastK][0] - rect.x, path[lastK][1] - rect.y]);
        heights.push(Hm * (kind === "range" ? 0.18 : 0.1));
        widths.push(w * (kind === "range" ? 0.55 : 0.6));
      }
      const scratch = { height: { w: rw, h: rh, data: rise } } as unknown as MapDoc;
      addMountainRange(scratch, {
        path: course, widthPx: w, heightsM: heights, widthsPx: widths, roughness: kind === "ridge" ? Math.max(rough, 0.7) : rough,
        spurs: kind === "range" ? 0.35 : 0, seed: subSeed(seed, 46),
      });
    }
    // rising from the ground: less where the ground already stands above its surroundings, so old mountains are joined, not doubled
    const avg = wideBlur(ground, rw, rh, Math.max(2, Math.round(w)));
    for (let i = 0; i < n; i++) {
      if (rise[i] <= 0) continue;
      const above = clamp((ground[i] - avg[i]) / Hm, 0, 1);
      next[i] = ground[i] + rise[i] * (1 - 0.6 * above);
    }
  } else {
    const f = lineField(path, rect, reach);
    if (kind === "valley" || kind === "gorge") {
      // the floor: below the ground round each point of the course by the depth (less at its head), always falling from the higher end, never below the sea
      const m = path.length, ref = new Float32Array(m), wet = new Uint8Array(m);
      const at = (x: number, y: number) => data[Math.min(H - 1, Math.max(0, Math.floor(y))) * W + Math.min(W - 1, Math.max(0, Math.floor(x)))];
      for (let k = 0; k < m; k++) {
        const [cx, cy] = path[k];
        let sumG = 0, cnt = 0;
        for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) {
          if (a * a + b * b > 9) continue;
          sumG += Math.max(sea, at(cx + (a / 3) * w, cy + (b / 3) * w)); cnt++;
        }
        ref[k] = sumG / cnt;
        wet[k] = at(cx, cy) <= sea ? 1 : 0;
      }
      const win = Math.max(1, Math.round((w * 1.5) / ds)), sm = new Float32Array(m);
      for (let k = 0; k < m; k++) {
        let s0 = 0, c0 = 0;
        for (let j = Math.max(0, k - win); j <= Math.min(m - 1, k + win); j++) { s0 += ref[j]; c0++; }
        sm[k] = s0 / c0;
      }
      // which end is the head: the end that isn't in the sea, else the higher
      const fromEnd = wet[0] && !wet[m - 1] ? true : wet[m - 1] && !wet[0] ? false : sm[m - 1] > sm[0];
      const floor = new Float32Array(m);
      let prev = Infinity;
      for (let j = 0; j < m; j++) {
        const k = fromEnd ? m - 1 - j : j, tHead = (fromEnd ? L - cumD[k] : cumD[k]) / L;
        const depth = Hm * smoothstep(0, 0.12, tHead) * (0.85 + 0.3 * (0.5 + 0.5 * along1(nV, cumD[k], w * 5, 4)));
        const v = Math.max(sea + 0.5, Math.min(sm[k] - depth, prev - 0.004 * ds));
        floor[k] = v;
        prev = v;
      }
      // across it: a gorge has near-upright walls, a valley a narrow floor and walls that keep some of the ground's own relief; both widen and narrow along the way
      const inner = kind === "gorge" ? 0.55 : 0.06, outer = kind === "gorge" ? 0.95 : 1;
      for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
        const i = y * rw + x;
        if (!Number.isFinite(f.d[i])) continue;
        const g = ground[i];
        if (g <= sea) continue;
        const wl = w * (kind === "gorge" ? 0.85 + 0.3 * (0.5 + 0.5 * along1(nV, f.s[i], w * 6, 6)) : 0.7 + 0.6 * (0.5 + 0.5 * along1(nV, f.s[i], w * 4, 6)));
        // (the walls are roughened, never the floor in the middle: that stays the falling profile, so the water always has its way down)
        const flat = Math.max(wl * inner, 1); // (at least a pixel either side of the course, so it is one unbroken falling channel)
        const dw = f.d[i] + nX.fbm(rect.x + x, rect.y + y, Math.max(2, wl * 0.8), 4) * wl * (kind === "gorge" ? 0.25 : 0.3) * (0.5 + rough) * smoothstep(flat, flat + wl * 0.35, f.d[i]);
        let v = 1 - smoothstep(flat, Math.max(flat + 0.5, wl * outer), dw);
        if (v <= 0) continue;
        v *= 1 - smoothstep(0, w * 0.8, f.past[i]);
        const kf = Math.min(m - 1, Math.max(0, f.s[i] / ds)), k0 = Math.floor(kf), k1 = Math.min(m - 1, k0 + 1);
        const fl = floor[k0] + (floor[k1] - floor[k0]) * (kf - k0);
        if (g > fl) next[i] = g - (g - fl) * v;
      }
    } else if (kind === "cliff") {
      // a cliff: one side lifted, its edge wandering (spurs and bays in the face), the high ground sloping gently away behind
      const sign = res.side === "right" ? -1 : 1, face = Math.max(0.7, w * 0.05);
      for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
        const i = y * rw + x;
        if (!Number.isFinite(f.d[i])) continue;
        const gx = rect.x + x, gy = rect.y + y, endFade = 1 - smoothstep(0, w * 0.6, f.past[i]);
        if (endFade <= 0) continue;
        const sdw = f.sd[i] * sign + (nX.fbm(gx, gy, Math.max(2, w * 0.7), 4) * 0.22 + nY.fbm(gx, gy, Math.max(1.5, w * 0.15), 3) * 0.06) * w * (0.4 + rough);
        const lift = smoothstep(-face, face, sdw) * (1 - smoothstep(w * 0.25, w, sdw));
        const vary = (0.25 + 0.75 * taper(f.s[i] / (f.len || 1), 0.12)) * (0.85 + 0.3 * (0.5 + 0.5 * along1(nV, f.s[i], w * 3, 5)));
        next[i] = ground[i] + Hm * lift * vary * endFade;
      }
    } else {
      shapeCoast(next, ground, rect, f, { w, Hm, sea, sign: res.side === "right" ? -1 : 1, wander, rough, deep: clamp(w * doc.meta.kmPerPx * 6, 15, 160), nX, nY });
    }
  }

  // weathered: raised land eroded in its own box, faded in where the feature changed the ground (a coast and a cut are left as made)
  // (a cliff's face is left fresh; hills are only lightly worn, so the ground keeps its own grain)
  if (kind === "range" || kind === "ridge" || kind === "hills") {
    const worn = Float32Array.from(next);
    erodeTerrain(worn, rw, rh, sea, { strength: kind === "hills" ? 0.12 : 0.35, passes: kind === "hills" ? 2 : 3 });
    const full = Math.max(5, Hm * 0.08);
    for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
      const i = y * rw + x, change = Math.abs(next[i] - ground[i]);
      if (change < 0.01) continue;
      const edge = Math.min(1, Math.min(x, y, rw - 1 - x, rh - 1 - y) / 6);
      next[i] += (worn[i] - next[i]) * Math.min(1, change / full) * edge;
    }
  }
  for (let y = 0; y < rh; y++) data.set(next.subarray(y * rw, (y + 1) * rw), (rect.y + y) * W + rect.x);
  return { rect, resolved: res };
}
