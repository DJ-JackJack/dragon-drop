/**
 * A session prep pack (the Map panel): choose the maps for the next session and get one zip (Hub.prepPack, GET /api/prep-pack): battlemaps as Foundry scenes,
 * Universal VTT, pages to print or pictures; world maps and settlements as pictures for the players; every battlemap's room key on one sheet to print.
 */
import { useState } from "react";
import type { MapMeta, ProjectInfo } from "@mapmaker/core";
import { downloadBlob } from "./exportMap.ts";

const FORMATS = [
  { id: "foundry", name: "Foundry scenes" },
  { id: "uvtt", name: "Universal VTT files" },
  { id: "print", name: "Pages to print (1 inch a square)" },
  { id: "png", name: "Pictures (PNG)" },
] as const;

export function PrepPackBox({ meta, projects }: { meta: MapMeta; projects: ProjectInfo[] }) {
  const [open, setOpen] = useState(false);
  return (
    <section data-testid="prep-pack">
      <h3>Session prep pack</h3>
      <p className="muted">The maps for your next session in one folder: battlemaps for your tabletop or to print, the world map and settlements for the players, and the room keys on one sheet.</p>
      <div className="row"><button onClick={() => setOpen(true)} data-testid="prep-pack-open">Make a prep pack…</button></div>
      {open && <PrepPackDialog meta={meta} projects={projects} onClose={() => setOpen(false)} />}
    </section>
  );
}

function PrepPackDialog({ meta, projects, onClose }: { meta: MapMeta; projects: ProjectInfo[]; onClose: () => void }) {
  const [chosen, setChosen] = useState<Set<string>>(() => new Set([meta.id]));
  const [format, setFormat] = useState<(typeof FORMATS)[number]["id"]>("foundry");
  const [gm, setGm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const kindName = (p: ProjectInfo) => (p.kind === "battle" ? "battlemap" : p.kind === "city" ? "settlement" : "world map");
  const toggle = (id: string) => setChosen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const make = async () => {
    setBusy(true);
    setError(null);
    try {
      const q = new URLSearchParams({ maps: [...chosen].join(","), battle: format, ...(gm && { gm: "1" }) });
      const res = await fetch(`/api/prep-pack?${q}`);
      if (!res.ok) throw new Error(await res.text());
      downloadBlob(await res.blob(), "Session prep pack.zip");
      onClose();
    } catch (e) {
      setError((e as Error).message || "The pack couldn't be made.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="modal-back" onMouseDown={onClose}>
      <div className="modal prep-pack" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Session prep pack" data-testid="prep-pack-dialog">
        <h2>Session prep pack</h2>
        <div className="prep-maps">
          {projects.map((p) => (
            <label key={p.id} className="check">
              <input type="checkbox" checked={chosen.has(p.id)} onChange={() => toggle(p.id)} data-testid={`prep-map-${p.id}`} /> {p.name} <span className="muted">{kindName(p)}</span>
            </label>
          ))}
        </div>
        <label className="field">Battlemaps as
          <select value={format} onChange={(e) => setFormat(e.target.value as typeof format)} data-testid="prep-format">
            {FORMATS.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </label>
        <label className="check" title="Leave this off for what the players see: GM-only places, labels, roads, objects and lights are left out">
          <input type="checkbox" checked={gm} onChange={(e) => setGm(e.target.checked)} data-testid="prep-gm" /> My own copy (with what is GM only)
        </label>
        {error && <p className="error-text" data-testid="prep-error">{error}</p>}
        <div className="row">
          <button className="primary" onClick={() => void make()} disabled={busy || !chosen.size} data-testid="prep-make">{busy ? "Making the pack…" : `Make the pack (${chosen.size} map${chosen.size === 1 ? "" : "s"})`}</button>
          <button onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
