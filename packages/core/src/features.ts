/** Vector features drawn over the terrain: named places (the gazetteer) and map labels. */
import type { RiverInflow } from "./hydrology.ts";
import type { TracePicture } from "./trace.ts";

import { PLACE_KINDS, type PlaceType } from "./placeKinds.ts"; // (PlaceType itself is exported from placeKinds.ts, through the index)

export interface Place {
  id: string;
  /** The DM's own notes on it: a web page (a wiki, a shared document), an Obsidian or OneNote note, or a file or folder on their PC (links.ts). */
  link?: string;
  /** For the DM's eyes only: shown faintly in the editor, left out of pictures and exports for players (secrets.ts). */
  gmOnly?: boolean;
  name: string;
  type: PlaceType;
  /** Map px. */
  x: number;
  y: number;
  notes?: string;
  /** Hide the name next to the marker (e.g. when a separate label is used). */
  hideName?: boolean;
  /** Don't draw a marker: for landmarks the terrain already shows (a peak, a crater). */
  hideMarker?: boolean;
  /** Where the name goes relative to the marker (default "auto": the first free side). */
  namePos?: NamePos;
  /** Its name's own size on the map, a multiplier of the usual size (NAME_SIZE_MIN..NAME_SIZE_MAX; missing: 1). */
  nameSize?: number;
}

export type NamePos = "auto" | "right" | "left" | "above" | "below";

export type LabelKind = "sea" | "region" | "range" | "island" | "feature";

export interface MapLabel {
  id: string;
  /** For the DM's eyes only: shown faintly in the editor, left out of pictures and exports for players (secrets.ts). */
  gmOnly?: boolean;
  text: string;
  kind: LabelKind;
  /** Centre of the label, map px. */
  x: number;
  y: number;
  /** Rotation in degrees (clockwise). */
  angle?: number;
  /** Bend: -1..1 (positive arches upward like a rainbow). */
  curve?: number;
  /** Size multiplier (default 1). */
  size?: number;
  /**
   * Optional line (map px) the text follows, e.g. a range's crest or a river. The text is
   * centred on it and reads left to right; angle and curve are ignored. x/y is its midpoint.
   */
  path?: [number, number][];
  /** With a path: stretch the letter spacing so the name runs the length of the line. */
  spread?: boolean;
}

/**
 * An area whose climate replaces the natural gradient inside its borders (a spirit's domain,
 * a curse, an eternal winter). Unset values leave that part of the climate alone.
 */
export interface ClimateRegion {
  id: string;
  name: string;
  /** Outline (map px), closed automatically. */
  polygon: [number, number][];
  /** 0 frozen, 0.25 cold, 0.5 temperate, 0.75 warm, 1 hot. */
  temperature?: number;
  /** 0 arid, 0.25 dry, 0.5 normal, 0.75 wet, 1 lush. */
  moisture?: number;
  /** Ground snow cover 0..1, even on low ground. */
  snow?: number;
  /** Bare dark stone cover 0..1: the land inside shows dark rock instead of grass and forest (rocky outcroppings, scorched or barren ground). */
  rock?: number;
  /** Volcanic ground cover 0..1: black ash plains, dark lava fields with glowing cracks and cinders (volcanic country, scorched land); black-sand shores. */
  volcanic?: number;
  /** How completely it overrides the natural climate, 0..1 (default 1). */
  strength?: number;
  /** "hard": a sharp edge; "soft" (default): blends across blendKm. */
  border?: "hard" | "soft";
  /** Width of a soft border in km (default 80). */
  blendKm?: number;
  /** Who or what holds it (free text, e.g. a spirit). */
  owner?: string;
  notes?: string;
}

export type LineKind = "road" | "trail" | "border" | "reef";

/** A road, trail or border: a polyline on the map. */
export interface MapLine {
  id: string;
  /** For the DM's eyes only: shown faintly in the editor, left out of pictures and exports for players (secrets.ts). */
  gmOnly?: boolean;
  kind: LineKind;
  name?: string;
  /** Map px. */
  points: [number, number][];
  /** Borders: join the last point back to the first. */
  closed?: boolean;
  notes?: string;
}

export type WallKind = "wall" | "door" | "secret" | "window" | "invisible";

/** What a battlemap wall is built of, when no picture from the asset packs is given (missing = stone, as walls always were). */
export type WallLook = "stone" | "brick" | "wood" | "plaster" | "rock";
export const WALL_LOOKS: WallLook[] = ["stone", "brick", "wood", "plaster", "rock"];
export const WALL_LOOK_NAMES: Record<WallLook, string> = { stone: "Stone", brick: "Brick", wood: "Wood", plaster: "Plaster", rock: "Cave rock" };

/** A wall, door, secret door, window or invisible barrier on a battlemap. Points are in grid squares. */
export interface MapWall {
  id: string;
  kind: WallKind;
  points: [number, number][];
  /** Join the last point back to the first. */
  closed?: boolean;
  /** Doors: drawn and exported open. */
  open?: boolean;
  /** Doors: locked (Foundry only). */
  locked?: boolean;
  /** Built automatically around painted floor (so it can be rebuilt without piling up). */
  auto?: boolean;
  notes?: string;
  /** What it is built of (missing: stone). */
  look?: WallLook;
  /** A picture from the asset packs drawn along it instead (an asset id): a long strip is laid along the wall, a square texture tiled along it. */
  asset?: string;
  /** For a square texture: squares one repeat covers (default 1). */
  tile?: number;
  /** Doors and windows: a picture from the asset packs drawn in the opening (an asset id), instead of the wooden door or the glass. Stretched to the opening's width, keeping its shape. */
  portal?: string;
}

/** The straight pieces a wall is made of (a closed wall includes the piece back to its start). */
export function wallSegments(w: MapWall): [[number, number], [number, number]][] {
  const pts = w.closed && w.points.length > 2 ? [...w.points, w.points[0]] : w.points;
  const out: [[number, number], [number, number]][] = [];
  for (let i = 1; i < pts.length; i++) out.push([pts[i - 1], pts[i]]);
  return out;
}

