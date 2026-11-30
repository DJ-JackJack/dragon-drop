/**
 * Claude's tools for a city's land, climate and trees (core cityLand.ts). The land is shapes (hills, ridges and valleys, plateaus, slopes) that add up to the heights; the climate
 * colours the ground, brings snow or dust and picks the kinds of tree; trees come in woods, orchards, scattered groups, rows and single trees. Every call is one edit and one undo step.
 */
import { z } from "zod";
import {
  CITY_CLIMATES, type MapLandform, type MapTrees, STEEP_PERCENT, TREE_GROUPS, TREE_SPECIES, citySpec, cityClimate, cleanClimate, cleanLandform, cleanTrees, climatePreset,
  climateTrees, isCity, landAt, landGrid, newFeatureId, LandSculptEdit, landHeightAt, sculptGeom, sculptHeights, type LandBrushMode, pointsBounds, snowCover, cleanGroundColours, GROUND_COLOUR_MATERIALS, groundMaterialId, cleanGroundLook, GROUND_PATTERNS, type GroundLook, groundTileMetres,
} from "@mapmaker/core";
import type { ToolContext, ToolResult } from "./tools.ts";
import { define, fail, json } from "./toolKit.ts";

const Pt = z.tuple([z.number(), z.number()]);
const round = (n: number) => Math.round(n * 10) / 10;

function needCity(ctx: ToolContext): ToolResult | null {
  return isCity(ctx.session().doc) ? null : fail("This tool is for city maps, and the open project isn't one. create_city makes one; open_project switches to one.");
}
const featuresOf = (ctx: ToolContext) => ctx.session().doc.features ?? { places: [], labels: [] };

/** The land in a few numbers: how high and low it goes, and how much of the city is too steep to build on easily. */
export function landSummary(ctx: ToolContext) {
  const doc = ctx.session().doc, sp = citySpec(doc), g = landGrid(doc), base = sp.elevation ?? 0;
  const climate = cityClimate(sp), preset = climatePreset(climate);
  const out: Record<string, unknown> = {
    elevation_m: base,
    climate: { ...(preset ? { preset } : {}), temperature: climate.temperature, moisture: climate.moisture, ...(snowCover(climate) > 0 && { snow: `${Math.round(snowCover(climate) * 100)}% of open ground` }), trees_grow: climateTrees(climate).map(([s, w]) => `${s} ${Math.round(w * 100)}%`).join(", ") },
    landforms: (featuresOf(ctx).land ?? []).length, tree_groups: (featuresOf(ctx).trees ?? []).length,
    brushed: sculptHeights(featuresOf(ctx).landSculpt, sculptGeom(sp)) ? "yes (sculpt_land)" : "no",
    ...(sp.ground && Object.keys(sp.ground).length && { own_ground_colours: sp.ground }),
    ...(sp.groundLook && Object.keys(sp.groundLook).length && { ground_looks: sp.groundLook }),
  };
  if (g) {
    let steep = 0, n = 0;
    for (let y = 1; y + 1 < g.h; y += 3) for (let x = 1; x + 1 < g.w; x += 3) {
      const gx = (g.data[y * g.w + x + 1] - g.data[y * g.w + x - 1]) / (2 * g.cellM), gy = (g.data[(y + 1) * g.w + x] - g.data[(y - 1) * g.w + x]) / (2 * g.cellM);
      if (Math.hypot(gx, gy) * 100 > STEEP_PERCENT) steep++;
      n++;
    }
    out.height_range_m = [round(base + g.min), round(base + g.max)];
    out.too_steep_to_build_percent = n ? Math.round((steep / n) * 100) : 0;
  } else out.land = "flat (no landforms or brushing yet)";
  return out;
}

function describeLand(l: MapLandform) {
  const b = pointsBounds(l.points);
  return {
    id: l.id, kind: l.kind === "ridge" && l.height < 0 ? "valley" : l.kind === "plateau" && l.height < 0 ? "hollow" : l.kind, ...(l.name && { name: l.name }), height_m: l.height,
    ...(l.kind !== "slope" && { [l.kind === "hill" ? "radius_m" : l.kind === "ridge" ? "half_width_m" : "soft_edge_m"]: l.radius }),
    ...(l.kind === "hill" ? { top: l.points[0] } : l.kind === "slope" ? { from_low: l.points[0], to_high: l.points[1] } : { points: l.points.length, spans: [round(b.x0), round(b.y0), round(b.x1), round(b.y1)] }),
  };
}

