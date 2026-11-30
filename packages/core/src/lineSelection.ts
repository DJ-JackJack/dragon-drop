/**
 * A line the DM drew to say "along here" (the Select area tool's Line on a world map, the Line tool on a settlement): what lies along it, for Claude (get_selection) and
 * for the quick buttons that build on it without Claude (on a world map a mountain range, a river, a road; on a settlement a street, a wall, a river, a ridge, a valley).
 * A world map's line is in map px, a settlement's in metres. Pure.
 */
import type { Derived } from "./climate.ts";
import type { MapDoc } from "./doc.ts";
import { BIOMES, GROUNDS, biomeWeights, emptyBiomeWeights } from "./biomeLook.ts";
import { applyPaintedGround } from "./groundPaint.ts";
import { smoothstep } from "./noise.ts";
import { desertWeight, jungleWeight } from "./painted.ts";
import { MI_PER_KM } from "./grid.ts";
import { distToPolyline, pointInPolygon } from "./geom.ts";
import { landAt } from "./cityLand.ts";

type Pt = [number, number];
/** The most points a line selection has. */
export const MAX_LINE_POINTS = 500;

const r1 = (n: number) => Math.round(n * 10) / 10;

/**
 * A freehand line thinned to the points that matter: none closer than `tol` to the line through its neighbours (Douglas and Peucker), and at most `max`
 * (the tolerance grows until it fits). The ends are kept.
 */
export function thinLine(pts: readonly Pt[], tol: number, max = MAX_LINE_POINTS): Pt[] {
  const clean = pts.filter((p, i) => i === 0 || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 1e-9);
  if (clean.length <= 2) return clean.map((p) => [p[0], p[1]]);
  let t = Math.max(1e-6, tol);
  for (;;) {
    const keep = new Uint8Array(clean.length);
    keep[0] = keep[clean.length - 1] = 1;
    const stack: [number, number][] = [[0, clean.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop()!;
      const [ax, ay] = clean[a], [bx, by] = clean[b], vx = bx - ax, vy = by - ay, l = Math.hypot(vx, vy);
      let far = -1, fd = t;
      for (let i = a + 1; i < b; i++) {
        const [px, py] = clean[i];
        const d = l > 1e-9 ? Math.abs(vx * (py - ay) - vy * (px - ax)) / l : Math.hypot(px - ax, py - ay);
        if (d > fd) { fd = d; far = i; }
      }
      if (far >= 0) { keep[far] = 1; stack.push([a, far], [far, b]); }
    }
    const out = clean.filter((_, i) => keep[i]).map((p) => [p[0], p[1]] as Pt);
    if (out.length <= max) return out;
    t *= 1.5;
  }
}

export function lineLength(pts: readonly Pt[]): number {
  let len = 0;
  for (let i = 0; i + 1 < pts.length; i++) len += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
  return len;
}

/** Points along the line about `step` apart (the first and the last included, at most `max`), with how far along each is. */
function walk(pts: readonly Pt[], step: number, max: number): { x: number; y: number; at: number }[] {
  const len = lineLength(pts), s = Math.max(step, len / max), out: { x: number; y: number; at: number }[] = [];
  let along = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1], l = Math.hypot(bx - ax, by - ay);
    const n = Math.max(1, Math.ceil(l / s));
    for (let k = 0; k < n; k++) out.push({ x: ax + ((bx - ax) * k) / n, y: ay + ((by - ay) * k) / n, at: along + (l * k) / n });
    along += l;
  }
  const last = pts[pts.length - 1];
  out.push({ x: last[0], y: last[1], at: along });
  return out;
}

/** Do segments ab and cd cross? */
function cross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const o = (p: Pt, q: Pt, r: Pt) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = o(a, b, c), d2 = o(a, b, d), d3 = o(c, d, a), d4 = o(c, d, b);
  return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
}
const crossesLine = (line: readonly Pt[], other: readonly Pt[], closed = false) => {
  const o = closed && other.length >= 3 ? [...other, other[0]] : other;
  for (let i = 0; i + 1 < line.length; i++) for (let j = 0; j + 1 < o.length; j++) if (cross(line[i], line[i + 1], o[j], o[j + 1])) return true;
  return false;
};