/** A light on a battlemap (grid squares). */
export interface MapLight {
  id: string;
  /** For the DM's eyes only: shown faintly in the editor, left out of pictures and exports for players (secrets.ts). */
  gmOnly?: boolean;
  x: number;
  y: number;
  /** Reach of the dim light, in squares. */
  radius: number;
  /** Reach of the bright light, in squares (default half the radius). */
  bright?: number;
  /** "#rrggbb" (default a warm torch colour). */
  colour?: string;
  /** 0..1 (default 1). */
  intensity?: number;
  /** Blocked by walls (default true). */
  shadows?: boolean;
  notes?: string;
  /** A picture from the asset packs giving the light its shape (a glow, the light through a window): its brightness, tinted with the light's colour, instead of the round fall-off. */
  glow?: string;
}

/** A numbered note on a battlemap: a room or spot the DM wants to describe (the map's "key"). Grid squares. */
export interface MapNote {
  id: string;
  x: number;
  y: number;
  /** The number shown on the marker and in the key (no two notes need to differ, but they usually do). */
  n: number;
  title: string;
  /** What is here: read-aloud text, treasure, traps... */
  text?: string;
}

/** A battlemap's object layer (objectLayers.ts): a named group of objects, hidden or locked together; `features.layers` lists them bottom to top. */
export interface MapLayer {
  id: string;
  name: string;
  hidden?: boolean;
  locked?: boolean;
}

/** A realm of a world map (realms.ts): a kingdom, province or other territory, painted into `features.realmCells` under its number `n` (1..255). */
export interface MapRealm {
  id: string;
  /** The DM's own notes on it: a web page or a file on their PC (links.ts). */
  link?: string;
  n: number;
  /** The DM's name for it (canon: only one the DM gave). */
  name: string;
  /** "#rrggbb". */
  colour: string;
  /** Don't write its name on the map. */
  hideName?: boolean;
  /** Its name's own size on the map, a multiplier of the usual size (NAME_SIZE_MIN..NAME_SIZE_MAX; missing: 1). */
  nameSize?: number;
  /** For the DM's eyes only: shown faintly in the editor, left out of pictures and exports for players (secrets.ts). */
  gmOnly?: boolean;
  notes?: string;
}

/** The realms painted on a world map: a grid of cells over the map (`scale` map px a cell), each the number of its realm (0: nobody's), run-length coded row by row as [n, count, n, count...]. */
export interface RealmGrid {
  w: number;
  h: number;
  scale: number;
  cells: number[];
}

/** A part of a battlemap level revealed to the players on the player screen, or (`hide`) covered again: a polygon in squares, applied in order (fog.ts). */
export interface MapReveal {
  id: string;
  points: [number, number][];
  hide?: boolean;
}

/** An area with its own light level, e.g. a roofed building that is dimmer than the open air around it. Grid squares. */
export interface MapAmbientZone {
  id: string;
  name?: string;
  /** The outline (closed). */
  points: [number, number][];
  /** How bright it is inside where no light reaches, 0.05..1 (see BattleSpec.ambient). */
  ambient: number;
}

/** An object from an asset pack placed on a battlemap (grid squares). */
export interface MapProp {
  id: string;
  /** For the DM's eyes only: shown faintly in the editor, left out of pictures and exports for players (secrets.ts). */
  gmOnly?: boolean;
  /** "<pack>:<path>" */
  asset: string;
  /** Centre, in squares. */
  x: number;
  y: number;
  /** Degrees clockwise. */
  rotation?: number;
  /** 1 = the image's own size (256 px per square). */
  scale?: number;
  /** Mirror left-right. */
  flip?: boolean;
  /** Drawn under the walls ("below") or over them (default "above"). */
  layer?: "below" | "above";
  opacity?: number;
  /** A soft drop shadow down and to the right (PROP_SHADOW), the same in the editor and every picture. */
  shadow?: boolean;
  /** The object layer it is in (`features.layers`, objectLayers.ts); none: the bottom one. */
  layerId?: string;
  /** "#rrggbb": the picture's colours multiplied by it (a grey "colour it yourself" picture takes the colour), `tintStrength` of the way (0..1, default 1). */
  tint?: string;
  tintStrength?: number;
}

export type RoofStyle = "slate" | "tile" | "thatch" | "shingle";
export const ROOF_STYLES: readonly RoofStyle[] = ["slate", "tile", "thatch", "shingle"];

/**
 * A roof on a battlemap: an area (squares) on the level it covers, drawn over everything on that level when roofs are shown. In a Foundry scene the roofs of a level are
 * drawn into one transparent picture that becomes the level's foreground (it hides the inside from a distance, and Foundry fades it as tokens go under it: docs/FOUNDRY.md).
 * They are never part of the ordinary picture or the Universal VTT file, or they would hide the rooms.
 */
/** What a battlemap path is made of, when no picture from the asset packs is given (missing = dirt). */
export type PathLook = "dirt" | "gravel" | "cobble" | "water";
export const PATH_LOOKS: PathLook[] = ["dirt", "gravel", "cobble", "water"];
export const PATH_LOOK_NAMES: Record<PathLook, string> = { dirt: "Dirt track", gravel: "Gravel", cobble: "Cobblestones", water: "Stream" };

/**
 * A road, track or stream across a battlemap (grid squares): a line of points, rounded at its corners, drawn on the ground (below objects and walls) in
 * a look or with a picture from the asset packs laid along it. It is only paint: it blocks nothing.
 */
export interface MapPath {
  id: string;
  points: [number, number][];
  /** Squares across (default 1). */
  width?: number;
  /** What it is made of (missing: dirt). */
  look?: PathLook;
  /** A picture from the asset packs laid along it instead (an asset id): a long strip runs along the path, a square texture is tiled along it. */
  asset?: string;
  name?: string;
}

