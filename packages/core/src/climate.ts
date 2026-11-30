/**
 * Climate and the other "derived" layers (computed from the heightmap, never edited directly):
 * temperature, moisture, coast distances, lakes and rivers. The server recomputes these after
 * edits settle and sends them to the editor.
 */
import type { DerivedChange } from "./derivedDiff.ts";
import type { MapDoc } from "./doc.ts";
import type { Rect } from "./geom.ts";
import { distanceTo, gaussianBlur, removeSpires, upwindMax, upwindMaxDir } from "./fields.ts";
import { type RiverInflow, type RiverPath, computeHydrology } from "./hydrology.ts";
import { type HydroSummary, summariseHydrology } from "./hydroSummary.ts";
import { type ClimateNoise, styleScale } from "./noisecache.ts";
import { type RegionWeight, type RegionWeightOf, applyClimateRegions, regionRock, regionVolcanic, regionWeight } from "./regions.ts";
import { groundPaintPlanes } from "./groundPaint.ts";
import { upsampleBase } from "./regional.ts";
import { smoothstep } from "./noise.ts";

/** Elevation that maps to 1.0 in the style's normalised units (matches the prototype). */
export const STYLE_E = 4000;

export type WindName = "west" | "east" | "north" | "south" | "northwest" | "northeast" | "southwest" | "southeast" | "none";
export const WIND_NAMES: WindName[] = ["west", "northwest", "north", "northeast", "east", "southeast", "south", "southwest", "none"];

/** The direction (x right, y down) a wind blows TOWARD: northwesterlies blow to the south-east. */
export const WIND_TRAVEL: Record<Exclude<WindName, "none">, [number, number]> = {
  west: [1, 0], east: [-1, 0], north: [0, 1], south: [0, -1], northwest: [1, 1], northeast: [-1, 1], southwest: [1, -1], southeast: [-1, -1],
};

export interface ClimateParams {
  /** Latitude at the top / bottom edge: 0 = equator, 1 = pole (negative = southern hemisphere). */
  latTop: number;
  latBot: number;
  /** Base wetness, noise amount, and extra wetness near coasts. */
  moistureBias: number;
  moistureNoise: number;
  coastMoisture: number;
  /** + = wetter toward the cold edge, drier toward the warm edge. */
  moistureLat: number;
  /** Snowline at the warm edge, metres; it drops toward the poles by snowLat. */
  snowlineM: number;
  snowLat: number;
  /** Prevailing wind, named for where it blows FROM (west = westerlies): rain shadows fall downwind of ranges. */
  wind: WindName;
  /** 0..1 more = more, smaller rivers. */
  riverDensity: number;
  /**
   * Rivers need real rain: besides its share of the map's water, a river must carry as much as it would gather in ordinarily rainy country, so dry
   * land has few rivers whatever else the map holds (a desert made into a map of its own isn't filled with them). Off when missing, so maps made
   * before keep their rivers (a named one never disappears by itself); new maps and detail maps are made with it on.
   */
  riversFollowRain?: boolean;
  /** No rivers from the rain at all: only the rivers of river sources (a spring, a drawn river) flow. Lakes stay. */
  noRainRivers?: boolean;
  /** Lowland rivers: wide meanders on flat ground, oxbow lakes, estuaries (hydrology.ts). Off when missing, so maps made before keep their rivers. */
  lowlandRivers?: boolean;
}

export const DEFAULT_CLIMATE: ClimateParams = {
  latTop: 0.62, latBot: 0.38, moistureBias: 0.55, moistureNoise: 0.45, coastMoisture: 0.3, moistureLat: 0.3,
  snowlineM: 2900, snowLat: 0.4, wind: "west", riverDensity: 0.5,
};

export function climateOf(doc: MapDoc): ClimateParams {
  return { ...DEFAULT_CLIMATE, ...(doc.meta.climate ?? {}) };
}

/**
 * How much of the rain on a cell ends up in rivers, 0..~1.5 (an average wet, temperate cell is about 0.6). Wetter ground sheds more, and hot ground
 * loses more to evaporation, so a desert's rare rain mostly never becomes a river while a jungle's does.
 */
export function runoffOf(temp: number, moist: number): number {
  return 0.04 + 1.9 * Math.pow(Math.min(1, Math.max(0, moist)), 1.6) * (1.1 - 0.35 * Math.min(1, Math.max(0, temp)));
}

