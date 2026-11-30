/** The settlement's Water tool (core cityWater.ts): what it does, in the tool bar's words, and the note that says what it did. */
import { type Units, fmtLen, fmtLenArea } from "@mapmaker/core";
import type { WaterMode } from "./cityUi.ts";

export const WATER_MODES: { id: WaterMode; name: string; hint: string }[] = [
  { id: "lake", name: "Fill a hollow", hint: "Click in a hollow: water fills it up to its lowest rim, shallow at the edges and deep in the middle. Lower the land first with the Land tool's brushes to make one." },
  { id: "spring", name: "Spring", hint: "Click where a stream starts: it runs downhill by itself, filling the dips it meets into ponds, until it reaches water or the map's edge. [ and ] change its width." },
  { id: "river", name: "River", hint: "Click points along the river's course; double-click or press Enter to finish. Its bed is cut into the land so it always runs downhill (a course drawn uphill is turned round). [ and ] change its width." },
];

/** What a water request did, for the note at the bottom of the window. */
export function waterNote(r: Record<string, unknown>, u: Units): string {
  const n = (k: string) => (typeof r[k] === "number" ? (r[k] as number) : 0);
  if (r.did === "filled a hollow") {
    const s = r.spills as Record<string, unknown> | string | undefined;
    const spills = typeof s === "object" && s ? ("over_the_rim_at" in s ? "; it spills over the lowest rim" : "into_water_at" in s ? "; it meets other water" : "; it spills off the map's edge") : "";
    return `Filled a hollow: ${fmtLenArea(n("area_m2"), u)} of water, up to ${fmtLen(n("deepest_m"), u)} deep${spills}. Undo takes it back.`;
  }
  if (r.did === "a stream from a spring") {
    const ponds = Array.isArray(r.ponds) ? r.ponds.length : 0;
    return `A stream ${fmtLen(n("length_m"), u)} long, falling ${fmtLen(n("falls_m"), u)}${ponds ? `, with ${ponds} pond${ponds === 1 ? "" : "s"} on the way` : ""}; it ${String(r.ends ?? "stops")}. Undo takes it back.`;
  }
  return `A river ${fmtLen(n("length_m"), u)} long, its bed cut into the land and falling ${fmtLen(n("bed_falls_m"), u)}${r.turned_round ? " (it was drawn uphill, so it runs the other way)" : ""}. Undo takes it back.`;
}
