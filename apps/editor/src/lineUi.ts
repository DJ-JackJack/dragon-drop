/**
 * A line the DM drew to say "along here" (core lineSelection.ts): drawn on the map in gold, and the selection bar's quick buttons that build on it without the AI,
 * each one undo step. On a world map (map px): a mountain range, a river, a road. On a settlement (metres): a street, a wall, a river, a ridge, a valley.
 */
import { type CitySpec, type FeaturesPatch, type MapMeta, cleanCityWall, cleanLandform, newFeatureId, streetWidthFor } from "@mapmaker/core";
import { store } from "./store.ts";

type Pt = [number, number];
export interface LineAction { id: string; label: string; title: string; run: () => void }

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

/** How far along the line each point is (0 at its first point, 1 at its last). */
function along(pts: readonly Pt[]): number[] {
  const d = [0];
  for (let i = 1; i < pts.length; i++) d.push(d[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const len = d[d.length - 1] || 1;
  return d.map((x) => x / len);
}

/** The world map's quick buttons for a line. */
export function worldLineActions(meta: MapMeta, pts: Pt[]): LineAction[] {
  return [
    {
      id: "range", label: "Mountain range", title: "Raise a mountain range along the line, highest in its middle (one undo step). Erode it afterwards to weather it, or ask the AI for a range shaped as you describe",
      run: () => {
        const t = along(pts), peak = 2600;
        store.send({
          t: "cmd", label: "Mountain range along the line",
          cmd: { op: "add_mountain_range", params: { path: pts, widthPx: Math.max(4, meta.width * 0.02), peakM: peak, roughness: 0.55, heightsM: t.map((x) => Math.round(peak * (0.6 + 0.4 * Math.sin(Math.PI * x)))), spurs: 0.35, seed: Math.floor(Math.random() * 2 ** 31) } },
        });
      },
    },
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