/** Extra inputs to the derived layers that don't come from the document itself. */
export interface DeriveExtras {
  /** River sources (see resolveRiverSources). */
  inflows?: RiverInflow[];
}

export interface Derived {
  W: number;
  H: number;
  /**
   * What changed since the result the compute thread worked out before this one (`from` is that one's tag), when it was asked to compare: `planes` in
   * the layers, `change` what to paint again (with the rivers). The hub then sends the editors only that part (a `derived_patch` frame;
   * docs/BRUSH-SPEED.md, stage 3).
   */
  diff?: { from: string; change: DerivedChange; planes: DerivedChange };
  /** Heightmap change number these were computed from. */
  seq: number;
  temp: Uint8Array;
  moist: Uint8Array;
  /** Distance to the nearest land (sea cells) / sea (land cells), px, clamped to 255. */
  seaDist: Uint8Array;
  landDist: Uint8Array;
  lakes: Uint8Array;
  /** Ground snow from climate regions, 0..255. */
  snow: Uint8Array;
  /** Bare dark stone cover from climate regions, 0..255 (absent when no region has it). */
  rock?: Uint8Array;
  /** Volcanic ground cover from climate regions, 0..255 (absent when no region has it). */
  volcanic?: Uint8Array;
  /** Ground painted by hand (groundPaint.ts): each pixel's ground code (0 none) and how much it replaces the climate's ground (0..255). */
  ground?: Uint8Array;
  groundW?: Uint8Array;
  rivers: RiverPath[];
  /** An account of the water (not sent to the editor). */
  hydro?: HydroSummary;
}

/** The lakes to paint: the lakes, and any oxbow lakes of lowland rivers. */
function withOxbows(hy: { lakes: Uint8Array; oxbows?: Uint8Array }): Uint8Array {
  if (!hy.oxbows) return hy.lakes;
  const out = hy.lakes.slice();
  for (let i = 0; i < out.length; i++) if (hy.oxbows[i]) out[i] = 1;
  return out;
}

export function latAt(c: ClimateParams, y: number, H: number) {
  return Math.abs(c.latTop + (c.latBot - c.latTop) * (y / H));
}

/**
 * How far each cell sits below the highest barrier upwind (0 = no shadow). Rain shadows come
 * from barriers: air flows around a lone spire, so peaks that are narrow in every direction
 * (under ~70 km) are removed before the upwind sweep; ridges stay. It's a broad effect, so
 * maps wider than 1536 px compute it at half resolution.
 */
function rainShadow(elev: Float32Array, W: number, H: number, k: number, wind: ClimateParams["wind"]): Float32Array {
  const g = shadowGeom(W, H, k, wind);
  if (!g) return new Float32Array(W * H);
  const low = shadowLow(coarseElev(elev, W, H, g.f, { x: 0, y: 0, w: g.w, h: g.h }), g.w, g.h, g, true);
  if (g.f === 1) return low;
  const out = new Float32Array(W * H);
  upsampleShadow(low, g, W, H, out, { x: 0, y: 0, w: W, h: H });
  return out;
}

/** How the rain shadow is worked out for a map: at half resolution on maps wider than 1536 px (f), the spires' radius and the shadow's reach in those cells, and the wind. */
interface ShadowGeom { f: number; w: number; h: number; spires: number; reach: number; dx: number; dy: number; along: number }
function shadowGeom(W: number, H: number, k: number, wind: ClimateParams["wind"]): ShadowGeom | null {
  if (wind === "none") return null;
  const f = W > 1536 ? 2 : 1, kk = k / f, reach = Math.round(90 * kk), [dx, dy] = WIND_TRAVEL[wind];
  // (how many cells along each axis the upwind window reaches: upwindMax's size, upwindMaxDir's steps)
  const along = dy === 0 ? reach : Math.max(1, Math.round(dx !== 0 ? reach / Math.SQRT2 : reach));
  return { f, w: Math.ceil(W / f), h: Math.ceil(H / f), spires: Math.max(1, Math.round(8 * kk)), reach, dx, dy, along };
}

