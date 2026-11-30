/**
 * The player screen (in-person play): a window for a TV or a second monitor that shows the map open in the editor as the players see it. A battlemap: the server's
 * picture of the level on screen (lights and darkness on; GM-only things, notes and secret-door marks left out: Hub.playerPicture) and the grid. A world map (overland
 * travel): the server's picture of it with the players' names, markers, roads, realms and named waters drawn here (GM-only ones left out: playerView), the grid when
 * the map has one, and the route the DM put on it (the ruler's). A settlement: its picture and the players' names. With the fog on, black wherever the DM hasn't
 * revealed anything yet (core fog.ts). It shows the part of the map the DM sent (`player_view`) or all of it. Nothing here edits the map. Double-click: full
 * screen; G: the grid.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { type Features, type MapMeta, playerView } from "@mapmaker/core";
import { store } from "./store.ts";
import { drawMapGrid } from "./drawMapGrid.ts";
import { drawFog } from "./fogDraw.ts";
import { drawFeatures, loadLabelFonts } from "./drawFeatures.ts";
import { drawCityNames } from "./drawCityNames.ts";
import { withWaterLabels } from "./waterUi.ts";
import { drawPlayerRoute } from "./revealUi.tsx";

/** What the picture is made from (not the reveals: revealing needs no new picture; on a world map or settlement not the names, places, roads or realms either, drawn here). */
function pictureSignature(f: Features, meta: MapMeta, level: string | undefined): string {
  if (meta.kind === "battle") {
    const { reveals: _r, ...rest } = f;
    const { fog: _fog, ...look } = meta.battle ?? {};
    return `${meta.id}:${level ?? ""}:${JSON.stringify(look)}:${JSON.stringify(rest)}`;
  }
  const { reveals: _r, places: _p, labels: _l, lines: _n, realms: _rl, realmCells: _rc, waterNames: _w, trace: _t, ...drawn } = f;
  return `${meta.id}:${JSON.stringify({ climate: meta.climate, sea: meta.seaLevel, style: meta.style, city: meta.city })}:${JSON.stringify(drawn)}`;
}

/** The map's size in its own units (squares, map px, metres). */
function sizeOf(meta: MapMeta): { w: number; h: number } | null {
  if (meta.kind === "battle") return meta.battle ? { w: meta.battle.squaresX, h: meta.battle.squaresY } : null;
  if (meta.kind === "city") return meta.city ? { w: meta.city.widthM, h: meta.city.heightM } : null;
  return { w: meta.width, h: meta.height };
}

