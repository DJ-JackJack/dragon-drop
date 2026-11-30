/**
 * The player screen on world maps and settlements (in-person play: overland travel, a town the party walks through). The Reveal tool there (core fog.ts, in the map's
 * own units: map px on a world map, metres on a settlement; battlemaps have their own in Battle.tsx): a drag reveals a rectangle or a circle, or hides a rectangle again,
 * and the land along the ruler's route can be revealed in one go (what the party saw travelling it). The first reveal turns the fog on (`MapMeta.fog`), as its own step.
 * The ruler's route can also be shown on the player screen itself (`player_route`, kept by the server for the open map only).
 */
import { useSyncExternalStore } from "react";
import { type MapMeta, type MapReveal, type Units, circlePoints, distUnit, fmtDist, fmtLen, fromKm, fromM, lenUnit, newFeatureId, rectPoints, routeReveal, toKm, toM } from "@mapmaker/core";
import { store } from "./store.ts";
import { measureCtl, useMeasure } from "./measure.ts";
import { closePlayerScreen, openPlayerScreen } from "./fogDraw.ts";
import { useMapUnits } from "./units.tsx";

type Pt = [number, number];
export type RevealMode = "area" | "circle" | "hide";
interface RevealState {
  mode: RevealMode;
  /** How far either side of a route the party saw: km on a world map, metres on a settlement. */
  worldKm: number;
  cityM: number;
}

const KEY = "dd.reveal";
function load(): RevealState {
  const d: RevealState = { mode: "area", worldKm: 20, cityM: 40 };
  try {
    const o = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<RevealState>;
    return { mode: o.mode === "circle" || o.mode === "hide" ? o.mode : "area", worldKm: (o.worldKm ?? 0) > 0 ? o.worldKm! : d.worldKm, cityM: (o.cityM ?? 0) > 0 ? o.cityM! : d.cityM };
  } catch { return d; }
}

class RevealController {
  state = load();
  /** A drag in progress (map units). */
  drag: { a: Pt; b: Pt } | null = null;
  /** The map view to draw again while a drag changes. */
  redraw: (() => void) | null = null;
  private listeners = new Set<() => void>();
  subscribe = (l: () => void) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };
  get = () => this.state;
  set(p: Partial<RevealState>) {
    this.state = { ...this.state, ...p };
    try { localStorage.setItem(KEY, JSON.stringify(this.state)); } catch { /* (not kept: fine) */ }
    for (const l of this.listeners) l();
    this.redraw?.();
  }
  down(m: { x: number; y: number }) { this.drag = { a: [m.x, m.y], b: [m.x, m.y] }; this.redraw?.(); }
  move(m: { x: number; y: number }) { if (this.drag) { this.drag.b = [m.x, m.y]; this.redraw?.(); } }
  /** Let go (at `m`, or where the drag was last): the rectangle or circle revealed, or the rectangle hidden. Smaller than `min` (map units) is taken as a slip of the mouse. */
  up(m: { x: number; y: number } | null, min: number) {
    const d = this.drag;
    this.drag = null;
    this.redraw?.();
    if (!d) return;
    const [ax, ay] = d.a, bx = m ? m.x : d.b[0], by = m ? m.y : d.b[1];
    if (this.state.mode === "circle") {
      const r = Math.hypot(bx - ax, by - ay);
      if (r >= min) revealToPlayers([{ id: newFeatureId("v"), points: circlePoints(ax, ay, r) }], "Reveal a circle");
      return;
    }
    const x0 = Math.min(ax, bx), y0 = Math.min(ay, by), w = Math.abs(bx - ax), h = Math.abs(by - ay);
    if (w < min || h < min) return;
    const hide = this.state.mode === "hide";
    revealToPlayers([{ id: newFeatureId("v"), points: rectPoints(x0, y0, w, h), ...(hide && { hide: true }) }], hide ? "Hide an area from the players" : "Reveal an area");
  }
  cancel() { this.drag = null; this.redraw?.(); }

  /** The drag being made: a gold rectangle or circle (red to hide). */
  draw(ctx: CanvasRenderingContext2D, v: { scale: number; ox: number; oy: number }) {
    const d = this.drag;
    if (!d) return;
    const sx = (x: number) => v.ox + x * v.scale, sy = (y: number) => v.oy + y * v.scale;
    ctx.save();
    ctx.setLineDash([7, 5]);
    ctx.lineWidth = 2;
    const hide = this.state.mode === "hide";
    ctx.strokeStyle = hide ? "rgba(230, 90, 80, 0.95)" : "rgba(255, 224, 120, 0.95)";
    ctx.fillStyle = hide ? "rgba(230, 90, 80, 0.12)" : "rgba(255, 224, 120, 0.12)";
    ctx.beginPath();
    if (this.state.mode === "circle") ctx.arc(sx(d.a[0]), sy(d.a[1]), Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]) * v.scale, 0, Math.PI * 2);
    else ctx.rect(sx(Math.min(d.a[0], d.b[0])), sy(Math.min(d.a[1], d.b[1])), Math.abs(d.b[0] - d.a[0]) * v.scale, Math.abs(d.b[1] - d.a[1]) * v.scale);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}
