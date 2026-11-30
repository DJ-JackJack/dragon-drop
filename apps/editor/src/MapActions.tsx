/**
 * Buttons for what only the AI could do before (docs/WITHOUT-AI.md; the person, 2026-11-30: "made accessible without ai assistance where possible"), each in the tool
 * or panel it belongs with: the sea level (the Land and Water tools), weathering (the Smooth tool, and an area's Make it row), land, hilly land and sea in a selected area,
 * putting back an area's land from a checkpoint, reefs across straits and along outer coasts (the Roads tool's Reef), copying from another map (Other maps), draining a
 * lake (the Rivers tool, Check my map) and a settlement street lined with houses (the street's panel). Each is one undo step and the same core code as the AI's tool.
 */
import { useState, useSyncExternalStore } from "react";
import {
  type Copyable, type MapDoc, type MapMeta, type MapStreet, type ProjectInfo, type SelectableShape, type StreetCharacterId,
  AREA_LAND_WANDER, cleanBuilding, findOuterCoasts, findStraits, fromM, gazetteerTable, lenUnit, newFeatureId, planFrontage, reefsAcrossStraits, reefsAlongCoasts, selectionShape, toM,
} from "@mapmaker/core";
import { downloadBlob } from "./exportMap.ts";
import { confirmBox } from "./dialogs.tsx";
import type { LineAction } from "./lineUi.ts";
import { roofChoiceFor } from "./roofAssetsClient.ts";
import { sendCityFeatures } from "./cityUi.ts";
import { store } from "./store.ts";
import { useMapUnits } from "./units.tsx";
import { whereFocus, whereSize } from "./whereUi.ts";

const seed = () => Math.floor(Math.random() * 2 ** 31);

/** The Land and Water tools' sea level: every coast moves at once (raise it to flood the lowlands, lower it to bare the shallows). */
export function SeaLevelBox() {
  const meta = useSyncExternalStore(store.subscribe, () => store.getState().meta);
  const u = useMapUnits();
  if (!meta) return null;
  const set = (v: number) => {
    // (to the centimetre, not the whole metre: 300 ft kept as 91 m read back as 299 ft, found trying 0.1.17)
    const m = Math.round(toM(v, u) * 100) / 100;
    if (Number.isFinite(m) && Math.abs(m - meta.seaLevel) >= 0.005) store.send({ t: "cmd", cmd: { op: "set_sea_level", levelM: m }, label: `Sea level: ${Math.round(v).toLocaleString()} ${lenUnit(u)}` });
  };
  return (
    <label className="field" title="Raise the sea to flood the lowlands, lower it to bare the shallows: every coast moves at once (one undo step). Press Enter to set it.">Sea level
      <input key={`${meta.id}:${meta.seaLevel}:${u}`} type="number" step={u === "metric" ? 10 : 25} defaultValue={Math.round(fromM(meta.seaLevel, u))} style={{ width: 76 }} data-testid="sea-level"
        onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} onBlur={(e) => e.target.value !== "" && set(Number(e.target.value))} /> {lenUnit(u)}
    </label>
  );
}

/** The Smooth tool's bigger brother: erosion over the whole map (water carves valleys on its way down, ridges sharpen). */
export function WeatherMapButton() {
  const go = async () => {
    if (!(await confirmBox("Weather the whole map? Water carves valleys on its way down and the ridges sharpen, everywhere (to weather one part, select it with Select area and press Weather it). On a big map it takes a few seconds; Undo takes it back.", "Weather it"))) return;
    store.send({ t: "cmd", cmd: { op: "erode", params: { strength: 0.5, passes: 4 } }, label: "Weather the whole map" });
  };
  return <button onClick={() => void go()} title="Erosion over the whole map: valleys carved by water, ridges sharpened (one undo step)" data-testid="weather-map">Weather the whole map…</button>;
}

