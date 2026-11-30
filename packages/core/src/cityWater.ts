/**
 * Water that follows a settlement's land (the Water tool, Claude's fill_hollow and add_city_river). A settlement's water is ground cells of shallow and deep water
 * (city.ts); these work out where water lies or runs from the land's heights (cityLand.ts landGrid: the landforms and the brushing) and paint those cells.
 *
 * - A hollow filled (`kind: "lake"`): the water rises from the spot clicked until it reaches the hollow's lowest rim (or meets other water, or the map's edge), and every
 *   cell under that level becomes water, deep where it is deeper than `DEEP_WATER_M`. The water first runs down to the bottom of the dip; a dip too small to be a pond
 *   (rough ground) spills over and the water runs on, so a click on rough ground fills the hollow round it, not one pit.
 * - A spring (`kind: "spring"`): a stream from the spot, always downhill (the steepest way down); where it meets a dip it fills it into a pond and carries on from where the
 *   pond spills, until it reaches other water or the map's edge.
 * - A river along a course (`kind: "river"`): its bed is cut into the land (the brushing), always falling and below the lowest ground beside it, so it holds across a slope;
 *   a course drawn uphill is turned round. Then the water is painted along it.
 *
 * Pure: the server runs it on the compute thread and makes the change one edit (the ground cells and the brushing together).
 */
import type { CitySpec } from "./city.ts";
import { type LandSource, gridHeightAt, landGrid, landHeightAt } from "./cityLand.ts";
import { LandSculptEdit, sculptGeom } from "./cityLandSculpt.ts";
import type { LandSculptPatch } from "./features.ts";

/** Ground materials (battle.ts MATERIALS). */
const SHALLOW = 7, DEEP = 8;
/** Water deeper than this (metres) is painted deep. */
export const DEEP_WATER_M = 1.5;
/** The most ground cells one filling may cover. */
export const MAX_FLOOD_CELLS = 1_500_000;

export type CityWaterRequest =
  | { kind: "lake"; x: number; y: number; /** Fill only up to this height (metres above the sea), below the rim. */ level?: number }
  | { kind: "spring"; x: number; y: number; /** Metres. */ width: number }
  | { kind: "river"; points: [number, number][]; /** Metres. */ width: number; /** Metres the bed is cut below the lowest bank. */ depth: number };

export interface CityWaterInput {
  meta: { city?: CitySpec };
  features?: LandSource["features"];
  /** The ground cells (material ids), as the map holds them. */
  ground: ArrayLike<number>;
}

export interface CityWaterResult {
  /** Ground cells to change (index) and their new material. */
  idx: Int32Array;
  mat: Uint8Array;
  /** The brushing's change (a river's bed), or null. */
  sculpt: LandSculptPatch | null;
  /** What was done, in numbers and words. */
  report: Record<string, unknown>;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

/** A min-heap of cells by height. */
class Heap {
  private h = new Float64Array(1024);
  private i = new Int32Array(1024);
  size = 0;
  push(height: number, idx: number) {
    if (this.size === this.h.length) { const h = new Float64Array(this.size * 2), i = new Int32Array(this.size * 2); h.set(this.h); i.set(this.i); this.h = h; this.i = i; }
    let k = this.size++;
    while (k > 0) { const p = (k - 1) >> 1; if (this.h[p] <= height) break; this.h[k] = this.h[p]; this.i[k] = this.i[p]; k = p; }
    this.h[k] = height; this.i[k] = idx;
  }
  /** The lowest cell (its index; its height is `top` before the pop). */
  pop(): number {
    const out = this.i[0], n = --this.size;
    if (n > 0) {
      const hh = this.h[n], ii = this.i[n];
      let k = 0;
      for (;;) {
        let c = 2 * k + 1;
        if (c >= n) break;
        if (c + 1 < n && this.h[c + 1] < this.h[c]) c++;
        if (this.h[c] >= hh) break;
        this.h[k] = this.h[c]; this.i[k] = this.i[c]; k = c;
      }
      this.h[k] = hh; this.i[k] = ii;
    }
    return out;
  }
  get top(): number { return this.h[0]; }
  clear() { this.size = 0; }
}

interface FloodOut {
  /** The water's level (metres above the ground level, as the land grid counts). */
  level: number;
  /** The cells under the level. */
  lake: number[];
  /** The cell the water leaves by (past the rim, other water, the map's edge), or -1. */
  outlet: number;
  why: "rim" | "water" | "edge" | "level" | "too_big" | "nowhere";
}

class Flooder {
  private visited: Uint8Array;
  readonly parent: Int32Array;
  private heap = new Heap();
  private pushed: number[] = [];
  constructor(private hs: Float32Array, private W: number, private H: number, private isWater: (i: number) => boolean) {
    this.visited = new Uint8Array(W * H);
    this.parent = new Int32Array(W * H);
  }