export const revealCtl = new RevealController();
export const useReveal = () => useSyncExternalStore(revealCtl.subscribe, revealCtl.get);

/** Turn the player screen's fog on or off for the open world map or settlement (one undo step). */
export function setFog(on: boolean) {
  store.send({ t: "cmd", cmd: { op: "set_meta", patch: { fog: on } }, label: on ? "Fog on for the player screen" : "Fog off for the player screen" });
}

/** Reveal (or hide) for the player screen; the first reveal turns the fog on, as its own step. */
export function revealToPlayers(rs: MapReveal[], label: string) {
  const meta = store.getState().meta;
  if (!meta || !rs.length) return;
  if (!meta.fog && rs.some((r) => !r.hide)) setFog(true);
  store.send({ t: "cmd", cmd: { op: "features", patch: { upsertReveals: rs } }, label });
}

/** The length of a route (map units) in the map's words: miles or km on a world map, feet or metres on a settlement. */
export function routeLength(meta: MapMeta, pts: readonly Pt[], u: Units): string {
  let len = 0;
  for (let i = 0; i + 1 < pts.length; i++) len += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
  return meta.kind === "city" ? fmtLen(len, u) : fmtDist(len * meta.kmPerPx, u);
}

/** The ruler's route on the player screen (with its length), or taken away. */
export function showRoute(meta: MapMeta | null, u: Units, on: boolean) {
  const pts = measureCtl.state.points as Pt[];
  if (!on || !meta || pts.length < 2) { store.send({ t: "player_route", route: null }); return; }
  store.send({ t: "player_route", route: { points: pts.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100] as Pt), label: routeLength(meta, pts, u) } });
}

/** What the Reveal tool does, for the tool bar's hint. */
export const REVEAL_HINT = "For the player screen: drag a rectangle to reveal it (or, with Circle, drag out from the middle), or hide an area again; the first reveal turns the fog on. Measure the party's way with the Ruler, then reveal the land along it.";

/** The ruler's "Show on the player screen" (world maps and settlements). */
export function RouteToPlayers() {
  const u = useMapUnits(), ms = useMeasure(), meta = useSyncExternalStore(store.subscribe, () => store.getState().meta);
  return <button onClick={() => showRoute(meta, u, true)} disabled={ms.points.length < 2} title="Draw this route on the player screen, with its length" data-testid="measure-to-players">Show on the player screen</button>;
}

/** The Reveal tool's settings (world maps and settlements): how it reveals, the land along the ruler's route, the fog, and the player screen. */
export function RevealToolBar() {
  const st = useReveal(), u = useMapUnits(), meta = useSyncExternalStore(store.subscribe, () => store.getState().meta);
  useMeasure();
  const reveals = useSyncExternalStore(store.subscribe, () => store.getState().features.reveals);
  const city = meta?.kind === "city", route = measureCtl.state.points;
  // how far either side of the route, in the map's units (km or miles on a world map, metres or feet on a settlement)
  const shown = city ? Math.round(fromM(st.cityM, u)) : Math.round(fromKm(st.worldKm, u) * 10) / 10;
  const setWidth = (n: number) => { if (n > 0) revealCtl.set(city ? { cityM: toM(n, u) } : { worldKm: toKm(n, u) }); };
  const alongRoute = () => {
    if (!meta || route.length < 2) return;
    const half = city ? st.cityM : st.worldKm / meta.kmPerPx;
    revealToPlayers(routeReveal(route as Pt[], half).map((points) => ({ id: newFeatureId("v"), points })), "Reveal along the route");
  };
  return (
    <>
      <div className="seg" role="group" aria-label="How to reveal">
        <button className={st.mode === "area" ? "on" : ""} onClick={() => revealCtl.set({ mode: "area" })} title="Drag a rectangle to reveal it" data-testid="reveal-area">Area</button>
        <button className={st.mode === "circle" ? "on" : ""} onClick={() => revealCtl.set({ mode: "circle" })} title="Drag out from the middle: a circle, such as what the party sees round where it stands" data-testid="reveal-circle">Circle</button>
        <button className={st.mode === "hide" ? "on" : ""} onClick={() => revealCtl.set({ mode: "hide" })} title="Drag a rectangle to hide it again" data-testid="reveal-hide">Hide area</button>
      </div>
      <label className="field" title="Measure the party's way with the Ruler first; this reveals the land that far either side of it">
        Along the ruler's route,
        <input type="number" min={0.1} step={city ? 5 : 0.5} value={shown} onChange={(e) => setWidth(Number(e.target.value))} style={{ width: "4.5em" }} data-testid="reveal-route-width" />
        {city ? lenUnit(u) : distUnit(u)} each side
      </label>
      <button onClick={alongRoute} disabled={route.length < 2} title={route.length < 2 ? "Measure the party's way with the Ruler first" : "Reveal the land along the ruler's route"} data-testid="reveal-route">Reveal along the route</button>
      <button onClick={() => store.send({ t: "cmd", cmd: { op: "features", patch: { removeReveals: ["*"] } }, label: "Hide everything from the players" })} disabled={!reveals?.length} data-testid="reveal-hide-all">Hide everything</button>
      <label className="check" title="With the fog on, the player screen shows only what you reveal">
        <input type="checkbox" checked={!!meta?.fog} onChange={(e) => setFog(e.target.checked)} data-testid="reveal-fog" /> Fog
      </label>
    </>
  );
}