/** The heights the shadow works from, averaged over f x f pixels: the cells of `box` (in shadow cells). */
function coarseElev(elev: Float32Array, W: number, H: number, f: number, box: Rect): Float32Array {
  if (f === 1 && box.x === 0 && box.y === 0 && box.w === W && box.h === H) return elev;
  const e = new Float32Array(box.w * box.h);
  for (let y = 0; y < box.h; y++) for (let x = 0; x < box.w; x++) {
    let sum = 0, n = 0;
    for (let dy = 0; dy < f; dy++) for (let dx = 0; dx < f; dx++) {
      const xx = (box.x + x) * f + dx, yy = (box.y + y) * f + dy;
      if (xx < W && yy < H) { sum += elev[yy * W + xx]; n++; }
    }
    e[y * box.w + x] = sum / n;
  }
  return e;
}

/** The shadow in its own cells: how far each sits below the highest barrier upwind (spires removed first). */
function shadowLow(e: Float32Array, w: number, h: number, g: ShadowGeom, keepLines: boolean): Float32Array {
  const barrier = removeSpires(e, w, h, g.spires, keepLines);
  const up = g.dy === 0 ? upwindMax(barrier, w, h, g.reach, g.dx === 1 ? 1 : -1) : upwindMaxDir(barrier, w, h, g.reach, g.dx, g.dy);
  const low = new Float32Array(w * h);
  for (let i = 0; i < low.length; i++) low[i] = Math.max(0, up[i] - barrier[i]);
  return low;
}

/** The half-resolution shadow drawn back up to every pixel of `box` (bilinear). */
function upsampleShadow(low: Float32Array, g: ShadowGeom, W: number, H: number, out: Float32Array, box: Rect) {
  const { f, w, h } = g;
  for (let y = box.y; y < box.y + box.h; y++) {
    const gy = Math.min(h - 1, Math.max(0, (y + 0.5) / f - 0.5)), y0 = Math.floor(gy), y1 = Math.min(h - 1, y0 + 1), fy = gy - y0;
    for (let x = box.x; x < box.x + box.w; x++) {
      const gx = Math.min(w - 1, Math.max(0, (x + 0.5) / f - 0.5)), x0 = Math.floor(gx), x1 = Math.min(w - 1, x0 + 1), fx = gx - x0;
      out[y * W + x] = (low[y0 * w + x0] * (1 - fx) + low[y0 * w + x1] * fx) * (1 - fy) + (low[y1 * w + x0] * (1 - fx) + low[y1 * w + x1] * fx) * fy;
    }
  }
}

