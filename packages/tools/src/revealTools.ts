/**
 * Claude's side of the player screen (core fog.ts): reveal what the party sees, or hide it again, on the map being worked on: a battlemap's level (in squares), a
 * world map (map px) or a settlement (metres). Only when the DM asks ("show them the throne room", "they rode from the ford to the abbey"): what the players see is
 * the DM's call at the table.
 */
import { z } from "zod";
import { battleSpec, circlePoints, isBattle, isCity, newFeatureId, rectPoints, revealFrom, routeReveal } from "@mapmaker/core";
import { define, fail, json } from "./toolKit.ts";

const Pt = z.tuple([z.number(), z.number()]);

export const REVEAL_TOOLS = [
  define({
    name: "reveal_to_players",
    description:
      "The player screen (a window the DM shows the players on a TV) shows the open map: a battlemap level, a world map (overland travel) or a settlement; with the fog on, only what has been revealed. " +
      "Coordinates are the map's own: squares on a battlemap, map px on a world map, metres on a settlement. " +
      "action spot (battlemaps): reveal what can be seen from square (x, y), as if the party stood there (walls and closed doors block it: from inside a room, that room); " +
      "area / hide_area: reveal or hide the rectangle x, y, w, h; circle: reveal radius r round (x, y); route: reveal the land along points (where the party travelled), half either side; " +
      "hide_all: hide everything again; fog_on / fog_off: whether the player screen hides what isn't revealed (revealing turns it on). Each is one undo step. Only when the DM asks.",
    schema: z.object({
      action: z.enum(["spot", "area", "circle", "route", "hide_area", "hide_all", "fog_on", "fog_off"]),
      x: z.number().optional(), y: z.number().optional(), w: z.number().positive().optional(), h: z.number().positive().optional(),
      r: z.number().positive().optional().describe("circle: its radius"),
      points: z.array(Pt).min(1).max(500).optional().describe("route: the way the party went"),
      half: z.number().positive().optional().describe("route: how far either side the party saw (a world map: map px; the map's scale is in get_map_summary)"),
    }),
    async run(ctx, i) {
      const doc = ctx.session().doc, battle = isBattle(doc), f = doc.features ?? { places: [], labels: [] };
      const spec = battle ? battleSpec(doc) : null, fogNow = battle ? !!spec!.fog : !!doc.meta.fog;
      const fog = (on: boolean, label: string) => {
        if (!battle) return ctx.execute({ op: "set_meta", patch: { fog: on } }, label);
        const { fog: _f, ...rest } = spec!;
        return ctx.execute({ op: "set_meta", patch: { battle: on ? { ...rest, fog: true } : rest } }, label);
      };
      if (i.action === "fog_on" || i.action === "fog_off") {
        const r = fog(i.action === "fog_on", i.action === "fog_on" ? "Fog on for the player screen" : "Fog off for the player screen");
        return json({ change: r.seq, fog: i.action === "fog_on" });
      }
      if (i.action === "hide_all") {
        const r = ctx.execute({ op: "features", patch: { removeReveals: ["*"] } }, "Hide everything from the players");
        return json({ change: r.seq, revealed: 0 });
      }
      const unit = battle ? "squares" : isCity(doc) ? "metres" : "map px";
      let shapes: [number, number][][];
      if (i.action === "route") {
        if (!i.points || !i.half) return fail(`Give points (the way the party went) and half (how far either side, ${unit}).`);
        shapes = routeReveal(i.points, i.half);
      } else {
        if (i.x === undefined || i.y === undefined) return fail(`Give x and y (${unit}).`);
        if (i.action === "spot") {
          if (!battle) return fail("spot is for battlemaps (walls block the view there); on this map reveal a circle or an area.");
          shapes = [revealFrom(f.walls, i.x, i.y, Math.max(spec!.squaresX, spec!.squaresY) * 1.5)];
        } else if (i.action === "circle") {
          if (!i.r) return fail(`Give r, the circle's radius (${unit}).`);
          shapes = [circlePoints(i.x, i.y, i.r)];
        } else {
          if (!i.w || !i.h) return fail(`Give w and h (${unit}) for an area.`);
          shapes = [rectPoints(i.x, i.y, i.w, i.h)];
        }
      }
      shapes = shapes.filter((p) => p.length >= 3);
      if (!shapes.length) return fail("Nothing can be seen from there.");
      const hide = i.action === "hide_area";
      if (!fogNow && !hide) fog(true, "Fog on for the player screen");
      const r = ctx.execute({ op: "features", patch: { upsertReveals: shapes.map((points) => ({ id: newFeatureId("v"), points, ...(hide && { hide: true }) })) } },
        hide ? "Hide an area from the players" : i.action === "spot" ? "Reveal what can be seen from a spot" : i.action === "route" ? "Reveal along the route" : i.action === "circle" ? "Reveal a circle" : "Reveal an area");
      return json({ change: r.seq, fog: fogNow || !hide, note: "The player screen shows it now (the DM opens it from the Map panel or the bottom bar)." });
    },
  }),
] as const;
