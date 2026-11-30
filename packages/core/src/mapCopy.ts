/**
 * Copying from another map into the open one (world maps): the land of an area (or all of it), resampled through the link between the two maps (mapLinks.ts: a copy or a
 * same-size map lies one over the other, a detail map over its area of its world map), the things on it (places, labels, roads, climate regions, river sources, river and
 * lake names), and the climate settings. And putting back the land of an area from a checkpoint (an older state of the same map). Both give new heights for one box,
 * blended in across a soft edge, for one `patch_heights` edit; nothing outside the area changes.
 */
import type { MapDoc } from "./doc.ts";
import type { Features, FeaturesPatch } from "./features.ts";
import { type Point, type Rect, type Shape, clipRect, expandRect, shapeBounds, shapeSize, signedDistance } from "./geom.ts";
import type { Affine } from "./mapLinks.ts";
import { smoothstep } from "./noise.ts";

/** The kinds of thing that can be copied from another map. */
export const COPYABLE = ["terrain", "climate", "regions", "places", "labels", "lines", "sources", "water_names"] as const;
export type Copyable = (typeof COPYABLE)[number];

/** How much of a change is kept at each cell of a box: 1 inside the area (past its soft edge), 0 outside; everywhere when there is no area. */
function areaWeight(area: Shape | undefined, W: number, H: number): { rect: Rect; feather: number; w: (x: number, y: number) => number } | null {
  if (!area) return { rect: { x: 0, y: 0, w: W, h: H }, feather: 0, w: () => 1 };
  const rect = clipRect(expandRect(shapeBounds(area, W, H), 1), W, H);
  if (!rect) return null;
  const feather = Math.max(2, Math.min(40, shapeSize(area, W, H) * 0.1));
  return { rect, feather, w: (x, y) => smoothstep(0, feather, signedDistance(area, x + 0.5, y + 0.5)) };
}

function bilinear(h: Float32Array, W: number, H: number, x: number, y: number): number {
  const fx = Math.max(0, Math.min(W - 1, x)), fy = Math.max(0, Math.min(H - 1, y));
  const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(W - 1, x0 + 1), y1 = Math.min(H - 1, y0 + 1), tx = fx - x0, ty = fy - y0;
  const a = h[y0 * W + x0] + (h[y0 * W + x1] - h[y0 * W + x0]) * tx, b = h[y1 * W + x0] + (h[y1 * W + x1] - h[y1 * W + x0]) * tx;
  return a + (b - a) * ty;
}

/**
 * New heights for the open map `dst` from map `src`, in an area of `dst` (its px) or everywhere: `toSrc` turns dst px into src px. Heights keep their height above the sea
 * (a map with another sea level gets the same land). Cells that fall outside `src` are left as they are. Null when nothing would change.
 */
export function copyHeightsFrom(src: MapDoc, dst: MapDoc, toSrc: Affine, area?: Shape): { rect: Rect; data: Float32Array; changed: number } | null {
  const W = dst.height.w, H = dst.height.h, sw = src.height.w, sh = src.height.h;
  const aw = areaWeight(area, W, H);
  if (!aw) return null;
  const { rect } = aw, out = new Float32Array(rect.w * rect.h), hd = dst.height.data, hs = src.height.data, lift = dst.meta.seaLevel - src.meta.seaLevel;
  let changed = 0;
  for (let y = 0; y < rect.h; y++) for (let x = 0; x < rect.w; x++) {
    const X = rect.x + x, Y = rect.y + y, cur = hd[Y * W + X];
    const sx = toSrc.s * (X + 0.5) + toSrc.x - 0.5, sy = toSrc.s * (Y + 0.5) + toSrc.y - 0.5;
    const w = sx < -0.5 || sy < -0.5 || sx > sw - 0.5 || sy > sh - 0.5 ? 0 : aw.w(X, Y);
    const v = w <= 0 ? cur : cur + (bilinear(hs, sw, sh, sx, sy) + lift - cur) * w;
    out[y * rect.w + x] = v;
    if (Math.abs(v - cur) > 0.01) changed++;
  }
  return changed ? { rect, data: out, changed } : null;
}