const NewLandform = z.object({
  kind: z.enum(["hill", "ridge", "valley", "plateau", "hollow", "slope"]).describe(
    "hill: x, y its top and radius. ridge: points along its crest, radius half its width; valley: the same, sunk (a river's bed, a ravine). plateau: an outline raised evenly, radius the width of its soft edge; hollow: sunk. " +
    "slope: points [low, high], the whole city rising by height from the first point to the second (the land falling to the sea or a river)"),
  x: z.number().optional(), y: z.number().optional(),
  points: z.array(Pt).min(1).max(200).optional(),
  height: z.number().min(0.1).max(1500).describe("Metres: how much higher the top is than the land around it (or how deep a valley or hollow is). A town's hill is 10-40 m, a castle mound 15-25, a river valley 5-20 deep, a coastal slope 10-60"),
  radius: z.number().min(1).max(10000).optional().describe("Metres (not needed for a slope)"),
  name: z.string().min(1).max(80).optional().describe("Only a name the DM gave"),
});

const NewTrees = z.object({
  kind: z.enum(TREE_GROUPS as unknown as [string, ...string[]]).describe("wood (dense), orchard (in rows), scattered (a few, with space between), row (along a line: an avenue or hedgerow), tree (one)"),
  points: z.array(Pt).min(1).max(200).describe("An outline for wood, orchard and scattered; a line for row; one point for tree. Metres"),
  size: z.number().min(1).max(40).optional().describe("Crown across in metres (default: 7 in a wood, 5 in an orchard, 8 for a single tree)"),
  species: z.enum(TREE_SPECIES as unknown as [string, ...string[]]).optional().describe("Only to override the climate's mix (e.g. cypress along a cemetery path)"),
  name: z.string().min(1).max(80).optional(),
});

