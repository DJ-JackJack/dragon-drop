/**
 * The Ground tool on world maps (biome brushes; core groundPaint.ts): its settings (which ground, paint or erase, brush size, land only) and the stroke being
 * painted. As with the Realm tool, a stroke paints into a copy of the painting as the mouse moves, and is sent as one edit when the mouse is let go. In the
 * Painted style the stroke shows as the ground itself while it is painted: once a frame its cells go to the paint worker, which works out the painted
 * ground under the brush exactly as the server will (`setPreview`; docs/BRUSH-SPEED.md, stage 3); in the other styles (where painted ground doesn't show)
 * it is a wash on top (`draw`).
 */
import { useSyncExternalStore } from "react";
import { GROUND_INFO, type RealmGrid, type Rect, decodeRealmCells, encodeRealmCells, groundCode, groundGridOf, groundReach, paintRealmCells } from "@mapmaker/core";
import { store } from "./store.ts";

export interface GroundSettings {
  /** The ground to paint (an id from PAINTABLE_GROUNDS). */
  ground: string | null;
  erase: boolean;
  /** Brush radius, map px. */
  radius: number;
  landOnly: boolean;
}

let state: GroundSettings = loadSettings();
const listeners = new Set<() => void>();

function loadSettings(): GroundSettings {
  const base: GroundSettings = { ground: null, erase: false, radius: 30, landOnly: true };
  try {
    const s = JSON.parse(localStorage.getItem("dd.ground") ?? "{}") as Partial<GroundSettings>;
    return {
      ...base, ...(typeof s.radius === "number" && { radius: s.radius }), ...(typeof s.landOnly === "boolean" && { landOnly: s.landOnly }),
      ...(typeof s.ground === "string" && groundCode(s.ground) && { ground: s.ground }),
    };
  } catch { return base; }
}

/** A ground's name and its swatch colour (the Ground legend's). */
export const groundInfo = (id: string | null) => GROUND_INFO.find((g) => g.id === id) ?? null;

interface Stroke { grid: RealmGrid; cells: Uint8Array; changed: number; last: { x: number; y: number }; preview: HTMLCanvasElement; rgb: [number, number, number] | null; label: string }
let stroke: Stroke | null = null;

/** Where a stroke's cells go to be shown as painted ground (the map view sets it in the Painted style), and the box changed since they last went. */
export interface GroundPreviewSink { show(grid: { w: number; h: number; scale: number }, cells: Uint8Array, rect: Rect): void; end(): void }
let sink: GroundPreviewSink | null = null;
let dirty: Rect | null = null, frame = 0;
/** (the stroke's edit is on its way: the preview ends once the painting comes back from the server) */
let awaitingEdit = false;
function sendPreview() {
  frame = 0;
  if (!stroke || !sink || !dirty) { dirty = null; return; }
  const g = stroke.grid;
  sink.show({ w: g.w, h: g.h, scale: g.scale }, stroke.cells.slice(), dirty);
  dirty = null;
}

