import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { groundCtl } from "./groundUi.ts";
import { realmCtl } from "./realmUi.ts";
import { type ChangeEntry, LAND_STARTS, type LandStart, citySizeForPlace, placeKind, selectionFromIds, type Features, type LabelKind, type LineKind, type MapMeta, type PlaceType, type Rect, type RefInfo, type SelectableShape, type SelectedFeatureKind, lineLengthKm, selectionShape, planRegional, MI_PER_KM, distUnit, distWord, fmtLen, fmtTable, fromFt, fromKm, fromM, lenUnit, lenWord, toFt, toKm, toM, unitsFor } from "@mapmaker/core";
import { SketchDialog } from "./SketchDialog.tsx";
import { PICTURE_RULE, References } from "./References.tsx";
import { onBeforeCopy, onBeforePaste, onCopyEvent, onPasteEvent } from "./clipboard.ts";
import { traceCtl } from "./trace.ts";
import { Brand } from "./Brand.tsx";
import { type RightTab, RightPanel, defaultTab } from "./RightPanel.tsx";
import { OtherMaps } from "./CompareMaps.tsx";
import { DesktopSettings, SETTINGS_TABS } from "./DesktopSettings.tsx";
import { MapUnitsChoice, unitsNow, useUnitsPref } from "./units.tsx";
import { AssetPanel } from "./AssetPanel.tsx";
import { CityView } from "./CityView.tsx";
import { CityInspector, CitySummary, CityToolBar } from "./CityPanels.tsx";
import { CITY_TOOL_DEFS, CITY_TOOL_GROUPS, type CityUi, cityViewBox, defaultCityUi, isLandBrush } from "./cityUi.ts";
import { BATTLE_TOOLS, BATTLE_TOOL_GROUPS, BattleInspector, BattleKey, BattleSettings, BattleToolBar, BattleView, type BattleUi, defaultBattleUi } from "./Battle.tsx";
import { ToolRail } from "./ToolRail.tsx";
import { ObjectsList } from "./ObjectsList.tsx";
import { type RiverMode, WorldToolBar } from "./WorldToolBar.tsx";
import { WaterNameBox, WaterSection } from "./WaterPanel.tsx";
import type { WaterPick } from "./waterUi.ts";
import type { RiverSize } from "@mapmaker/core";
import { type AreaShape, type Brush, type Tool, MapView, worldViewBox } from "./MapView.tsx";
import { PlayerScreenBox } from "./revealUi.tsx";
import { cityLineActions, worldLineActions } from "./lineUi.ts";
import { LineMakeOptions } from "./LineMakeOptions.tsx";
import { AreaMakeOptions, worldAreaActions } from "./MapActions.tsx";
import { NotesPanel } from "./MapNotes.tsx";
import { focusBus } from "./focusBus.ts";
import { recallTool, rememberTool } from "./viewMemory.ts";
import { FindAnything } from "./FindAnything.tsx";
import { CheckMapBox } from "./CheckMap.tsx";
import { PrepPackBox } from "./PrepPack.tsx";
import { type ToolDef, TOOL_GROUPS } from "./toolDefs.ts";
import { ShortcutHelp } from "./ShortcutHelp.tsx";
import { SelectionBar } from "./SelectionBar.tsx";
import { useAssist } from "./useAssist.ts";
import { ask, confirmBox, DialogHost, notice } from "./dialogs.tsx";
import { AskBox } from "./AskBox.tsx";
import { capital, forAssistant, useAssistantName } from "./assistantName.ts";
import { regionSummary } from "./drawRegions.ts";
import { ClimatePanel, ExtrasPanel, GridPanel, GroundLegend, Inspector } from "./Panels.tsx";
import { type AppState, store } from "./store.ts";

const TOOLS: ToolDef[] = TOOL_GROUPS.flatMap((g) => g.tools);
function featureKindOf(f: Features, id: string): SelectedFeatureKind | null {
  if (f.places.some((p) => p.id === id)) return "place";
  if (f.labels.some((l) => l.id === id)) return "label";
  if (f.lines?.some((l) => l.id === id)) return "line";
  if (f.regions?.some((r) => r.id === id)) return "region";
  if (f.sources?.some((x) => x.id === id)) return "source";
  if (f.waterNames?.some((x) => x.id === id)) return "water";
  return null;
}

/** Does the open map have any land? (A quick sample, for wording in dialogs.) */
function mapHasLand(): boolean {
  const hf = store.heights, m = store.getState().meta;
  if (!hf || !m) return false;
  for (let i = 0; i < hf.data.length; i += 37) if (hf.data[i] > m.seaLevel) return true;
  return false;
}

