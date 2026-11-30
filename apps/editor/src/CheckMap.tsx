/**
 * Check my map (the Map panel, every kind of map): the server's list of likely problems on the open map (apps/server mapCheck.ts), each a click away (selected and
 * brought into view), with a Fix button only where the fix is safe (one undo step).
 */
import { useSyncExternalStore } from "react";
import type { MapMeta } from "@mapmaker/core";
import { store } from "./store.ts";
import { focusBus } from "./focusBus.ts";

export function CheckMapBox({ meta, onPick }: { meta: MapMeta; onPick: (id: string) => void }) {
  const c = useSyncExternalStore(store.subscribe, () => store.getState().mapCheck);
  const mine = c && c.projectId === meta.id ? c : null;
  return (
    <section data-testid="check-map">
      <h3>Check my map</h3>
      <div className="row">
        <button onClick={() => store.checkMap()} disabled={!!mine?.busy} title="Look for likely problems: on a world map lakes with no way out and places off the map; on a settlement buildings in water or on streets; on a battlemap doors not on a wall, rooms with no door, stairs that lead nowhere" data-testid="check-map-run">
          {mine?.busy ? "Checking…" : mine?.problems ? "Check again" : "Check my map"}
        </button>
      </div>
      {mine?.problems && !mine.problems.length && <p className="muted" data-testid="check-map-none">Nothing found to look at. ✓</p>}
      {mine?.problems && mine.problems.length > 0 && (
        <ul className="check-list" data-testid="check-map-list">
          {mine.problems.map((p, i) => (
            <li key={i}>
              <button className="place-row" disabled={!p.box && !p.id} onClick={() => { if (p.id) onPick(p.id); if (p.box) focusBus.show(p.box); }} title={p.box ? "Show it" : undefined}>
                <span>{p.what}</span>
              </button>
              {p.fix && <button onClick={() => { const fx = p.fix!; if (fx.drain) store.send({ t: "drain_lake", x: fx.drain.x, y: fx.drain.y }); else if (fx.patch) store.send({ t: "cmd", cmd: { op: "features", patch: fx.patch }, label: fx.label }); }} data-testid="check-map-fix">{p.fix.label}</button>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