/** The box where two same-sized arrays differ, or null. */
function diffBox(a: Float32Array, b: Float32Array, W: number, H: number): Rect | null {
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) {
    const row = y * W;
    let first = -1, last = -1;
    for (let x = 0; x < W; x++) if (a[row + x] !== b[row + x]) { if (first < 0) first = x; last = x; }
    if (first >= 0) { if (y < y0) y0 = y; y1 = y; if (first < x0) x0 = first; if (last > x1) x1 = last; }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/**
 * What one derive keeps for the next, so a small edit doesn't work out the whole map's climate again (river plan A, docs/BRUSH-SPEED.md). Every piece is
 * exact: the result is the same, number for number, as working it all out again (a test checks after random strokes, in every wind):
 * - the distances to the sea and to land are kept while the coast is where it was (the land and sea are compared cell by cell);
 * - the rain shadow is worked out again only round what changed and downwind of it, as far as the shadow reaches, on a part of the map with margins wide
 *   enough that every cell kept is what the whole map would give;
 * - each climate region's weights and the painted ground's planes are kept while the region, or the painting, is the same (neither depends on the heights).
 * The compute thread keeps one (JobRunner); anything it can't match is simply worked out again.
 */
export class DeriveMemo {
  private dist: { W: number; H: number; isSea: Uint8Array; seaDist: Float32Array; landDist: Float32Array } | null = null;
  private shadowKept: { key: string; elev: Float32Array; low: Float32Array; out: Float32Array } | null = null;
  private weights = new Map<string, RegionWeight | null>();
  private groundKept: { key: string; code: Uint8Array; weight: Uint8Array } | null = null;
  /** What the last derive reused (for tests and the brush bench). */
  last: { distances: "kept" | "worked out"; shadow: "none" | "kept" | "box" | "whole"; shadowBox?: Rect } = { distances: "worked out", shadow: "whole" };

  distances(isSea: Uint8Array, isLand: Uint8Array, W: number, H: number): { seaDist: Float32Array; landDist: Float32Array } {
    const d = this.dist;
    if (d && d.W === W && d.H === H) {
      let same = true;
      for (let i = 0; i < isSea.length; i++) if (isSea[i] !== d.isSea[i]) { same = false; break; }
      if (same) { this.last.distances = "kept"; return { seaDist: d.seaDist, landDist: d.landDist }; }
    }
    const seaDist = distanceTo(isLand, W, H), landDist = distanceTo(isSea, W, H);
    this.dist = { W, H, isSea: Uint8Array.from(isSea), seaDist, landDist };
    this.last.distances = "worked out";
    return { seaDist, landDist };
  }

  rainShadow(elev: Float32Array, W: number, H: number, k: number, wind: ClimateParams["wind"]): Float32Array {
    const g = shadowGeom(W, H, k, wind);
    if (!g) { this.shadowKept = null; this.last.shadow = "none"; this.last.shadowBox = undefined; return new Float32Array(W * H); }
    const key = `${W}x${H}:${k}:${wind}`, kept = this.shadowKept;
    const whole = () => {
      const low = shadowLow(coarseElev(elev, W, H, g.f, { x: 0, y: 0, w: g.w, h: g.h }), g.w, g.h, g, true);
      let out = low;
      if (g.f > 1) { out = new Float32Array(W * H); upsampleShadow(low, g, W, H, out, { x: 0, y: 0, w: W, h: H }); }
      this.shadowKept = { key, elev: Float32Array.from(elev), low, out };
      this.last.shadow = "whole";
      this.last.shadowBox = undefined;
      return out;
    };
    if (!kept || kept.key !== key) return whole();
    const B = diffBox(kept.elev, elev, W, H);
    if (!B) { this.last.shadow = "kept"; this.last.shadowBox = undefined; return kept.out; }
    if (B.w * B.h > W * H * 0.25) return whole();
    // in shadow cells: what changed, widened by what the spires' removal reaches (2r) and carried downwind as far as the shadow reaches
    const { f, w, h, spires, dx, dy, along } = g, m = 2 * spires + 1;
    const bx0 = Math.floor(B.x / f), by0 = Math.floor(B.y / f), bx1 = Math.floor((B.x + B.w - 1) / f), by1 = Math.floor((B.y + B.h - 1) / f);
    const clip = (x0: number, y0: number, x1: number, y1: number): Rect => {
      const a = Math.max(0, x0), b = Math.max(0, y0), c = Math.min(w - 1, x1), d = Math.min(h - 1, y1);
      return { x: a, y: b, w: c - a + 1, h: d - b + 1 };
    };
    // the cells whose shadow may change (one more round them for the bilinear drawing up), and the part of the map that gives them exactly
    const O = clip(bx0 - m - (dx < 0 ? along : 0) - 1, by0 - m - (dy < 0 ? along : 0) - 1, bx1 + m + (dx > 0 ? along : 0) + 1, by1 + m + (dy > 0 ? along : 0) + 1);
    const I = clip(O.x - (dx > 0 ? along : 0) - m, O.y - (dy > 0 ? along : 0) - m, O.x + O.w - 1 + (dx < 0 ? along : 0) + m, O.y + O.h - 1 + (dy < 0 ? along : 0) + m);
    const part = shadowLow(coarseElev(elev, W, H, f, I), I.w, I.h, g, false);
    const low = Float32Array.from(kept.low);
    for (let y = O.y; y < O.y + O.h; y++) for (let x = O.x; x < O.x + O.w; x++) low[y * w + x] = part[(y - I.y) * I.w + (x - I.x)];
    let out = low;
    if (f > 1) {
      out = Float32Array.from(kept.out);
      const fx0 = Math.max(0, (O.x - 1) * f), fy0 = Math.max(0, (O.y - 1) * f), fx1 = Math.min(W, (O.x + O.w + 1) * f), fy1 = Math.min(H, (O.y + O.h + 1) * f);
      upsampleShadow(low, g, W, H, out, { x: fx0, y: fy0, w: fx1 - fx0, h: fy1 - fy0 });
    }
    const keptElev = kept.elev;
    for (let y = B.y; y < B.y + B.h; y++) keptElev.set(elev.subarray(y * W + B.x, y * W + B.x + B.w), y * W + B.x);
    this.shadowKept = { key, elev: keptElev, low, out };
    this.last.shadow = "box";
    this.last.shadowBox = { x: O.x * f, y: O.y * f, w: O.w * f, h: O.h * f };
    return out;
  }

  /** A region's weights, kept while the region, the map's size and its scale are the same. */
  regionWeight: RegionWeightOf = (r, W, H, kmPerPx) => {
    const key = `${W}x${H}:${kmPerPx}:${JSON.stringify(r)}`;
    if (this.weights.has(key)) return this.weights.get(key)!;
    if (this.weights.size > 64) this.weights.clear();
    const wt = regionWeight(r, W, H, kmPerPx);
    this.weights.set(key, wt);
    return wt;
  };

  /** The painted ground's planes (copies: the derive's result goes to the editors), kept while the painting and the map's size are the same. */
  groundPlanes(doc: Pick<MapDoc, "meta" | "features">): { code: Uint8Array; weight: Uint8Array } | null {
    const raw = doc.features?.groundCells;
    if (!raw) { this.groundKept = null; return null; }
    const key = `${doc.meta.width}x${doc.meta.height}:${JSON.stringify(raw)}`;
    let kept = this.groundKept;
    if (!kept || kept.key !== key) {
      const gp = groundPaintPlanes(doc);
      if (!gp) { this.groundKept = null; return null; }
      kept = this.groundKept = { key, code: gp.code, weight: gp.weight };
    }
    return { code: Uint8Array.from(kept.code), weight: Uint8Array.from(kept.weight) };
  }
}

function q(a: Float32Array, scale: number): Uint8Array {
  const out = new Uint8Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = Math.max(0, Math.min(255, Math.round(a[i] * scale)));
  return out;
}

export function computeDerived(doc: MapDoc, noise: ClimateNoise, seq: number, extras: DeriveExtras = {}, memo?: DeriveMemo): Derived {
  const { w: W, h: H, data } = doc.height;
  const sea = doc.meta.seaLevel;
  const c = climateOf(doc);
  const k = styleScale(W);
  const N = W * H;
  const isSea = new Uint8Array(N), isLand = new Uint8Array(N);
  const elev = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const e = data[i] - sea;
    if (e > 0) { isLand[i] = 1; elev[i] = e / STYLE_E; } else isSea[i] = 1;
  }
  // (the distances to land, for sea cells, and to the sea, for land cells; kept from the last derive while the coast is where it was)
  const { seaDist, landDist } = memo ? memo.distances(isSea, isLand, W, H) : { seaDist: distanceTo(isLand, W, H), landDist: distanceTo(isSea, W, H) };
  const weightOf = memo?.regionWeight ?? regionWeight;
  const groundPlanes = () => (memo ? memo.groundPlanes(doc) : groundPaintPlanes(doc));

  if (doc.baseClimate) {
    // regional map: the parent's climate, refined by this map's finer elevation
    const b = doc.baseClimate;
    const tB = upsampleBase(b.temp, b.w, b.h, W, H), mB = upsampleBase(b.moist, b.w, b.h, W, H);
    const eB = upsampleBase(b.elev, b.w, b.h, W, H), sB = upsampleBase(b.snow, b.w, b.h, W, H);
    const eLocal = gaussianBlur(elev, W, H, Math.max(1, 4 * k));
    for (let i = 0; i < N; i++) {
      tB[i] = Math.min(1, Math.max(0, tB[i] / 255 - (eLocal[i] - eB[i]) * 0.45));
      mB[i] = Math.min(1, Math.max(0, mB[i] / 255 + (noise.climateDetail[i] / 127) * 0.05));
    }
    const snow = applyClimateRegions(doc.features?.regions, tB, mB, W, H, doc.meta.kmPerPx, weightOf);
    const rock = regionRock(doc.features?.regions, W, H, doc.meta.kmPerPx, weightOf);
    const volcanic = regionVolcanic(doc.features?.regions, W, H, doc.meta.kmPerPx, weightOf);
    const gp = groundPlanes();
    for (let i = 0; i < N; i++) snow[i] = Math.max(snow[i], Math.round(sB[i]));
    // lakes only where the parent has them (with a little slack for the finer shoreline)
    const lb = upsampleBase(b.lakes, b.w, b.h, W, H);
    const lakeMask = new Uint8Array(N);
    for (let i = 0; i < N; i++) lakeMask[i] = lb[i] > 0.15 ? 1 : 0;
    const hy = computeHydrology(data, W, H, sea, { riverDensity: c.riverDensity, seed: doc.meta.seed, lakeMask, runoff: runoffField(data, sea, tB, mB), inflows: extras.inflows, lowland: c.lowlandRivers, followRain: c.riversFollowRain, noRainRivers: c.noRainRivers });
    return {
      W, H, seq,
      temp: q(tB, 255), moist: q(mB, 255),
      seaDist: q(seaDist, 1), landDist: q(landDist, 1),
      lakes: withOxbows(hy), snow, rivers: hy.rivers, ...(rock && { rock }), ...(volcanic && { volcanic }), ...(gp && { ground: gp.code, groundW: gp.weight }),
      hydro: summariseHydrology({ h: data, W, H, sea, kmPerPx: doc.meta.kmPerPx, hy, moist: mB, inflows: extras.inflows }),
    };
  }

  // temperature: latitude + altitude lapse + gentle noise
  const temp = new Float32Array(N);
  for (let y = 0; y < H; y++) {
    const lat = latAt(c, y, H);
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      temp[i] = 1 - Math.pow(lat, 1.3) * 1.05 - elev[i] * 0.3 + (noise.climateT[i] / 127) * 0.1;
    }
  }
  const tB = gaussianBlur(temp, W, H, Math.max(1, 4 * k));
  for (let i = 0; i < N; i++) tB[i] = smoothstep(0.1, 0.95, tB[i]);

  // moisture: noise + coasts + rain shadow downwind of ranges + latitude trend
  const moist = new Float32Array(N);
  const shadow = memo ? memo.rainShadow(elev, W, H, k, c.wind) : rainShadow(elev, W, H, k, c.wind);
  let latMean = 0;
  for (let y = 0; y < H; y++) latMean += latAt(c, y, H) / H;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      moist[i] = c.moistureBias + (noise.climateM[i] / 127) * c.moistureNoise
        + Math.exp(-landDist[i] / (60 * k)) * c.coastMoisture
        - shadow[i] * 0.9;
    }
  }
  const mB = gaussianBlur(moist, W, H, Math.max(1, 4 * k));
  for (let y = 0; y < H; y++) {
    const lat = latAt(c, y, H);
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      mB[i] = smoothstep(0.08, 0.7, mB[i] + (noise.climateDetail[i] / 127) * 0.12 + c.moistureLat * (lat - latMean));
    }
  }

  // climate regions replace the gradient inside their borders
  const snow = applyClimateRegions(doc.features?.regions, tB, mB, W, H, doc.meta.kmPerPx, weightOf);
  const rock = regionRock(doc.features?.regions, W, H, doc.meta.kmPerPx, weightOf);
  const volcanic = regionVolcanic(doc.features?.regions, W, H, doc.meta.kmPerPx, weightOf);
  const gp = groundPlanes();

  const hy = computeHydrology(data, W, H, sea, { riverDensity: c.riverDensity, seed: doc.meta.seed, runoff: runoffField(data, sea, tB, mB), inflows: extras.inflows, lowland: c.lowlandRivers, followRain: c.riversFollowRain, noRainRivers: c.noRainRivers });
  return {
    W, H, seq,
    temp: q(tB, 255), moist: q(mB, 255),
    seaDist: q(seaDist, 1), landDist: q(landDist, 1),
    lakes: withOxbows(hy), snow, rivers: hy.rivers, ...(rock && { rock }), ...(volcanic && { volcanic }), ...(gp && { ground: gp.code, groundW: gp.weight }),
    hydro: summariseHydrology({ h: data, W, H, sea, kmPerPx: doc.meta.kmPerPx, hy, moist: mB, inflows: extras.inflows }),
  };
}

/** The runoff of every land cell (0 in the sea), from the final temperature and moisture (regions included). */
function runoffField(h: Float32Array, sea: number, temp: Float32Array, moist: Float32Array): Float32Array {
  const out = new Float32Array(h.length);
  for (let i = 0; i < h.length; i++) if (h[i] > sea) out[i] = runoffOf(temp[i], moist[i]);
  return out;
}