export interface MapRoof {
  id: string;
  name?: string;
  /** The outline, closed, in squares: a rectangle's four corners, or any polygon. */
  points: [number, number][];
  /** The look Dragon Drop draws. */
  style: RoofStyle;
  /** Or a picture from an asset pack ("<pack>:<path>"), tiled across the roof; then `style` only matters if the picture is missing. */
  asset?: string;
  /** How many squares one repeat of the asset picture covers (default 2). */
  tile?: number;
  /** A colour that replaces the style's own (or tints the asset), "#rrggbb". */
  colour?: string;
  /** No ridge and slopes: a flat roof (the default is a pitched one, its ridge along the longer way). */
  flat?: boolean;
  /** Drawn painted (a settlement's roofLook): flat colour with ridge and hip lines and a dark edge, hipped when near square. Only ever set while drawing. */
  painted?: boolean;
}

/** What a building is, for pickers and for Claude (a free choice: it changes nothing about how it is drawn). */
export const BUILDING_KINDS = ["house", "shop", "tavern", "inn", "temple", "hall", "tower", "barn", "warehouse", "arena", "gatehouse", "other"] as const;
export type BuildingKind = (typeof BUILDING_KINDS)[number];

/**
 * A building on a city map: its outline seen from above, in METRES from the map's top-left corner, drawn as a roof (`roof`, `colour` and `flat` mean what they do for a
 * battlemap roof; with no colour, each building gets a slightly different shade of its roof look, so a street of houses does not look stamped).
 */
export interface MapBuilding {
  id: string;
  /** Its name is for the DM's eyes only: the building is drawn for players, its name isn't (secrets.ts). */
  gmOnly?: boolean;
  name?: string;
  /** Its name's own size on the map, a multiplier of the usual size (NAME_SIZE_MIN..NAME_SIZE_MAX; missing: 1). */
  nameSize?: number;
  /** The outline, closed, in metres: a rectangle's four corners or any polygon. */
  points: [number, number][];
  /** The roof look (default slate). */
  roof?: RoofStyle;
  /** "#rrggbb": replaces the look's own colour (or tints the roof picture). */
  colour?: string;
  /** No ridge and slopes. */
  flat?: boolean;
  kind?: BuildingKind;
  floors?: number;
  /** A roof texture from an asset pack ("<pack>:<path>"), tiled across the roof in place of drawing the look: buildings get one whenever the packs have an appropriate one (roofAssets.ts). */
  asset?: string;
  /** Metres one repeat of the roof picture covers (default 6). */
  tile?: number;
}

/** The kinds of street, with the width (metres) each starts with. */
export const STREET_KINDS = [
  { id: "avenue", name: "Avenue", width: 12 },
  { id: "street", name: "Street", width: 7 },
  { id: "lane", name: "Lane", width: 4 },
  { id: "alley", name: "Alley", width: 2 },
  { id: "path", name: "Path", width: 1.5 },
] as const;
export type StreetKind = (typeof STREET_KINDS)[number]["id"];

/** A street, lane or path on a city map: a line through points in metres, with a width in metres. */
export interface MapStreet {
  id: string;
  name?: string;
  /** Its name's own size on the map, a multiplier of the usual size (NAME_SIZE_MIN..NAME_SIZE_MAX; missing: 1). */
  nameSize?: number;
  points: [number, number][];
  /** Metres across. */
  width: number;
  kind?: StreetKind;
  /** Where it crosses water (cityBridges.ts): a stone or wooden bridge, or none (a ford). Missing: stone for avenues and streets, wood for the rest. */
  bridge?: "stone" | "wood" | "none";
}

/** A district (quarter, ward) of a city map: an outline in metres, its name and its colour ("#rrggbb"; missing: one picked by its id, cityDistricts.ts). */
export interface MapDistrict {
  id: string;
  name?: string;
  /** Its name's own size on the map, a multiplier of the usual size (NAME_SIZE_MIN..NAME_SIZE_MAX; missing: 1). */
  nameSize?: number;
  points: [number, number][];
  colour?: string;
}

/** What a city wall is built of (cityWalls.ts gives each its look, thickness and towers). */
export type CityWallKind = "stone" | "palisade" | "earth";

/**
 * A city wall on a city map: a line through points in metres, or a ring (`closed`: the last point joins the first). Towers and gates are worked out from it and the streets
 * each time it is drawn (cityWalls.ts): a gate wherever a street crosses it.
 */
export interface MapCityWall {
  id: string;
  name?: string;
  points: [number, number][];
  closed?: boolean;
  /** Default stone. */
  kind?: CityWallKind;
  /** Metres across the top (default by kind: stone 3, palisade 1.2, earth 7). */
  thickness?: number;
  /** Metres between towers, 0 for none (default by kind: stone 40, palisade 30, earth 0). */
  towers?: number;
}

/**
 * The lie of the land on a city map, as shapes (cityLand.ts adds them up into heights, the shading and the contour lines). A hill is its top (one point); a ridge is a line along its
 * crest, and with a negative height it is a valley; a plateau is an outline raised (or, negative, sunk) evenly with a soft edge; a slope is two points, the ground rising by `height` from
 * the first to the second across the whole city (the land falling to the sea, say).
 */
export const LANDFORM_KINDS = ["hill", "ridge", "plateau", "slope"] as const;
export type LandformKind = (typeof LANDFORM_KINDS)[number];
export interface MapLandform {
  id: string;
  kind: LandformKind;
  points: [number, number][];
  /** Metres higher (negative: lower) than the ground around it at its top or crest; for a slope, the rise from the first point to the second. */
  height: number;
  /** Metres: a hill's radius, a ridge's half-width, a plateau's soft edge (unused by a slope). */
  radius: number;
  name?: string;
}

/**
 * City maps: the land as brushed by hand, over the landforms (cityLandSculpt.ts). A grid of `cell` metres (a whole number of ground cells), `w` x `h` cells, holding how much
 * higher or lower each cell is than the landforms make it; only the tiles of 32 x 32 cells that were brushed are kept (`tiles`, by "tx,ty": centimetres as little-endian
 * 16-bit numbers, row by row, in base64).
 */
export interface LandSculpt {
  cell: number;
  w: number;
  h: number;
  tiles: Record<string, string>;
}

