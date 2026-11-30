/**
 * Fill like these: an area of a settlement filled with buildings like a few examples (market stalls, a shanty town, a block of houses the picture reader didn't
 * find), at their sizes, turns, spacing and roofs. The edge first when asked (houses along the area's outline, facing it, as a block between streets fills), then
 * the inside, every spot tested against water, streets, walls, other buildings and steep ground (CitySpace). Seeded, so the same call gives the same buildings.
 */
import type { MapDoc } from "./doc.ts";
import { type CitySpec, citySpec, rectPolygon } from "./city.ts";
import { CitySpace } from "./cityPlan.ts";
import { STEEP_PERCENT } from "./cityLand.ts";
import type { MapBuilding } from "./features.ts";
import { pointInPolygon } from "./geom.ts";

type Pt = [number, number];

export interface FillOptions {
  /** The examples' ids are kept off the new buildings' ids: each new one gets `newId()`. */
  newId: () => string;
  /** 0.5 (sparse) to 1.5 (crowded): how close together, against the examples' own spacing (default 1). */
  density?: number;
  /** Houses along the area's outline first, facing it (a block between streets), then the inside. */
  edgeFirst?: boolean;
  seed?: number;
  /** At most this many (default 600). */
  max?: number;
}

/** An example's shape: its long and short sides (metres) and its turn (radians, its long side's direction). */
function shapeOf(b: MapBuilding): { long: number; short: number; turn: number; c: Pt } {
  const p = b.points as Pt[];
  let best = 0, turn = 0;
  for (let i = 0; i < p.length; i++) { const [x0, y0] = p[i], [x1, y1] = p[(i + 1) % p.length], l = Math.hypot(x1 - x0, y1 - y0); if (l > best) { best = l; turn = Math.atan2(y1 - y0, x1 - x0); } }
  const ux = Math.cos(turn), uy = Math.sin(turn);
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const [x, y] of p) { const u = x * ux + y * uy, v = -x * uy + y * ux; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
  const cx = p.reduce((s, q) => s + q[0], 0) / p.length, cy = p.reduce((s, q) => s + q[1], 0) / p.length;
  return { long: Math.max(u1 - u0, v1 - v0), short: Math.min(u1 - u0, v1 - v0), turn, c: [cx, cy] };
}

function seeded(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** New buildings filling `area` (metres) like `examples` (at least one); nothing is changed. */
export function fillLike(doc: MapDoc, area: readonly Pt[], examples: readonly MapBuilding[], o: FillOptions): MapBuilding[] {
  if (area.length < 3 || !examples.length) return [];
  const spec: CitySpec = citySpec(doc), space = new CitySpace(doc), rnd = seeded(o.seed ?? 1), density = Math.min(1.5, Math.max(0.5, o.density ?? 1));
  const shapes = examples.map(shapeOf);
  // the examples' own spacing: the mean distance to the nearest other example, less their size; one example: a gap of a third of its width
  const sizeMean = shapes.reduce((s, x) => s + (x.long + x.short) / 2, 0) / shapes.length;
  let gap = sizeMean / 3;
  if (shapes.length >= 2) {
    const nn = shapes.map((a, i) => Math.min(...shapes.filter((_, j) => j !== i).map((b) => Math.hypot(a.c[0] - b.c[0], a.c[1] - b.c[1]))));
    gap = Math.max(0.5, nn.reduce((s, d) => s + d, 0) / nn.length - sizeMean);
  }
  gap /= density;
  const out: MapBuilding[] = [], max = o.max ?? 600;
  const tryPlace = (cx: number, cy: number, turn: number, k: number): boolean => {
    const ex = examples[k], sh = shapes[k], j = 0.9 + 0.2 * rnd();
    const pts = rectPolygon(cx, cy, sh.long * j, sh.short * j, (turn * 180) / Math.PI) as Pt[];
    if (!space.inside(pts) || !pts.every(([x, y]) => pointInPolygon(x, y, area as Pt[]))) return false;
    if (space.onWater(pts) || space.onStreet(pts) || space.onWall(pts) || space.onBuilding(pts, 0) || space.slope(cx, cy) > STEEP_PERCENT) return false;
    // (keep the examples' gap from the others placed: a slightly bigger outline must not overlap)
    const grown = rectPolygon(cx, cy, sh.long * j + gap, sh.short * j + gap, (turn * 180) / Math.PI) as Pt[];
    if (space.onBuilding(grown, 0)) return false;
    const b: MapBuilding = {
      id: o.newId(), points: pts, ...(ex.roof && { roof: ex.roof }), ...(ex.colour && { colour: ex.colour }), ...(ex.flat && { flat: true }), ...(ex.kind && { kind: ex.kind }),
      ...(ex.asset && { asset: ex.asset, ...(ex.tile && { tile: ex.tile }) }),
    };
    out.push(b);
    space.addBuilding(pts);
    return true;
  };
  // the edge first: along each side of the outline, set in by half a house, turned to face it
  if (o.edgeFirst) {
    for (let i = 0; i < area.length && out.length < max; i++) {
      const [ax, ay] = area[i], [bx, by] = area[(i + 1) % area.length], len = Math.hypot(bx - ax, by - ay);
      if (len < sizeMean) continue;
      const ux = (bx - ax) / len, uy = (by - ay) / len;
      // inward: the side of the edge the area's middle is on
      const mx = area.reduce((s, p) => s + p[0], 0) / area.length, my = area.reduce((s, p) => s + p[1], 0) / area.length;
      let nx = -uy, ny = ux;
      if ((mx - ax) * nx + (my - ay) * ny < 0) { nx = -nx; ny = -ny; }
      for (let t = 0; t < len && out.length < max;) {
        const k = Math.floor(rnd() * examples.length), sh = shapes[k], depth = sh.short / 2 + 0.6;
        const along = t + sh.long / 2;
        if (along + sh.long / 2 > len) break;
        tryPlace(ax + ux * along + nx * depth, ay + uy * along + ny * depth, Math.atan2(uy, ux), k);
        t += sh.long + gap;
      }
    }
  }
  // then the inside: spots at random, each tried once, as many as fit
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of area) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); }
  const areaM2 = Math.abs(area.reduce((s, p, i) => { const q = area[(i + 1) % area.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
  const tries = Math.min(20000, Math.ceil((areaM2 / Math.max(1, (sizeMean + gap) ** 2)) * 12));
  for (let n = 0; n < tries && out.length < max; n++) {
    const x = minX + rnd() * (maxX - minX), y = minY + rnd() * (maxY - minY);
    if (!pointInPolygon(x, y, area as Pt[])) continue;
    const k = Math.floor(rnd() * examples.length);
    tryPlace(x, y, shapes[k].turn + (rnd() - 0.5) * 0.3, k);
  }
  void spec;
  return out;
}
