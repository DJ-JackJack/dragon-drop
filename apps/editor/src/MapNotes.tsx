/**
 * The Notes tab: the map's own notes (its brief, `brief.md`: what the DM settled, measured facts, open questions), the same file the AI reads with get_brief and adds to
 * when the DM confirms something. Read and written here with no AI at all (the standing rule, docs/WITHOUT-AI.md). Saved with Save, Ctrl+Enter, or on leaving the box; when the
 * notes change elsewhere meanwhile (the AI added to them), that is said and the DM's own text is kept until they choose. A detail map also shows its world map's notes.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import type { MapMeta } from "@mapmaker/core";
import { forAssistant, useAssistantName } from "./assistantName.ts";
import { store } from "./store.ts";

export function NotesPanel({ meta }: { meta: MapMeta }) {
  const brief = useSyncExternalStore(store.subscribe, () => store.getState().brief);
  const ai = useAssistantName();
  const [draft, setDraft] = useState<string | null>(null);
  const [base, setBase] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => { setDraft(null); setBase(null); setSaved(false); store.send({ t: "brief_get" }); }, [meta.id]);
  if (!brief || brief.map !== meta.id) return <section data-testid="notes"><h3>Notes</h3><p className="muted">Reading the notes…</p></section>;
  const text = draft ?? brief.text;
  const dirty = draft !== null && draft !== brief.text;
  const changedMeanwhile = draft !== null && base !== null && base !== brief.text;
  const save = () => {
    if (draft === null) return;
    if (draft !== brief.text) store.send({ t: "brief_set", text: draft });
    setDraft(null); setBase(null); setSaved(true);
  };
  return (
    <section data-testid="notes">
      <h3>Notes</h3>
      <p className="muted">{forAssistant("Your notes on this map: what you have settled (names, history, who lives where), measured facts, and open questions. They are yours: Claude reads them before changing the setting, and adds only what you confirm.", ai)}</p>
      <textarea className="notes-text" value={text} rows={18} spellCheck data-testid="notes-text"
        placeholder={"# The setting\n\n## Settled\n- …\n\n## Open questions\n- …"}
        onChange={(e) => { if (draft === null) setBase(brief.text); setDraft(e.target.value); setSaved(false); }}
        onBlur={() => { if (dirty) save(); }}
        onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); } }} />
      {changedMeanwhile && (
        <p className="muted" data-testid="notes-changed">
          {forAssistant("The notes were changed meanwhile (Claude added to them). Saving keeps yours; ", ai)}
          <button className="link" onClick={() => { setDraft(null); setBase(null); }}>show the new ones instead</button>.
        </p>
      )}
      <div className="row">
        <button className="primary" disabled={!dirty} onClick={save} title="Save the notes (Ctrl+Enter; they are also saved when you leave the box)" data-testid="notes-save">Save</button>
        {draft !== null && <button onClick={() => { setDraft(null); setBase(null); }} data-testid="notes-discard">Discard changes</button>}
        {saved && !dirty && <span className="muted" data-testid="notes-saved">Saved.</span>}
      </div>
      {brief.parent && (
        <>
          <h3>From {brief.parent.name}</h3>
          <p className="muted">The world map's notes (open that map to change them).</p>
          <pre className="notes-parent" data-testid="notes-parent">{brief.parent.text.trim() || "(none yet)"}</pre>
        </>
      )}
    </section>
  );
}