/** A change to the brushed land: the tiles that changed (null: the tile is back to the landforms' heights). */
export interface LandSculptPatch {
  cell: number;
  w: number;
  h: number;
  tiles: Record<string, string | null>;
}

/** The characters of one tile (32 x 32 cells, 2 bytes each, in base64). */
export const LAND_SCULPT_TILE_CHARS = 2732;
const TILE_TEXT = /^[A-Za-z0-9+/]{2730}(?:[A-Za-z0-9+/]=|==)$/;

/** The brushed land after a change (tiles that don't fit the grid or aren't whole are left out), or undefined when nothing is brushed any more. */
export function mergeLandSculpt(cur: LandSculpt | undefined, p: LandSculptPatch | null): LandSculpt | undefined {
  if (!p) return undefined;
  const ok = Number.isInteger(p.w) && Number.isInteger(p.h) && p.w >= 1 && p.h >= 1 && p.w <= 4096 && p.h <= 4096 && p.cell > 0 && Number.isFinite(p.cell);
  if (!ok) return cur;
  const same = !!cur && cur.cell === p.cell && cur.w === p.w && cur.h === p.h;
  const tiles: Record<string, string> = same ? { ...cur!.tiles } : {};
  const tw = Math.ceil(p.w / 32), th = Math.ceil(p.h / 32);
  for (const [key, v] of Object.entries(p.tiles ?? {})) {
    const m = /^(\d+),(\d+)$/.exec(key);
    if (!m || Number(m[1]) >= tw || Number(m[2]) >= th) continue;
    if (v === null) delete tiles[key];
    else if (typeof v === "string" && TILE_TEXT.test(v)) tiles[key] = v;
  }
  return Object.keys(tiles).length ? { cell: p.cell, w: p.w, h: p.h, tiles } : undefined;
}

/** Trees on a city map: an area of wood, orchard or scattered trees (an outline), a row along a line, or one tree (one point). Their kind follows the city's climate unless given. */
export const TREE_GROUPS = ["wood", "orchard", "scattered", "row", "tree"] as const;
export type TreeGroup = (typeof TREE_GROUPS)[number];
export const TREE_SPECIES = ["conifer", "broadleaf", "palm", "olive", "cypress", "thorn"] as const;
export type TreeSpecies = (typeof TREE_SPECIES)[number];
export interface MapTrees {
  id: string;
  kind: TreeGroup;
  points: [number, number][];
  /** Crown across, metres (default by kind: 7 in a wood, 5 in an orchard). */
  size?: number;
  /** One kind of tree for all of them (default: the climate's mix). */
  species?: TreeSpecies;
  name?: string;
}

export type ConnectorKind = "stairs" | "ladder" | "hole";

/**
 * A way between the levels of a battlemap, as a rectangle on the level it starts on (grid squares). Stairs and ladders lead to the level above or below (by
 * elevation); a hole is an opening in this level's floor, so it always leads down. In a Foundry scene a stair or ladder is a Change Level region over both levels and
 * a hole is a gap in the level's floor region (docs/FOUNDRY.md).
 */
export interface MapConnector {
  id: string;
  kind: ConnectorKind;
  name?: string;
  /** The top-left corner and the size, in squares. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Which way it leads from this level. (A hole always leads down: see connectorTo.) */
  to: "up" | "down";
}

/** Which way a connector leads: a hole always leads down. */
export function connectorTo(c: Pick<MapConnector, "kind" | "to">): "up" | "down" {
  return c.kind === "hole" ? "down" : c.to;
}

/** How much water a river source adds. The numbers are shares of the whole map's runoff: a river is anything above about 0.002, and the biggest ordinary rivers carry about 0.03. */
/**
 * A name for a river or a lake on a world map, pinned to a spot (map px): it belongs to whichever river runs past the spot (or the lake that holds it) each time the water
 * is worked out (waterNames.ts), since rivers are never drawn by hand. Names are canon: only names the DM gave or confirmed.
 */
export interface WaterName {
  id: string;
  kind: "river" | "lake";
  name: string;
  /** Its name's own size on the map, a multiplier of the usual size (NAME_SIZE_MIN..NAME_SIZE_MAX; missing: 1). */
  nameSize?: number;
  x: number;
  y: number;
}

export type RiverSize = "stream" | "river" | "major" | "great";
export const RIVER_SIZE_SHARE: Record<RiverSize, number> = { stream: 0.002, river: 0.008, major: 0.03, great: 0.08 };

/**
 * Where a river begins with more water than the land around it could supply: a great spring, or a waterfall that is fed from far
 * upstream, beyond what the map shows. It adds flow at one point and the river runs downhill from there like any other.
 */
export interface RiverSource {
  id: string;
  /** The name of the river it feeds: only a name the user gave. */
  name?: string;
  /** The place it is at: the source moves with that place. */
  placeId?: string;
  /** Map px, when it isn't tied to a place. */
  x?: number;
  y?: number;
  size: RiverSize;
  notes?: string;
  /** A river drawn by hand (riverDraw.ts): the course it was drawn along, from this source down (map px). The channel is in the land; this only remembers the line. */
  course?: [number, number][];
}

/** The sources that can be located (a source whose place was removed is skipped), ready for the hydrology. */
export function resolveRiverSources(f: Features | undefined): RiverInflow[] {
  const places = new Map((f?.places ?? []).map((p) => [p.id, p]));
  const out: RiverInflow[] = [];
  for (const s of f?.sources ?? []) {
    const at = s.placeId ? places.get(s.placeId) : s.x !== undefined && s.y !== undefined ? { x: s.x, y: s.y } : undefined;
    if (at) out.push({ x: at.x, y: at.y, share: RIVER_SIZE_SHARE[s.size] ?? RIVER_SIZE_SHARE.river });
  }
  return out;
}

