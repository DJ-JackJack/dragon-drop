/**
 * Check my map: a list of likely problems on the open map, each with where it is (in the map's own units) and, only where the fix is safe and undoable, a fix
 * (a features patch, or draining a lake). World maps: lakes with no way out, rivers through very dry land or hollows, places and labels off the map or out at sea. Settlements: what
 * check_city finds (buildings in water, on streets, on walls, overlapping or on steep ground, main streets that end nowhere, long bridges, fords on main streets, a
 * ring wall with no gate). Battlemaps: stairs, ladders and holes that lead nowhere, doors and windows not on a wall, and numbered rooms with no door or left dark on
 * a dark map.
 */
import {
  type Derived, type FoundryLevelDoc, type MapDoc, type MapProblem, type MapWall, battleSpec, cityProblems, foundryConnectorProblems, isBattle, isCity, newFeatureId,
} from "@mapmaker/core";

export type { MapProblem };
type Pt = [number, number];

const around = (x: number, y: number, r: number) => ({ x0: x - r, y0: y - r, x1: x + r, y1: y + r });

/** A world map's problems. */
export function worldProblems(doc: MapDoc, derived: Derived | null): MapProblem[] {
  const out: MapProblem[] = [], { width: W, height: H, kmPerPx, seaLevel } = doc.meta, f = doc.features, r = Math.max(6, W * 0.03);
  const hy = derived?.hydro;
  if (hy) {
    for (const l of hy.lakes) if (l.outflow === "none" && l.areaKm2 >= 4 * kmPerPx * kmPerPx) {
      out.push({ what: `A lake of ${Math.round(l.areaKm2).toLocaleString("en-US")} km² with no way out: right for a salt lake in dry land; otherwise give it an outlet (cut through its lowest rim) or fill it in.`, box: around(l.x, l.y, r), fix: { label: "Give it a way out", drain: { x: l.x, y: l.y } } });
    }
    if (hy.dryShare > 0.15) out.push({ what: `${Math.round(hy.dryShare * 100)}% of the rivers' length runs through very dry land: a wetter climate region there, or fewer rivers (the Climate panel), may suit it better.` });
    if (hy.bowlShare > 0.25) out.push({ what: `${Math.round(hy.bowlShare * 100)}% of the rivers' length runs through hollows the water had to fill: smoothing or eroding the land there gives them a natural course.` });
  }
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H;
  const clampIn = (x: number, y: number): Pt => [Math.min(W - 4, Math.max(4, x)), Math.min(H - 4, Math.max(4, y))];
  for (const p of f?.places ?? []) {
    if (!inside(p.x, p.y)) {
      const [x, y] = clampIn(p.x, p.y);
      out.push({ what: `The place "${p.name}" is off the map.`, id: p.id, box: around(x, y, r), fix: { label: "Move it onto the map", patch: { upsertPlaces: [{ ...p, x, y }] } } });
    } else if (doc.height.sample(p.x, p.y) < seaLevel - 20 && !["port", "harbour", "lighthouse", "shipwreck", "island"].includes(p.type)) {
      out.push({ what: `The place "${p.name}" is out at sea.`, id: p.id, box: around(p.x, p.y, r) });
    }
  }
  for (const l of f?.labels ?? []) if (!inside(l.x, l.y)) {
    const [x, y] = clampIn(l.x, l.y);
    out.push({ what: `The label "${l.text}" is off the map.`, id: l.id, box: around(x, y, r), fix: { label: "Move it onto the map", patch: { upsertLabels: [{ ...l, x, y }] } } });
  }
  for (const s of f?.sources ?? []) if (s.x !== undefined && s.y !== undefined && inside(s.x, s.y) && doc.height.sample(s.x, s.y) < seaLevel) {
    out.push({ what: `A river source${s.name ? ` ("${s.name}")` : ""} is in the sea, where it feeds nothing.`, id: s.id, box: around(s.x, s.y, r) });
  }
  return out;
}

/** A settlement's problems (core cityProblems: check_city's findings). */
export function cityMapProblems(doc: MapDoc): MapProblem[] {
  const rep = cityProblems(doc), out: MapProblem[] = [];
  const add = (b: { count: number; examples: { id: string; at: [number, number] }[] }, one: string, many: string, r = 15) => {
    if (!b.count) return;
    b.examples.forEach((e, i) => out.push({ what: i ? `… and another (${i + 1} of ${b.count})` : b.count === 1 ? one : many.replace("#", b.count.toLocaleString("en-US")), id: e.id, box: around(e.at[0], e.at[1], r) }));
  };
  add(rep.in_water, "A building stands in water.", "# buildings stand in water.");
  add(rep.on_streets, "A building stands on a street.", "# buildings stand on streets.");
  add(rep.on_walls, "A building stands on the town wall.", "# buildings stand on the town walls.");
  add(rep.overlapping, "Two buildings overlap.", "# buildings overlap others.");
  add(rep.on_steep_ground, "A building stands on steep ground.", "# buildings stand on steep ground (terraces or steps would carry them).");
  add(rep.dead_end_main_streets, "A main street ends nowhere.", "# main streets end nowhere.", 30);
  add({ count: rep.long_bridges.count, examples: rep.long_bridges.examples }, "A long bridge.", "# long bridges.", 30);
  add(rep.fords_on_main_streets, "A main street crosses water by a ford.", "# main streets cross water by fords.", 30);
  add(rep.trees_on_buildings, "A tree stands on a building.", "# groups of trees stand on buildings.");
  for (const w of rep.walls.rings_without_gate) out.push({ what: "A ring wall with no gate: no street crosses it, so there is no way in.", id: w.id, box: around(w.at[0], w.at[1], 40) });
  return out;
}

