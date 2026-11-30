/**
 * A line the DM drew to say "along here" (core lineSelection.ts): drawn on the map in gold, and the selection bar's quick buttons that build on it without the AI,
 * each one undo step. On a world map (map px): a mountain range, hills, a ridge, a valley, a gorge, a cliff or a coast, each shaped along it and blended into the
 * ground (Follow this line, core lineShape.ts), a river, a road. On a settlement (metres): a street, a wall, a river, a ridge, a valley.
 */
import { type CitySpec, type FeaturesPatch, type LineShapeKind, LINE_SHAPE_NAMES, cleanCityWall, cleanLandform, newFeatureId, streetWidthFor } from "@mapmaker/core";
import { store } from "./store.ts";

type Pt = [number, number];
/** A Make it button on the selection bar. `keep`: the selection stays afterwards (an area, so one action can follow another). */
export interface LineAction { id: string; label: string; title: string; run: () => void; keep?: boolean }

const send = (patch: FeaturesPatch, label: string) => store.send({ t: "cmd", cmd: { op: "features", patch }, label });

/** A selected line: a dark-edged gold line with its points, and a ring at its end. */
export function drawSelectedLine(ctx: CanvasRenderingContext2D, pts: readonly Pt[], v: { scale: number; ox: number; oy: number }) {
  if (pts.length < 2) return;
  const sx = (p: Pt) => v.ox + p[0] * v.scale, sy = (p: Pt) => v.oy + p[1] * v.scale;
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(sx(p), sy(p)) : ctx.moveTo(sx(p), sy(p))));
  ctx.strokeStyle = "rgba(40, 28, 4, 0.75)";
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.strokeStyle = "rgba(255, 215, 60, 0.98)";
  ctx.lineWidth = 2.2;
  ctx.stroke();
  for (const p of pts) { ctx.beginPath(); ctx.arc(sx(p), sy(p), 3.5, 0, Math.PI * 2); ctx.fillStyle = "rgba(255, 215, 60, 0.98)"; ctx.fill(); }
  const end = pts[pts.length - 1];
  ctx.beginPath(); ctx.arc(sx(end), sy(end), 7, 0, Math.PI * 2); ctx.strokeStyle = "rgba(255, 215, 60, 0.98)"; ctx.lineWidth = 1.8; ctx.stroke();
  ctx.restore();
}

/** The Make it buttons' settings for a world map's line: how big, and for a cliff or a coast the other side from the one it would choose. Kept on this computer. */
export interface LineMakeSettings { size: 0.5 | 1 | 2; flip: boolean }
const MAKE_KEY = "dd.lineMake";
function loadMake(): LineMakeSettings {
  try {
    const v = JSON.parse(localStorage.getItem(MAKE_KEY) ?? "null") as Partial<LineMakeSettings> | null;
    if (v && (v.size === 0.5 || v.size === 1 || v.size === 2)) return { size: v.size, flip: !!v.flip };
  } catch { /* (no storage here, or a damaged value: the usual settings) */ }
  return { size: 1, flip: false };
}
let make: LineMakeSettings = loadMake();
const makeSubs = new Set<() => void>();
export const lineMake = {
  get: (): LineMakeSettings => make,
  set(p: Partial<LineMakeSettings>) {
    make = { ...make, ...p };
    try { localStorage.setItem(MAKE_KEY, JSON.stringify(make)); } catch { /* (kept for this session only) */ }
    for (const f of makeSubs) f();
  },
  subscribe(f: () => void) { makeSubs.add(f); return () => { makeSubs.delete(f); }; },
};

const SHAPE_TIPS: Record<LineShapeKind, string> = {
  range: "A mountain range along the line: rising from the ground there (joining old mountains rather than doubling them), tallest in its middle, with spurs, weathered",
  hills: "Rolling hills along the line and either side of it, rising from the ground there",
  ridge: "A single narrow ridge along the line, sharp-crested, rising from the ground there",
  valley: "A valley along the line, cut below its banks, its floor always falling so the water runs along it (rivers follow once they are worked out again)",
  gorge: "A narrow, deep gorge along the line with near-upright walls, its floor always falling",
  cliff: "A cliff along the line: one side lifted above the other (the side already higher, or the other with Other side), the high ground sloping gently away behind",
  coast: "A coast along the line: land on one side, sea on the other (the side with more land stays land, or the other with Other side). Sea on the land side is filled as far as the land, land on the sea side cut away as far as the sea, with bays and headlands",
};

/** The world map's quick buttons for a line. */
export function worldLineActions(pts: Pt[]): LineAction[] {
  const shape = (kind: LineShapeKind): LineAction => ({
    id: kind, label: LINE_SHAPE_NAMES[kind], title: `${SHAPE_TIPS[kind]} (one undo step)`,
    run: () => {
      const o = lineMake.get();
      store.send({
        t: "cmd", label: `${LINE_SHAPE_NAMES[kind]} along the line`,
        cmd: { op: "shape_along_line", params: { kind, points: pts, scale: o.size, side: o.flip ? "other" : "auto", seed: Math.floor(Math.random() * 2 ** 31) } },
      });
    },
  });
  return [
    shape("range"), shape("hills"), shape("ridge"), shape("valley"), shape("gorge"), shape("cliff"), shape("coast"),
    { id: "river", label: "River", title: "A river along the line: a channel cut so it always runs downhill, with a source at its upper end (one undo step)", run: () => store.send({ t: "draw_river", points: pts, size: "river" }) },
    { id: "road", label: "Road", title: "A road along the line, as drawn (one undo step)", run: () => send({ upsertLines: [{ id: newFeatureId("l"), kind: "road", points: pts }] }, "Road along the line") },
  ];
}

/** A settlement's quick buttons for a line (metres). */
export function cityLineActions(spec: CitySpec, pts: Pt[]): LineAction[] {
  const land = (height: number, radius: number, label: string) => {
    const c = cleanLandform({ id: newFeatureId("h"), kind: "ridge", points: pts, height, radius }, spec);
    if (!("error" in c)) send({ upsertLand: [c] }, label);
  };
  return [
    { id: "street", label: "Street", title: "A street along the line (one undo step)", run: () => send({ upsertStreets: [{ id: newFeatureId("t"), points: pts, width: streetWidthFor("street"), kind: "street" }] }, "Street along the line") },
    {
      id: "wall", label: "Wall", title: "A stone town wall along the line, with towers; gates appear where streets cross it (one undo step)",
      run: () => { const c = cleanCityWall({ id: newFeatureId("w"), points: pts, kind: "stone" }, spec); if (!("error" in c)) send({ upsertCityWalls: [c] }, "Wall along the line"); },
    },
    { id: "river", label: "River", title: "A river along the line, its bed cut into the land so it always runs downhill (one undo step)", run: () => store.cityWater({ kind: "river", points: pts, width: 8, depth: 1.5 }) },
    { id: "ridge", label: "Ridge", title: "A ridge along the line, 15 m high (one undo step; change it with the Land tool)", run: () => land(15, 40, "Ridge along the line") },
    { id: "valley", label: "Valley", title: "A valley along the line, 10 m deep (one undo step; change it with the Land tool)", run: () => land(-10, 35, "Valley along the line") },
  ];
}