  /** Fill from a cell (the bottom of a dip) until the water finds a way out: past the lowest rim, into other water, off the map's edge. */
  flood(seed: number, cap: number, levelCap = Infinity): FloodOut {
    const { hs, W, H, visited, parent, heap } = this;
    for (const i of this.pushed) visited[i] = 0;
    this.pushed = [];
    heap.clear();
    const push = (i: number, from: number) => { visited[i] = 1; parent[i] = from; this.pushed.push(i); heap.push(hs[i], i); };
    push(seed, -1);
    let L = -Infinity, low = Infinity, outlet = -1, why: FloodOut["why"] = "nowhere", riseLevel = -Infinity, riseAt = 0;
    const popped: number[] = [];
    while (heap.size) {
      const hi = heap.top, i = heap.pop();
      if (hi < L - 0.01) { outlet = i; why = "rim"; break; }
      if (hi < low) low = hi;
      // other water: reached by rising to it, or by spreading over flat ground at the rim's level (then it is the rim the water spills over)
      if (i !== seed && this.isWater(i)) { outlet = i; why = L > low + 0.1 && popped.length - riseAt > 50 ? "rim" : "water"; if (hi > L) L = hi; break; }
      if (hi > L) {
        if (hi > levelCap) { L = levelCap; why = "level"; break; }
        L = hi;
      }
      if (L > riseLevel + 0.01) { riseLevel = L; riseAt = popped.length; }
      popped.push(i);
      if (popped.length > cap) { why = "too_big"; break; }
      // the water has stopped rising but keeps spreading, once it is a pond: ground level with it all round (a flat rim; on a flat settlement it would flood it all)
      if (L > low + 0.1 && popped.length - riseAt > Math.max(400, riseAt)) { outlet = i; why = "rim"; break; }
      const x = i % W, y = (i / W) | 0;
      if ((x === 0 || y === 0 || x === W - 1 || y === H - 1) && i !== seed) { outlet = i; why = "edge"; break; }
      if (x > 0 && !visited[i - 1]) push(i - 1, i);
      if (x < W - 1 && !visited[i + 1]) push(i + 1, i);
      if (y > 0 && !visited[i - W]) push(i - W, i);
      if (y < H - 1 && !visited[i + W]) push(i + W, i);
    }
    const lake = popped.filter((i) => hs[i] < L - 0.02);
    return { level: L, lake, outlet, why };
  }

  /** From a cell, the steepest way down (never onto `onPath`), until a dip or a flat, the map's edge or other water; the cells passed are added to `path`. */
  descend(from: number, onPath: Uint8Array, path: number[] | null): { cell: number; stop: "dip" | "edge" | "water" } {
    const { hs, W, H } = this;
    let cur = from;
    for (let step = 0; step < 400_000; step++) {
      if (cur !== from && this.isWater(cur)) return { cell: cur, stop: "water" };
      const x = cur % W, y = (cur / W) | 0;
      if ((x === 0 || y === 0 || x === W - 1 || y === H - 1) && cur !== from) return { cell: cur, stop: "edge" };
      let best = -1, drop = 0.0005;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx;
        if (onPath[j]) continue;
        const d = (hs[cur] - hs[j]) / (dx && dy ? Math.SQRT2 : 1);
        if (d > drop) { drop = d; best = j; }
      }
      if (best < 0) return { cell: cur, stop: "dip" };
      cur = best;
      onPath[cur] = 1;
      path?.push(cur);
    }
    return { cell: cur, stop: "dip" };
  }
}

/** A filled dip worth calling a pond: this deep (metres) and this big (square metres), or covering the spot clicked. */
const POND_DEPTH_M = 0.5, POND_AREA_M2 = 200;

/** Two rounds of corner cutting (a stream traced from cell to cell, made to flow). */
function chaikin(pts: [number, number][]): [number, number][] {
  let p = pts;
  for (let k = 0; k < 2 && p.length > 2; k++) {
    const out: [number, number][] = [p[0]];
    for (let i = 0; i + 1 < p.length; i++) {
      const [ax, ay] = p[i], [bx, by] = p[i + 1];
      out.push([ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25], [ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75]);
    }
    out.push(p[p.length - 1]);
    p = out;
  }
  return p;
}