/**
 * New heights for an area from an older state of the same map (a checkpoint's heights, the same size): what was there, blended in. Null when nothing would change.
 * Given the sea level, specks of land left at the area's edge are sunk as well (`sinkEdgeSpecks`).
 */
export function heightsFromState(cur: Float32Array, old: Float32Array, W: number, H: number, area?: Shape, sea?: number): { rect: Rect; data: Float32Array; changed: number } | null {
  if (old.length !== cur.length) throw new Error("That checkpoint is of another size of map.");
  const aw = areaWeight(area, W, H);
  if (!aw) return null;
  // (with the sea level, the box reaches past the area's edge by the soft edge's width, where the specks lie)
  const rect = area && sea !== undefined ? clipRect(expandRect(aw.rect, Math.ceil(aw.feather) + 2), W, H) as Rect : aw.rect, out = new Float32Array(rect.w * rect.h);
  for (let y = 0; y < rect.h; y++) for (let x = 0; x < rect.w; x++) {
    const X = rect.x + x, Y = rect.y + y, i = Y * W + X;
    out[y * rect.w + x] = cur[i] + (old[i] - cur[i]) * aw.w(X, Y);
  }
  if (area && sea !== undefined) sinkEdgeSpecks(out, rect, old, W, area, sea, aw.feather);
  let changed = 0;
  for (let y = 0; y < rect.h; y++) for (let x = 0; x < rect.w; x++) if (Math.abs(out[y * rect.w + x] - cur[(rect.y + y) * W + rect.x + x]) > 0.01) changed++;
  return changed ? { rect, data: out, changed } : null;
}

/** Islets no bigger than this many cells (or the soft edge's width squared, when that is more) count as specks. */
const SPECK_CELLS = 24;

/**
 * Putting back an area from a checkpoint leaves specks of land along the area's edge (found trying 0.1.17: an island made with Land, put back from the checkpoint
 * before it, left a dotted line of islets along the old edge, where the island had reached a little past the outline and the soft edge kept a sliver of it). An islet in
 * `out` (the box `rect` of the map) that is small, touches the area, lies wholly in the box and stood where the checkpoint had sea everywhere is sunk to a shoal.
 */
function sinkEdgeSpecks(out: Float32Array, rect: Rect, old: Float32Array, W: number, area: Shape, sea: number, feather: number) {
  const bw = rect.w, bh = rect.h, seen = new Uint8Array(bw * bh), stack: number[] = [], cells: number[] = [];
  const most = Math.max(SPECK_CELLS, Math.round(feather * feather));
  for (let s = 0; s < bw * bh; s++) {
    if (seen[s] || out[s] < sea) continue;
    seen[s] = 1; stack.push(s); cells.length = 0;
    let edge = false, wasLand = false, near = false;
    while (stack.length) {
      const c = stack.pop()!, x = c % bw, y = (c - x) / bw;
      cells.push(c);
      if (x === 0 || y === 0 || x === bw - 1 || y === bh - 1) edge = true;
      if (old[(rect.y + y) * W + rect.x + x] >= sea) wasLand = true;
      if (!near && signedDistance(area, rect.x + x + 0.5, rect.y + y + 0.5) > -2) near = true;
      for (const n of [x > 0 ? c - 1 : -1, x < bw - 1 ? c + 1 : -1, y > 0 ? c - bw : -1, y < bh - 1 ? c + bw : -1]) {
        if (n >= 0 && !seen[n] && out[n] >= sea) { seen[n] = 1; stack.push(n); }
      }
    }
    if (edge || wasLand || !near || cells.length > most) continue;
    for (const c of cells) {
      const x = c % bw, y = (c - x) / bw;
      out[c] = Math.min(out[c], Math.max(old[(rect.y + y) * W + rect.x + x], sea - 8));
    }
  }
}

/**
 * The things on map `src` (the kinds asked for) as a patch for map `dst`: positions turned into dst px (`toDst`), only those inside `area` (dst px) when one is given.
 * They keep their ids, so copying again replaces them instead of adding them twice.
 */