export interface Features {
  places: Place[];
  labels: MapLabel[];
  /** Battlemaps: walls, doors and windows. */
  walls?: MapWall[];
  /** Battlemaps: lights. */
  lights?: MapLight[];
  /** Battlemaps: objects from asset packs. */
  props?: MapProp[];
  /** Battlemaps: numbered notes (the key to the map). Drawn in previews, never in exports. */
  notes?: MapNote[];
  /** Battlemaps: areas with their own light level. */
  zones?: MapAmbientZone[];
  /** What the players have been shown on the player screen (fog.ts), in order. */
  reveals?: MapReveal[];
  /** Battlemaps: the object layers, bottom to top (objectLayers.ts). */
  layers?: MapLayer[];
  /** World maps: the realms (realms.ts), and where each is painted. */
  realms?: MapRealm[];
  realmCells?: RealmGrid;
  /** World maps: ground painted by hand over the climate's choice (groundPaint.ts: each cell a ground's code, 0 = as the climate makes it). */
  groundCells?: RealmGrid;
  /** Battlemaps: stairs, ladders and holes between levels. */
  connectors?: MapConnector[];
  /** Battlemaps: roofs over this level. */
  roofs?: MapRoof[];
  /** Battlemaps: roads, tracks and streams on the ground. */
  paths?: MapPath[];
  /** Roads, trails and borders (optional: older projects have none). */
  lines?: MapLine[];
  /** Climate regions (optional: older projects have none). */
  regions?: ClimateRegion[];
  /** River sources: where a river starts with more water than its land supplies (optional). */
  sources?: RiverSource[];
  /** The trace picture: a reference picture laid over the map (or this battlemap level) to redraw from. Never exported (trace.ts). */
  trace?: TracePicture;
  /** City maps: the buildings (outlines in metres, drawn as roofs). */
  buildings?: MapBuilding[];
  /** City maps: streets, lanes and paths. */
  streets?: MapStreet[];
  /** City maps: the lie of the land (hills, ridges, valleys, plateaus, slopes). */
  land?: MapLandform[];
  /** City maps: the land as brushed by hand, over the landforms. */
  landSculpt?: LandSculpt;
  /** City maps: woods, orchards, rows and single trees. */
  trees?: MapTrees[];
  /** City maps: walls (towers and gates are worked out from them and the streets: cityWalls.ts). */
  cityWalls?: MapCityWall[];
  /** City maps: districts (outlines with a name and a colour). */
  districts?: MapDistrict[];
  /** World maps: the names of rivers and lakes, pinned to spots. */
  waterNames?: WaterName[];
}

export interface FeaturesPatch {
  upsertPlaces?: Place[];
  removePlaces?: string[];
  upsertLabels?: MapLabel[];
  removeLabels?: string[];
  upsertRegions?: ClimateRegion[];
  removeRegions?: string[];
  upsertSources?: RiverSource[];
  removeSources?: string[];
  upsertLines?: MapLine[];
  removeLines?: string[];
  upsertWalls?: MapWall[];
  removeWalls?: string[];
  upsertLights?: MapLight[];
  removeLights?: string[];
  upsertProps?: MapProp[];
  removeProps?: string[];
  upsertNotes?: MapNote[];
  removeNotes?: string[];
  upsertZones?: MapAmbientZone[];
  removeZones?: string[];
  /** The object layers in their new order (all of them: the order is the point). */
  setLayers?: MapLayer[];
  upsertRealms?: MapRealm[];
  removeRealms?: string[];
  /** The whole painting of the realms (it is small: run-length coded), or null to clear it. */
  setRealmCells?: RealmGrid | null;
  /** The whole painting of grounds (groundPaint.ts; run-length coded), or null to clear it. Like the realms', a patch that doesn't set it keeps it. */
  setGroundCells?: RealmGrid | null;
  /** Reveals are added at the end (their order matters); `removeReveals: ["*"]` takes every one away. */
  upsertReveals?: MapReveal[];
  removeReveals?: string[];
  upsertConnectors?: MapConnector[];
  removeConnectors?: string[];
  upsertRoofs?: MapRoof[];
  removeRoofs?: string[];
  upsertPaths?: MapPath[];
  removePaths?: string[];
  /** Lay a trace picture over the map (replacing any), or null to take it away. */
  setTrace?: TracePicture | null;
  upsertBuildings?: MapBuilding[];
  removeBuildings?: string[];
  upsertStreets?: MapStreet[];
  removeStreets?: string[];
  upsertLand?: MapLandform[];
  removeLand?: string[];
  /** The brushed land's changed tiles, or null to take all the brushing away. Like the realms' painting, a patch that doesn't set it keeps it. */
  setLandSculpt?: LandSculptPatch | null;
  upsertTrees?: MapTrees[];
  removeTrees?: string[];
  upsertCityWalls?: MapCityWall[];
  removeCityWalls?: string[];
  upsertDistricts?: MapDistrict[];
  removeDistricts?: string[];
  upsertWaterNames?: WaterName[];
  removeWaterNames?: string[];
}

export function emptyFeatures(): Features {
  return { places: [], labels: [], regions: [], lines: [] };
}