export function App() {
  const s = useSyncExternalStore(store.subscribe, store.getState);
  useAssistantName(); // (the words that name the assistant follow a change in Settings)
  const [tool, setTool] = useState<Tool>("pan");
  const toolRef = useRef(tool);
  toolRef.current = tool;
  const [brush, setBrush] = useState<Brush>({ radius: 12, strength: 0.5 });
  const [showGrid, setShowGrid] = useState(false);
  const [hillshade, setHillshade] = useState(true);
  // soft pixels when zoomed in (the default), or crisp blocks; remembered
  const [smooth, setSmoothState] = useState(() => { try { return localStorage.getItem("dd.smoothZoom") !== "0"; } catch { return true; } });
  const setSmooth = (on: boolean) => { setSmoothState(on); try { localStorage.setItem("dd.smoothZoom", on ? "1" : "0"); } catch { /* private window */ } };
  // how big names and markers are drawn (a multiplier; remembered)
  const [labelSize, setLabelSizeState] = useState(() => { try { const n = Number(localStorage.getItem("dd.labelSize")); return n >= 0.4 && n <= 1.6 ? n : 1; } catch { return 1; } });
  const setLabelSize = (n: number) => { setLabelSizeState(n); try { localStorage.setItem("dd.labelSize", String(n)); } catch { /* private window */ } };
  const [showRivers, setShowRivers] = useState(true);
  const [showRegions, setShowRegions] = useState(true);
  // the labels and place names, and the place markers, can be hidden to see the land (remembered)
  const [showLabels, setShowLabelsState] = useState(() => { try { return localStorage.getItem("dd.showLabels") !== "0"; } catch { return true; } });
  const setShowLabels = (on: boolean) => { setShowLabelsState(on); try { localStorage.setItem("dd.showLabels", on ? "1" : "0"); } catch { /* private window */ } };
  const [showMarkers, setShowMarkersState] = useState(() => { try { return localStorage.getItem("dd.showMarkers") !== "0"; } catch { return true; } });
  const [showRealms, setShowRealmsState] = useState(() => { try { return localStorage.getItem("dd.showRealms") !== "0"; } catch { return true; } });
  const setShowRealms = (on: boolean) => { setShowRealmsState(on); try { localStorage.setItem("dd.showRealms", on ? "1" : "0"); } catch { /* private window */ } };
  const setShowMarkers = (on: boolean) => { setShowMarkersState(on); try { localStorage.setItem("dd.showMarkers", on ? "1" : "0"); } catch { /* private window */ } };
  const [lineKind, setLineKind] = useState<LineKind>("road");
  const [lineAuto, setLineAuto] = useState(true);
  // a road being routed by the server: show progress until it arrives (or fails)
  const [routingId, setRoutingId] = useState<string | null>(null);
  useEffect(() => { if (routingId && s.features.lines?.some((l) => l.id === routingId)) setRoutingId(null); }, [s.features, routingId]);
  useEffect(() => setRoutingId(null), [s.error]);
  const onRouting = useCallback((id: string) => setRoutingId(id), []);
  const [areaShape, setAreaShape] = useState<AreaShape>("rect");
  // the River tool: naming and selecting, or starting a river (and how big); a picked river or lake with no name waits in a box for one
  const [riverMode, setRiverMode] = useState<RiverMode>("add");
  const [riverSize, setRiverSize] = useState<RiverSize>("river");
  const [waterPick, setWaterPick] = useState<WaterPick | null>(null);
  // what is selected lives in the store (the server shares it with Claude); an id that isn't on the map yet (just created) waits here until it arrives
  const [pendingId, setPendingId] = useState<string | null>(null);
  const selectedId = s.selection?.kind === "feature" ? s.selection.id : pendingId;
  const [placeType, setPlaceType] = useState<PlaceType>("town");
  const [labelKind, setLabelKind] = useState<LabelKind>("region");
  const onSelect = useCallback((id: string | null) => {
    const st = store.getState();
    if (!id) {
      setPendingId(null);
      if (st.selection?.kind === "feature") store.setSelection(null);
      return;
    }
    const kind = featureKindOf(st.features, id);
    if (kind) { setPendingId(null); store.setSelection({ kind: "feature", featureKind: kind, id }); }
    else setPendingId(id);
  }, []);
  useEffect(() => {
    if (!pendingId) return;
    const kind = featureKindOf(s.features, pendingId);
    if (kind) { setPendingId(null); store.setSelection({ kind: "feature", featureKind: kind, id: pendingId }); }
  }, [s.features, pendingId]);
  const onArea = useCallback((shape: SelectableShape) => { setPendingId(null); store.setSelection({ kind: "area", shape }); }, []);
  const onLine = useCallback((points: [number, number][]) => { setPendingId(null); store.setSelection({ kind: "line", points }); }, []);
  const onPoint = useCallback((x: number, y: number) => {
    const m = store.getState().meta;
    if (!m || x < 0 || y < 0 || x > m.width || y > m.height) return;
    setPendingId(null);
    store.setSelection({ kind: "point", x, y });
  }, []);
  const clearSelection = useCallback(() => { setPendingId(null); if (store.getState().selection) store.setSelection(null); }, []);
  // a named river or lake is selected (Claude sees it with get_selection); one with no name is pointed at (the point on it) and a box asks for a name
  const onWaterPick = useCallback((p: WaterPick) => {
    if (p.named) { onSelect(p.named.id); setWaterPick(null); return; }
    setPendingId(null);
    store.setSelection({ kind: "point", x: p.x, y: p.y });
    setWaterPick(p);
  }, [onSelect]);
  useEffect(() => setWaterPick(null), [s.meta?.id]);
  const style = s.meta?.style ?? "painted";
  const isBattle = s.meta?.kind === "battle";
  const isCity = s.meta?.kind === "city";
  const isWorld = !isBattle && !isCity;
  // Other maps' "Open it there": once that map is open, bring the box into view (and on a world map select it)
  useEffect(() => {
    const p = store.pendingFocus, id = s.meta?.id;
    if (!p || !id || p.map !== id) return;
    store.pendingFocus = null;
    const t = setTimeout(() => {
      if (p.select) store.setSelection(p.select);
      focusBus.show(p.box);
    }, 400);
    return () => clearTimeout(t);
  }, [s.meta?.id]);
  // (a selected area, or a selected climate region: the selection bar's Make it for an area)
  const selArea = isWorld && s.selection && s.selection.kind !== "line" && s.selection.kind !== "point" ? selectionShape(s.selection, s.features) : null;
  const [cui, setCui] = useState<CityUi>(defaultCityUi);
  const onCui = useCallback((p: Partial<CityUi>) => setCui((c) => ({ ...c, ...p })), []);
  useEffect(() => setCui((c) => (c.selected.length ? { ...c, selected: [] } : c)), [s.meta?.id]);
  const [bui, setBui] = useState<BattleUi>(defaultBattleUi);
  const onBui = useCallback((p: Partial<BattleUi>) => setBui((b) => ({ ...b, ...p })), []);
  useEffect(() => setBui((b) => (b.selected || b.multi.length ? { ...b, selected: null, multi: [] } : b)), [s.meta?.id, s.levels?.active]);
  useEffect(() => { if (isBattle && bui.tool === "prop" && !bui.asset) openAssets("objects"); }, [bui.tool]);
  // reopen each map where you left it: its tool too (viewMemory.ts; the views keep their own spot and zoom). On opening a map its own tool comes back; then
  // each change of tool is remembered for the map open (not on the opening itself, which would give the new map the old map's tool)
  const toolMapRef = useRef<string | null>(null);
  useEffect(() => {
    const id = s.meta?.id;
    if (!id || toolMapRef.current === id) return;
    toolMapRef.current = id;
    // a map with no tool of its own opens with Pan, not the last map's tool (found trying 0.1.17: a world map opened with Battlemap here still on, a click from making a battlemap)
    const t = recallTool(id) ?? "pan";
    if (s.meta?.kind === "city") { if (CITY_TOOL_DEFS.some((x) => x.id === t)) setCui((c) => ({ ...c, tool: t as CityUi["tool"] })); }
    else if (s.meta?.kind === "battle") { if (BATTLE_TOOLS.some((x) => x.id === t)) setBui((b) => ({ ...b, tool: t as BattleUi["tool"] })); }
    else if (TOOLS.some((x) => x.id === t)) setTool(t as Tool);
  }, [s.meta?.id, s.meta?.kind]);
  const toolNow = isCity ? cui.tool : isBattle ? bui.tool : tool;
  useEffect(() => { const id = toolMapRef.current; if (id && id === store.getState().meta?.id) rememberTool(id, toolNow); }, [toolNow]);
  const [newOpen, setNewOpen] = useState(false);
  const [sketchRef, setSketchRef] = useState<RefInfo | null>(null);
  // regional maps: the ones made from this map, and a note while a new one is being built
  const childMaps = s.projects.filter((p) => p.parent && p.parent.id === s.meta?.id);
  const [making, setMaking] = useState<string | null>(null);
  useEffect(() => setMaking(null), [s.meta?.id, s.error]);
  const onBattleHere = useCallback((x: number, y: number) => {
    void ask("Name for this battlemap:", "", "Make battlemap").then((name) => {
      if (!name) return;
      setMaking(name);
      store.send({ t: "create_battle_here", name, x, y });
    });
  }, []);
  // "City here": the spot (or the town clicked) waits in a small box for a name and a size
  const [cityHere, setCityHere] = useState<{ x: number; y: number; place: { name: string; type: string } | null } | null>(null);
  const onCityHere = useCallback((x: number, y: number, place: { name: string; type: string } | null) => setCityHere({ x, y, place }), []);
  const onDetailArea = useCallback((rect: Rect) => {
    const m = store.getState().meta;
    if (!m) return;
    const plan = planRegional(rect, m.width, m.height);
    if ("error" in plan) { void notice(plan.error); return; }
    const u = unitsNow(), far = (n: number) => Math.round(fromKm(n * m.kmPerPx, u)).toLocaleString();
    void ask(`Name for this regional map (about ${far(plan.rect.w)} × ${far(plan.rect.h)} ${distWord(u)}, ${plan.factor}× the detail):`, "", "Make map").then((name) => {
      if (!name) return;
      setMaking(name);
      store.send({ t: "create_regional", name, rect: plan.rect });
    });
  }, []);

  useEffect(() => {
    store.connect();
  }, []);
  // inside the desktop app: the top bar doubles as the window's title bar, and Settings is available
  const desktop = typeof window !== "undefined" ? window.dragonDrop : undefined;
  const assist = useAssist(s, !!desktop);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<string | null>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  // Ctrl+S: the server says when the map is on disk; show that for a moment
  const [savedFlash, setSavedFlash] = useState(false);
  useEffect(() => {
    if (!s.savedAt) return;
    setSavedFlash(true);
    const t = setTimeout(() => setSavedFlash(false), 2500);
    return () => clearTimeout(t);
  }, [s.savedAt]);
  const [wide, setWide] = useState(() => { try { return localStorage.getItem("dd-wide") === "1"; } catch { return false; } });
  const toggleWide = useCallback(() => setWide((w) => { try { localStorage.setItem("dd-wide", w ? "0" : "1"); } catch { /* private mode */ } return !w; }), []);
  const [rightTab, setRightTab] = useState<RightTab>(defaultTab(!!window.dragonDrop));
  // the Map panel (layers, lists, history, assets) and the Claude panel can each be hidden; both are showing by default, and the choice is remembered
  const flag = (key: string) => { try { return localStorage.getItem(key) !== "0"; } catch { return true; } };
  const [mapOpen, setMapOpenState] = useState(() => flag("dd-map-open"));
  const [claudeOpen, setClaudeOpenState] = useState(() => flag("dd-claude-open"));
  const setMapOpen = useCallback((on: boolean) => { setMapOpenState(on); try { localStorage.setItem("dd-map-open", on ? "1" : "0"); } catch { /* private window */ } }, []);
  const setClaudeOpen = useCallback((on: boolean) => { setClaudeOpenState(on); try { localStorage.setItem("dd-claude-open", on ? "1" : "0"); } catch { /* private window */ } }, []);
  const [mapTab, setMapTab] = useState<"map" | "objects" | "notes" | "history" | "assets">("map");
  const tabNow = mapTab === "assets" && !isBattle ? "map" : mapTab === "objects" && !isBattle && !isCity ? "map" : mapTab;
  // the tool rail with names under the pictures (the default), or pictures only (narrower); remembered
  const [railNames, setRailNames] = useState(() => flag("dd-rail-names"));
  const toggleRailNames = useCallback(() => setRailNames((on) => { try { localStorage.setItem("dd-rail-names", on ? "0" : "1"); } catch { /* private window */ } return !on; }), []);
  // picking something on the map shows its editor (the Map tab), unless the person is browsing assets
  const selKey = isCity ? cui.selected.join(",") : isBattle ? `${bui.selected ?? ""}|${bui.multi.join(",")}` : selectedId ?? "";
  useEffect(() => { if (selKey.replace("|", "")) setMapTab((t) => (t === "history" ? "map" : t)); }, [selKey]);
  const [assetFocus, setAssetFocus] = useState({ cat: "objects", n: 0 });
  const openAssets = useCallback((cat = "terrain") => { setAssetFocus((f) => ({ cat, n: f.n + 1 })); setMapTab("assets"); setMapOpen(true); }, [setMapOpen]);
  const onAsk = async (text: string, selection: string, locked: boolean) => {
    const r = await assist.ask(text, selection, locked);
    if (r.ok) { setRightTab("claude"); setClaudeOpen(true); } // so the DM sees the answer
    return r;
  };
  const onAskPicture = async (r: RefInfo) => {
    const text = await ask(`What should Claude do with "${r.name}"? It goes to Claude Code in the terminal panel.`, "Tell me what you see in it and how it could help this map.", "Ask Claude");
    if (!text?.trim()) return;
    const res = await assist.askPicture(r.name, text);
    if (res.ok) { setRightTab("claude"); setClaudeOpen(true); } // so the DM sees the answer
    else void notice(res.message);
  };
  useEffect(() => {
    if (!desktop) return;
    document.documentElement.classList.add("desktop", `platform-${desktop.platform}`);
  }, [desktop]);

  // Pictures dropped anywhere in the window, or pasted on the map, become references. (The chat panel takes a dropped picture for its
  // message itself: it handles the drop first, so it is skipped here. Ctrl+V chooses between a picture and copied map items: clipboard.ts.)
  const [dropping, setDropping] = useState(false);
  useEffect(() => {
    let hide = 0;
    const carriesFiles = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes("Files");
    const over = (e: DragEvent) => {
      if (!carriesFiles(e)) return;
      if (e.defaultPrevented || !store.getState().meta) { setDropping(false); return; }
      e.preventDefault();
      e.dataTransfer!.dropEffect = "copy";
      setDropping(true);
      window.clearTimeout(hide);
      hide = window.setTimeout(() => setDropping(false), 250); // (dragleave fires for every element crossed: this is steadier)
    };
    const drop = (e: DragEvent) => {
      if (!carriesFiles(e)) return;
      setDropping(false);
      if (e.defaultPrevented) return;
      e.preventDefault(); // (never let the window open the file itself)
      void store.addPictures([...(e.dataTransfer?.files ?? [])]);
    };
    const copy = (e: ClipboardEvent) => onCopyEvent(e);
    const paste = (e: ClipboardEvent) => onPasteEvent(e, (files) => void store.addPictures(files));
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    window.addEventListener("beforecopy", onBeforeCopy);
    window.addEventListener("beforepaste", onBeforePaste);
    window.addEventListener("copy", copy);
    window.addEventListener("paste", paste);
    return () => {
      window.clearTimeout(hide);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
      window.removeEventListener("beforecopy", onBeforeCopy);
      window.removeEventListener("beforepaste", onBeforePaste);
      window.removeEventListener("copy", copy);
      window.removeEventListener("paste", paste);
    };
  }, []);
  // "Added ... to References" goes away by itself
  useEffect(() => {
    const n = s.pictureNote;
    if (!n || n.busy) return;
    const t = setTimeout(() => store.dismissPictureNote(), n.ms ?? 4000);
    return () => clearTimeout(t);
  }, [s.pictureNote]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      // Ctrl+S saves now, even from a text box (never inside the terminal: there Ctrl+S means "pause output")
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "s" && !t.closest?.(".xterm")) { e.preventDefault(); store.send({ t: "save_now" }); return; }
      if (t.tagName === "TEXTAREA" || t.tagName === "INPUT" || t.tagName === "SELECT") return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); store.send({ t: e.shiftKey ? "redo" : "undo" }); return; }
      if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); store.send({ t: "redo" }); return; }
      if (mod && e.key.toLowerCase() === "k") { e.preventDefault(); setFindOpen(true); return; }
      if (mod) return;
      if (e.key === "?") { e.preventDefault(); setHelpOpen((o) => !o); return; }
      if (e.key.toLowerCase() === "u" && !e.altKey && store.getState().features.trace) { traceCtl.toggleShown(); return; } // show or hide the trace picture
      if (store.getState().meta?.kind === "city") {
        const ct = CITY_TOOL_DEFS.find((x) => x.key.toLowerCase() === e.key.toLowerCase());
        if (ct) setCui((c) => ({ ...c, tool: ct.id }));
        // [ and ]: the Land tool's brush when it is brushing, the Water tool's width, else the ground brush
        if (e.key === "[" || e.key === "]") {
          const up = e.key === "]", size = (v: number, min: number, max: number) => (up ? Math.min(max, Math.round(v * 1.25 + 1)) : Math.max(min, Math.round(v / 1.25)));
          setCui((c) => (c.tool === "hills" && isLandBrush(c.landMode) ? { ...c, landBrush: size(c.landBrush, 2, 1000) }
            : c.tool === "citywater" && c.waterMode !== "lake" ? { ...c, waterWidth: size(c.waterWidth, 1, 200) }
            : { ...c, brush: size(c.brush, 1, 60) }));
        }
        return;
      }
      if (store.getState().meta?.kind === "battle") {
        const bt = BATTLE_TOOLS.find((x) => x.key.toLowerCase() === e.key.toLowerCase());
        if (bt) setBui((b) => ({ ...b, tool: bt.id }));
        if (e.key === "[") setBui((b) => ({ ...b, brush: Math.max(0.25, +(b.brush / 1.25).toFixed(2)) }));
        if (e.key === "]") setBui((b) => ({ ...b, brush: Math.min(10, +(b.brush * 1.25 + 0.1).toFixed(2)) }));
        if (e.key.toLowerCase() === "g") setBui((b) => ({ ...b, showGrid: !b.showGrid }));
        return;
      }
      if (e.key === "Escape") { clearSelection(); return; }
      const found = TOOLS.find((x) => x.key.toLowerCase() === e.key.toLowerCase());
      if (found) setTool(found.id);
      // [ and ]: the active brush smaller or larger (the Ground and Realm brushes have their own size)
      const bigger = (r: number, min: number) => (e.key === "]" ? Math.min(300, Math.round(r * 1.25 + 1)) : Math.max(min, Math.round(r / 1.25)));
      if (e.key === "[" || e.key === "]") {
        if (toolRef.current === "biome") groundCtl.set({ radius: bigger(groundCtl.state.radius, 2) });
        else if (toolRef.current === "realm") realmCtl.set({ radius: bigger(realmCtl.state.radius, 2) });
        else setBrush((b) => ({ ...b, radius: bigger(b.radius, 1) }));
      }
      if (e.key.toLowerCase() === "g") setShowGrid((g) => !g);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [clearSelection]);

  return (
    <div className="app">
      <TopBar
        s={s} onNew={() => setNewOpen(true)} onHelp={() => setHelpOpen(true)} onFind={() => setFindOpen(true)} onSettings={desktop ? () => setSettingsOpen(true) : undefined}
        mapOpen={mapOpen} onMap={setMapOpen} claudeOpen={claudeOpen} onClaude={setClaudeOpen} claudeDot={assist.ready}
      />
      {isCity && s.meta && <CityToolBar ui={cui} onUi={onCui} />}
      {isBattle && s.meta && <BattleToolBar ui={bui} onUi={onBui} meta={s.meta} assetsOn={isBattle} onOpenAssets={() => openAssets("terrain")} />}
      {isWorld && (
        <WorldToolBar
          tool={tool} brush={brush} onBrush={setBrush} lineKind={lineKind} onLineKind={setLineKind} lineAuto={lineAuto} onLineAuto={setLineAuto}
          areaShape={areaShape} onAreaShape={setAreaShape} placeType={placeType} onPlaceType={setPlaceType} labelKind={labelKind} onLabelKind={setLabelKind}
          riverMode={riverMode} onRiverMode={setRiverMode} riverSize={riverSize} onRiverSize={setRiverSize}
        />
      )}
      <div className={`main${desktop && wide ? " wide" : ""}${mapOpen ? "" : " no-map"}${claudeOpen ? "" : " no-claude"}${railNames ? "" : " rail-icons"}${isBattle && tabNow === "assets" && mapOpen ? " assets-wide" : ""}`}>
        {isCity ? (
          <ToolRail groups={CITY_TOOL_GROUPS} active={cui.tool} onPick={(id) => onCui({ tool: id as CityUi["tool"] })} testId={(id) => `ctool-${id}`} names={railNames} onNames={toggleRailNames} />
        ) : isBattle ? (
          <ToolRail groups={BATTLE_TOOL_GROUPS} active={bui.tool} onPick={(id) => onBui({ tool: id as BattleUi["tool"] })} testId={(id) => `btool-${id}`} names={railNames} onNames={toggleRailNames} />
        ) : (
          <ToolRail groups={TOOL_GROUPS} active={tool} onPick={(id) => setTool(id as Tool)} names={railNames} onNames={toggleRailNames} />
        )}
        {isCity ? (
          <CityView meta={s.meta} features={s.features} ui={cui} onUi={onCui} labelScale={labelSize}>
            <SelectionBar
              selection={s.selection} lock={false} lockPref={false} features={s.features} kmPerPx={0.001}
              canAsk={!!desktop} onClear={clearSelection} onLockPref={() => {}} onAsk={onAsk}
              actions={s.selection?.kind === "line" && s.meta?.city ? cityLineActions(s.meta.city, s.selection.points) : undefined}
            />
          </CityView>
        ) : isBattle ? (
          <BattleView meta={s.meta} features={s.features} levels={s.levels} ui={bui} onUi={onBui} />
        ) : (
        <MapView
          meta={s.meta} tool={tool} brush={brush} showGrid={showGrid} onShowGrid={() => setShowGrid((g) => !g)} hillshade={hillshade} smooth={smooth} labelScale={labelSize} showRivers={showRivers}
          features={s.features} selectedId={selectedId} onSelect={onSelect} placeType={placeType} labelKind={labelKind} showRegions={showRegions} showLabels={showLabels} showMarkers={showMarkers} showRealms={showRealms}
          lineKind={lineKind} lineAuto={lineAuto} onRouting={onRouting} childMaps={childMaps} onDetailArea={onDetailArea} onBattleHere={onBattleHere} onCityHere={onCityHere}
          selection={s.selection} selectionLock={s.selectionLock} areaShape={areaShape} onArea={onArea} onLine={onLine} onPoint={onPoint}
          water={s.water} riverMode={riverMode} riverSize={riverSize} onWaterPick={onWaterPick}
        >
          <SelectionBar
            selection={s.selection} lock={s.selectionLock} lockPref={s.lockPref} features={s.features} kmPerPx={s.meta?.kmPerPx ?? 1}
            canAsk={!!desktop} onClear={clearSelection} onLockPref={(on) => store.setLockPref(on)} onAsk={onAsk}
            actions={s.selection?.kind === "line" && s.meta ? worldLineActions(s.selection.points) : selArea ? worldAreaActions(selArea) : undefined}
            makeOptions={s.selection?.kind === "line" && s.meta ? <LineMakeOptions /> : selArea ? <AreaMakeOptions shape={selArea} /> : undefined}
          />
        </MapView>
        )}
        <aside className={`side${mapOpen ? "" : " closed"}`} aria-label="Map panel" data-testid="map-panel">
          {mapOpen && (
            <>
              <div className="tabs" role="tablist" aria-label="Map panel">
                <button role="tab" aria-selected={tabNow === "map"} className={tabNow === "map" ? "on" : ""} onClick={() => setMapTab("map")} data-testid="mp-tab-map">Map</button>
                {(isBattle || isCity) && <button role="tab" aria-selected={tabNow === "objects"} className={tabNow === "objects" ? "on" : ""} onClick={() => setMapTab("objects")} data-testid="mp-tab-objects">Objects</button>}
                <button role="tab" aria-selected={tabNow === "notes"} className={tabNow === "notes" ? "on" : ""} onClick={() => setMapTab("notes")} title="Your notes on this map: what you have settled, measured facts, open questions" data-testid="mp-tab-notes">Notes</button>
                <button role="tab" aria-selected={tabNow === "history"} className={tabNow === "history" ? "on" : ""} onClick={() => setMapTab("history")} data-testid="mp-tab-history">History</button>
                {isBattle && <button role="tab" aria-selected={tabNow === "assets"} className={tabNow === "assets" ? "on" : ""} onClick={() => setMapTab("assets")} data-testid="tab-assets">Assets</button>}
              </div>
              <div className="side-body">
                {/* (both lists stay in the page, one hidden: a tab keeps what it was showing, and the browser test can show them all) */}
                <div className={tabNow === "map" ? "tab-on" : "tab-off"} data-testid="tab-body-map">
          {isCity && s.meta && (
            <>
              <CityInspector features={s.features} ui={cui} onUi={onCui} />
              <CitySummary meta={s.meta} features={s.features} ui={cui} onUi={onCui} labelSize={labelSize} onLabelSize={setLabelSize} />
            </>
          )}
          {isBattle && s.meta && (
            <>
              <BattleInspector features={s.features} levels={s.levels} chosenAsset={bui.asset} selected={bui.selected} multi={bui.multi} bounds={{ w: s.meta.battle?.squaresX ?? 0, h: s.meta.battle?.squaresY ?? 0 }} onClear={() => onBui({ selected: null, multi: [] })} onSelect={(ids) => onBui(selectionFromIds(ids))} />
              <BattleKey features={s.features} selected={bui.selected} onSelect={(id) => onBui({ selected: id, multi: [], tool: "select" })} />
              <BattleSettings meta={s.meta} features={s.features} ui={bui} onUi={onBui} />
            </>
          )}
          {isWorld && <>
          <Inspector features={s.features} selectedId={selectedId} kmPerPx={s.meta?.kmPerPx ?? 1} onClear={() => onSelect(null)} water={s.water} />

          <section>
            <h3>Style</h3>
            <div className="seg" role="group" aria-label="Map style">
              {(["painted", "relief", "ink"] as const).map((st) => (
                <button
                  key={st}
                  className={style === st ? "on" : ""}
                  onClick={() => style !== st && store.send({ t: "cmd", cmd: { op: "set_meta", patch: { style: st }, label: `Style: ${st}` } })}
                  title={st === "painted" ? "Painted Relief: biomes, rock, snow, coastal glow" : st === "ink" ? "Hand-drawn: parchment, an inked coast with ripples, peaks, hills and woods drawn as symbols" : "Plain elevation colours, handy while sculpting"}
                  data-testid={`style-${st}`}
                >
                  {st === "painted" ? "Painted" : st === "ink" ? "Ink" : "Relief"}
                </button>
              ))}
            </div>
            <MapUnitsChoice meta={s.meta} />
            <h3>Layers</h3>
            <label className="check eye"><input type="checkbox" checked={showRivers} onChange={(e) => setShowRivers(e.target.checked)} /> Rivers</label>
            <label className="check eye"><input type="checkbox" checked={showRegions} onChange={(e) => setShowRegions(e.target.checked)} /> Climate region outlines</label>
            <label className="check eye" title="The map's labels and the names of places (hidden, they can't be clicked either)"><input type="checkbox" data-testid="show-labels" checked={showLabels} onChange={(e) => setShowLabels(e.target.checked)} /> Labels and names</label>
            <label className="check eye" title="The places' markers (towns, castles, temples...)"><input type="checkbox" data-testid="show-markers" checked={showMarkers} onChange={(e) => setShowMarkers(e.target.checked)} /> Place markers</label>
            <label className="check eye" title="The realms: kingdoms and provinces painted with the Realm tool (B)"><input type="checkbox" data-testid="show-realms" checked={showRealms} onChange={(e) => setShowRealms(e.target.checked)} /> Realms</label>
            {style === "relief" && (
              <label className="check eye"><input type="checkbox" checked={hillshade} onChange={(e) => setHillshade(e.target.checked)} /> Relief shading</label>
            )}
            <label className="check" title="When zoomed in, blend the terrain's pixels softly instead of drawing hard blocks"><input type="checkbox" data-testid="smooth-zoom" checked={smooth} onChange={(e) => setSmooth(e.target.checked)} /> Smooth zoom</label>
            <label className="check" title="How big place names, labels and markers are drawn, on screen and in exports. They already grow only a little when you zoom in. Each name can also have its own size: select it."><span>Label size</span> <input type="range" data-testid="label-size" min={0.4} max={1.6} step={0.1} value={labelSize} onChange={(e) => setLabelSize(Number(e.target.value))} style={{ width: "100%" }} /></label>
            <label className="check eye"><input type="checkbox" checked={showGrid} onChange={(e) => setShowGrid(e.target.checked)} /> Coordinate numbers (G)</label>
            {s.meta && <GridPanel meta={s.meta} />}
            {s.meta && <ExtrasPanel meta={s.meta} />}
            {s.meta && <ClimatePanel meta={s.meta} />}
            {style === "painted" && <GroundLegend />}
            <div className="regions" data-testid="regions">
              <h3>Climate regions</h3>
              {(s.features.regions ?? []).length === 0 && <p className="muted">None yet. Use the Region tool (C) to outline an area whose climate overrides the gradient.</p>}
              {(s.features.regions ?? []).map((r) => (
                <button key={r.id} className={`place-row ${selectedId === r.id ? "on" : ""}`} onClick={() => { onSelect(r.id); setTool("select"); }}>
                  <span>{r.name}</span><span className="muted">{regionSummary(r)}</span>
                </button>
              ))}
            </div>
          </section>

          {s.meta && <WaterSection meta={s.meta} features={s.features} water={s.water} carving={s.carving} selectedId={selectedId} selection={s.selection} onPick={(id) => { onSelect(id); setTool("river"); }} />}

          {(childMaps.length > 0 || s.meta?.parent) && (
            <section data-testid="regional">
              <h3>Regional maps</h3>
              {s.meta?.parent && (s.projects.some((p) => p.id === s.meta!.parent!.id) ? (
                <button className="place-row" onClick={() => store.send({ t: "open_project", id: s.meta!.parent!.id })} title="Open the map this one was made from">
                  <span>⬑ {s.meta.parent.name}</span><span className="muted">parent</span>
                </button>
              ) : (
                <p className="muted" data-testid="parent-gone">Made from {s.meta.parent.name}, which was deleted (its folder is under Deleted maps in your maps folder).</p>
              ))}
              {childMaps.map((c) => (
                <button key={c.id} className="place-row" onClick={() => store.send({ t: "open_project", id: c.id })} title="Open this regional map">
                  <span>{c.name} ↗</span><span className="muted">{c.parent!.factor}× detail</span>
                </button>
              ))}
            </section>
          )}

          <section>
            <h3>Places</h3>
            <div className="places" data-testid="places">
              {s.features.places.length === 0 && <p className="muted">{forAssistant("Use the Place tool, or ask Claude, to add named places.")}</p>}
              {[...s.features.places].sort((a, b) => a.name.localeCompare(b.name)).map((p) => (
                <button key={p.id} className={`place-row ${selectedId === p.id ? "on" : ""}`} onClick={() => { onSelect(p.id); setTool("select"); }}>
                  <span>{p.name}</span><span className="muted">{placeKind(p.type).name}</span>
                </button>
              ))}
            </div>
          </section>

          {(s.features.lines ?? []).length > 0 && (
            <section>
              <h3>Roads and borders</h3>
              <div className="places" data-testid="lines">
                {(s.features.lines ?? []).map((l) => {
                  const far = Math.round(fromKm(lineLengthKm(l.points, s.meta?.kmPerPx ?? 1, l.closed), unitsFor(s.meta, s.unitsPref)));
                  return (
                    <button key={l.id} className={`place-row ${selectedId === l.id ? "on" : ""}`} onClick={() => { onSelect(l.id); setTool("select"); }}>
                      <span>{l.name ?? l.kind}</span><span className="muted">{l.kind} · {far.toLocaleString()} {distUnit(unitsFor(s.meta, s.unitsPref))}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          </>}
          {s.meta && <CheckMapBox meta={s.meta} onPick={(id) => { if (isCity) onCui({ selected: [id], tool: "select" }); else if (isBattle) onBui({ ...selectionFromIds([id]), tool: "select" }); else onSelect(id); }} />}
          {s.meta && !isBattle && <PlayerScreenBox meta={s.meta} view={() => { if (!isCity) return worldViewBox.current; const b = cityViewBox.current; return b ? { x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0 } : null; }} />}
          {s.meta && <OtherMaps meta={s.meta} projects={s.projects} />}
          {s.meta && <PrepPackBox meta={s.meta} projects={s.projects} />}
          {s.meta && <DeleteMap meta={s.meta} />}

                </div>
                <div className={tabNow === "objects" ? "tab-on" : "tab-off"} data-testid="tab-body-objects">
                  {(isBattle || isCity) && s.meta && (
                    <ObjectsList
                      kind={isCity ? "city" : "battle"} features={s.features} selected={isCity ? cui.selected : [bui.selected, ...bui.multi].filter((x): x is string => !!x)}
                      onPick={(id) => (isCity ? onCui({ selected: [id], tool: "select" }) : onBui({ selected: id, multi: [], tool: "select" }))}
                    />
                  )}
                </div>
                <div className={tabNow === "notes" ? "tab-on" : "tab-off"} data-testid="tab-body-notes">
                  {s.meta && tabNow === "notes" && <NotesPanel meta={s.meta} />}
                </div>
                <div className={tabNow === "history" ? "tab-on" : "tab-off"} data-testid="tab-body-history">
          <section>
            <h3>Checkpoints</h3>
            <div className="checkpoints" data-testid="checkpoints">
              {s.checkpoints.length === 0 && <p className="muted">Save the map before big experiments.</p>}
              {[...s.checkpoints].reverse().map((c) => (
                <div key={c.file} className="cp" title={`${c.time}${c.note ? ` - ${c.note}` : ""}`}>
                  <span className="name">{c.name}</span>
                  <button onClick={() => { void confirmBox(`Restore "${c.name}"? (You can undo this.)`, "Restore").then((yes) => { if (yes) store.send({ t: "checkpoint_restore", name: c.name }); }); }}>Restore</button>
                </div>
              ))}
            </div>
            <div className="row">
              <button onClick={() => { void ask("Name this checkpoint:", `Checkpoint ${s.checkpoints.length + 1}`, "Save").then((n) => { if (n) store.send({ t: "checkpoint_save", name: n }); }); }}>
                Save checkpoint
              </button>
              {window.dragonDrop && s.meta && (
                <button className="ghost" data-testid="open-backups" title="Copies kept before an update changed how the map is stored, and pictures you removed. Opens the map's own folder while there are none."
                  onClick={() => { const id = s.meta!.id; void window.dragonDrop!.openBackups(id).then((r) => { if (r.ok && r.opened === "map") void notice("This map has no backups folder yet: its own folder is open instead. Its checkpoints are listed here."); }); }}>
                  Open backups folder
                </button>
              )}
            </div>
          </section>

          {s.meta && <References refs={s.refs} worldMap={isWorld} addedAt={s.pictureNote && !s.pictureNote.busy ? s.pictureNote.at : 0} tracing={s.features.trace?.ref} onTrace={(r) => void traceCtl.start(s.meta!, r)} onStopTrace={() => { if (s.features.trace) traceCtl.stop(s.features.trace); }} onMakeTerrain={setSketchRef} onAskClaude={desktop ? onAskPicture : undefined} />}

          <section className="grow">
            <h3>History</h3>
            <div className="history" data-testid="history">
              {s.changes.length === 0 && s.earlierChanges.length === 0 && <p className="muted">No changes yet.</p>}
              {historyRuns([...s.changes].reverse()).map((run) => {
                const row = (c: ChangeEntry) => (
                  <div key={`${c.seq}-${c.kind}-${c.time}`} className={`hist ${c.kind}`}>
                    <span className={`who ${c.author}`}>{c.author === "user" ? "You" : c.author === "claude" ? capital(forAssistant("Claude")) : "System"}</span>
                    <span className="what">{c.label}</span>
                  </div>
                );
                // the AI's edits for one request, together: Undo it all takes them back at once
                return run.group && run.items.length >= 2 ? (
                  <div key={`g-${run.group}-${run.items[0].seq}`} className="hist-group" data-testid="hist-group">
                    <div className="hist-group-head">
                      <span className="muted">{capital(forAssistant("Claude"))}'s request: {run.items.length} changes</span>
                      <button className="ghost" onClick={() => store.send({ t: "undo_group", group: run.group! })} title={forAssistant("Undo everything Claude changed while answering this request (as far as these are the latest changes)")} data-testid="hist-undo-group">Undo it all</button>
                    </div>
                    {run.items.map(row)}
                  </div>
                ) : run.items.map(row);
              })}
              {s.earlierChanges.length > 0 && (
                <>
                  <p className="muted hist-earlier-note" data-testid="history-earlier">Before you last switched to another map (these can't be undone now; a checkpoint or a backup can bring an earlier state back):</p>
                  {[...s.earlierChanges].reverse().map((c, i) => (
                    <div key={`e${i}-${c.seq}-${c.time}`} className={`hist ${c.kind} earlier`}>
                      <span className={`who ${c.author}`}>{c.author === "user" ? "You" : c.author === "claude" ? capital(forAssistant("Claude")) : "System"}</span>
                      <span className="what">{c.label}</span>
                    </div>
                  ))}
                </>
              )}
            </div>
          </section>
                </div>
                {tabNow === "assets" && isBattle && <AssetPanel meta={s.meta} ui={bui} onUi={onBui} desktop={!!desktop} focus={assetFocus} {...(desktop && { onAskTags: (pack: string, key: string, count: number) => assist.askTags(pack, key, count) })} />}
              </div>
            </>
          )}
        </aside>
        {claudeOpen ? (
          <RightPanel s={s} desktop={!!desktop} assist={assist} wide={wide} onToggleWide={toggleWide} tab={rightTab} onTab={setRightTab} />
        ) : (
          <div className="slot-closed" />
        )}
      </div>
      {newOpen && <NewMapDialog onClose={() => setNewOpen(false)} />}
      {waterPick && <WaterNameBox pick={waterPick} onClose={() => setWaterPick(null)} onNamed={(id) => { setWaterPick(null); onSelect(id); }} />}
      {cityHere && <CityHereDialog spot={cityHere} onClose={() => setCityHere(null)} onMake={(name) => { setMaking(name); setCityHere(null); }} />}
      {settingsOpen && desktop && <DesktopSettings initialTab={settingsTab ?? undefined} onClose={() => { setSettingsOpen(false); setSettingsTab(null); }} />}
      {findOpen && (
        <FindAnything
          kind={isCity ? "city" : isBattle ? "battle" : "world"} meta={s.meta} features={s.features} projects={s.projects}
          toolGroups={isCity ? CITY_TOOL_GROUPS : isBattle ? BATTLE_TOOL_GROUPS : TOOL_GROUPS} settings={desktop ? SETTINGS_TABS : []}
          onClose={() => setFindOpen(false)}
          onTool={(id) => { if (isCity) onCui({ tool: id as CityUi["tool"] }); else if (isBattle) onBui({ tool: id as BattleUi["tool"] }); else setTool(id as Tool); }}
          onThing={(id) => { if (isCity) onCui({ selected: [id], tool: "select" }); else if (isBattle) onBui({ ...selectionFromIds([id]), tool: "select" }); else onSelect(id); }}
          onMap={(id) => store.send({ t: "open_project", id })}
          onSettings={(tab) => { setSettingsTab(tab); setSettingsOpen(true); }}
          onSection={(testId, tab) => {
            setMapOpen(true);
            setMapTab(tab ?? "map");
            // (after the panel has opened on that tab)
            window.setTimeout(() => {
              const el = document.querySelector(`[data-testid="${testId}"]`);
              if (!el) return;
              el.scrollIntoView({ behavior: "smooth", block: "center" });
              el.classList.add("found-flash");
              window.setTimeout(() => el.classList.remove("found-flash"), 1600);
            }, 80);
          }}
        />
      )}
      {helpOpen && <ShortcutHelp battle={isBattle} city={isCity} onClose={() => setHelpOpen(false)} />}
      {sketchRef && <SketchDialog refInfo={sketchRef} mapHasLand={mapHasLand()} onClose={() => setSketchRef(null)} />}
      <DialogHost />
      {routingId && <div className="toast info" data-testid="routing">Finding the best route over the terrain…</div>}
      {savedFlash && <div className="toast info" data-testid="saved">Saved. Dragon Drop also saves by itself after every change.</div>}
      {making && <div className="toast info" data-testid="making">Making “{making}”… this takes a few seconds.</div>}
      {s.pictureNote && !s.error && <div className="toast info" data-testid="picture-note">{s.pictureNote.text}</div>}
      {dropping && (
        <div className="drop-overlay" data-testid="drop-overlay">
          <div><b>Drop to add to References</b><span>{PICTURE_RULE}. {forAssistant("Claude can look at it, and on a world map you can turn a sketch into terrain.")}</span></div>
        </div>
      )}
      {s.error && (
        <div className="toast" onClick={() => store.dismissError()}>{s.error} <span className="muted">(click to dismiss)</span></div>
      )}
      <AskBox />
    </div>
  );
}

/** The History's rows, the AI's edits for one request kept together (newest first, as shown). */
function historyRuns(changes: ChangeEntry[]): { group?: string; items: ChangeEntry[] }[] {
  const out: { group?: string; items: ChangeEntry[] }[] = [];
  for (const c of changes) {
    const last = out[out.length - 1];
    if (c.group && c.kind === "edit" && last?.group === c.group) last.items.push(c);
    else out.push({ ...(c.group && c.kind === "edit" && { group: c.group }), items: [c] });
  }
  return out;
}

function TopBar({ s, onNew, onHelp, onFind, onSettings, mapOpen, onMap, claudeOpen, onClaude, claudeDot }: {
  s: AppState; onNew: () => void; onHelp: () => void; onFind?: () => void; onSettings?: () => void;
  mapOpen: boolean; onMap: (on: boolean) => void; claudeOpen: boolean; onClaude: (on: boolean) => void; claudeDot: boolean;
}) {
  return (
    <header className="top">
      <Brand />
      <select
        className="project"
        value={s.meta?.id ?? ""}
        onChange={(e) => store.send({ t: "open_project", id: e.target.value })}
        title="Open project"
      >
        {s.projects.map((p) => <option key={p.id} value={p.id}>{p.parent ? `${p.name} (part of ${p.parent.name})` : p.kind === "battle" ? `${p.name} (battlemap)` : p.kind === "city" ? `${p.name} (settlement)` : p.name}</option>)}
      </select>
      {/* (in a narrow window the words in .tb-word are hidden from sight but stay the buttons' names: styles.css) */}
      <button className="ghost" onClick={onNew} title="Make a new map">+<span className="tb-word"> New map</span></button>
      <div className="spacer" />
      <button className="ghost" disabled={!s.canUndo} onClick={() => store.send({ t: "undo" })} title="Undo (Ctrl+Z)" data-testid="undo">↶<span className="tb-word"> Undo</span></button>
      <button className="ghost" disabled={!s.canRedo} onClick={() => store.send({ t: "redo" })} title="Redo (Ctrl+Shift+Z)" data-testid="redo">↷<span className="tb-word"> Redo</span></button>
      <button className={`ghost toggle${mapOpen ? " on" : ""}`} aria-pressed={mapOpen} onClick={() => onMap(!mapOpen)} title="Show or hide the Map panel: layers, lists, history and assets" data-testid="toggle-map-panel">Map<span className="tb-word"> panel</span></button>
      <button className={`ghost toggle${claudeOpen ? " on" : ""}`} aria-pressed={claudeOpen} onClick={() => onClaude(!claudeOpen)} title="Show or hide the Claude panel" data-testid="toggle-claude-panel">
        Claude{claudeDot && !claudeOpen ? <span className="tab-dot" title="Claude has suggestions for you"> ●</span> : null}
      </button>
      <span className={`conn ${s.connected ? "ok" : "bad"}`} title={s.connected ? "Connected to the map server" : "Reconnecting to the map server…"}>{s.connected ? "Connected" : "Reconnecting…"}</span>
      {onFind && <button className="ghost" onClick={onFind} title="Find a tool, a setting, a place, a street or another map (Ctrl+K)" aria-label="Find anything" data-testid="find-button"><span aria-hidden="true">⌕</span><span className="tb-word"> Find</span></button>}
      <button className="ghost" onClick={onHelp} title="Keyboard and mouse controls (?)" data-testid="shortcuts-button">?</button>
      {onSettings && <button className="ghost" onClick={onSettings} title="API key, maps folder, Claude Code connection" data-testid="settings-button"><span className="tb-icon" aria-hidden="true">⚙</span><span className="tb-word">Settings</span></button>}
    </header>
  );
}

function NewMapDialog({ onClose }: { onClose: () => void }) {
  const [kind, setKind] = useState<"world" | "battle" | "city">("world");
  const [name, setName] = useState("New Map");
  const u = useUnitsPref();
  // (round figures in the units shown: 600 x 400 m came out 1,969 x 1,312 ft, found trying 0.1.17)
  const [cw, setCw] = useState(() => (u === "metric" ? 600 : toM(2000, u)));
  const [ch, setCh] = useState(() => (u === "metric" ? 400 : toM(1300, u)));
  const [cityLand, setCityLand] = useState<LandStart>("gentle");
  // shaped like one of the open map's reference pictures: the height follows the width (as the server works it out), and the picture is the new map's trace picture
  const refs = useSyncExternalStore(store.subscribe, () => store.getState().refs);
  const [cityPic, setCityPic] = useState("");
  const pic = refs.find((r) => r.name === cityPic && r.w && r.h);
  const [cityW, cityH] = !pic ? [cw, ch] : (() => { const h = Math.round((cw * pic.h!) / pic.w!); return h > 6000 ? [Math.round((6000 * pic.w!) / pic.h!), 6000] : [cw, h]; })();
  const [size, setSize] = useState(1024);
  const [widthKm, setWidthKm] = useState(1000 / MI_PER_KM);
  const [template, setTemplate] = useState("ocean");
  const [lakes, setLakes] = useState<"none" | "few" | "some" | "many">("few");
  const [sx, setSx] = useState(30);
  const [sy, setSy] = useState(20);
  const [feet, setFeet] = useState(5);
  const [grid, setGrid] = useState<"square" | "hex" | "none">("square");
  const [room, setRoom] = useState(true);
  const kmPerPx = Number((widthKm / size).toFixed(3));
  const battleOk = sx >= 3 && sy >= 3 && sx <= 150 && sy <= 150 && sx * sy * 70 * 70 <= 25_000_000;
  const cityOk = cityW >= 50 && cityH >= 50 && cityW <= 6000 && cityH <= 6000;
  const switchKind = (k: "world" | "battle" | "city") => {
    const stock: Record<string, string> = { world: "New Map", battle: "New Battlemap", city: "New Settlement" };
    setName((n) => (Object.values(stock).includes(n) ? stock[k] : n));
    setKind(k);
  };
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} data-testid="new-map-dialog">
        <h2>{kind === "world" ? "New map" : kind === "city" ? "New settlement" : "New battlemap"}</h2>
        <div className="seg" role="group" aria-label="Kind of map">
          <button className={kind === "world" ? "on" : ""} onClick={() => switchKind("world")} data-testid="new-kind-world">World map</button>
          <button className={kind === "battle" ? "on" : ""} onClick={() => switchKind("battle")} data-testid="new-kind-battle">Battlemap</button>
          <button className={kind === "city" ? "on" : ""} onClick={() => switchKind("city")} data-testid="new-kind-city" title="A village, a town or a city">Settlement</button>
        </div>
        <label>Name<input value={name} onChange={(e) => setName(e.target.value)} autoFocus data-testid="new-name" /></label>
        {kind === "world" ? (
          <>
            <label>Resolution
              <select value={size} onChange={(e) => setSize(Number(e.target.value))}>
                <option value={512}>512 × 512 (fast)</option>
                <option value={1024}>1024 × 1024</option>
                <option value={2048}>2048 × 2048 (detailed, slower)</option>
              </select>
            </label>
            <label>Width of the map in {distWord(u)}<input type="number" min={1} value={Math.round(fromKm(widthKm, u))} onChange={(e) => setWidthKm(toKm(Number(e.target.value), u))} data-testid="new-width" /></label>
            <p className="muted">≈ {u === "metric" ? `${kmPerPx} km` : `${+(kmPerPx * MI_PER_KM).toFixed(3)} mi`} per pixel</p>
            <label>Start from
              <select value={template} onChange={(e) => setTemplate(e.target.value)}>
                <option value="ocean">Empty ocean</option>
                <option value="island">One island</option>
                <option value="archipelago">Archipelago</option>
                <option value="continent">Continent</option>
              </select>
            </label>
            {template !== "ocean" && (
              <label>Lakes
                <select value={lakes} onChange={(e) => setLakes(e.target.value as typeof lakes)} data-testid="new-lakes" title="The rest of the land's hollows are drained, so its water runs to the sea">
                  <option value="none">None</option>
                  <option value="few">A few</option>
                  <option value="some">Some</option>
                  <option value="many">Many (every hollow)</option>
                </select>
              </label>
            )}
          </>
        ) : kind === "city" ? (
          <>
            {refs.some((r) => r.w && r.h) && (
              <label title="To redraw a city map you have as a picture: the settlement takes the picture's shape, and the picture lies over the whole map to trace">Shaped like a picture
                <select value={cityPic} onChange={(e) => setCityPic(e.target.value)} data-testid="new-city-picture">
                  <option value="">No: the size below</option>
                  {refs.filter((r) => r.w && r.h).map((r) => <option key={r.name} value={r.name}>{r.name} ({r.w} × {r.h} px)</option>)}
                </select>
              </label>
            )}
            <label>Width in {lenWord(u)}<input type="number" min={Math.round(fromM(50, u))} max={Math.round(fromM(6000, u))} value={Math.round(fromM(cw, u))} onChange={(e) => setCw(toM(Number(e.target.value), u))} data-testid="new-cw" /></label>
            <label>Height in {lenWord(u)}<input type="number" min={Math.round(fromM(50, u))} max={Math.round(fromM(6000, u))} value={Math.round(fromM(pic ? cityH : ch, u))} disabled={!!pic} title={pic ? "Follows the picture's shape" : undefined} onChange={(e) => setCh(toM(Number(e.target.value), u))} data-testid="new-ch" /></label>
            {pic && cityW !== cw && <p className="muted">The picture is tall: the map is {fmtLen(cityW, u)} × {fmtLen(cityH, u)} (at most {fmtLen(6000, u)} a side).</p>}
            <label title={LAND_STARTS.find((s) => s.id === cityLand)?.hint}>The land
              <select value={cityLand} onChange={(e) => setCityLand(e.target.value as LandStart)} data-testid="new-city-land">
                {LAND_STARTS.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <p className="muted">
              {cityOk ? <>A village, a town or a city seen from above, made of buildings and streets on a ground. {u === "metric" ? "A village is about 300 × 200 m, a walled town 1,000 × 700, a big city 3,000 × 2,000." : "A village is about 1,000 × 650 ft, a walled town 3,300 × 2,300, a big city 9,800 × 6,600."}</>
                : <>Between {fmtLen(50, u)} and {fmtLen(6000, u)} each way.</>}
            </p>
          </>
        ) : (
          <>
            <label>Width in squares<input type="number" min={3} max={150} value={sx} onChange={(e) => setSx(Number(e.target.value))} data-testid="new-sx" /></label>
            <label>Height in squares<input type="number" min={3} max={150} value={sy} onChange={(e) => setSy(Number(e.target.value))} data-testid="new-sy" /></label>
            <label>{u === "metric" ? "Metres per square" : "Feet per square"}<input type="number" min={u === "metric" ? 0.3 : 1} max={u === "metric" ? 30 : 100} step={u === "metric" ? 0.5 : 1} value={+fromFt(feet, u).toFixed(2)} onChange={(e) => setFeet(toFt(Number(e.target.value), u))} data-testid="new-feet" /></label>
            <label>Grid
              <select value={grid} onChange={(e) => setGrid(e.target.value as "square" | "hex" | "none")}>
                <option value="square">Square</option>
                <option value="hex">Hex</option>
                <option value="none">None</option>
              </select>
            </label>
            <label className="check"><input type="checkbox" checked={room} onChange={(e) => setRoom(e.target.checked)} /> Start with a walled, floored room</label>
            <p className="muted">
              {battleOk ? <>{fmtTable(sx * feet, u)} × {fmtTable(sy * feet, u)}. The image will be {sx * 70} × {sy * 70} px (70 px per square, what Foundry expects).</>
                : <>Between 3 and 150 squares each way, and no more than 25 megapixels in all.</>}
            </p>
          </>
        )}
        <div className="row end">
          <button className="ghost" onClick={onClose}>Cancel</button>
          <button
            className="primary" data-testid="new-create" disabled={(kind === "battle" && !battleOk) || (kind === "city" && !cityOk)}
            onClick={() => {
              if (kind === "city") {
                store.send({ t: "create_city", name: name.trim() || "New Settlement", widthM: Math.round(cw), heightM: Math.round(ch), land: cityLand, ...(pic && { picture: pic.name }) });
              } else if (kind === "battle") {
                store.send({ t: "create_battle", name: name.trim() || "New Battlemap", squaresX: sx, squaresY: sy, feetPerSquare: Math.round(feet * 100) / 100, gridType: grid, ...(room && { roomMargin: Math.max(1, Math.min(2, Math.floor(Math.min(sx, sy) / 6))) }) });
              } else {
                store.send({ t: "create_project", name: name.trim() || "New Map", width: size, height: size, kmPerPx, template, seed: Math.floor(Math.random() * 1e9), lakes });
              }
              onClose();
            }}
          >
            Create
          </button>
        </div>
      </div>
    </div>
  );
}

/** Delete the open map, after asking. Its folder is moved into the maps folder's "Deleted maps" (nothing is erased), and another map opens. */
function DeleteMap({ meta }: { meta: MapMeta }) {
  const [asking, setAsking] = useState(false);
  const kind = meta.kind === "city" ? "settlement map" : meta.kind === "battle" ? "battlemap" : "map";
  return (
    <section data-testid="delete-map">
      <button className="danger" onClick={() => setAsking(true)} data-testid="delete-map-open">Delete this {kind}…</button>
      {asking && (
        <div className="modal-back" onMouseDown={() => setAsking(false)}>
          <div className="modal" role="dialog" aria-modal="true" data-testid="delete-map-dialog" onMouseDown={(e) => e.stopPropagation()}>
            <h2>Delete "{meta.name}"?</h2>
            <p className="muted">It disappears from your maps, with its {meta.kind === "battle" ? "levels, " : ""}checkpoints, pictures and chat. Its folder is not erased: it is moved into <b>Deleted maps</b> inside your maps folder, so you can bring it back by moving the folder back out. Another map opens in its place.</p>
            <p className="muted">Maps made from it (regional maps, battlemaps) are kept.</p>
            <div className="row end">
              <button onClick={() => setAsking(false)} data-testid="delete-map-cancel">Cancel</button>
              <button className="danger" onClick={() => { setAsking(false); store.send({ t: "delete_project", id: meta.id }); }} data-testid="delete-map-confirm">Delete</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

/** "City here": a name and a size (suggested by the kind of place clicked) for a city map started from a spot on the world map. */
function CityHereDialog({ spot, onClose, onMake }: { spot: { x: number; y: number; place: { name: string; type: string } | null }; onClose: () => void; onMake: (name: string) => void }) {
  const size = citySizeForPlace(spot.place?.type);
  const [name, setName] = useState(spot.place?.name ?? "");
  const [w, setW] = useState(size.widthM), [h, setH] = useState(size.heightM);
  const u = unitsNow(), step = u === "metric" ? 50 : 100;
  const make = () => { const n = name.trim() || "Settlement"; store.send({ t: "create_city_here", name: n, x: spot.x, y: spot.y, widthM: Math.round(w), heightM: Math.round(h) }); onMake(n); };
  return (
    <div className="modal-back" onMouseDown={onClose}>
      <div className="modal" role="dialog" aria-modal="true" data-testid="city-here-dialog" onMouseDown={(e) => e.stopPropagation()}>
        <h2>A settlement map {spot.place ? <>of {spot.place.name}</> : "here"}</h2>
        <p className="muted">Its climate, height above the sea, slope, coast, river and woods come from this spot on the world map. A world-map pixel is a kilometre or more, so it is a rough start to shape.</p>
        <label>Name<input autoFocus value={name} maxLength={80} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && make()} data-testid="city-here-name" /></label>
        <div className="row">
          <label>Width ({lenUnit(u)})<input type="number" min={Math.round(fromM(50, u))} max={Math.round(fromM(6000, u))} step={step} value={Math.round(fromM(w, u))} onChange={(e) => setW(toM(Number(e.target.value), u))} data-testid="city-here-w" /></label>
          <label>Height ({lenUnit(u)})<input type="number" min={Math.round(fromM(50, u))} max={Math.round(fromM(6000, u))} step={step} value={Math.round(fromM(h, u))} onChange={(e) => setH(toM(Number(e.target.value), u))} data-testid="city-here-h" /></label>
        </div>
        <div className="row end">
          <button onClick={onClose}>Cancel</button>
          <button className="primary" onClick={make} data-testid="city-here-make">Make settlement map</button>
        </div>
      </div>
    </div>
  );
}