export const CITY_LAND_TOOLS = [
  define({
    name: "shape_land",
    description:
      "Shape the city's land, many shapes at once (one edit, one undo step): hills, ridges, valleys, plateaus, hollows and slopes, in metres. They add up, and the city is shaded and given contour lines from them. " +
      "Shape the land FIRST, then put water in the low ground (paint_ground: the river along a valley, the sea or lake on the low side of a slope), then the streets and buildings, " +
      "which follow it: main streets along the valleys and contours or straight up only where it is gentle, the castle or temple on the high ground, the docks on the water. land_at tells the height and steepness at points.",
    schema: z.object({ landforms: z.array(NewLandform).min(1).max(100) }),
    async run(ctx, i) {
      const bad = needCity(ctx); if (bad) return bad;
      const sp = citySpec(ctx.session().doc), added: MapLandform[] = [], skipped: string[] = [];
      i.landforms.forEach((l, n) => {
        const kind = l.kind === "valley" ? "ridge" : l.kind === "hollow" ? "plateau" : l.kind;
        const points = l.points ?? (l.x !== undefined && l.y !== undefined ? [[l.x, l.y] as [number, number]] : undefined);
        const height = l.kind === "valley" || l.kind === "hollow" ? -l.height : l.height;
        const c = cleanLandform({ id: newFeatureId("h"), kind, points, height, radius: l.radius, name: l.name }, sp);
        if ("error" in c) skipped.push(`#${n + 1}: ${c.error}`);
        else added.push(c);
      });
      if (!added.length) return fail(`Nothing added. ${skipped.join("; ")}`);
      const r = ctx.execute({ op: "features", patch: { upsertLand: added } }, added.length === 1 ? `Add ${describeLand(added[0]).kind}` : `Shape the land (${added.length})`);
      return json({ change: r.seq, added: added.map(describeLand), ...(skipped.length && { skipped }), land: landSummary(ctx) });
    },
  }),

  define({
    name: "sculpt_land",
    description:
      "Brush the settlement's land like the DM's Land brushes, along a stroke of points in metres (one edit, one undo step): raise or lower it, smooth it, flatten it to a level (a terrace, a square, a building platform), " +
      "roughen it (broken ground, rocks, dunes) or restore it (take the brushing away, back to the landforms). The brushing adds to the landforms (shape_land) and everything follows it: shading, contours, " +
      "land_at, the street router and the planner. Use landforms for the big shapes and this to work them by hand: a cutting for a road, a moat's bank, a quarry, the edge of a cliff, a smoothed step.",
    schema: z.object({
      mode: z.enum(["raise", "lower", "smooth", "flatten", "roughen", "restore"]),
      points: z.array(Pt).min(1).max(500).describe("Where the brush goes, metres, as one stroke (a single point: one dab there, the full strength)"),
      radius: z.number().min(1).max(3000).describe("The brush's radius, metres"),
      strength: z.number().min(0).max(100).optional().describe("raise, lower, roughen: metres one pass adds or takes away under the brush's middle (default 3). smooth, flatten, restore: 0 to 1, how strongly (default 0.6)"),
      height_m: z.number().min(-12000).max(12000).optional().describe("flatten only: the level, metres above the sea (default: the height where the stroke starts)"),
      passes: z.number().int().min(1).max(10).optional().describe("Go over the stroke this many times (default 1)"),
    }),
    async run(ctx, i) {
      const bad = needCity(ctx); if (bad) return bad;
      const doc = ctx.session().doc, sp = citySpec(doc), f = featuresOf(ctx), metres = i.mode === "raise" || i.mode === "lower" || i.mode === "roughen";
      const strength = i.strength === undefined ? (metres ? 3 : 0.6) : metres ? i.strength : Math.min(1, i.strength);
      const edit = new LandSculptEdit(sculptGeom(sp), f.landSculpt, (x, y) => landHeightAt(f.land, x, y));
      const brush = { mode: i.mode as LandBrushMode, radius: i.radius, strength, ...(i.height_m !== undefined && { target: i.height_m - (sp.elevation ?? 0) }) };
      for (let k = 0; k < (i.passes ?? 1); k++) edit.stroke(i.points, brush);
      if (!edit.changed) return fail(`The brush didn't reach the map: the points are metres from its top-left corner, inside ${sp.widthM} x ${sp.heightM}.`);
      const what = { raise: "Raise", lower: "Lower", smooth: "Smooth", flatten: "Flatten", roughen: "Roughen", restore: "Restore" }[i.mode];
      const r = ctx.execute({ op: "features", patch: { setLandSculpt: edit.patch() } }, `${what} the land`);
      const ends = [i.points[0], i.points[i.points.length - 1]].map(([x, y]) => ({ at: [x, y], ...landAt(ctx.session().doc, x, y) }));
      return json({ change: r.seq, now: ends, land: landSummary(ctx) });
    },
  }),

  define({
    name: "fill_hollow",
    description:
      "Fill a hollow of the settlement's land with water (a pond, a lake, a flooded quarry, a moat's low ground): the water rises from the point until it reaches the hollow's lowest rim, " +
      "other water or the map's edge, and every ground cell under that level becomes shallow or deep water (one edit). The point must be in a hollow: lower the land first if it isn't (sculpt_land lower, or a hollow landform).",
    schema: z.object({ x: z.number().describe("Metres from the left"), y: z.number().describe("Metres from the top"), level_m: z.number().min(-12000).max(12000).optional().describe("Fill only up to this height (metres above the sea), lower than the rim") }),
    async run(ctx, i) {
      const bad = needCity(ctx); if (bad) return bad;
      if (!ctx.cityWater) return fail("Filling hollows needs Dragon Drop's own server.");
      const r = await ctx.cityWater({ kind: "lake", x: i.x, y: i.y, ...(i.level_m !== undefined && { level: i.level_m }) });
      return json({ change: r.change, ...r.report });
    },
  }),

  define({
    name: "add_city_river",
    description:
      "Water that runs with the settlement's land (one edit). With points: a river along that course, its bed cut into the land so it always falls and holds across a slope (a course drawn uphill is turned round), " +
      "then the water painted along it. With spring: a stream from that spot, always downhill, filling the dips it meets into ponds and carrying on from where they spill, until it meets water or the map's edge. " +
      "Bridges appear by themselves where streets cross it. Shape the land first; afterwards add_streets and line_streets keep off the water.",
    schema: z.object({
      points: z.array(Pt).min(2).max(2000).optional().describe("The river's course, metres, from where it comes in to where it goes out"),
      spring: z.object({ x: z.number(), y: z.number() }).optional().describe("Instead of points: where a stream starts; it finds its own way down"),
      width_m: z.number().min(0.5).max(500).optional().describe("Metres across (default 8 for a river, 3 for a stream from a spring). Over 8 m it gets a deep middle"),
      depth_m: z.number().min(0.3).max(50).optional().describe("A river along points: how far its bed is cut below the lowest bank, metres (default 1.5)"),
    }),
    async run(ctx, i) {
      const bad = needCity(ctx); if (bad) return bad;
      if (!ctx.cityWater) return fail("Rivers that follow the land need Dragon Drop's own server.");
      if (!!i.points === !!i.spring) return fail("Give either points (the river's course) or spring (where a stream starts), not both.");
      const r = i.points
        ? await ctx.cityWater({ kind: "river", points: i.points as [number, number][], width: i.width_m ?? 8, depth: i.depth_m ?? 1.5 })
        : await ctx.cityWater({ kind: "spring", x: i.spring!.x, y: i.spring!.y, width: i.width_m ?? 3 });
      return json({ change: r.change, ...r.report });
    },
  }),

  define({
    name: "update_land",
    description: "Change landforms by id (from list_land): height (negative sinks a ridge into a valley), radius, points or name. One edit.",
    schema: z.object({
      changes: z.array(z.object({ id: z.string(), height: z.number().min(-1500).max(1500).optional(), radius: z.number().min(1).max(10000).optional(), points: z.array(Pt).min(1).max(200).optional(), name: z.string().max(80).optional() })).min(1).max(100),
    }),
    async run(ctx, i) {
      const bad = needCity(ctx); if (bad) return bad;
      const sp = citySpec(ctx.session().doc), by = new Map((featuresOf(ctx).land ?? []).map((l) => [l.id, l]));
      const out: MapLandform[] = [], skipped: string[] = [];
      for (const ch of i.changes) {
        const cur = by.get(ch.id);
        if (!cur) { skipped.push(`${ch.id}: no such landform`); continue; }
        const c = cleanLandform({ ...cur, ...(ch.height !== undefined && { height: ch.height }), ...(ch.radius !== undefined && { radius: ch.radius }), ...(ch.points && { points: ch.points }), ...(ch.name !== undefined && { name: ch.name || undefined }) }, sp);
        if ("error" in c) skipped.push(c.error); else out.push(c);
      }
      if (!out.length) return fail(`Nothing changed. ${skipped.join("; ")}`);
      const r = ctx.execute({ op: "features", patch: { upsertLand: out } }, out.length === 1 ? `Change ${describeLand(out[0]).kind}` : `Change ${out.length} landforms`);
      return json({ change: r.seq, changed: out.map(describeLand), ...(skipped.length && { skipped }), land: landSummary(ctx) });
    },
  }),

  define({
    name: "remove_land",
    description: "Remove landforms by id (from list_land). One edit.",
    schema: z.object({ ids: z.array(z.string()).min(1).max(500) }),
    async run(ctx, i) {
      const bad = needCity(ctx); if (bad) return bad;
      const have = new Set((featuresOf(ctx).land ?? []).map((l) => l.id)), ids = i.ids.filter((id) => have.has(id));
      if (!ids.length) return fail("None of those ids is a landform. list_land lists them.");
      const r = ctx.execute({ op: "features", patch: { removeLand: ids } }, `Remove ${ids.length} landform${ids.length === 1 ? "" : "s"}`);
      return json({ change: r.seq, removed: ids.length, land: landSummary(ctx) });
    },
  }),

  define({
    name: "list_land",
    description: "List the city's landforms (hills, ridges, valleys, plateaus, slopes) with their ids, and the land in numbers (height range, how much is too steep to build on, the climate).",
    schema: z.object({}),
    async run(ctx) {
      const bad = needCity(ctx); if (bad) return bad;
      return json({ ...landSummary(ctx), landforms: (featuresOf(ctx).land ?? []).map(describeLand) });
    },
  }),

  define({
    name: "land_at",
    description:
      `The height above the sea (metres), how steep (percent: metres of rise per 100 m) and which way the ground falls, at up to 100 points. Over ${STEEP_PERCENT}% is too steep for ordinary streets and houses ` +
      "(only steps, terraces or a winding way up); under 5% is easy. Use it to plan: where the streets can run, where the water gathers, what is the high ground.",
    schema: z.object({ points: z.array(Pt).min(1).max(100) }),
    async run(ctx, i) {
      const bad = needCity(ctx); if (bad) return bad;
      const doc = ctx.session().doc;
      return json({ points: i.points.map(([x, y]) => ({ at: [x, y], ...landAt(doc, x, y) })) });
    },
  }),

  define({
    name: "set_city_climate",
    description:
      `Set the city's climate: a preset (${CITY_CLIMATES.map((c) => `${c.id}: ${c.hint.toLowerCase()}`).join("; ")}) or temperature and moisture (0 to 1, the scales of a world map's climate regions). ` +
      "It colours the grass and fields (green when wet, golden when dry, sandy in a desert), lays snow on the ground and roofs when cold, and picks the kinds of tree. elevation is the city's height above the sea. " +
      "Use what the DM said about the place; if they said nothing, ask or leave it temperate. One edit.",
    schema: z.object({
      preset: z.enum(CITY_CLIMATES.map((c) => c.id) as unknown as [string, ...string[]]).optional(),
      temperature: z.number().min(0).max(1).optional(), moisture: z.number().min(0).max(1).optional(),
      elevation: z.number().min(-500).max(9000).optional().describe("Metres above the sea of the city's ground"),
    }),
    async run(ctx, i) {
      const bad = needCity(ctx); if (bad) return bad;
      const sp = citySpec(ctx.session().doc), now = cityClimate(sp), p = CITY_CLIMATES.find((c) => c.id === i.preset);
      const climate = cleanClimate({ temperature: i.temperature ?? p?.temperature ?? now.temperature, moisture: i.moisture ?? p?.moisture ?? now.moisture });
      if ("error" in climate) return fail(climate.error);
      const city = { ...sp, climate, ...(i.elevation !== undefined && { elevation: Math.round(i.elevation) }) };
      const r = ctx.execute({ op: "set_meta", patch: { city } }, `Climate: ${CITY_CLIMATES.find((c) => c.id === climatePreset(climate))?.name ?? "own"}`);
      return json({ change: r.seq, land: landSummary(ctx) });
    },
  }),

  define({
    name: "set_roof_look",
    description:
      "How every roof of the settlement is drawn (one edit): pictures (the default: a roof picture from the DM's asset packs where one fits, else drawn from its look) or painted (flat colour with ridge and hip lines and a dark edge, hipped on near-square buildings: the look of a hand-drawn town map, good for redrawing one).",
    schema: z.object({ look: z.enum(["pictures", "painted"]) }),
    async run(ctx, i) {
      const bad = needCity(ctx); if (bad) return bad;
      const sp = citySpec(ctx.session().doc);
      const r = ctx.execute({ op: "set_meta", patch: { city: { ...sp, roofLook: i.look } } }, i.look === "painted" ? "Roofs: painted" : "Roofs: pictures");
      return json({ change: r.seq, roof_look: i.look });
    },
  }),

  define({
    name: "set_ground_colours",
    description:
      "Give the settlement's ground its own colours instead of the ones its climate makes: by kind of ground (" + GROUND_COLOUR_MATERIALS.map((m) => m.name).join(", ") + "). " +
      "from_picture: true takes each painted kind's colour from the trace picture (measured under open ground of that kind: not under buildings, streets, walls or woods), " +
      "which is what a redraw of a found map wants once the ground is painted (only: just these kinds); it also takes each kind's light and dark shades for its gradient. colours sets them by hand (\"#rrggbb\"). " +
      "looks sets how each kind varies: light and dark (its gradient's ends), pattern (" + GROUND_PATTERNS.map((p) => `${p.id}: ${p.hint.toLowerCase()}`).join("; ") + "), strength 0 to 1, size in metres (patches, or how far in from the edge), " +
      "and texture: a ground texture of the asset packs (an id from search_assets with category terrain) covering that kind, every tile metres (default: its own size, the squares it is drawn at on a battlemap); texture \"\" takes it off. Every kind has a gentle gradient of its own until set. " +
      "reset gives the named kinds (or \"all\") their climate colour and usual look back. Use a texture or a colour only as the DM asks or as the picture being redrawn shows. One edit.",
    schema: z.object({
      from_picture: z.boolean().optional(),
      only: z.array(z.string()).optional().describe("With from_picture: only these kinds of ground"),
      colours: z.record(z.string(), z.string()).optional().describe("A kind of ground to \"#rrggbb\""),
      looks: z.record(z.string(), z.object({
        light: z.string().optional(), dark: z.string().optional(), pattern: z.enum(GROUND_PATTERNS.map((p) => p.id) as unknown as [string, ...string[]]).optional(),
        strength: z.number().min(0).max(1).optional(), size: z.number().min(2).max(400).optional(), texture: z.string().optional(), tile: z.number().min(0.25).max(60).optional(),
      })).optional().describe("A kind of ground to how it varies and what covers it"),
      reset: z.union([z.literal("all"), z.array(z.string())]).optional(),
    }),
    async run(ctx, i) {
      const bad = needCity(ctx); if (bad) return bad;
      if (i.from_picture) {
        if (!ctx.cityGroundFromPicture) return fail("Taking colours from the picture isn't available here.");
        const unknown = (i.only ?? []).filter((n) => groundMaterialId(n) === undefined);
        if (unknown.length) return fail(`There is no ground ${unknown.map((n) => `"${n}"`).join(", ")}.`);
        try {
          const r = await ctx.cityGroundFromPicture(i.only);
          return json({ coloured_from_picture: r.colours, measured_at: r.samples, note: "render_city to look; Undo takes it back." });
        } catch (e) { return fail((e as Error).message); }
      }
      const sp = citySpec(ctx.session().doc);
      let ground: Record<string, string> = { ...(sp.ground ?? {}) }, looks: Record<string, GroundLook> = { ...(sp.groundLook ?? {}) };
      if (i.reset === "all") { ground = {}; looks = {}; }
      else for (const n of i.reset ?? []) { const id = groundMaterialId(n); if (id === undefined) return fail(`There is no ground "${n}".`); const name = GROUND_COLOUR_MATERIALS.find((m) => m.id === id)!.name; delete ground[name]; delete looks[name]; }
      if (i.colours) {
        const c = cleanGroundColours(i.colours);
        if ("error" in c) return fail(`Not set: ${c.error}.`);
        ground = { ...ground, ...c };
      }
      if (i.looks) {
        // (texture "" takes a texture off; anything else must be one of the packs' pictures)
        const off = Object.entries(i.looks).filter(([, l]) => l.texture === "").map(([k]) => k);
        const c = cleanGroundLook(i.looks);
        if ("error" in c) return fail(`Not set: ${c.error}.`);
        for (const [name, l] of Object.entries(c)) {
          if (l.texture && ctx.assets) {
            const info = await ctx.assets.info(l.texture);
            if (!info) return fail(`No asset has the id "${l.texture}". search_assets with category terrain finds ground textures.`);
            if (l.tile === undefined) l.tile = groundTileMetres(info.w); // (a texture starts at its own size: the squares it is drawn at on a battlemap)
          }
          looks[name] = { ...(looks[name] ?? {}), ...l };
        }
        for (const k of off) { const id = groundMaterialId(k); if (id === undefined) continue; const name = GROUND_COLOUR_MATERIALS.find((m) => m.id === id)!.name; if (looks[name]) { const { texture: _t, tile: _l, ...rest } = looks[name]; if (Object.keys(rest).length) looks[name] = rest; else delete looks[name]; } }
      }
      if (!i.colours && !i.looks && i.reset === undefined) return fail("Say what to do: from_picture, colours, looks or reset.");
      const { ground: _g, groundLook: _l, ...rest } = sp;
      const city = { ...rest, ...(Object.keys(ground).length && { ground }), ...(Object.keys(looks).length && { groundLook: looks }) };
      const r = ctx.execute({ op: "set_meta", patch: { city } }, Object.keys(ground).length || Object.keys(looks).length ? "Ground colours and looks" : "Ground as the climate makes it");
      return json({ change: r.seq, own_ground_colours: ground, ground_looks: looks });
    },
  }),

  define({
    name: "add_trees",
    description:
      "Add trees, many groups at once (one edit, one undo step): woods, orchards, scattered trees (outlines), rows (along a line: avenues, hedgerows, river banks) and single trees. Their kind follows the climate " +
      "(firs when cold, broad trees when temperate, olives and cypresses in the Mediterranean, palms in the tropics, thorny trees when dry) unless species is given. " +
      "Woods on the steep ground and beyond the town, orchards and gardens behind houses on the edge, rows along the grand avenues and the river, a single old tree in a square. Keep them off the streets and out of buildings.",
    schema: z.object({ groups: z.array(NewTrees).min(1).max(200) }),
    async run(ctx, i) {
      const bad = needCity(ctx); if (bad) return bad;
      const sp = citySpec(ctx.session().doc), added: MapTrees[] = [], skipped: string[] = [];
      i.groups.forEach((t, n) => {
        const c = cleanTrees({ id: newFeatureId("v"), ...t }, sp);
        if ("error" in c) skipped.push(`#${n + 1}: ${c.error}`); else added.push(c);
      });
      if (!added.length) return fail(`Nothing added. ${skipped.join("; ")}`);
      const r = ctx.execute({ op: "features", patch: { upsertTrees: added } }, added.length === 1 ? `Add ${added[0].kind === "tree" ? "a tree" : added[0].kind}` : `Add ${added.length} groups of trees`);
      return json({ change: r.seq, added: added.map((t) => ({ id: t.id, kind: t.kind })), ...(skipped.length && { skipped }), climate_trees: climateTrees(cityClimate(sp)).map(([s, w]) => `${s} ${Math.round(w * 100)}%`).join(", ") });
    },
  }),

  define({
    name: "list_trees",
    description: "List the groups of trees (id, kind, where), optionally only those in a region (metres).",
    schema: z.object({ region: z.object({ x: z.number(), y: z.number(), w: z.number().positive(), h: z.number().positive() }).optional(), limit: z.number().int().min(1).max(300).optional() }),
    async run(ctx, i) {
      const bad = needCity(ctx); if (bad) return bad;
      let all = featuresOf(ctx).trees ?? [];
      if (i.region) { const r = i.region; all = all.filter((t) => { const b = pointsBounds(t.points); return b.x1 >= r.x && b.x0 <= r.x + r.w && b.y1 >= r.y && b.y0 <= r.y + r.h; }); }
      const lim = i.limit ?? 100;
      return json({ total: all.length, groups: all.slice(0, lim).map((t) => { const b = pointsBounds(t.points); return { id: t.id, kind: t.kind, ...(t.name && { name: t.name }), ...(t.species && { species: t.species }), spans: [round(b.x0), round(b.y0), round(b.x1), round(b.y1)] }; }) });
    },
  }),

  define({
    name: "remove_trees",
    description: "Remove groups of trees by id (from list_trees). One edit.",
    schema: z.object({ ids: z.array(z.string()).min(1).max(500) }),
    async run(ctx, i) {
      const bad = needCity(ctx); if (bad) return bad;
      const have = new Set((featuresOf(ctx).trees ?? []).map((t) => t.id)), ids = i.ids.filter((id) => have.has(id));
      if (!ids.length) return fail("None of those ids is a group of trees. list_trees lists them.");
      const r = ctx.execute({ op: "features", patch: { removeTrees: ids } }, `Remove ${ids.length} group${ids.length === 1 ? "" : "s"} of trees`);
      return json({ change: r.seq, removed: ids.length });
    },
  }),
];

export const CITY_LAND_TOOL_NAMES: string[] = CITY_LAND_TOOLS.map((t) => t.name);
