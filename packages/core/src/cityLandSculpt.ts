/**
 * A settlement's land as brushed by hand: the Land tool's brushes (raise, lower, smooth, flatten, roughen, restore) and Claude's sculpt_land, over the landforms (cityLand.ts).
 *
 * The brushing is a coarse grid of its own (`features.landSculpt`): how much higher or lower each cell is than the landforms make it. A cell is a whole number of ground
 * cells (one on most settlements, more on the biggest, so the grid stays at most `SCULPT_MAX_SIDE` cells a side), and only the tiles of 32 x 32 cells that were brushed
 * are kept, in centimetres. Being features, undo, saving, checkpoints and the editor's sync work for it as for everything else, and a change sends only the tiles it
 * touched (`LandSculptPatch`). The heights of the ground cells (`landGrid`) are the landforms plus the brushing, read smoothly between the brushing's cells.
 *
 * Pure and the same in the editor and on the server: the editor brushes into a `LandSculptEdit` as the mouse moves and sends its tiles once, on letting go.
 */
import { type CitySpec, cityCells } from "./city.ts";
import { type LandSculpt, type LandSculptPatch, mergeLandSculpt } from "./features.ts";

export type { LandSculpt, LandSculptPatch };

/** Cells a side of one stored tile. */
export const SCULPT_TILE = 32;
/** The most cells a side the brushing's grid has. */
export const SCULPT_MAX_SIDE = 512;
/** How far (metres) brushing can raise or lower the land from what its landforms make it. */
export const SCULPT_LIMIT_M = 300;

/** The brushing's grid on a settlement: metres a cell, cells across and down, ground cells a cell (`k`), and tiles across and down. */
export interface SculptGeom {
  cell: number;
  w: number;
  h: number;
  k: number;
  tw: number;
  th: number;
}

export function sculptGeom(spec: CitySpec): SculptGeom {
  const { w: gw, h: gh } = cityCells(spec), k = Math.max(1, Math.ceil(Math.max(gw, gh) / SCULPT_MAX_SIDE));
  const w = Math.ceil(gw / k), h = Math.ceil(gh / k);
  return { cell: spec.cellM * k, w, h, k, tw: Math.ceil(w / SCULPT_TILE), th: Math.ceil(h / SCULPT_TILE) };
}

const fits = (s: { cell: number; w: number; h: number }, g: SculptGeom) => s.cell === g.cell && s.w === g.w && s.h === g.h;

function decodeTile(text: string): Int16Array {
  const bin = atob(text), out = new Int16Array(SCULPT_TILE * SCULPT_TILE);
  for (let i = 0; i < out.length; i++) out[i] = ((bin.charCodeAt(2 * i + 1) << 8) | bin.charCodeAt(2 * i)) << 16 >> 16;
  return out;
}

function encodeTile(v: Int16Array): string {
  const parts: string[] = [];
  for (let i = 0; i < v.length; i += 256) {
    let s = "";
    for (let j = i; j < Math.min(v.length, i + 256); j++) { const x = v[j] & 0xffff; s += String.fromCharCode(x & 255, x >> 8); }
    parts.push(s);
  }
  return btoa(parts.join(""));
}

const heightsCache = new WeakMap<LandSculpt, Float32Array>();

/** The brushing's heights (metres, w x h, row by row), or null when there is none or it was made for another size. Shared: don't change it (`slice()` it first). */
export function sculptHeights(s: LandSculpt | undefined, g: SculptGeom): Float32Array | null {
  if (!s || !fits(s, g)) return null;
  const hit = heightsCache.get(s);
  if (hit) return hit;
  const out = new Float32Array(g.w * g.h);
  for (const [key, text] of Object.entries(s.tiles)) {
    const [tx, ty] = key.split(",").map(Number);
    if (!(tx < g.tw && ty < g.th)) continue;
    const t = decodeTile(text);
    for (let y = 0; y < SCULPT_TILE; y++) {
      const cy = ty * SCULPT_TILE + y;
      if (cy >= g.h) break;
      for (let x = 0; x < SCULPT_TILE; x++) {
        const cx = tx * SCULPT_TILE + x;
        if (cx >= g.w) break;
        out[cy * g.w + cx] = t[y * SCULPT_TILE + x] / 100;
      }
    }
  }
  heightsCache.set(s, out);
  return out;
}