export function applyFeaturesPatch(f: Features, p: FeaturesPatch): Features {
  const places = new Map(f.places.map((x) => [x.id, x]));
  const labels = new Map(f.labels.map((x) => [x.id, x]));
  for (const id of p.removePlaces ?? []) places.delete(id);
  for (const id of p.removeLabels ?? []) labels.delete(id);
  // upserts replace the whole item (callers send complete objects), so dropping an optional
  // field such as a label's path really removes it
  for (const x of p.upsertPlaces ?? []) places.set(x.id, x);
  for (const x of p.upsertLabels ?? []) labels.set(x.id, x);
  const out: Features = { places: [...places.values()], labels: [...labels.values()] };
  if (f.regions || p.upsertRegions || p.removeRegions) {
    const regions = new Map((f.regions ?? []).map((x) => [x.id, x]));
    for (const id of p.removeRegions ?? []) regions.delete(id);
    for (const x of p.upsertRegions ?? []) regions.set(x.id, x);
    out.regions = [...regions.values()];
  }
  if (f.sources || p.upsertSources || p.removeSources || p.removePlaces?.length) {
    const sources = new Map((f.sources ?? []).map((x) => [x.id, x]));
    for (const id of p.removeSources ?? []) sources.delete(id);
    for (const x of p.upsertSources ?? []) sources.set(x.id, x);
    // a source that is at a place goes when the place does
    const gone = new Set(p.removePlaces ?? []);
    for (const [id, x] of sources) if (x.placeId && gone.has(x.placeId)) sources.delete(id);
    if (sources.size || f.sources || p.upsertSources) out.sources = [...sources.values()];
  }
  if (f.lines || p.upsertLines || p.removeLines) {
    const lines = new Map((f.lines ?? []).map((x) => [x.id, x]));
    for (const id of p.removeLines ?? []) lines.delete(id);
    for (const x of p.upsertLines ?? []) lines.set(x.id, x);
    out.lines = [...lines.values()];
  }
  if (f.walls || p.upsertWalls || p.removeWalls) {
    const walls = new Map((f.walls ?? []).map((x) => [x.id, x]));
    for (const id of p.removeWalls ?? []) walls.delete(id);
    for (const x of p.upsertWalls ?? []) walls.set(x.id, x);
    out.walls = [...walls.values()];
  }
  if (f.lights || p.upsertLights || p.removeLights) {
    const lights = new Map((f.lights ?? []).map((x) => [x.id, x]));
    for (const id of p.removeLights ?? []) lights.delete(id);
    for (const x of p.upsertLights ?? []) lights.set(x.id, x);
    out.lights = [...lights.values()];
  }
  if (f.props || p.upsertProps || p.removeProps) {
    const props = new Map((f.props ?? []).map((x) => [x.id, x]));
    for (const id of p.removeProps ?? []) props.delete(id);
    for (const x of p.upsertProps ?? []) props.set(x.id, x);
    out.props = [...props.values()];
  }
  if (f.notes || p.upsertNotes || p.removeNotes) {
    const notes = new Map((f.notes ?? []).map((x) => [x.id, x]));
    for (const id of p.removeNotes ?? []) notes.delete(id);
    for (const x of p.upsertNotes ?? []) notes.set(x.id, x);
    out.notes = [...notes.values()];
  }
  if (p.setLayers !== undefined) { if (p.setLayers.length) out.layers = p.setLayers; }
  else if (f.layers) out.layers = f.layers;
  if (f.realms || p.upsertRealms || p.removeRealms) {
    const realms = new Map((f.realms ?? []).map((x) => [x.id, x]));
    for (const id of p.removeRealms ?? []) realms.delete(id);
    for (const x of p.upsertRealms ?? []) realms.set(x.id, x);
    out.realms = [...realms.values()];
  }
  // (the painting is kept as it was unless this patch sets it)
  if (p.setRealmCells !== undefined) { if (p.setRealmCells) out.realmCells = p.setRealmCells; }
  else if (f.realmCells) out.realmCells = f.realmCells;
  if (p.setGroundCells !== undefined) { if (p.setGroundCells) out.groundCells = p.setGroundCells; }
  else if (f.groundCells) out.groundCells = f.groundCells;
  if (f.reveals || p.upsertReveals || p.removeReveals) {
    const all = p.removeReveals?.includes("*");
    const reveals = new Map(all ? [] : (f.reveals ?? []).map((x) => [x.id, x]));
    for (const id of p.removeReveals ?? []) reveals.delete(id);
    for (const x of p.upsertReveals ?? []) reveals.set(x.id, x);
    out.reveals = [...reveals.values()];
  }
  if (f.zones || p.upsertZones || p.removeZones) {
    const zones = new Map((f.zones ?? []).map((x) => [x.id, x]));
    for (const id of p.removeZones ?? []) zones.delete(id);
    for (const x of p.upsertZones ?? []) zones.set(x.id, x);
    out.zones = [...zones.values()];
  }
  if (f.connectors || p.upsertConnectors || p.removeConnectors) {
    const connectors = new Map((f.connectors ?? []).map((x) => [x.id, x]));
    for (const id of p.removeConnectors ?? []) connectors.delete(id);
    for (const x of p.upsertConnectors ?? []) connectors.set(x.id, x);
    out.connectors = [...connectors.values()];
  }
  if (f.roofs || p.upsertRoofs || p.removeRoofs) {
    const roofs = new Map((f.roofs ?? []).map((x) => [x.id, x]));
    for (const id of p.removeRoofs ?? []) roofs.delete(id);
    for (const x of p.upsertRoofs ?? []) roofs.set(x.id, x);
    out.roofs = [...roofs.values()];
  }
  if (f.paths || p.upsertPaths || p.removePaths) {
    const paths = new Map((f.paths ?? []).map((x) => [x.id, x]));
    for (const id of p.removePaths ?? []) paths.delete(id);
    for (const x of p.upsertPaths ?? []) paths.set(x.id, x);
    out.paths = [...paths.values()];
  }
  if (f.buildings || p.upsertBuildings || p.removeBuildings) {
    const buildings = new Map((f.buildings ?? []).map((x) => [x.id, x]));
    for (const id of p.removeBuildings ?? []) buildings.delete(id);
    for (const x of p.upsertBuildings ?? []) buildings.set(x.id, x);
    out.buildings = [...buildings.values()];
  }
  if (f.streets || p.upsertStreets || p.removeStreets) {
    const streets = new Map((f.streets ?? []).map((x) => [x.id, x]));
    for (const id of p.removeStreets ?? []) streets.delete(id);
    for (const x of p.upsertStreets ?? []) streets.set(x.id, x);
    out.streets = [...streets.values()];
  }
  // (the land and the trees keep their array when a patch doesn't touch them: the heights, shading and tree crowns worked out from them are cached by it)
  if (p.upsertLand || p.removeLand) {
    const land = new Map((f.land ?? []).map((x) => [x.id, x]));
    for (const id of p.removeLand ?? []) land.delete(id);
    for (const x of p.upsertLand ?? []) land.set(x.id, x);
    out.land = [...land.values()];
  } else if (f.land) out.land = f.land;
  if (p.setLandSculpt !== undefined) { const s = mergeLandSculpt(f.landSculpt, p.setLandSculpt); if (s) out.landSculpt = s; }
  else if (f.landSculpt) out.landSculpt = f.landSculpt;
  if (p.upsertTrees || p.removeTrees) {
    const trees = new Map((f.trees ?? []).map((x) => [x.id, x]));
    for (const id of p.removeTrees ?? []) trees.delete(id);
    for (const x of p.upsertTrees ?? []) trees.set(x.id, x);
    out.trees = [...trees.values()];
  } else if (f.trees) out.trees = f.trees;
  if (p.upsertCityWalls || p.removeCityWalls) {
    const walls = new Map((f.cityWalls ?? []).map((x) => [x.id, x]));
    for (const id of p.removeCityWalls ?? []) walls.delete(id);
    for (const x of p.upsertCityWalls ?? []) walls.set(x.id, x);
    out.cityWalls = [...walls.values()];
  } else if (f.cityWalls) out.cityWalls = f.cityWalls;
  if (p.upsertDistricts || p.removeDistricts) {
    const ds = new Map((f.districts ?? []).map((x) => [x.id, x]));
    for (const id of p.removeDistricts ?? []) ds.delete(id);
    for (const x of p.upsertDistricts ?? []) ds.set(x.id, x);
    out.districts = [...ds.values()];
  } else if (f.districts) out.districts = f.districts;
  if (p.upsertWaterNames || p.removeWaterNames) {
    const ws = new Map((f.waterNames ?? []).map((x) => [x.id, x]));
    for (const id of p.removeWaterNames ?? []) ws.delete(id);
    for (const x of p.upsertWaterNames ?? []) ws.set(x.id, x);
    out.waterNames = [...ws.values()];
  } else if (f.waterNames) out.waterNames = f.waterNames;
  const trace = p.setTrace === undefined ? f.trace : p.setTrace;
  if (trace) out.trace = trace;
  return out;
}