/** A water request as it came from an editor, checked (numbers finite, sizes sensible), or null. */
export function cleanCityWaterRequest(raw: unknown): CityWaterRequest | null {
  const o = raw as Record<string, unknown> | null, num = (v: unknown, lo: number, hi: number) => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;
  if (!o || typeof o !== "object") return null;
  if ((o.kind === "lake" || o.kind === "spring") && num(o.x, -1e6, 1e6) && num(o.y, -1e6, 1e6)) {
    if (o.kind === "lake") return { kind: "lake", x: o.x as number, y: o.y as number, ...(num(o.level, -20000, 20000) && { level: o.level as number }) };
    return { kind: "spring", x: o.x as number, y: o.y as number, width: num(o.width, 0.5, 500) ? (o.width as number) : 4 };
  }
  if (o.kind === "river" && Array.isArray(o.points) && o.points.length >= 2 && o.points.length <= 2000) {
    const points = (o.points as unknown[]).filter((p): p is [number, number] => Array.isArray(p) && num(p[0], -1e6, 1e6) && num(p[1], -1e6, 1e6)).map(([x, y]) => [x, y] as [number, number]);
    if (points.length < 2) return null;
    return { kind: "river", points, width: num(o.width, 0.5, 500) ? (o.width as number) : 6, depth: num(o.depth, 0.3, 50) ? (o.depth as number) : 1.5 };
  }
  return null;
}

