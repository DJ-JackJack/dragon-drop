/**
 * The settings beside a world map line's Make it buttons (lineUi.ts `lineMake`): how big the feature is (times its usual size for the map's scale), and for a cliff
 * or a coast whether the high ground or the land goes on the other side from the one it would choose (the side already higher, or with more land).
 */
import { useSyncExternalStore } from "react";
import { lineMake } from "./lineUi.ts";

const SIZES = [[0.5, "Small"], [1, "Medium"], [2, "Large"]] as const;

export function LineMakeOptions() {
  const o = useSyncExternalStore(lineMake.subscribe, lineMake.get);
  return (
    <span className="sel-make-opts">
      <span className="seg" role="group" aria-label="How big" title="How big the range, hills, ridge, valley, gorge, cliff or coast is, for this map's scale" data-testid="line-make-size">
        {SIZES.map(([v, label]) => (
          <button key={v} className={o.size === v ? "on" : ""} onClick={() => lineMake.set({ size: v })} data-testid={`line-make-size-${label.toLowerCase()}`}>{label}</button>
        ))}
      </span>
      <label className="check" title="A cliff's high ground or a coast's land goes on the other side from the one chosen by itself (the side already higher, or with more land)">
        <input type="checkbox" checked={o.flip} onChange={(e) => lineMake.set({ flip: e.target.checked })} data-testid="line-make-flip" /> Other side
      </label>
    </span>
  );
}