export const groundCtl = {
  get state() { return state; },
  set(p: Partial<GroundSettings>) {
    state = { ...state, ...p };
    try { localStorage.setItem("dd.ground", JSON.stringify({ radius: state.radius, landOnly: state.landOnly, ground: state.ground })); } catch { /* (private window) */ }
    for (const l of listeners) l();
  },
  subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; },
  /** The map view: where a stroke's cells go to be painted as they are painted (null: the wash on top). */
  setPreview(s: GroundPreviewSink | null) {
    if (sink && sink !== s) sink.end();
    sink = s;
  },
  /** The painting came back from the server (a features message): a stroke sent before it is shown as the server has it now. */
  paintingArrived() {
    if (awaitingEdit && !stroke) { awaitingEdit = false; sink?.end(); }
  },

  /** The mouse went down with the Ground tool (map px): starts a stroke, or says why not. */
  down(m: { x: number; y: number }): string | null {
    const meta = store.getState().meta, hf = store.heights;
    if (!meta || !hf) return "The map isn't loaded yet.";
    const info = groundInfo(state.ground);
    if (!state.erase && !info) return "Choose a kind of ground in the bar above first.";
    const grid = groundGridOf({ meta, features: store.getState().features }), cells = decodeRealmCells(grid);
    const preview = document.createElement("canvas");
    preview.width = grid.w; preview.height = grid.h;
    stroke = { grid, cells, changed: 0, last: m, preview, rgb: state.erase ? null : (info!.swatch as [number, number, number]), label: state.erase ? "Erase painted ground" : `Paint ground: ${info!.name}` };
    this.dab(m);
    return null;
  },
  /** The mouse moved during a stroke: paints along the way. */
  move(m: { x: number; y: number }) {
    if (!stroke) return;
    const d = Math.hypot(m.x - stroke.last.x, m.y - stroke.last.y), step = Math.max(1, state.radius / 3), n = Math.ceil(d / step);
    for (let k = 1; k <= n; k++) this.dab({ x: stroke.last.x + ((m.x - stroke.last.x) * k) / n, y: stroke.last.y + ((m.y - stroke.last.y) * k) / n });
    stroke.last = m;
  },
  dab(m: { x: number; y: number }) {
    if (!stroke) return;
    const meta = store.getState().meta!, hf = store.heights!, s = stroke, g = s.grid;
    const before = s.cells.slice();
    s.changed += paintRealmCells(s.cells, g, {
      n: state.erase ? 0 : groundCode(state.ground ?? ""), circle: { x: m.x, y: m.y, r: state.radius },
      ...(state.landOnly && !state.erase && { landOnly: { heights: hf.data, w: hf.w, h: hf.h, seaLevel: meta.seaLevel } }),
    });
    // the preview: painted cells in the ground's colour, erased ones dark
    const c = s.preview.getContext("2d")!;
    const x0 = Math.max(0, Math.floor((m.x - state.radius) / g.scale)), x1 = Math.min(g.w - 1, Math.ceil((m.x + state.radius) / g.scale));
    const y0 = Math.max(0, Math.floor((m.y - state.radius) / g.scale)), y1 = Math.min(g.h - 1, Math.ceil((m.y + state.radius) / g.scale));
    let cx0 = Infinity, cy0 = Infinity, cx1 = -1, cy1 = -1;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const k = y * g.w + x;
      if (s.cells[k] === before[k]) continue;
      c.clearRect(x, y, 1, 1);
      c.fillStyle = s.cells[k] && s.rgb ? `rgba(${s.rgb[0]}, ${s.rgb[1]}, ${s.rgb[2]}, 0.7)` : "rgba(10, 10, 14, 0.4)";
      c.fillRect(x, y, 1, 1);
      if (x < cx0) cx0 = x; if (x > cx1) cx1 = x; if (y < cy0) cy0 = y; if (y > cy1) cy1 = y;
    }
    // the painted ground under the brush, once a frame (the box the changed cells reach: a pixel is worked out from the cells round it)
    if (sink && cx1 >= 0) {
      const m2 = groundReach(g.scale), r: Rect = { x: cx0 * g.scale - m2, y: cy0 * g.scale - m2, w: (cx1 - cx0 + 1) * g.scale + 2 * m2, h: (cy1 - cy0 + 1) * g.scale + 2 * m2 };
      if (dirty) { const x = Math.min(dirty.x, r.x), y = Math.min(dirty.y, r.y); dirty = { x, y, w: Math.max(dirty.x + dirty.w, r.x + r.w) - x, h: Math.max(dirty.y + dirty.h, r.y + r.h) - y }; }
      else dirty = r;
      if (!frame) frame = requestAnimationFrame(sendPreview);
    }
  },
  /** The mouse was let go: the stroke becomes one edit (the painting cleared when nothing is left painted). */
  up() {
    const s = stroke;
    if (frame) { cancelAnimationFrame(frame); sendPreview(); } // (the last of the stroke)
    stroke = null;
    if (!s || !s.changed) { sink?.end(); return; }
    awaitingEdit = true;
    const any = s.cells.some((v) => v);
    store.send({ t: "cmd", cmd: { op: "features", patch: { setGroundCells: any ? encodeRealmCells(s.grid, s.cells) : null } }, label: s.label });
  },
  /** Take every painted ground off the map (one edit). */
  clearAll() {
    store.send({ t: "cmd", cmd: { op: "features", patch: { setGroundCells: null } }, label: "Clear painted ground" });
  },
  get painting() { return !!stroke; },
  /** The stroke so far, over the map. */
  draw(ctx: CanvasRenderingContext2D, v: { scale: number; ox: number; oy: number }) {
    if (!stroke || sink) return; // (in the Painted style the stroke is painted into the map itself)
    const g = stroke.grid;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(stroke.preview, v.ox, v.oy, g.w * g.scale * v.scale, g.h * g.scale * v.scale);
    ctx.restore();
  },
};

export function useGroundSettings(): GroundSettings {
  return useSyncExternalStore(groundCtl.subscribe, () => groundCtl.state);
}