export interface WorldLineFacts {
  points: Pt[];
  lengthKm: number;
  lengthMi: number;
  from: { x: number; y: number; elevationM: number; land: boolean };
  to: { x: number; y: number; elevationM: number; land: boolean };
  /** Heights along it (metres), and the share of it at sea. */
  elevationM: { min: number; mean: number; max: number };
  seaShare: number;
  /** How much of it lies over lakes, and how many rivers it meets. */
  lakeKm: number;
  riversMet: number;
  /** The kinds of ground it passes over (5% of its land or more), most first. */
  ground: { name: string; share: number }[];
  /** Places near it (with how far from it, and how far along it from its first point), roads, trails, borders and reefs it crosses, and the climate regions it passes through. */
  placesNear: { id: string; name: string; km: number; alongKm: number }[];
  linesCrossed: { id: string; kind: string; name?: string }[];
  regions: { id: string; name: string }[];
}

/** What lies along a line on a world map (map px). */
export function worldLineFacts(doc: MapDoc, derived: Derived | null, pts: readonly Pt[]): WorldLineFacts {
  const { width: W, height: H, kmPerPx, seaLevel } = doc.meta, hf = doc.height, f = doc.features;
  const cellOf = (x: number, y: number) => Math.min(H - 1, Math.max(0, Math.floor(y))) * W + Math.min(W - 1, Math.max(0, Math.floor(x)));
  const samples = walk(pts, 1, 3000), len = lineLength(pts), step = samples.length > 1 ? len / (samples.length - 1) : 0;
  let lo = Infinity, hi = -Infinity, sum = 0, sea = 0, lake = 0;
  const mask = new Uint8Array(W * H);
  for (const s of samples) {
    const e = hf.sample(s.x, s.y), c = cellOf(s.x, s.y);
    if (e < lo) lo = e; if (e > hi) hi = e; sum += e;
    if (e <= seaLevel) sea++;
    if (derived?.lakes[c]) lake++;
    mask[c] = 1;
    if (c % W > 0) mask[c - 1] = 1;
    if (c % W < W - 1) mask[c + 1] = 1;
    if (c >= W) mask[c - W] = 1;
    if (c + W < W * H) mask[c + W] = 1;
  }
  let riversMet = 0;
  for (const rv of derived?.rivers ?? []) for (let k = 0; k + 1 < rv.pts.length; k += 2) if (mask[cellOf(rv.pts[k], rv.pts[k + 1])]) { riversMet++; break; }
  // the ground (as get_selection's areas count it), at up to 200 points of its land
  const kinds = [...BIOMES, ...GROUNDS.filter((g) => g !== "stony")], bsum: Record<string, number> = { jungle: 0, desert: 0 }, bw = emptyBiomeWeights();
  for (const b of kinds) bsum[b] = 0;
  let land = 0;
  if (derived) {
    const every = Math.max(1, Math.ceil(samples.length / 200));
    for (let i = 0; i < samples.length; i += every) {
      const s = samples[i], c = cellOf(s.x, s.y), e = hf.data[c];
      if (e <= seaLevel) continue;
      land++;
      const tt = derived.temp[c] / 255, mm = derived.moist[c] / 255, ee = Math.max(0, (e - seaLevel) / 4000);
      let jw = jungleWeight(tt, mm), dw = desertWeight(tt, mm);
      biomeWeights(tt, mm, ee, smoothstep(0.1, 0.4, ee), bw, 0, { ld: derived.landDist[c] || 255, shore: 99 });
      if (derived.ground && derived.groundW && derived.groundW[c]) { const jd = [jw, dw]; applyPaintedGround(derived.ground[c], derived.groundW[c] / 255, bw, jd); jw = jd[0]; dw = jd[1]; }
      const open = (1 - jw) * (1 - dw);
      for (const b of kinds) bsum[b] += bw[b] * open;
      bsum.jungle += jw; bsum.desert += dw * (1 - jw);
    }
  }
  const ground = land ? Object.entries(bsum).map(([name, v]) => ({ name, share: Math.round((v / land) * 100) / 100 })).filter((b) => b.share >= 0.05).sort((a, b) => b.share - a.share) : [];
  const near = Math.max(4 / kmPerPx, W * 0.02);
  const placesNear = (f?.places ?? []).map((p) => ({ p, d: distToPolyline(p.x, p.y, pts as Pt[]) })).filter((x) => x.d <= near).sort((a, b) => a.d - b.d).slice(0, 30).map(({ p, d }) => {
    let best = samples[0];
    for (const s of samples) if (Math.hypot(s.x - p.x, s.y - p.y) < Math.hypot(best.x - p.x, best.y - p.y)) best = s;
    return { id: p.id, name: p.name, km: r1(d * kmPerPx), alongKm: r1(best.at * kmPerPx) };
  });
  const end = (x: number, y: number) => { const e = hf.sample(x, y); return { x: r1(x), y: r1(y), elevationM: Math.round(e), land: e > seaLevel }; };
  return {
    points: pts.map(([x, y]) => [r1(x), r1(y)] as Pt), lengthKm: r1(len * kmPerPx), lengthMi: r1(len * kmPerPx * MI_PER_KM),
    from: end(pts[0][0], pts[0][1]), to: end(pts[pts.length - 1][0], pts[pts.length - 1][1]),
    elevationM: { min: Math.round(lo), mean: Math.round(sum / samples.length), max: Math.round(hi) }, seaShare: Math.round((sea / samples.length) * 100) / 100,
    lakeKm: r1(lake * step * kmPerPx), riversMet, ground, placesNear,
    linesCrossed: (f?.lines ?? []).filter((l) => crossesLine(pts, l.points)).slice(0, 30).map((l) => ({ id: l.id, kind: l.kind, ...(l.name && { name: l.name }) })),
    regions: (f?.regions ?? []).filter((r) => r.polygon.length >= 3 && samples.some((s) => pointInPolygon(s.x, s.y, r.polygon))).slice(0, 20).map((r) => ({ id: r.id, name: r.name })),
  };
}