/** The settings beside an area's Make it buttons: how high new land rises. Kept on this computer. */
interface AreaMakeSettings { heightM: number }
const AREA_KEY = "dd.areaMake";
let areaMakeState: AreaMakeSettings = (() => {
  try { const v = JSON.parse(localStorage.getItem(AREA_KEY) ?? "null") as Partial<AreaMakeSettings> | null; if (v && typeof v.heightM === "number" && v.heightM > 0) return { heightM: v.heightM }; } catch { /* (the usual) */ }
  return { heightM: 250 };
})();
const areaSubs = new Set<() => void>();
const areaMake = {
  get: () => areaMakeState,
  set(p: Partial<AreaMakeSettings>) { areaMakeState = { ...areaMakeState, ...p }; try { localStorage.setItem(AREA_KEY, JSON.stringify(areaMakeState)); } catch { /* (this session only) */ } for (const f of areaSubs) f(); },
  subscribe(f: () => void) { areaSubs.add(f); return () => { areaSubs.delete(f); }; },
};

/** A world map's Make it buttons for a selected area (or a selected climate region): land, hilly land, sea, weathering. The selection stays, so one can follow another. */
export function worldAreaActions(shape: SelectableShape): LineAction[] {
  const land = (relief: number, label: string) => store.send({
    t: "cmd", label, cmd: { op: "add_landmass", params: { shape, heightM: areaMake.get().heightM, coastRoughness: 0.5, wander: AREA_LAND_WANDER, ...(relief && { relief }), seed: seed() } },
  });
  return [
    { id: "land", label: "Land", keep: true, title: "New land inside the area: a natural ragged coast, a shallow shelf round it, gently domed (one undo step)", run: () => land(0, "Land in the selected area") },
    { id: "hills", label: "Hilly land", keep: true, title: "New land inside the area that rises and falls: rolling uplands, hills and dales (one undo step)", run: () => land(0.6, "Hilly land in the selected area") },
    { id: "sea", label: "Sea", keep: true, title: "The land inside the area becomes sea: shallow at the new shore, deeper toward the middle (one undo step)", run: () => store.send({ t: "cmd", label: "Sea in the selected area", cmd: { op: "sculpt", params: { mode: "water", shape, amountM: 120, falloff: 0.5 } } }) },
    { id: "weather", label: "Weather it", keep: true, title: "Erosion inside the area, with a soft edge: valleys carved by water, ridges sharpened; nothing outside changes (one undo step)", run: () => store.send({ t: "cmd", label: "Weather the selected area", cmd: { op: "erode", params: { area: shape, strength: 0.5, passes: 4 } } }) },
  ];
}

/** Beside an area's Make it buttons: how high new land rises, and putting back the area's land as it was in a checkpoint. */
export function AreaMakeOptions({ shape }: { shape: SelectableShape }) {
  const o = useSyncExternalStore(areaMake.subscribe, areaMake.get);
  const cps = useSyncExternalStore(store.subscribe, () => store.getState().checkpoints);
  const u = useMapUnits();
  const [cp, setCp] = useState("");
  const chosen = cp && cps.some((c) => c.name === cp) ? cp : cps.length ? cps[cps.length - 1].name : "";
  return (
    <span className="sel-make-opts">
      <label className="field" title="How high new land rises inland (Land and Hilly land)">Land height
        <input key={`${o.heightM}:${u}`} type="number" min={1} step={u === "metric" ? 10 : 25} defaultValue={Math.round(fromM(o.heightM, u))} style={{ width: 64 }} data-testid="area-land-height"
          onBlur={(e) => { const v = Number(e.target.value); if (Number.isFinite(v) && v > 0) areaMake.set({ heightM: Math.max(5, Math.min(3000, Math.round(toM(v, u)))) }); }} /> {lenUnit(u)}
      </label>
      {cps.length > 0 && (
        <span className="field" title="Put the land inside the area back as it was in a checkpoint, blended in at the edge; the places, labels and the rest stay as they are now (one undo step)">Put back the land from
          <select value={chosen} onChange={(e) => setCp(e.target.value)} data-testid="area-restore-from">
            {[...cps].reverse().map((c) => <option key={c.file} value={c.name}>{c.name}</option>)}
          </select>
          <button onClick={() => chosen && store.send({ t: "restore_area", checkpoint: chosen, area: shape })} data-testid="area-restore">Put back</button>
        </span>
      )}
    </span>
  );
}

