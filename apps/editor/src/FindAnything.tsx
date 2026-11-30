/**
 * Find anything (Ctrl+K): one box that finds the tools, the settings, the Map panel's sections, the things on the map (places, labels, roads, rivers and lakes, regions,
 * realms; streets, buildings, districts, walls; room notes, objects, doors) and the other maps, by name, and takes you there: the tool is chosen, the settings tab
 * opened, the section scrolled into view, the thing selected and brought into view, the map opened. From the 0.1.13 hand test, where controls couldn't be found.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { Features, MapMeta, ProjectInfo } from "@mapmaker/core";
import { type FocusBox, focusBus } from "./focusBus.ts";
import { battleGroups, cityGroups } from "./ObjectsList.tsx";
import { forAssistant } from "./assistantName.ts";
import { type FindKind, SECTIONS, type SectionTab, TOOL_CONTROLS } from "./findLists.ts";

export type { FindKind } from "./findLists.ts";
interface ToolGroup { name: string; tools: { id: string; label: string; key: string; tip: string }[] }
type Result =
  | { type: "tool"; id: string; label: string; what: string }
  | { type: "setting"; id: string; label: string; what: string }
  | { type: "section"; id: string; label: string; what: string; tab?: SectionTab }
  | { type: "thing"; id: string; label: string; what: string; box?: FocusBox }
  | { type: "map"; id: string; label: string; what: string };

const TYPE_NAME: Record<Result["type"], string> = { tool: "tool", setting: "Settings", section: "Map panel", thing: "on the map", map: "map" };

/** A world map's things, by kind. */
function worldGroups(f: Features, meta: MapMeta): { title: string; rows: { id: string; name: string; what: string; box?: FocusBox }[] }[] {
  const r = Math.max(8, meta.width * 0.04), around = (x: number, y: number): FocusBox => ({ x0: x - r, y0: y - r, x1: x + r, y1: y + r });
  const boxOf = (pts: readonly (readonly number[])[]): FocusBox => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of pts) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
    return { x0, y0, x1, y1 };
  };
  return [
    { title: "Places", rows: f.places.map((p) => ({ id: p.id, name: p.name, what: p.type, box: around(p.x, p.y) })) },
    { title: "Labels", rows: f.labels.map((l) => ({ id: l.id, name: l.text, what: `${l.kind} label`, box: around(l.x, l.y) })) },
    { title: "Rivers and lakes", rows: (f.waterNames ?? []).map((w) => ({ id: w.id, name: w.name, what: w.kind, box: around(w.x, w.y) })) },
    { title: "Roads and borders", rows: (f.lines ?? []).filter((l) => l.points.length).map((l) => ({ id: l.id, name: l.name ?? "", what: l.kind, box: boxOf(l.points) })) },
    { title: "Climate regions", rows: (f.regions ?? []).filter((x) => x.polygon.length).map((x) => ({ id: x.id, name: x.name, what: "climate region", box: boxOf(x.polygon) })) },
    { title: "Realms", rows: (f.realms ?? []).map((x) => ({ id: x.id, name: x.name, what: "realm" })) },
    { title: "River sources", rows: (f.sources ?? []).map((s) => ({ id: s.id, name: s.name ?? "", what: `${s.size} source`, ...(s.x !== undefined && s.y !== undefined && { box: around(s.x, s.y) }) })) },
  ];
}