export function describeFeaturesPatch(p: FeaturesPatch): string {
  const parts: string[] = [];
  const names = (a?: { name?: string; text?: string }[]) => (a ?? []).map((x) => x.name ?? x.text).filter(Boolean).join(", ");
  if (p.upsertPlaces?.length) parts.push(`place ${names(p.upsertPlaces)}`);
  if (p.upsertLabels?.length) parts.push(`label ${names(p.upsertLabels)}`);
  if (p.removePlaces?.length) parts.push(`remove ${p.removePlaces.length} place(s)`);
  if (p.removeLabels?.length) parts.push(`remove ${p.removeLabels.length} label(s)`);
  if (p.upsertSources?.length) parts.push(`river source ${names(p.upsertSources) || p.upsertSources[0].size}`);
  if (p.removeSources?.length) parts.push(`remove ${p.removeSources.length} river source(s)`);
  if (p.upsertRegions?.length) parts.push(`climate region ${names(p.upsertRegions)}`);
  if (p.removeRegions?.length) parts.push(`remove ${p.removeRegions.length} climate region(s)`);
  if (p.upsertLines?.length) parts.push(`${p.upsertLines.map((l) => l.kind).join(", ")} ${names(p.upsertLines)}`.trim());
  if (p.removeLines?.length) parts.push(`remove ${p.removeLines.length} line(s)`);
  if (p.upsertWalls?.length) parts.push(p.upsertWalls.length === 1 ? p.upsertWalls[0].kind : `${p.upsertWalls.length} walls/doors`);
  if (p.removeWalls?.length) parts.push(`remove ${p.removeWalls.length} wall(s)`);
  if (p.upsertLights?.length) parts.push(`${p.upsertLights.length} light(s)`);
  if (p.removeLights?.length) parts.push(`remove ${p.removeLights.length} light(s)`);
  if (p.upsertProps?.length) parts.push(p.upsertProps.length === 1 ? "object" : `${p.upsertProps.length} objects`);
  if (p.removeProps?.length) parts.push(`remove ${p.removeProps.length} object(s)`);
  if (p.upsertNotes?.length) parts.push(p.upsertNotes.length === 1 ? `note ${p.upsertNotes[0].n}` : `${p.upsertNotes.length} notes`);
  if (p.removeNotes?.length) parts.push(`remove ${p.removeNotes.length} note(s)`);
  if (p.upsertZones?.length) parts.push(p.upsertZones.length === 1 ? `light zone${p.upsertZones[0].name ? ` ${p.upsertZones[0].name}` : ""}` : `${p.upsertZones.length} light zones`);
  if (p.removeZones?.length) parts.push(`remove ${p.removeZones.length} light zone(s)`);
  if (p.upsertConnectors?.length) parts.push(p.upsertConnectors.length === 1 ? (p.upsertConnectors[0].name ?? p.upsertConnectors[0].kind) : `${p.upsertConnectors.length} stairs, ladders and holes`);
  if (p.upsertRoofs?.length) parts.push(p.upsertRoofs.length === 1 ? (p.upsertRoofs[0].name ?? "roof") : `${p.upsertRoofs.length} roofs`);
  if (p.removeRoofs?.length) parts.push(`remove ${p.removeRoofs.length} roof(s)`);
  if (p.upsertPaths?.length) parts.push(p.upsertPaths.length === 1 ? (p.upsertPaths[0].name ?? "path") : `${p.upsertPaths.length} paths`);
  if (p.removePaths?.length) parts.push(`remove ${p.removePaths.length} path(s)`);
  if (p.removeConnectors?.length) parts.push(`remove ${p.removeConnectors.length} stair(s), ladder(s) or hole(s)`);
  if (p.setTrace !== undefined) parts.push(p.setTrace ? `trace picture ${p.setTrace.ref}` : "remove the trace picture");
  if (p.upsertBuildings?.length) parts.push(p.upsertBuildings.length === 1 ? (p.upsertBuildings[0].name ?? p.upsertBuildings[0].kind ?? "building") : `${p.upsertBuildings.length} buildings`);
  if (p.removeBuildings?.length) parts.push(`remove ${p.removeBuildings.length} building(s)`);
  if (p.upsertStreets?.length) parts.push(p.upsertStreets.length === 1 ? (p.upsertStreets[0].name ?? p.upsertStreets[0].kind ?? "street") : `${p.upsertStreets.length} streets`);
  if (p.removeStreets?.length) parts.push(`remove ${p.removeStreets.length} street(s)`);
  if (p.upsertLand?.length) parts.push(p.upsertLand.length === 1 ? (p.upsertLand[0].name ?? (p.upsertLand[0].kind === "ridge" && p.upsertLand[0].height < 0 ? "valley" : p.upsertLand[0].kind)) : `${p.upsertLand.length} landforms`);
  if (p.removeLand?.length) parts.push(`remove ${p.removeLand.length} landform(s)`);
  if (p.upsertTrees?.length) parts.push(p.upsertTrees.length === 1 ? (p.upsertTrees[0].name ?? p.upsertTrees[0].kind) : `${p.upsertTrees.length} groups of trees`);
  if (p.removeTrees?.length) parts.push(`remove ${p.removeTrees.length} group(s) of trees`);
  if (p.upsertCityWalls?.length) parts.push(p.upsertCityWalls.length === 1 ? (p.upsertCityWalls[0].name ?? "city wall") : `${p.upsertCityWalls.length} city walls`);
  if (p.removeCityWalls?.length) parts.push(`remove ${p.removeCityWalls.length} city wall(s)`);
  if (p.upsertDistricts?.length) parts.push(p.upsertDistricts.length === 1 ? (p.upsertDistricts[0].name ?? "district") : `${p.upsertDistricts.length} districts`);
  if (p.removeDistricts?.length) parts.push(`remove ${p.removeDistricts.length} district(s)`);
  if (p.upsertWaterNames?.length) parts.push(p.upsertWaterNames.length === 1 ? `${p.upsertWaterNames[0].kind} ${p.upsertWaterNames[0].name}` : `${p.upsertWaterNames.length} river and lake names`);
  if (p.removeWaterNames?.length) parts.push(`remove ${p.removeWaterNames.length} river or lake name(s)`);
  return parts.length ? `Edit ${parts.join("; ")}` : "Edit places/labels";
}