/** The Roads tool, drawing reefs: reefs found for you across the straits of a ring of islands, or along its outer coasts. */
export function ReefButtons() {
  const add = (where: "straits" | "coasts") => {
    const st = store.getState(), m = st.meta, hf = store.heights;
    if (!m || !hf) return;
    const sel = st.selection, centre = sel?.kind === "point" ? ([sel.x, sel.y] as [number, number]) : undefined;
    const newId = () => newFeatureId("m");
    if (where === "straits") {
      const r = findStraits(hf, m.seaLevel, m.kmPerPx, { ...(centre && { centre }) });
      if (!r.straits.length) { store.note("No ring of islands found round the middle of the land. Click the middle of the ring with Select area, then try again.", 8000); return; }
      const lines = reefsAcrossStraits(r, { newId });
      store.send({ t: "cmd", cmd: { op: "features", patch: { upsertLines: lines } }, label: `Add ${lines.length} reef${lines.length === 1 ? "" : "s"} across the straits` });
      return;
    }
    const shape = sel && sel.kind !== "point" && sel.kind !== "line" ? selectionShape(sel, st.features) : null;
    const clear = !shape ? [] : shape.type === "circle" ? [{ circle: [shape.x, shape.y, shape.r] as [number, number, number] }]
      : shape.type === "rect" ? [{ polygon: [[shape.x, shape.y], [shape.x + shape.w, shape.y], [shape.x + shape.w, shape.y + shape.h], [shape.x, shape.y + shape.h]] as [number, number][] }]
      : [{ polygon: shape.points.map((p) => [p[0], p[1]] as [number, number]) }];
    const pieces = findOuterCoasts(hf, m.seaLevel, m.kmPerPx, { ...(centre && { centre }), clear });
    if (!pieces.length) { store.note("No outer coast found (no ring of islands). Click the middle of the ring with Select area, then try again.", 8000); return; }
    const lines = reefsAlongCoasts(pieces, { newId });
    store.send({ t: "cmd", cmd: { op: "features", patch: { upsertLines: lines } }, label: `Add reefs along the outer coasts (${lines.length} stretch${lines.length === 1 ? "" : "es"})` });
  };
  return (
    <>
      <button onClick={() => add("straits")} data-testid="reefs-straits" title="An archipelago's ring of islands: a reef across each strait, coast to coast (one undo step). The ring is found round the middle of the land, or round a point you selected.">Reefs across the straits</button>
      <button onClick={() => add("coasts")} data-testid="reefs-coasts" title="Reefs a little out to sea along the ring islands' coasts that face the open ocean (one undo step). A selected area is left clear, for a home island whose coast stays open.">Reefs along the outer coasts</button>
    </>
  );
}

const COPY_WHAT: { id: Copyable; label: string }[] = [
  { id: "terrain", label: "The land" }, { id: "climate", label: "Climate settings" }, { id: "regions", label: "Climate regions" }, { id: "places", label: "Places" },
  { id: "labels", label: "Labels" }, { id: "lines", label: "Roads and borders" }, { id: "sources", label: "River sources" }, { id: "water_names", label: "River and lake names" },
];

