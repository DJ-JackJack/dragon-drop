/**
 * The gazetteer: every named place of a world map as a Markdown table, sorted by name (the AI's export_gazetteer, the Export dialog's Download the gazetteer): its name,
 * its kind, where it is in map px, how far it is from the map's top-left corner in the map's units, and its notes. Pure.
 */
import type { Place } from "./features.ts";
import { placeKind } from "./placeKinds.ts";
import { type Units, distUnit, fromKm } from "./units.ts";

const cell = (s: string) => s.replace(/\|/g, "/").replace(/\s*\n\s*/g, " ").trim();

export function gazetteerTable(places: readonly Place[], kmPerPx: number, units: Units): string {
  if (!places.length) return "";
  const u = distUnit(units), far = (px: number) => Math.round(fromKm(px * kmPerPx, units));
  const rows = [...places].sort((a, b) => a.name.localeCompare(b.name))
    .map((p) => `| ${cell(p.name)} | ${placeKind(p.type).name} | (${Math.round(p.x)}, ${Math.round(p.y)}) | ${far(p.x)} ${u} east, ${far(p.y)} ${u} south | ${cell(p.notes ?? "")} |`);
  return [`| Name | Kind | Map px | From the top-left corner | Notes |`, "|---|---|---|---|---|", ...rows].join("\n");
}