/** Base text size per label kind, in map px for a 1024-px-wide map. */
export const LABEL_SIZE: Record<LabelKind, number> = { sea: 22, region: 17, range: 12, island: 12, feature: 10 };
export const PLACE_SIZE = Object.fromEntries(PLACE_KINDS.map((x) => [x.id, x.label])) as Record<PlaceType, number>;

/** Scale every coordinate (after resizing a map). Sizes are relative to map width, so they stay. */
export function scaleFeatures(f: Features, k: number): Features {
  return {
    ...f,
    places: f.places.map((p) => ({ ...p, x: p.x * k, y: p.y * k })),
    labels: f.labels.map((l) => ({ ...l, x: l.x * k, y: l.y * k, ...(l.path && { path: l.path.map(([x, y]) => [x * k, y * k] as [number, number]) }) })),
    ...(f.regions && { regions: f.regions.map((r) => ({ ...r, polygon: r.polygon.map(([x, y]) => [x * k, y * k] as [number, number]) })) }),
    ...(f.lines && { lines: f.lines.map((l) => ({ ...l, points: l.points.map(([x, y]) => [x * k, y * k] as [number, number]) })) }),
  };
}

/** A label moved by (dx, dy), path included. */
export function moveLabel(l: MapLabel, dx: number, dy: number): MapLabel {
  return { ...l, x: l.x + dx, y: l.y + dy, ...(l.path && { path: l.path.map(([x, y]) => [x + dx, y + dy] as [number, number]) }) };
}

/** The point halfway along a polyline (by length). */
export function pathMidpoint(path: [number, number][]): [number, number] {
  if (path.length === 1) return path[0];
  let total = 0;
  for (let i = 1; i < path.length; i++) total += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
  let left = total / 2;
  for (let i = 1; i < path.length; i++) {
    const [ax, ay] = path[i - 1], [bx, by] = path[i];
    const seg = Math.hypot(bx - ax, by - ay);
    if (seg >= left && seg > 0) return [ax + ((bx - ax) * left) / seg, ay + ((by - ay) * left) / seg];
    left -= seg;
  }
  return path[path.length - 1];
}

/** Ramer-Douglas-Peucker: drop points within eps of the simplified line. */
export function simplifyPath(pts: [number, number][], eps: number): [number, number][] {
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const len = Math.hypot(bx - ax, by - ay) || 1;
    let worst = -1, wd = eps;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / len;
      if (d > wd) { wd = d; worst = i; }
    }
    if (worst >= 0) {
      keep[worst] = 1;
      stack.push([a, worst], [worst, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/** How much bigger or smaller a single name may be drawn than usual (a label's `size`, a place's or another named thing's `nameSize`). */
export const NAME_SIZE_MIN = 0.4;
export const NAME_SIZE_MAX = 3;

/** A name size from outside (a message or a tool), checked: a number in range, rounded to hundredths; undefined for 1, a bad value or none (so the field is left out). */
export function cleanNameSize(n: unknown): number | undefined {
  if (typeof n !== "number" || !Number.isFinite(n)) return undefined;
  const v = Math.round(Math.min(NAME_SIZE_MAX, Math.max(NAME_SIZE_MIN, n)) * 100) / 100;
  return v === 1 ? undefined : v;
}

/** `o` with its name size set to `n` (left out when it is 1). */
export function withNameSize<T extends { nameSize?: number }>(o: T, n: number): T {
  const { nameSize: _n, ...rest } = o, v = cleanNameSize(n);
  return (v === undefined ? rest : { ...rest, nameSize: v }) as T;
}

export function labelText(l: MapLabel): string {
  return l.kind === "sea" || l.kind === "region" || l.kind === "range" ? l.text.toUpperCase() : l.text;
}

let counter = 0;
export function newFeatureId(prefix: "p" | "l" | "r" | "m" | "w" | "g" | "o" | "n" | "z" | "s" | "c" | "f" | "b" | "t" | "h" | "v" | "k"): string {
  return `${prefix}-${Date.now().toString(36)}-${(counter++).toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}