/** Other maps: copy the land and the things on another world map into this one (a copy and its original, two maps of the same size, or a detail map and its world map). */
export function CopyFromMap({ meta, others }: { meta: MapMeta; others: ProjectInfo[] }) {
  const worlds = others.filter((p) => !p.kind || p.kind === "world");
  const sel = useSyncExternalStore(store.subscribe, () => store.getState().selection);
  const [from, setFrom] = useState("");
  const [what, setWhat] = useState<Copyable[]>(["terrain"]);
  const [inArea, setInArea] = useState(true);
  if (!worlds.length) return null;
  const area = sel && sel.kind === "area" ? sel.shape : null;
  const src = worlds.find((p) => p.id === from);
  const go = async () => {
    if (!src || !what.length) return;
    const list = COPY_WHAT.filter((w) => what.includes(w.id)).map((w) => w.label.toLowerCase()).join(", ");
    const where = area && inArea ? " inside the selected area" : "";
    if (!(await confirmBox(`Copy ${list} from "${src.name}" into "${meta.name}"${where}? What is copied replaces what is there (things keep their ids, so copying again replaces them). Undo takes it back.`, "Copy"))) return;
    store.send({ t: "copy_from_map", map: src.id, what, ...(area && inArea && { area }) });
  };
  return (
    <div className="copy-from" data-testid="copy-from-map">
      <label className="field" title="Copy from a map that lies over this one: its original or a copy, a map of the same size, or this map's world map (or a detail map of it)">Copy from
        <select value={from} onChange={(e) => setFrom(e.target.value)} data-testid="copy-from-select">
          <option value="">(another world map)</option>
          {worlds.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      {src && (
        <>
          <div className="copy-what">
            {COPY_WHAT.map((w) => (
              <label key={w.id} className="check"><input type="checkbox" checked={what.includes(w.id)} onChange={(e) => setWhat(e.target.checked ? [...what, w.id] : what.filter((x) => x !== w.id))} data-testid={`copy-what-${w.id}`} /> {w.label}</label>
            ))}
          </div>
          {area && <label className="check"><input type="checkbox" checked={inArea} onChange={(e) => setInArea(e.target.checked)} data-testid="copy-in-area" /> Only inside the selected area</label>}
          <div className="row"><button onClick={() => void go()} disabled={!what.length} data-testid="copy-from-go">Copy…</button></div>
        </>
      )}
    </div>
  );
}

/** The Rivers tool's lake: drain it, with a way out through its lowest rim, or filled into a shallow bowl. */
export function DrainLakeButtons({ x, y, onDone }: { x: number; y: number; onDone?: () => void }) {
  const go = (mode: "outlet" | "fill") => { store.send({ t: "drain_lake", x, y, mode }); onDone?.(); };
  return (
    <div className="row" data-testid="drain-lake">
      <button onClick={() => go("outlet")} title="Cut a way out through the lake's lowest rim (a small gorge), so its water runs off (one undo step)" data-testid="drain-outlet">Drain it: a way out</button>
      <button onClick={() => go("fill")} title="Raise the lake's bed into a shallow bowl that holds no lake (one undo step)" data-testid="drain-fill">Fill it in</button>
    </div>
  );
}

const CHARACTER_NAMES: Record<StreetCharacterId, string> = { dense: "Dense: terraced, with shops", town: "Town: side by side, small yards", village: "Village: cottages with gardens", farm: "Farms: far apart" };

/** A settlement street's panel: line it (or several) with buildings that face it and follow its curves, in a character (the same planner as the AI's line_streets). */
export function LineWithHouses({ streets }: { streets: MapStreet[] }) {
  const [character, setCharacter] = useState<StreetCharacterId>("town");
  const [sides, setSides] = useState<"both" | "left" | "right">("both");
  const go = () => {
    const st = store.getState(), m = st.meta, hf = store.heights;
    if (!m?.city || !hf) return;
    const doc = { meta: m, height: hf, features: st.features } as unknown as MapDoc;
    const plan = planFrontage(doc, streets, { character, ...(streets.length === 1 && { sides }), seed: seed() });
    if (!plan.buildings.length) { store.note("No building fitted along it: water, steep ground, other streets, buildings or woods are in the way. Try another character or side.", 8000); return; }
    const added = plan.buildings.flatMap((b) => {
      const id = newFeatureId("b"), pic = roofChoiceFor(b.roof, id);
      const c = cleanBuilding({ id, points: b.points, roof: b.roof, kind: b.kind, ...(pic && { asset: pic.asset, tile: pic.tile }) }, m.city!);
      return "error" in c ? [] : [c];
    });
    const what = streets.length === 1 ? (streets[0].name ?? "the street") : `${streets.length} streets`;
    sendCityFeatures({ upsertBuildings: added }, `Line ${what} with ${added.length} buildings`);
  };
  return (
    <div className="line-houses" data-testid="city-line-houses">
      <label className="field" title="Buildings that face the street and follow its curves, varied in width, depth, gaps and roofs; water, steep ground, other streets, buildings and woods are left free">Line {streets.length === 1 ? "it" : "them"} with houses
        <select value={character} onChange={(e) => setCharacter(e.target.value as StreetCharacterId)} data-testid="city-line-character">
          {(Object.keys(CHARACTER_NAMES) as StreetCharacterId[]).map((k) => <option key={k} value={k}>{CHARACTER_NAMES[k]}</option>)}
        </select>
      </label>
      {streets.length === 1 && (
        <label className="field" title="Left and right as you go along the street from where it was started">Sides
          <select value={sides} onChange={(e) => setSides(e.target.value as typeof sides)} data-testid="city-line-sides">
            <option value="both">Both sides</option><option value="left">Left side</option><option value="right">Right side</option>
          </select>
        </label>
      )}
      <div className="row"><button onClick={go} data-testid="city-line-houses-go">Line with houses</button></div>
    </div>
  );
}

/** The Export dialog's gazetteer: every named place as a table (Markdown text), in the map's units (core gazetteerTable, the same as the AI's export_gazetteer). */
export function GazetteerButton({ meta }: { meta: MapMeta }) {
  const places = useSyncExternalStore(store.subscribe, () => store.getState().features.places);
  const u = useMapUnits();
  const go = () => {
    const table = gazetteerTable(places, meta.kmPerPx, u);
    const name = meta.name.replace(/[^\w\- ]+/g, "").trim() || "map";
    downloadBlob(new Blob([`# ${meta.name}: gazetteer\n\n${table}\n`], { type: "text/markdown" }), `${name} gazetteer.md`);
  };
  return (
    <p className="row">
      <button onClick={go} disabled={!places.length} data-testid="export-gazetteer" title="Every named place as a table: its kind, where it is and your notes (a Markdown text file, to read or paste into your own notes)">Download the gazetteer</button>
      <span className="muted">{places.length ? `${places.length} place${places.length === 1 ? "" : "s"}, as a text table` : "No places yet"}</span>
    </p>
  );
}

/** A reference picture next to the map as it is now (the AI's compare_to_reference, side by side; Trace over map lays it over the map instead). */
export function SideBySide({ meta, picture, name, onClose }: { meta: MapMeta; picture: string; name: string; onClose: () => void }) {
  const [at] = useState(() => Date.now());
  return (
    <div className="modal-back" onMouseDown={onClose} onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div className="modal side-by-side" role="dialog" aria-modal="true" data-testid="ref-side-dialog" onMouseDown={(e) => e.stopPropagation()}>
        <h2>{name} beside the map</h2>
        <div className="side-pair">
          <figure><img src={picture} alt={name} /><figcaption className="muted">{name}</figcaption></figure>
          <figure><img src={`/api/projects/${encodeURIComponent(meta.id)}/picture.jpg?max=1200&v=${at}`} alt={meta.name} data-testid="ref-side-map" /><figcaption className="muted">{meta.name}, as it is now</figcaption></figure>
        </div>
        <p className="muted">To lay the picture over the map instead, see-through, and line it up: Trace over map.</p>
        <div className="row end"><button className="primary" onClick={onClose} autoFocus data-testid="ref-side-close">Close</button></div>
      </div>
    </div>
  );
}

/** Other maps: where this map lies on a map it is linked to (the AI's where_on_map), and opening that map there. */
export function WhereItLies({ meta, projects }: { meta: MapMeta; projects: ProjectInfo[] }) {
  const where = useSyncExternalStore(store.subscribe, () => store.getState().where);
  const u = useMapUnits(); // (before the return below: a hook after it crashed the editor when a map with a link opened in place of one without)
  const links = [meta.parent, meta.origin, meta.copiedFrom].flatMap((l) => (l && projects.some((p) => p.id === l.id) ? [{ id: l.id, name: l.name }] : []));
  const seen = new Set<string>(), linked = links.filter((l) => !seen.has(l.id) && seen.add(l.id));
  if (!linked.length) return null;
  const r1 = (n: number) => (Math.abs(n) >= 100 ? Math.round(n) : Math.round(n * 10) / 10).toLocaleString();
  const open = (w: NonNullable<typeof where>) => {
    const f = whereFocus(w.rect, w.middle, w.units);
    store.pendingFocus = { map: w.map, box: f.box, ...(f.select && { select: f.select }) };
    store.send({ t: "open_project", id: w.map });
  };
  return (
    <div className="where-lies" data-testid="where-lies">
      {linked.map((l) => {
        const w = where && where.map === l.id ? where : null;
        return (
          <div key={l.id} className="where-row">
            <button onClick={() => store.send({ t: "where_on_map", map: l.id })} title={`Where ${meta.name} lies on ${l.name}`} data-testid="where-ask">Where it lies on {l.name}</button>
            {w && (
              <p className="muted" data-testid="where-answer">
                Its middle is at {r1(w.middle.x)}, {r1(w.middle.y)} ({w.units}) on {w.name}; it covers {whereSize(meta, w.rect, w.units, u)}{w.inside ? "" : ", partly off that map"}.{" "}
                <button className="link" onClick={() => open(w)} data-testid="where-open">Open {w.name} there</button>
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