const keyCache = new WeakMap<LandSculpt, string>();

/** A short fingerprint of the brushing (the same for the same brushing, whatever object holds it): what the land's caches are keyed by. */
export function sculptKey(s: LandSculpt | undefined): string {
  if (!s) return "";
  const hit = keyCache.get(s);
  if (hit) return hit;
  let a = 2166136261, b = 5381;
  const eat = (str: string) => { for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = (Math.imul(b, 33) + c) | 0; } };
  for (const key of Object.keys(s.tiles).sort()) { eat(key); eat(s.tiles[key]); }
  const out = `${s.cell}/${s.w}/${s.h}/${Object.keys(s.tiles).length}/${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
  keyCache.set(s, out);
  return out;
}

/** Which tiles have brushing near them (each brushed tile and its neighbours: reading between cells reaches two cells over). */
function activeTiles(s: LandSculpt, g: SculptGeom): Uint8Array {
  const out = new Uint8Array(g.tw * g.th);
  for (const key of Object.keys(s.tiles)) {
    const [tx, ty] = key.split(",").map(Number);
    for (let y = Math.max(0, ty - 1); y <= Math.min(g.th - 1, ty + 1); y++) for (let x = Math.max(0, tx - 1); x <= Math.min(g.tw - 1, tx + 1); x++) out[y * g.tw + x] = 1;
  }
  return out;
}

const cr = (p0: number, p1: number, p2: number, p3: number, t: number) => p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));

/** The brushing at a ground cell (the middle of ground cell gx, gy): exact when a brushing cell is a ground cell, else read smoothly between cells (Catmull-Rom). */
export function sculptOnGround(sd: Float32Array, g: SculptGeom, gx: number, gy: number): number {
  if (g.k === 1) return sd[gy * g.w + gx];
  const u = (gx + 0.5) / g.k - 0.5, v = (gy + 0.5) / g.k - 0.5, x1 = Math.floor(u), y1 = Math.floor(v), fx = u - x1, fy = v - y1;
  const W = g.w, H = g.h, cx = (x: number) => (x < 0 ? 0 : x >= W ? W - 1 : x), cy = (y: number) => (y < 0 ? 0 : y >= H ? H - 1 : y);
  const xa = cx(x1 - 1), xb = cx(x1), xc = cx(x1 + 1), xd = cx(x1 + 2);
  const row = (y: number) => { const o = cy(y) * W; return cr(sd[o + xa], sd[o + xb], sd[o + xc], sd[o + xd], fx); };
  return cr(row(y1 - 1), row(y1), row(y1 + 1), row(y1 + 2), fy);
}

/** Add the brushing to a grid of ground cells (gw x gh): the whole of it, or a box of ground cells (x1, y1 not included). */
export function addSculptToGround(out: Float32Array, gw: number, gh: number, s: LandSculpt, g: SculptGeom, box?: { x0: number; y0: number; x1: number; y1: number }) {
  const sd = sculptHeights(s, g);
  if (!sd) return;
  const act = box ? null : activeTiles(s, g), span = SCULPT_TILE * g.k;
  const x0 = box ? Math.max(0, box.x0) : 0, y0 = box ? Math.max(0, box.y0) : 0, x1 = box ? Math.min(gw, box.x1) : gw, y1 = box ? Math.min(gh, box.y1) : gh;
  for (let y = y0; y < y1; y++) {
    const ty = Math.floor(y / span);
    for (let x = x0; x < x1; x++) {
      if (act && !act[ty * g.tw + Math.floor(x / span)]) continue;
      out[y * gw + x] += sculptOnGround(sd, g, x, y);
    }
  }
}

// ---------------------------------------------------------------- brushing

export type LandBrushMode = "raise" | "lower" | "smooth" | "flatten" | "roughen" | "restore";

/** The brushes, in the order the Land tool shows them. `metres`: the strength is metres (one pass of a stroke raises the land that much under its middle); else a share, 0 to 1. */
export const LAND_BRUSHES: readonly { id: LandBrushMode; name: string; metres: boolean; hint: string }[] = [
  { id: "raise", name: "Raise", metres: true, hint: "Drag to raise the land under the brush (each pass raises it by the strength; a click by the strength). [ and ] change the size" },
  { id: "lower", name: "Lower", metres: true, hint: "Drag to lower the land under the brush: a hollow for a pond, a cutting, a sunken lane. [ and ] change the size" },
  { id: "smooth", name: "Smooth", metres: false, hint: "Drag to smooth the land: soften steps, round off ridges, even out a rough patch" },
  { id: "flatten", name: "Flatten", metres: false, hint: "Drag to level the land at the height where the stroke starts: a terrace for a square, a building platform, a yard" },
  { id: "roughen", name: "Roughen", metres: true, hint: "Drag to make the land uneven by up to the strength: broken ground, a rocky slope, dunes" },
  { id: "restore", name: "Restore", metres: false, hint: "Drag to take the brushing away: the land goes back to what its hills, ridges and slopes make it" },
];

export interface LandBrush {
  mode: LandBrushMode;
  /** Metres. */
  radius: number;
  /** Metres for raise, lower and roughen; a share (0 to 1) for the others. */
  strength: number;
  /** Flatten: the height to level at (metres above the settlement's own ground level, as the landforms count). Missing: where the stroke starts. */
  target?: number;
}

/** 1 in the middle of the brush, falling smoothly to 0 at its edge. */
const bump = (t: number) => (t >= 1 ? 0 : t <= 0 ? 1 : 0.5 + 0.5 * Math.cos(Math.PI * t));

function hash3(x: number, y: number, seed: number): number {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function noise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash3(xi, yi, seed), b = hash3(xi + 1, yi, seed), c = hash3(xi, yi + 1, seed), d = hash3(xi + 1, yi + 1, seed);
  return (a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy) * 2 - 1;
}

/** How far apart a stroke's dabs are (metres). */
export const brushSpacing = (radius: number, cell: number) => Math.max(cell * 0.5, radius / 4);

/**
 * Brushing in progress: the brushing's heights as a working copy, stroked with `to` (the first call of a stroke is its first dab) and `end`. `takeDirty` says which cells
 * changed since it was last asked (for the editor's live picture); `patch` gives the tiles touched, as one change to send.
 */
export class LandSculptEdit {
  readonly data: Float32Array;
  private base: Float32Array;
  private touched = new Set<number>();
  private dirty: { x0: number; y0: number; x1: number; y1: number } | null = null;
  private last: [number, number] | null = null;
  private carry = 0;
  private dabs = 0;
  private target: number | null = null;

  /** `baseAt`: the landforms' height at a point (metres; cityLand.ts landHeightAt). */
  constructor(readonly g: SculptGeom, start: LandSculpt | undefined, private baseAt: (x: number, y: number) => number) {
    this.data = sculptHeights(start, g)?.slice() ?? new Float32Array(g.w * g.h);
    this.base = new Float32Array(g.w * g.h).fill(NaN);
  }

  private baseOf(i: number): number {
    let b = this.base[i];
    if (b !== b) { b = this.baseAt(((i % this.g.w) + 0.5) * this.g.cell, (Math.floor(i / this.g.w) + 0.5) * this.g.cell); this.base[i] = b; }
    return b;
  }

  /** The land's height (landforms and brushing, metres above the settlement's ground level) in the brushing's cell under a point. */
  heightAt(x: number, y: number): number {
    const { g } = this, cx = Math.min(g.w - 1, Math.max(0, Math.floor(x / g.cell))), cy = Math.min(g.h - 1, Math.max(0, Math.floor(y / g.cell))), i = cy * g.w + cx;
    return this.baseOf(i) + this.data[i];
  }

  /** Carry the stroke on to this point (metres); the first call of a stroke is a dab where it starts. */
  to(x: number, y: number, b: LandBrush) {
    const sp = brushSpacing(b.radius, this.g.cell);
    if (!this.last) {
      if (b.mode === "flatten") this.target = b.target ?? this.heightAt(x, y);
      this.dab(x, y, b, sp / Math.max(b.radius, 1e-6));
      this.last = [x, y];
      this.carry = 0;
      return;
    }
    const [lx, ly] = this.last, d = Math.hypot(x - lx, y - ly);
    let t = sp - this.carry;
    while (t <= d) { this.dab(lx + ((x - lx) * t) / d, ly + ((y - ly) * t) / d, b, sp / Math.max(b.radius, 1e-6)); t += sp; }
    this.carry = d - (t - sp);
    this.last = [x, y];
  }

  /** Brush along a line of points as one stroke (a single point: a click, which works the full strength there). */
  stroke(points: readonly [number, number][], b: LandBrush) {
    for (const [x, y] of points) this.to(x, y, b);
    this.end(b);
  }

  /** End the stroke. A stroke that was a click (one dab) gets the rest of its strength, so a click raises by the strength as one pass of a stroke does. */
  end(b: LandBrush) {
    const sp = brushSpacing(b.radius, this.g.cell), share = sp / Math.max(b.radius, 1e-6);
    if (this.dabs === 1 && this.last && share < 1) this.dab(this.last[0], this.last[1], b, 1 - share);
    this.last = null;
    this.carry = 0;
    this.dabs = 0;
    this.target = null;
  }

  private dab(x: number, y: number, b: LandBrush, scale: number) {
    const { g } = this, cell = g.cell, r = Math.max(b.radius, cell * 0.5), W = g.w;
    const x0 = Math.max(0, Math.floor((x - r) / cell)), x1 = Math.min(g.w - 1, Math.floor((x + r) / cell));
    const y0 = Math.max(0, Math.floor((y - r) / cell)), y1 = Math.min(g.h - 1, Math.floor((y + r) / cell));
    this.dabs++;
    if (x0 > x1 || y0 > y1) return;
    const d = this.dirty;
    this.dirty = d ? { x0: Math.min(d.x0, x0), y0: Math.min(d.y0, y0), x1: Math.max(d.x1, x1), y1: Math.max(d.y1, y1) } : { x0, y0, x1, y1 };
    for (let ty = Math.floor(y0 / SCULPT_TILE); ty <= Math.floor(y1 / SCULPT_TILE); ty++) for (let tx = Math.floor(x0 / SCULPT_TILE); tx <= Math.floor(x1 / SCULPT_TILE); tx++) this.touched.add(ty * g.tw + tx);
    const data = this.data, share = Math.min(1, Math.max(0, b.strength) * scale * 4);
    const fall = (cx: number, cy: number) => bump(Math.hypot((cx + 0.5) * cell - x, (cy + 0.5) * cell - y) / r);
    if (b.mode === "smooth") {
      // the land in a box round the dab, blurred (two box blurs), and each cell moved toward it
      const br = Math.max(1, Math.round(r / cell / 3)), bx0 = Math.max(0, x0 - br), by0 = Math.max(0, y0 - br), bx1 = Math.min(g.w - 1, x1 + br), by1 = Math.min(g.h - 1, y1 + br);
      const bw = bx1 - bx0 + 1, bh = by1 - by0 + 1, comb = new Float32Array(bw * bh);
      for (let cy = by0; cy <= by1; cy++) for (let cx = bx0; cx <= bx1; cx++) { const i = cy * W + cx; comb[(cy - by0) * bw + cx - bx0] = this.baseOf(i) + data[i]; }
      const blur = boxBlur(boxBlur(comb, bw, bh, br), bw, bh, br);
      for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
        const f = fall(cx, cy);
        if (f <= 0) continue;
        const q = (cy - by0) * bw + cx - bx0;
        data[cy * W + cx] += (blur[q] - comb[q]) * f * share;
      }
    } else {
      const sign = b.mode === "lower" ? -1 : 1, metres = Math.max(0, b.strength) * scale, T = this.target ?? b.target ?? 0;
      for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
        const f = fall(cx, cy);
        if (f <= 0) continue;
        const i = cy * W + cx;
        switch (b.mode) {
          case "raise": case "lower": data[i] += sign * metres * f; break;
          case "roughen": {
            const px = (cx + 0.5) * cell, py = (cy + 0.5) * cell;
            data[i] += metres * f * (0.65 * noise(px / (r * 0.5), py / (r * 0.5), 7) + 0.35 * noise(px / (r * 0.17), py / (r * 0.17), 11));
            break;
          }
          case "flatten": data[i] += (T - (this.baseOf(i) + data[i])) * f * share; break;
          case "restore": data[i] -= data[i] * f * share; break;
        }
      }
    }
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
      const i = cy * W + cx, v = data[i];
      if (v > SCULPT_LIMIT_M) data[i] = SCULPT_LIMIT_M; else if (v < -SCULPT_LIMIT_M) data[i] = -SCULPT_LIMIT_M;
    }
  }

  /** Lower (never raise) cells to at most these heights (landforms and brushing, metres above the ground level): `targets` by cell, Infinity where nothing is asked. */
  lowerTo(targets: Float32Array) {
    const { g } = this;
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      if (t === Infinity) continue;
      const cur = this.baseOf(i) + this.data[i];
      if (t >= cur) continue;
      this.data[i] = Math.max(-SCULPT_LIMIT_M, this.data[i] + (t - cur));
      const cx = i % g.w, cy = Math.floor(i / g.w), d = this.dirty;
      this.dirty = d ? { x0: Math.min(d.x0, cx), y0: Math.min(d.y0, cy), x1: Math.max(d.x1, cx), y1: Math.max(d.y1, cy) } : { x0: cx, y0: cy, x1: cx, y1: cy };
      this.touched.add(Math.floor(cy / SCULPT_TILE) * g.tw + Math.floor(cx / SCULPT_TILE));
    }
  }

  /** The cells (of the brushing's grid, x1 and y1 included) changed since this was last asked, or null. */
  takeDirty(): { x0: number; y0: number; x1: number; y1: number } | null {
    const d = this.dirty;
    this.dirty = null;
    return d;
  }

  /** Whether anything was brushed. */
  get changed(): boolean {
    return this.touched.size > 0;
  }

  /** The tiles brushed, as a change to the map (a tile with nothing left in it is taken away). */
  patch(): LandSculptPatch {
    const { g } = this, tiles: Record<string, string | null> = {};
    for (const t of this.touched) {
      const tx = t % g.tw, ty = Math.floor(t / g.tw), v = new Int16Array(SCULPT_TILE * SCULPT_TILE);
      let any = false;
      for (let y = 0; y < SCULPT_TILE; y++) {
        const cy = ty * SCULPT_TILE + y;
        if (cy >= g.h) break;
        for (let x = 0; x < SCULPT_TILE; x++) {
          const cx = tx * SCULPT_TILE + x;
          if (cx >= g.w) break;
          const cm = Math.round(this.data[cy * g.w + cx] * 100), q = cm > 32767 ? 32767 : cm < -32767 ? -32767 : cm;
          v[y * SCULPT_TILE + x] = q;
          if (q) any = true;
        }
      }
      tiles[`${tx},${ty}`] = any ? encodeTile(v) : null;
    }
    return { cell: g.cell, w: g.w, h: g.h, tiles };
  }

  /** The brushing as it will be once this change is made (the brushing it started from, with this change). */
  result(start: LandSculpt | undefined): LandSculpt | undefined {
    return mergeLandSculpt(start && fits(start, this.g) ? start : undefined, this.patch());
  }
}

/** A box blur of a w x h grid with this reach (cells), edges held. */
function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length), n = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    const o = y * w;
    let s = 0;
    for (let k = -r; k <= r; k++) s += src[o + Math.min(w - 1, Math.max(0, k))];
    for (let x = 0; x < w; x++) {
      tmp[o + x] = s / n;
      s += src[o + Math.min(w - 1, x + r + 1)] - src[o + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += tmp[Math.min(h - 1, Math.max(0, k)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = s / n;
      s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}