export function copyFeaturesFrom(src: Features | undefined, toDst: { s: number; x: number; y: number }, kinds: readonly Copyable[], area?: Shape): { patch: FeaturesPatch; counts: Record<string, number> } {
  const f = src ?? { places: [], labels: [] };
  const pt = ([x, y]: readonly [number, number]): Point => [Math.round((toDst.s * x + toDst.x) * 10) / 10, Math.round((toDst.s * y + toDst.y) * 10) / 10];
  const inside = (pts: readonly (readonly [number, number])[]) => !area || pts.some(([x, y]) => signedDistance(area, x, y) >= 0);
  const patch: FeaturesPatch = {}, counts: Record<string, number> = {};
  const want = (k: Copyable) => kinds.includes(k);
  if (want("places")) {
    const ps = f.places.map((p) => { const [x, y] = pt([p.x, p.y]); return { ...p, x, y }; }).filter((p) => inside([[p.x, p.y]]));
    if (ps.length) { patch.upsertPlaces = ps; counts.places = ps.length; }
  }
  if (want("labels")) {
    const ls = f.labels.map((l) => { const [x, y] = pt([l.x, l.y]); return { ...l, x, y, ...(l.path && { path: l.path.map(pt) }) }; }).filter((l) => inside([[l.x, l.y]]));
    if (ls.length) { patch.upsertLabels = ls; counts.labels = ls.length; }
  }
  if (want("lines")) {
    const ls = (f.lines ?? []).map((l) => ({ ...l, points: l.points.map(pt) })).filter((l) => inside(l.points));
    if (ls.length) { patch.upsertLines = ls; counts.lines = ls.length; }
  }
  if (want("regions")) {
    const rs = (f.regions ?? []).map((r) => ({ ...r, polygon: r.polygon.map(pt) })).filter((r) => inside(r.polygon));
    if (rs.length) { patch.upsertRegions = rs; counts.regions = rs.length; }
  }
  if (want("sources")) {
    const placeIds = new Set((patch.upsertPlaces ?? []).map((p) => p.id));
    const ss = (f.sources ?? []).filter((s) => (s.placeId ? placeIds.has(s.placeId) : s.x !== undefined && s.y !== undefined))
      .map((s) => (s.placeId ? s : { ...s, ...(() => { const [x, y] = pt([s.x!, s.y!]); return { x, y }; })(), ...(s.course && { course: s.course.map(pt) }) }))
      .filter((s) => s.placeId || inside([[s.x!, s.y!]]));
    if (ss.length) { patch.upsertSources = ss; counts.sources = ss.length; }
  }
  if (want("water_names")) {
    const ws = (f.waterNames ?? []).map((w) => { const [x, y] = pt([w.x, w.y]); return { ...w, x, y }; }).filter((w) => inside([[w.x, w.y]]));
    if (ws.length) { patch.upsertWaterNames = ws; counts.water_names = ws.length; }
  }
  return { patch, counts };
}

/**
 * Everything a copy from map `src` into `dst` changes (Claude's copy_from_map, the Other maps section's Copy from): new heights for a box (`toSrc` turns dst px into src px),
 * the things on it moved into dst's px, and the climate settings, for one `patch_heights` edit. Null when nothing of those kinds is there (or the land is already the same).
 */
export function copyFromMap(src: MapDoc, dst: MapDoc, toSrc: Affine, what: readonly Copyable[], area?: Shape): {
  rect: Rect | null; data: Float32Array; features?: FeaturesPatch; meta?: { climate: NonNullable<MapDoc["meta"]["climate"]> }; counts: Record<string, number>; terrainCells: number;
} | null {
  const heights = what.includes("terrain") ? copyHeightsFrom(src, dst, toSrc, area) : null;
  const inv = { s: 1 / toSrc.s, x: -toSrc.x / toSrc.s, y: -toSrc.y / toSrc.s };
  const { patch, counts } = copyFeaturesFrom(src.features, inv, what.filter((w) => w !== "terrain" && w !== "climate"), area);
  const climate = what.includes("climate") ? { climate: structuredClone(src.meta.climate ?? {}) } : undefined;
  if (!heights && !Object.keys(counts).length && !climate) return null;
  return {
    rect: heights?.rect ?? null, data: heights?.data ?? new Float32Array(0), ...(Object.keys(counts).length && { features: patch }), ...(climate && { meta: climate }),
    counts, terrainCells: heights?.changed ?? 0,
  };
}
