/** wallCorner.ts: a wall's corner dragged, its pieces and doors following. */
import { describe, expect, it } from "vitest";
import { type MapWall, insertDoor, moveWallCorner } from "../src/index.ts";

describe("dragging a wall's corner", () => {
  it("moves every piece that meets there, and a door in the wall keeps its place along it", () => {
    // an L of wall: (0,0)-(10,0)-(10,6), with a door put into the long side
    const wall: MapWall = { id: "w", kind: "wall", points: [[0, 0], [10, 0], [10, 6]] };
    let n = 0;
    const r = insertDoor([wall], 5, 0, 1, "door", () => `p${++n}`)!;
    const walls = r.add; // (the door is among them)
    const moved = moveWallCorner(walls, [0, 0], [-10, 0]);
    // the long side's run is the wall to the door, the door and the wall beyond: all three change; the short side doesn't
    expect(moved).toHaveLength(3);
    const door = moved.find((w) => w.kind === "door")!;
    // the door was half way along (0..10): it is half way along the new run (-10..10), so at x = 0
    expect((door.points[0][0] + door.points[1][0]) / 2).toBeCloseTo(0, 1);
    expect(door.points[0][1]).toBe(0);
    // the far corner (10,0) stays where it was
    for (const w of moved) for (const p of w.points) expect(p[0]).toBeLessThanOrEqual(10);
  });

  it("moves the corner of a wall of many points, and nothing when there is no corner there", () => {
    const room: MapWall = { id: "r", kind: "wall", points: [[0, 0], [4, 0], [4, 4], [0, 4]], closed: true };
    const [m] = moveWallCorner([room], [4, 4], [5, 5]);
    expect(m.points).toEqual([[0, 0], [4, 0], [5, 5], [0, 4]]);
    expect(moveWallCorner([room], [2, 2], [3, 3])).toEqual([]);
  });
});