export interface CityLineFacts {
  points: Pt[];
  lengthM: number;
  from: { x: number; y: number; heightM: number };
  to: { x: number; y: number; heightM: number };
  /** Heights along it (metres above the sea), how much it rises from its first point to its last, and its steepest stretch (percent). */
  heightM: { min: number; max: number };
  risesM: number;
  steepestPercent: number;
  /** Water it crosses (metres of it, and how many times it goes into water), streets, walls and districts it crosses or passes through, and buildings in its way. */
  waterM: number;
  waterCrossings: number;
  streetsCrossed: { id: string; kind?: string; name?: string }[];
  wallsCrossed: { id: string; name?: string }[];
  buildingsInTheWay: number;
  districts: { id: string; name?: string }[];
}

/** What lies along a line on a settlement (metres). */
export function cityLineFacts(doc: MapDoc, pts: readonly Pt[]): CityLineFacts {
  const spec = doc.meta.city!, f = doc.features, hf = doc.height, cell = spec.cellM;
  const samples = walk(pts, cell / 2, 4000), len = lineLength(pts), step = samples.length > 1 ? len / (samples.length - 1) : 0;
  let lo = Infinity, hi = -Infinity, steep = 0, water = 0, crossings = 0, wasWet = false;
  for (const s of samples) {
    const a = landAt(doc, s.x, s.y);
    if (a.height < lo) lo = a.height; if (a.height > hi) hi = a.height; if (a.slope > steep) steep = a.slope;
    const gx = Math.min(hf.w - 1, Math.max(0, Math.floor(s.x / cell))), gy = Math.min(hf.h - 1, Math.max(0, Math.floor(s.y / cell)));
    const m = Math.round(hf.data[gy * hf.w + gx]), wet = m === 7 || m === 8;
    if (wet) water += step;
    if (wet && !wasWet) crossings++;
    wasWet = wet;
  }
  const inTheWay = new Set<string>();
  for (const b of f?.buildings ?? []) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of b.points) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (samples.some((s) => s.x >= x0 && s.x <= x1 && s.y >= y0 && s.y <= y1 && pointInPolygon(s.x, s.y, b.points))) inTheWay.add(b.id);
  }
  const at = (x: number, y: number) => ({ x: r1(x), y: r1(y), heightM: landAt(doc, x, y).height });
  const from = at(pts[0][0], pts[0][1]), to = at(pts[pts.length - 1][0], pts[pts.length - 1][1]);
  return {
    points: pts.map(([x, y]) => [r1(x), r1(y)] as Pt), lengthM: Math.round(len), from, to,
    heightM: { min: r1(lo), max: r1(hi) }, risesM: r1(to.heightM - from.heightM), steepestPercent: Math.round(steep),
    waterM: Math.round(water), waterCrossings: crossings,
    streetsCrossed: (f?.streets ?? []).filter((s) => crossesLine(pts, s.points)).slice(0, 30).map((s) => ({ id: s.id, ...(s.kind && { kind: s.kind }), ...(s.name && { name: s.name }) })),
    wallsCrossed: (f?.cityWalls ?? []).filter((w) => crossesLine(pts, w.points, !!w.closed)).slice(0, 20).map((w) => ({ id: w.id, ...(w.name && { name: w.name }) })),
    buildingsInTheWay: inTheWay.size,
    districts: (f?.districts ?? []).filter((d) => samples.some((s) => pointInPolygon(s.x, s.y, d.points))).slice(0, 20).map((d) => ({ id: d.id, ...(d.name && { name: d.name }) })),
  };
}