/** Work out the water a request makes (nothing is changed), or why it can't be made. */
export function cityWater(input: CityWaterInput, req: CityWaterRequest): CityWaterResult | { error: string } {
  const spec = input.meta.city;
  if (!spec) return { error: "Water that follows the land is for settlement maps." };
  const W = Math.max(1, Math.ceil(spec.widthM / spec.cellM)), H = Math.max(1, Math.ceil(spec.heightM / spec.cellM)), n = W * H, cell = spec.cellM;
  const ground = input.ground;
  if (ground.length !== n) return { error: "The map's ground doesn't match its size." };
  const elevation = spec.elevation ?? 0;
  const grid = landGrid({ meta: input.meta, features: input.features });
  const hs = grid ? grid.data : new Float32Array(n);
  const isWater = (i: number) => { const m = Math.round(ground[i]); return m === SHALLOW || m === DEEP; };
  const out = new Map<number, number>();
  const set = (i: number, m: number) => { const cur = out.get(i) ?? Math.round(ground[i]); if (m === SHALLOW && cur === DEEP) return; if (cur !== m) out.set(i, m); else out.delete(i); };
  const paintLake = (lake: number[], level: number) => { for (const i of lake) set(i, level - hs[i] >= DEEP_WATER_M ? DEEP : SHALLOW); };
  const cellOf = (x: number, y: number) => {
    if (!(x >= 0 && y >= 0 && x < spec.widthM && y < spec.heightM)) return -1;
    return Math.min(H - 1, Math.floor(y / cell)) * W + Math.min(W - 1, Math.floor(x / cell));
  };
  const at = (i: number): [number, number] => [r1(((i % W) + 0.5) * cell), r1((Math.floor(i / W) + 0.5) * cell)];
  /** Paint a stream of this width along a line (metres), narrower where it starts when `rise`. */
  const paintAlong = (pts: [number, number][], width: number, rise: boolean) => {
    let along = 0;
    for (let s = 0; s + 1 < pts.length; s++) {
      const [ax, ay] = pts[s], [bx, by] = pts[s + 1], len = Math.hypot(bx - ax, by - ay);
      const w = width * (rise ? Math.min(1, 0.4 + (0.6 * along) / Math.max(1, width * 6)) : 1), half = Math.max(cell * 0.55, w / 2), deep = w >= 8 ? w / 6 : -1;
      along += len;
      const x0 = Math.max(0, Math.floor((Math.min(ax, bx) - half) / cell)), x1 = Math.min(W - 1, Math.floor((Math.max(ax, bx) + half) / cell));
      const y0 = Math.max(0, Math.floor((Math.min(ay, by) - half) / cell)), y1 = Math.min(H - 1, Math.floor((Math.max(ay, by) + half) / cell));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const px = (x + 0.5) * cell, py = (y + 0.5) * cell, dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
        const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0, d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
        if (d <= half) set(y * W + x, d <= deep ? DEEP : SHALLOW);
      }
    }
  };
  const done = (report: Record<string, unknown>, sculpt: LandSculptPatch | null = null): CityWaterResult => {
    const idx = new Int32Array(out.size), mat = new Uint8Array(out.size);
    let k = 0;
    for (const [i, m] of out) { idx[k] = i; mat[k] = m; k++; }
    return { idx, mat, sculpt, report: { ...report, cells_changed: out.size } };
  };

  if (req.kind === "lake") {
    const seed = cellOf(req.x, req.y);
    if (seed < 0) return { error: "That spot is off the map." };
    if (isWater(seed)) return { error: "That spot is already water." };
    if (!grid) return { error: "The land here is flat, so water has no hollow to fill. Shape a hollow first (the Land tool's Lower brush, or a hollow), then fill it." };
    // the water runs down from the spot to the bottom of its dip and fills it; a dip too small to call a pond (rough ground) spills over and the water runs on to the next,
    // until one is a pond or covers the spot itself
    const fl = new Flooder(hs, W, H, isWater), onPath = new Uint8Array(n), levelCap = req.level !== undefined ? req.level - elevation : Infinity;
    onPath[seed] = 1;
    let cur = seed, flooded = 0;
    for (let k = 0; k < 200; k++) {
      const d = fl.descend(cur, onPath, null);
      if (d.stop !== "dip") return { error: `That spot isn't in a hollow: water would run away downhill from it (${d.stop === "edge" ? "off the map's edge" : "into other water"}). Lower the land round it first (the Land tool's Lower brush), or start a spring there instead.` };
      const f = fl.flood(d.cell, MAX_FLOOD_CELLS - flooded, levelCap);
      if (f.why === "too_big") return { error: `That would flood more than ${MAX_FLOOD_CELLS.toLocaleString("en-US")} ground cells (most of the settlement). Give a lower level, or fill a smaller hollow.` };
      let low = Infinity;
      for (const i of f.lake) if (hs[i] < low) low = hs[i];
      const depth = f.lake.length ? f.level - low : 0, covers = f.lake.includes(seed);
      if (f.lake.length && (covers || f.why === "level" || (depth >= POND_DEPTH_M && f.lake.length * cell * cell >= POND_AREA_M2))) {
        paintLake(f.lake, f.level);
        return done({
          did: "filled a hollow", level_m: r1(elevation + f.level), deepest_m: r1(depth), area_m2: Math.round(f.lake.length * cell * cell),
          spills: f.why === "rim" ? { over_the_rim_at: at(f.outlet) } : f.why === "water" ? { into_water_at: at(f.outlet) } : f.why === "edge" ? { off_the_map_at: at(f.outlet) } : "filled only to the level asked",
        });
      }
      if (f.outlet < 0 || f.why === "water" || f.why === "edge") break;
      for (const i of f.lake) onPath[i] = 1;
      flooded += f.lake.length;
      cur = f.outlet;
      onPath[cur] = 1;
    }
    return { error: "That spot isn't in a hollow: water would run away downhill from it. Lower the land round it first (the Land tool's Lower brush), or start a spring there instead." };
  }

  if (req.kind === "spring") {
    const seed = cellOf(req.x, req.y);
    if (seed < 0) return { error: "That spot is off the map." };
    if (isWater(seed)) return { error: "That spot is already water." };
    const fl = new Flooder(hs, W, H, isWater), onPath = new Uint8Array(n), path: number[] = [seed];
    onPath[seed] = 1;
    let cur = seed, ends = "", flooded = 0;
    const ponds: { level_m: number; area_m2: number }[] = [];
    for (let k = 0; k < 400; k++) {
      const d = fl.descend(cur, onPath, path);
      cur = d.cell;
      if (d.stop === "water") { ends = "meets other water"; break; }
      if (d.stop === "edge") { ends = "runs off the map's edge"; break; }
      // a dip or a flat: fill it, and carry on from where it spills
      const f = fl.flood(cur, MAX_FLOOD_CELLS - flooded);
      if (f.lake.length) {
        paintLake(f.lake, f.level);
        for (const i of f.lake) onPath[i] = 1;
        flooded += f.lake.length;
        if (f.lake.length * cell * cell >= POND_AREA_M2 / 4) ponds.push({ level_m: r1(elevation + f.level), area_m2: Math.round(f.lake.length * cell * cell) });
      }
      if (f.why === "too_big" || f.outlet < 0) { ends = "ends in a pond that has nowhere to spill"; break; }
      const seg: number[] = [];
      for (let j = f.outlet; j !== -1 && j !== cur; j = fl.parent[j]) seg.push(j);
      seg.reverse();
      for (const j of seg) { onPath[j] = 1; path.push(j); }
      cur = f.outlet;
      if (f.why === "water") { ends = "meets other water"; break; }
      if (f.why === "edge") { ends = "runs off the map's edge"; break; }
      if (ponds.length >= 30) { ends = "stops after 30 ponds"; break; }
    }
    if (path.length < 2) return { error: "Water has nowhere to run from that spot." };
    const pts = chaikin(path.map((i) => [((i % W) + 0.5) * cell, (Math.floor(i / W) + 0.5) * cell] as [number, number]));
    paintAlong(pts, Math.max(cell, req.width), true);
    let len = 0;
    for (let i = 0; i + 1 < pts.length; i++) len += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    return done({ did: "a stream from a spring", length_m: Math.round(len), falls_m: r1(hs[path[0]] - hs[path[path.length - 1]]), ends: ends || "stops", ponds, ends_at: at(path[path.length - 1]) });
  }

  // a river along a course: its bed cut into the land, always falling
  const raw = req.points.filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
  if (raw.length < 2) return { error: "A river needs at least two points along its course." };
  const width = Math.max(cell, req.width), depth = Math.max(0.3, req.depth);
  const hAt = (x: number, y: number) => (grid ? gridHeightAt(grid, Math.min(spec.widthM, Math.max(0, x)), Math.min(spec.heightM, Math.max(0, y))) : 0);
  const step = Math.max(0.5, Math.min(cell, width / 3));
  let course: [number, number][] = [];
  for (let i = 0; i + 1 < raw.length; i++) {
    const [ax, ay] = raw[i], [bx, by] = raw[i + 1], len = Math.hypot(bx - ax, by - ay), k = Math.max(1, Math.ceil(len / step));
    for (let j = 0; j < k; j++) course.push([ax + ((bx - ax) * j) / k, ay + ((by - ay) * j) / k]);
  }
  course.push(raw[raw.length - 1]);
  if (course.length > 200_000) return { error: "That course is too long." };
  let turned = false;
  if (hAt(...course[course.length - 1]) > hAt(...course[0]) + 0.05) { course = course.reverse(); turned = true; }
  // the lowest ground across the river at each step, and the bed: below it and never rising
  const bed = new Float64Array(course.length);
  for (let s = 0; s < course.length; s++) {
    const [x, y] = course[s], a = course[Math.max(0, s - 1)], b = course[Math.min(course.length - 1, s + 1)];
    let nx = -(b[1] - a[1]), ny = b[0] - a[0];
    const nl = Math.hypot(nx, ny) || 1;
    nx /= nl; ny /= nl;
    const low = Math.min(hAt(x, y), hAt(x + (nx * width) / 2, y + (ny * width) / 2), hAt(x - (nx * width) / 2, y - (ny * width) / 2)) - depth;
    bed[s] = s ? Math.min(bed[s - 1] - 0.001 * step, low) : low;
  }
  const sg = sculptGeom(spec), land = input.features?.land;
  const edit = new LandSculptEdit(sg, input.features?.landSculpt, (x, y) => landHeightAt(land, x, y));
  const targets = new Float32Array(sg.w * sg.h).fill(Infinity), bank = Math.max(2 * depth, width * 0.75, sg.cell * 1.5), reach = width / 2 + bank, half = width / 2;
  const smooth = (t: number) => t * t * (3 - 2 * t);
  for (let s = 0; s < course.length; s++) {
    const [x, y] = course[s];
    const x0 = Math.max(0, Math.floor((x - reach) / sg.cell)), x1 = Math.min(sg.w - 1, Math.floor((x + reach) / sg.cell));
    const y0 = Math.max(0, Math.floor((y - reach) / sg.cell)), y1 = Math.min(sg.h - 1, Math.floor((y + reach) / sg.cell));
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
      const d = Math.hypot((cx + 0.5) * sg.cell - x, (cy + 0.5) * sg.cell - y);
      if (d >= reach) continue;
      const i = cy * sg.w + cx, cur = edit.heightAt((cx + 0.5) * sg.cell, (cy + 0.5) * sg.cell);
      const want = d <= half ? bed[s] : bed[s] + (cur - bed[s]) * smooth((d - half) / bank);
      if (want < targets[i]) targets[i] = want;
    }
  }
  edit.lowerTo(targets);
  paintAlong(course, width, false);
  let len = 0;
  for (let i = 0; i + 1 < course.length; i++) len += Math.hypot(course[i + 1][0] - course[i][0], course[i + 1][1] - course[i][1]);
  return done({
    did: "a river along the course, its bed cut into the land", length_m: Math.round(len), width_m: r1(width), bed_falls_m: r1(bed[0] - bed[bed.length - 1]),
    ...(turned && { turned_round: "the course was drawn uphill, so the river runs the other way (from its last point to its first)" }),
    from: [r1(course[0][0]), r1(course[0][1])], to: [r1(course[course.length - 1][0]), r1(course[course.length - 1][1])],
  }, edit.changed ? edit.patch() : null);
}