export function PlayerScreen() {
  const s = useSyncExternalStore(store.subscribe, store.getState);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [floorVer, setFloorVer] = useState(0);
  const [grid, setGrid] = useState(true);
  const [idle, setIdle] = useState(false);
  const [fonts, setFonts] = useState(0);
  useEffect(() => { document.title = "Dragon Drop: player screen"; store.connect(); void loadLabelFonts().then(() => setFonts((n) => n + 1)); }, []);
  useEffect(() => store.onPatch(() => setFloorVer((n) => n + 1)), []);
  const meta = s.meta, size = meta ? sizeOf(meta) : null;
  const sig = meta && size ? pictureSignature(s.features, meta, s.levels?.active) : "";
  // the picture: asked for again a moment after what it shows changed (a world map's picture waits for its climate and rivers on the server)
  useEffect(() => {
    if (!size) { setImg(null); return; }
    let gone = false;
    const t = window.setTimeout(() => {
      const next = new Image();
      next.src = `/api/player.jpg?v=${Date.now()}`;
      next.decode().then(() => { if (!gone) setImg(next); }).catch(() => { /* (the map changed meanwhile: the next change asks again) */ });
    }, 700);
    return () => { gone = true; window.clearTimeout(t); };
  }, [sig, floorVer, meta?.id, s.derivedVersion]); // eslint-disable-line react-hooks/exhaustive-deps
  // keys and the mouse: G the grid, a double-click full screen; the pointer hides when still
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key.toLowerCase() === "g") setGrid((g) => !g); if (e.key === "F11") { e.preventDefault(); void toggleFull(); } };
    let t = 0;
    const move = () => { setIdle(false); window.clearTimeout(t); t = window.setTimeout(() => setIdle(true), 2500); };
    window.addEventListener("keydown", key);
    window.addEventListener("pointermove", move);
    move();
    return () => { window.removeEventListener("keydown", key); window.removeEventListener("pointermove", move); window.clearTimeout(t); };
  }, []);
  // drawing
  useEffect(() => {
    const draw = () => {
      const cv = canvasRef.current, wrap = wrapRef.current;
      if (!cv || !wrap) return;
      const dpr = window.devicePixelRatio || 1, W = wrap.clientWidth, H = wrap.clientHeight;
      if (W < 1 || H < 1) return;
      if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
      const ctx = cv.getContext("2d")!;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, W, H);
      if (!meta || !size || !img) return;
      const r = s.playerRect ?? { x: 0, y: 0, w: size.w, h: size.h };
      const scale = Math.min(W / r.w, H / r.h), ox = (W - r.w * scale) / 2 - r.x * scale, oy = (H - r.h * scale) / 2 - r.y * scale;
      const fit = Math.min(W / size.w, H / size.h);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, ox, oy, size.w * scale, size.h * scale);
      const spec = meta.kind === "battle" ? meta.battle : undefined;
      if (spec) {
        if (grid && spec.gridType !== "none") {
          drawMapGrid(ctx, { type: spec.gridType, sizeMi: spec.feetPerSquare / 5280, orient: "pointy", opacity: 0.35 },
            { scale: scale / spec.sub, ox, oy, mapWidth: meta.width, mapHeight: meta.height, kmPerPx: meta.kmPerPx }, W, H);
        }
      } else if (meta.kind === "city" && meta.city) {
        drawCityNames(ctx, playerView(s.features), { scale, ox, oy, widthM: meta.city.widthM, fitScale: fit, W, H });
      } else {
        if (grid) drawMapGrid(ctx, meta.grid, { scale, ox, oy, mapWidth: meta.width, mapHeight: meta.height, kmPerPx: meta.kmPerPx }, W, H);
        drawFeatures(ctx, playerView(withWaterLabels(s.features, s.water)), { scale, ox, oy, mapWidth: meta.width, fitScale: fit }, null);
      }
      const fogOn = spec ? spec.fog : meta.fog;
      if (fogOn) drawFog(ctx, s.features.reveals, { scale, ox, oy }, W, H, 1, spec ? Math.max(2, scale * 0.15) : Math.max(3, Math.min(W, H) * 0.008));
      if (!spec) drawPlayerRoute(ctx, s.playerRoute, { scale, ox, oy });
    };
    draw();
    const ro = new ResizeObserver(draw);
    if (wrapRef.current) ro.observe(wrapRef.current);
    return () => ro.disconnect();
  });
  void fonts;
  return (
    <div ref={wrapRef} className={`player-screen${idle ? " idle" : ""}`} onDoubleClick={() => void toggleFull()} data-testid="player-screen">
      <canvas ref={canvasRef} data-testid="player-canvas" />
      {!size && <div className="player-wait">{s.connected ? "Waiting for the DM to open a map…" : "Connecting…"}</div>}
      {size && !img && <div className="player-wait">Drawing the map…</div>}
      <div className="player-hint" data-testid="player-hint">{inApp ? "Esc: leave full screen · F11: full screen · Alt+F4: close · G: grid" : "Double-click: full screen · Esc: leave it · G: grid"}</div>
    </div>
  );
}

/** In the Windows app the player screen is a window of its own (full screen on a second display), with keys of its own (main.cjs); elsewhere a browser tab. */
const inApp = typeof navigator !== "undefined" && /Electron\//.test(navigator.userAgent);

async function toggleFull() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch { /* (a browser may refuse) */ }
}
