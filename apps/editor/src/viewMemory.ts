/**
 * Reopen each map where you left it: the view (the middle of the screen in the map's own units, and the zoom) and the tool in use, per map, kept on this computer
 * (localStorage; nothing goes in the map's files). A map opened for the first time, or one whose view can't be read, is fitted as before.
 */
const KEY = "dd.mapViews";
/** How many maps are remembered (the ones used longest ago are forgotten first). */
const KEEP = 60;

interface Saved { cx?: number; cy?: number; scale?: number; tool?: string; t: number }
type Store = Record<string, Saved>;

let cache: Store | null = null;
let timer: number | undefined;

function all(): Store {
  if (cache) return cache;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as unknown;
    cache = raw && typeof raw === "object" ? (raw as Store) : {};
  } catch { cache = {}; }
  return cache;
}

function save() {
  if (timer !== undefined) return;
  timer = window.setTimeout(() => {
    timer = undefined;
    const s = all(), ids = Object.keys(s);
    if (ids.length > KEEP) for (const id of ids.sort((a, b) => s[a].t - s[b].t).slice(0, ids.length - KEEP)) delete s[id];
    try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* (not kept: fine) */ }
  }, 500);
}

const finite = (...v: (number | undefined)[]) => v.every((n) => typeof n === "number" && Number.isFinite(n));

/** Remember a map's view (screen px per unit, and where the map's corner is on a W x H canvas). */
export function rememberView(mapId: string, v: { scale: number; ox: number; oy: number }, W: number, H: number) {
  if (!(W > 0 && H > 0 && v.scale > 0)) return;
  const cx = (W / 2 - v.ox) / v.scale, cy = (H / 2 - v.oy) / v.scale, s = all(), cur = s[mapId];
  if (cur && cur.scale === v.scale && Math.abs((cur.cx ?? 0) - cx) < 1e-6 && Math.abs((cur.cy ?? 0) - cy) < 1e-6) return;
  s[mapId] = { ...cur, cx, cy, scale: v.scale, t: Date.now() };
  save();
}

/** The view a map was left at, on a W x H canvas, or null (never opened here, or the canvas has no size yet). */
export function recallView(mapId: string, W: number, H: number): { scale: number; ox: number; oy: number } | null {
  const r = all()[mapId];
  if (!r || !(W > 0 && H > 0) || !finite(r.cx, r.cy, r.scale) || !(r.scale! > 0)) return null;
  return { scale: r.scale!, ox: W / 2 - r.cx! * r.scale!, oy: H / 2 - r.cy! * r.scale! };
}

/** Remember the tool in use on a map. */
export function rememberTool(mapId: string, tool: string) {
  const s = all(), cur = s[mapId];
  if (cur?.tool === tool) return;
  s[mapId] = { ...cur, tool, t: Date.now() };
  save();
}

/** The tool a map was left with, if any. */
export function recallTool(mapId: string): string | null {
  const t = all()[mapId]?.tool;
  return typeof t === "string" ? t : null;
}