export function FindAnything({ kind, meta, features, projects, toolGroups, settings, onTool, onThing, onMap, onSettings, onSection, onClose }: {
  kind: FindKind; meta: MapMeta | null; features: Features; projects: ProjectInfo[]; toolGroups: ToolGroup[];
  /** The Settings tabs (the Windows app only). */
  settings: readonly (readonly [string, string])[];
  onTool: (id: string) => void; onThing: (id: string) => void; onMap: (id: string) => void; onSettings: (tab: string) => void; onSection: (testId: string, tab?: SectionTab) => void; onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); }, []);
  const all = useMemo<Result[]>(() => {
    const out: Result[] = [];
    for (const g of toolGroups) for (const t of g.tools) out.push({ type: "tool", id: t.id, label: t.label, what: `${forAssistant(t.tip)}${t.key ? ` (${t.key})` : ""}` });
    const toolIds = new Set(toolGroups.flatMap((g) => g.tools.map((t) => t.id)));
    for (const c of TOOL_CONTROLS) if (c.kinds.includes(kind) && toolIds.has(c.tool)) out.push({ type: "tool", id: c.tool, label: c.label, what: c.words });
    for (const [id, label] of settings) out.push({ type: "setting", id, label, what: "a tab of Settings" });
    for (const s of SECTIONS) if (s.kinds.includes(kind)) out.push({ type: "section", id: s.id, label: s.label, what: s.words, ...(s.tab && { tab: s.tab }) });
    const groups = !meta ? [] : kind === "city" ? cityGroups(features) : kind === "battle" ? battleGroups(features) : worldGroups(features, meta);
    for (const g of groups) for (const r of g.rows) if (r.name) out.push({ type: "thing", id: r.id, label: r.name, what: `${r.what} · ${g.title.toLowerCase()}`, ...(r.box && { box: r.box }) });
    for (const p of projects) if (p.id !== meta?.id) out.push({ type: "map", id: p.id, label: p.name, what: p.kind === "battle" ? "battlemap" : p.kind === "city" ? "settlement map" : "world map" });
    return out;
  }, [kind, meta, features, projects, toolGroups, settings]);
  const results = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return all.filter((r) => r.type === "tool").slice(0, 12);
    const scored: { r: Result; s: number }[] = [];
    for (const r of all) {
      const name = r.label.toLowerCase(), hay = `${name} ${r.what.toLowerCase()} ${TYPE_NAME[r.type].toLowerCase()}`;
      if (!words.every((w) => hay.includes(w))) continue;
      const first = words[0];
      scored.push({ r, s: name === q.trim().toLowerCase() ? 0 : name.startsWith(first) ? 1 : name.includes(first) ? 2 : 3 });
    }
    return scored.sort((a, b) => a.s - b.s || a.r.label.localeCompare(b.r.label)).slice(0, 40).map((x) => x.r);
  }, [all, q]);
  useEffect(() => { setAt(0); }, [q]);
  const go = (r: Result | undefined) => {
    if (!r) return;
    onClose();
    if (r.type === "tool") onTool(r.id);
    else if (r.type === "setting") onSettings(r.id);
    else if (r.type === "section") onSection(r.id, r.tab);
    else if (r.type === "map") onMap(r.id);
    else { onThing(r.id); if (r.box) focusBus.show(r.box); }
  };
  return (
    <div className="modal-back find-back" onMouseDown={onClose} data-testid="find-anything">
      <div className="modal find-box" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Find anything">
        <input
          ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a tool, a setting, a place, a street, a map…" aria-label="Find anything" data-testid="find-input"
          onKeyDown={(e) => {
            if (e.key === "Escape") { e.preventDefault(); onClose(); }
            else if (e.key === "ArrowDown") { e.preventDefault(); setAt((i) => Math.min(results.length - 1, i + 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setAt((i) => Math.max(0, i - 1)); }
            else if (e.key === "Enter") { e.preventDefault(); go(results[at]); }
          }}
        />
        <ul className="find-results" role="listbox" data-testid="find-results">
          {results.map((r, i) => (
            <li key={`${r.type}:${r.id}:${r.label}`} role="option" aria-selected={i === at} className={i === at ? "on" : ""} onMouseEnter={() => setAt(i)} onClick={() => go(r)} data-testid={`find-${r.type}-${r.id}`}>
              <b>{r.label}</b> <span className="muted">{r.what.length > 90 ? `${r.what.slice(0, 88)}…` : r.what}</span>
              <span className="find-type">{TYPE_NAME[r.type]}</span>
            </li>
          ))}
          {!results.length && <li className="muted">Nothing by that name. Try another word.</li>}
        </ul>
        <p className="muted find-help">↑ ↓ to choose · Enter to go · Esc to close</p>
      </div>
    </div>
  );
}
