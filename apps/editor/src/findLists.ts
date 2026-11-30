/** What Find anything (FindAnything.tsx) finds besides the tools, settings, things and maps: the Map panel's sections, and controls that live in a tool's bar. */

export type FindKind = "world" | "city" | "battle";
export type SectionTab = "history" | "notes";

/** The Map panel's sections worth finding by name (by their test ids), per kind of map; `tab` opens that tab of the panel first. */
export const SECTIONS: { kinds: FindKind[]; id: string; label: string; words: string; tab?: SectionTab }[] = [
  { kinds: ["world", "city", "battle"], id: "notes", label: "Notes", words: "brief lore facts open questions write down", tab: "notes" },
  { kinds: ["world"], id: "copy-from-map", label: "Copy from another map", words: "land places labels roads climate regions rivers copy original" },
  { kinds: ["world", "city", "battle"], id: "where-lies", label: "Where it lies on another map", words: "linked world map original open it there locate" },
  { kinds: ["world", "city", "battle"], id: "player-screen-box", label: "Player screen", words: "tv table second screen players fog reveal" },
  { kinds: ["battle"], id: "player-screen-open", label: "Player screen", words: "tv table second screen players fog reveal" },
  { kinds: ["world", "city", "battle"], id: "checkpoints", label: "Checkpoints", words: "save restore backup" },
  { kinds: ["world", "city", "battle"], id: "prep-pack", label: "Session prep pack", words: "export zip foundry print players room keys next session" },
  { kinds: ["world", "city", "battle"], id: "check-map", label: "Check my map", words: "problems mistakes errors find faults lint" },
  { kinds: ["world", "city", "battle"], id: "other-maps", label: "Other maps", words: "duplicate copy compare" },
  { kinds: ["world", "city", "battle"], id: "map-units", label: "Measurements", words: "imperial metric miles feet km metres units" },
  { kinds: ["world", "city", "battle"], id: "history", label: "History", words: "undo changes log earlier", tab: "history" },
  { kinds: ["world"], id: "regional", label: "Regional maps", words: "detail map parent" },
  { kinds: ["world"], id: "ground-legend", label: "Ground legend", words: "biomes kinds of ground forest desert" },
  { kinds: ["world"], id: "grid-panel", label: "Grid", words: "hex square overlay coordinates" },
  { kinds: ["world"], id: "extras-panel", label: "Title, scale bar and compass", words: "furniture frame map extras" },
  { kinds: ["world"], id: "water-section", label: "Rivers and lakes", words: "named water carve valleys" },
  { kinds: ["world"], id: "show-realms", label: "Realms", words: "kingdoms provinces political" },
  { kinds: ["city"], id: "city-land", label: "Land and climate", words: "hills slope climate snow elevation" },
];

/**
 * Controls that live in a tool's bar or in a panel a tool opens (the buttons for what only the AI could do once, docs/WITHOUT-AI.md): found by their own names, and
 * choosing one chooses its tool (found trying 0.1.17: "notes", "copy from" and the like found nothing). `tool` must be one of that kind's tools.
 */
export const TOOL_CONTROLS: { kinds: FindKind[]; tool: string; label: string; words: string }[] = [
  { kinds: ["world"], tool: "land", label: "Sea level", words: "raise lower the sea flood coast (Land and Water tools)" },
  { kinds: ["world"], tool: "smooth", label: "Weather the whole map", words: "erode erosion valleys ridges (Smooth tool)" },
  { kinds: ["world"], tool: "area", label: "Land, hills, sea or weathering in an area", words: "make it island hilly erode (select an area)" },
  { kinds: ["world"], tool: "area", label: "Put back the land from a checkpoint", words: "restore undo an area (select an area)" },
  { kinds: ["world"], tool: "area", label: "Follow this line", words: "range ridge valley gorge cliff coast along a line (Select area, Line)" },
  { kinds: ["world"], tool: "river", label: "Drain a lake", words: "lake outlet fill it in hollow (Rivers tool, point at the lake)" },
  { kinds: ["world"], tool: "line", label: "Reefs across the straits", words: "reef archipelago ring of islands (Roads tool, Reef)" },
  { kinds: ["world"], tool: "line", label: "Reefs along the outer coasts", words: "reef archipelago ring of islands (Roads tool, Reef)" },
  { kinds: ["world"], tool: "realm", label: "Fill a realm inside a border", words: "kingdom province fill closed border region (Realm tool, Fill)" },
  { kinds: ["city"], tool: "select", label: "Line a street with houses", words: "buildings frontage houses along a street (select a street)" },
  { kinds: ["city"], tool: "street", label: "Streets that follow the land", words: "route road hill slope follow the land (Street tool)" },
];