/** A battlemap's problems, over its levels (`levels`: each level's document, name and height). */
export function battleProblems(active: MapDoc, levels: FoundryLevelDoc[]): MapProblem[] {
  const out: MapProblem[] = [];
  for (const p of foundryConnectorProblems(levels)) out.push({ what: p });
  const spec = battleSpec(active), f = active.features, walls = (f?.walls ?? []) as MapWall[];
  // doors and windows not on a wall: no wall piece meets either end
  const plain = walls.filter((w) => w.kind === "wall" || w.kind === "invisible");
  const ends: Pt[] = plain.flatMap((w) => w.points);
  const near = (a: Pt) => ends.some((b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.15);
  for (const w of walls) if (w.kind === "door" || w.kind === "secret" || w.kind === "window") {
    const a = w.points[0], b = w.points[w.points.length - 1];
    if (!near(a) && !near(b)) out.push({ what: `A ${w.kind === "window" ? "window" : w.kind === "secret" ? "secret door" : "door"} that isn't on a wall.`, id: w.id, box: around((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 3) });
  }
  // numbered rooms: no door, or dark on a dark map
  const notes = f?.notes ?? [], lights = f?.lights ?? [], dark = (spec.ambient ?? 1) < 0.4;
  const blockers = walls.map((w) => ({ w, pts: w.closed && w.points.length > 2 ? [...w.points, w.points[0]] : w.points }));
  for (const n of notes) {
    const room = roomAround(n.x, n.y, spec.squaresX, spec.squaresY, blockers);
    if (room && !room.door) out.push({ what: `Room ${n.n}${n.title ? ` (${n.title})` : ""} has no door: walls close it all round.`, id: n.id, box: around(n.x, n.y, 4) });
    if (dark && !lights.some((l) => Math.hypot(l.x - n.x, l.y - n.y) <= l.radius)) {
      out.push({
        what: `Room ${n.n}${n.title ? ` (${n.title})` : ""} is dark: the map is dark and no light reaches it.`, id: n.id, box: around(n.x, n.y, 4),
        fix: { label: "Add a torch there", patch: { upsertLights: [{ id: newFeatureId("g"), x: n.x, y: n.y, radius: 6 }] } },
      });
    }
  }
  return out;
}

/** Do segments ab and cd cross? */
function cross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const o = (p: Pt, q: Pt, r: Pt) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = o(a, b, c), d2 = o(a, b, d), d3 = o(c, d, a), d4 = o(c, d, b);
  return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
}

/**
 * The room round a spot: filled half a square at a time, every wall, door and window a barrier. Null when it isn't closed (it reaches the map's edge, or is bigger
 * than a room); else whether any door, secret door or window is in its boundary.
 */
function roomAround(x: number, y: number, W: number, H: number, blockers: { w: MapWall; pts: Pt[] }[]): { door: boolean } | null {
  const step = 0.5, cols = Math.ceil(W / step), rows = Math.ceil(H / step), seen = new Uint8Array(cols * rows);
  const start = Math.min(rows - 1, Math.max(0, Math.floor(y / step))) * cols + Math.min(cols - 1, Math.max(0, Math.floor(x / step)));
  // the wall pieces near each cell (a cell's neighbourhood: a 4-square bucket grid)
  const B = 4, bw = Math.ceil(W / B) + 1, buckets = new Map<number, { w: MapWall; a: Pt; b: Pt }[]>();
  for (const { w, pts } of blockers) for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    for (let by = Math.floor((Math.min(a[1], b[1]) - 0.5) / B); by <= Math.floor((Math.max(a[1], b[1]) + 0.5) / B); by++)
      for (let bx = Math.floor((Math.min(a[0], b[0]) - 0.5) / B); bx <= Math.floor((Math.max(a[0], b[0]) + 0.5) / B); bx++) {
        const k = by * bw + bx, list = buckets.get(k) ?? [];
        list.push({ w, a, b });
        buckets.set(k, list);
      }
  }
  const centre = (i: number): Pt => [((i % cols) + 0.5) * step, (Math.floor(i / cols) + 0.5) * step];
  const queue = [start];
  seen[start] = 1;
  let door = false, cells = 0;
  while (queue.length) {
    const i = queue.pop()!, c = centre(i), cx = i % cols, cy = Math.floor(i / cols);
    if (++cells > 6000) return null; // (too big to be a room)
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) return null; // (open to the map's edge)
      const j = ny * cols + nx;
      if (seen[j]) continue;
      const d = centre(j), list = buckets.get(Math.floor(((c[1] + d[1]) / 2) / B) * bw + Math.floor(((c[0] + d[0]) / 2) / B)) ?? [];
      const hit = list.find((s) => cross(c, d, s.a, s.b));
      if (hit) { if (hit.w.kind === "door" || hit.w.kind === "secret" || hit.w.kind === "window") door = true; continue; }
      seen[j] = 1;
      queue.push(j);
    }
  }
  return { door };
}

/** The open map's problems, whatever its kind. */
export function mapProblems(doc: MapDoc, derived: Derived | null, levels: FoundryLevelDoc[]): MapProblem[] {
  if (isBattle(doc)) return battleProblems(doc, levels);
  if (isCity(doc)) return cityMapProblems(doc);
  return worldProblems(doc, derived);
}
