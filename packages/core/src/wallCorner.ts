/**
 * Dragging a battlemap wall's corner with the Select tool, instead of deleting and redrawing the wall. Walls come in pieces (a door or window put into a wall splits it
 * into a piece a side: battle.ts insertDoor), so a corner is where pieces meet: every piece with a point there moves with it. Along each straight run from the corner
 * to the next corner, the doors, windows and joints in between keep their place along it (each point the same share of the way), so a door stays in its wall.
 */
import type { MapWall } from "./features.ts";

type Pt = [number, number];
const EPS = 0.05;
const same = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]) < EPS;

/** The pieces that change when the corner at `from` moves to `to` (squares), with their new points. Nothing at `from`: nothing changes. */
export function moveWallCorner(walls: readonly MapWall[], from: Pt, to: Pt): MapWall[] {
  if (same(from, to)) return [];
  const moved = new Map<string, Pt[]>();
  const pointsOf = (w: MapWall) => moved.get(w.id) ?? w.points.map((p) => [p[0], p[1]] as Pt);
  // the straight runs out of the corner: each direction a piece leaves it in
  const dirs: Pt[] = [];
  for (const w of walls) {
    const pts = w.points as Pt[];
    pts.forEach((p, i) => {
      if (!same(p, from)) return;
      for (const j of [i - 1, i + 1]) {
        const n = pts[j];
        if (!n || same(n, from)) continue;
        const l = Math.hypot(n[0] - from[0], n[1] - from[1]), u: Pt = [(n[0] - from[0]) / l, (n[1] - from[1]) / l];
        if (!dirs.some((d) => d[0] * u[0] + d[1] * u[1] > 0.9995)) dirs.push(u);
      }
    });
  }
  const onLine = (p: Pt, u: Pt) => { const dx = p[0] - from[0], dy = p[1] - from[1]; return Math.abs(dx * u[1] - dy * u[0]) < EPS && dx * u[0] + dy * u[1] > -EPS; };
  const inRun = new Set<string>();
  for (const u of dirs) {
    // the pieces of this run: two-point pieces lying along it, joined end to end from the corner outwards
    const run: MapWall[] = [], ends: Pt[] = [from];
    for (let grew = true; grew;) {
      grew = false;
      for (const w of walls) {
        if (inRun.has(w.id) || run.includes(w) || w.points.length !== 2) continue;
        const [a, b] = w.points as Pt[];
        if (!onLine(a, u) || !onLine(b, u)) continue;
        if (ends.some((e) => same(e, a) || same(e, b))) { run.push(w); ends.push(a, b); grew = true; }
      }
    }
    if (!run.length) continue;
    // the run's far end stays; every point along it keeps its share of the way from there
    let far: Pt = from, farT = 0;
    for (const p of ends) { const t = (p[0] - from[0]) * u[0] + (p[1] - from[1]) * u[1]; if (t > farT) { farT = t; far = p; } }
    if (farT < EPS) continue;
    const newLen = Math.hypot(to[0] - far[0], to[1] - far[1]);
    if (newLen < EPS) continue;
    for (const w of run) {
      inRun.add(w.id);
      moved.set(w.id, (w.points as Pt[]).map((p) => {
        const s = Math.hypot(p[0] - far[0], p[1] - far[1]) / farT; // (1 at the corner, 0 at the far end)
        return [round(far[0] + (to[0] - far[0]) * s), round(far[1] + (to[1] - far[1]) * s)] as Pt;
      }));
    }
  }
  // any other piece with a point at the corner (a wall of many points bending there): that point moves
  for (const w of walls) {
    if (inRun.has(w.id)) continue;
    const pts = pointsOf(w);
    let hit = false;
    const next = pts.map((p) => (same(p, from) ? ((hit = true), [round(to[0]), round(to[1])] as Pt) : p));
    if (hit) moved.set(w.id, next);
  }
  return walls.filter((w) => moved.has(w.id)).map((w) => ({ ...w, points: moved.get(w.id)! }));
}

const round = (v: number) => Math.round(v * 1000) / 1000;