/** The player screen's part of the Map panel on a world map or settlement: open it, what it shows, the fog, and the ruler's route on it. */
export function PlayerScreenBox({ meta, view }: { meta: MapMeta | null; view: () => { x: number; y: number; w: number; h: number } | null }) {
  const u = useMapUnits();
  useMeasure();
  const route = useSyncExternalStore(store.subscribe, () => store.getState().playerRoute);
  const pts = measureCtl.state.points;
  return (
    <section data-testid="player-screen-box">
      <h3>Player screen</h3>
      <p className="muted">A window for a TV or second screen at the table: this map without what is GM only. With the fog on it shows only what you reveal with the Reveal tool; the ruler's route can go on it too{meta?.kind === "city" ? "" : ", for overland travel"}.</p>
      <div className="row">
        <button className="primary" onClick={() => void openPlayerScreen()} data-testid="player-screen-open">Open the player screen ↗</button>
        <button onClick={() => void closePlayerScreen()} title="Close the player screen's window (on the player screen itself: Esc leaves full screen, Alt+F4 closes it)" data-testid="player-screen-close">Close it</button>
      </div>
      <div className="row">
        <button onClick={() => { const r = view(); if (r) store.send({ t: "player_view", rect: r }); }} title="The player screen shows the part of the map you are looking at now" data-testid="player-view-mine">Show my view</button>
        <button onClick={() => store.send({ t: "player_view", rect: null })} title="The player screen shows the whole map" data-testid="player-view-all">Whole map</button>
      </div>
      <label className="check" title="With the fog on, the player screen shows only what you reveal">
        <input type="checkbox" checked={!!meta?.fog} onChange={(e) => setFog(e.target.checked)} data-testid="player-fog" /> Fog (players see only what you reveal)
      </label>
      <div className="row">
        <button onClick={() => showRoute(meta, u, true)} disabled={pts.length < 2} title={pts.length < 2 ? "Measure a route with the Ruler first" : "Draw the ruler's route on the player screen, with its length"} data-testid="player-route-show">
          {route ? "Show the new route" : "Show the ruler's route"}
        </button>
        {route && <button onClick={() => showRoute(meta, u, false)} data-testid="player-route-hide">Take the route away</button>}
      </div>
      {route && <p className="muted" data-testid="player-route-note">On the player screen: a route of {route.label}.</p>}
    </section>
  );
}

/** The route the DM put on the player screen: a dashed line with its points and its length by its end. */
export function drawPlayerRoute(ctx: CanvasRenderingContext2D, route: { points: Pt[]; label: string } | null, v: { scale: number; ox: number; oy: number }) {
  if (!route || route.points.length < 2) return;
  const sx = (p: Pt) => v.ox + p[0] * v.scale, sy = (p: Pt) => v.oy + p[1] * v.scale;
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();
  route.points.forEach((p, i) => (i ? ctx.lineTo(sx(p), sy(p)) : ctx.moveTo(sx(p), sy(p))));
  ctx.lineWidth = 10;
  ctx.strokeStyle = "rgba(20, 14, 8, 0.55)";
  ctx.stroke();
  ctx.setLineDash([12, 8]);
  ctx.lineWidth = 5;
  ctx.strokeStyle = "rgba(196, 52, 40, 0.95)";
  ctx.stroke();
  ctx.setLineDash([]);
  for (const p of route.points) { ctx.beginPath(); ctx.arc(sx(p), sy(p), 6.5, 0, Math.PI * 2); ctx.fillStyle = "rgba(196, 52, 40, 0.95)"; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = "rgba(255,255,255,0.9)"; ctx.stroke(); }
  const end = route.points[route.points.length - 1];
  ctx.font = "600 18px Cinzel, Georgia, serif";
  ctx.textBaseline = "middle";
  ctx.lineWidth = 5;
  ctx.strokeStyle = "rgba(0,0,0,0.7)";
  ctx.strokeText(route.label, sx(end) + 12, sy(end));
  ctx.fillStyle = "#fff";
  ctx.fillText(route.label, sx(end) + 12, sy(end));
  ctx.restore();
}
