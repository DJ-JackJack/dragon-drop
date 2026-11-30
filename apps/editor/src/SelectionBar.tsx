/**
 * The bar over the map that says what is selected, lets the DM lock Claude's edits to an area, and has the "Ask Claude about this" box
 * (which types the question into the Claude Code terminal, with a pointer to the selection, when Claude is idle).
 */
import { type ReactNode, useEffect, useState } from "react";
import { forAssistant, useAssistantName } from "./assistantName.ts";
import { type Features, type Selection, describeSelection, selectionShape } from "@mapmaker/core";
import type { LineAction } from "./lineUi.ts";

export interface AskResult {
  ok: boolean;
  message: string;
}

export function SelectionBar({ selection, lock, lockPref, features, kmPerPx, canAsk, onClear, onLockPref, onAsk, actions, makeOptions }: {
  selection: Selection | null;
  lock: boolean;
  lockPref: boolean;
  features: Features;
  kmPerPx: number;
  /** The desktop app, where the Claude Code terminal can be typed into. */
  canAsk: boolean;
  onClear: () => void;
  onLockPref: (on: boolean) => void;
  onAsk: (text: string, selection: string, locked: boolean) => Promise<AskResult>;
  /** A line's quick buttons (lineUi.ts): something built along it at once, without the AI. */
  actions?: LineAction[];
  /** Settings for those buttons, shown under them (a world map's size and side: LineMakeOptions). */
  makeOptions?: ReactNode;
}) {
  const ai = useAssistantName();
  const [text, setText] = useState("");
  const [note, setNote] = useState<AskResult | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 7000);
    return () => clearTimeout(t);
  }, [note]);
  if (!selection) return null;
  const hasShape = !!selectionShape(selection, features);
  const desc = describeSelection(selection, features, kmPerPx);
  const submit = async () => {
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true);
    const r = await onAsk(t, desc, lock);
    setBusy(false);
    setNote(r);
    if (r.ok) setText("");
  };
  return (
    <div className="selection-bar" data-testid="selection-bar">
      <div className="sel-row">
        <span className="sel-what" data-testid="selection-text">Selected: {desc}</span>
        <button className="ghost" onClick={onClear} title="Clear the selection (Esc)" data-testid="selection-clear">Clear</button>
      </div>
      {hasShape && (
        <label className="check sel-lock" title={forAssistant("While this is on, anything Claude changes on the terrain is kept inside the area (with a soft edge), and it can't move or add places, labels, roads or regions outside it. Your own brushes are never held.", ai)}>
          <input type="checkbox" data-testid="selection-lock" checked={lockPref} onChange={(e) => onLockPref(e.target.checked)} />
          {forAssistant(lock ? "Claude's edits are locked to this area" : "Lock Claude's edits to this area", ai)}
        </label>
      )}
      {actions?.length ? (
        <div className="sel-row sel-make" role="group" aria-label="Make something here" data-testid="selection-make">
          <span className="muted">Make it:</span>
          {actions.map((a) => <button key={a.id} onClick={() => { a.run(); if (!a.keep) onClear(); }} title={a.title} data-testid={`selection-make-${a.id}`}>{a.label}</button>)}
          {makeOptions}
        </div>
      ) : null}
      {canAsk ? (
        <form className="sel-ask" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <input
            data-testid="selection-ask-input" value={text} maxLength={500} placeholder="Ask Claude about this…"
            onChange={(e) => setText(e.target.value)}
          />
          <button type="submit" disabled={!text.trim() || busy} data-testid="selection-ask-send">Ask Claude</button>
        </form>
      ) : (
        <p className="muted sel-hint">{forAssistant("Claude can see this selection: say \u201cthis\u201d or \u201cmy selection\u201d.", ai)}</p>
      )}
      {note && <div className={`sel-note ${note.ok ? "ok" : "bad"}`} data-testid="selection-note">{note.message}</div>}
    </div>
  );
}
