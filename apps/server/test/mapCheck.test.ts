/** Check my map (mapCheck.ts): likely problems on each kind of map, and fixes only where safe. */
import { describe, expect, it } from "vitest";
import { createBattleDoc, createCityDoc, createDoc, type MapWall } from "@mapmaker/core";
import { mapProblems } from "../src/mapCheck.ts";

const wall = (id: string, kind: MapWall["kind"], points: [number, number][]): MapWall => ({ id, kind, points });

describe("check my map", () => {
  it("on a battlemap: a room with no door, a door on no wall, a dark room (with a torch to fix it), stairs that lead nowhere", () => {
    const doc = createBattleDoc({ id: "b", name: "B", squaresX: 20, squaresY: 14, pxPerSquare: 70, seed: 1 });
    doc.meta.battle = { ...doc.meta.battle!, ambient: 0.2 };
    doc.features = {
      places: [], labels: [],
      walls: [
        // a closed room (2,2)-(8,7), no door; a second room (10,2)-(16,7) with a door in its left side
        wall("r1", "wall", [[2, 2], [8, 2], [8, 7], [2, 7], [2, 2]]),
        wall("r2a", "wall", [[10, 4], [10, 2], [16, 2], [16, 7], [10, 7], [10, 5]]), wall("d2", "door", [[10, 4], [10, 5]]),
        wall("lost", "door", [[18, 10], [19, 10]]),
      ],
      notes: [{ id: "n1", x: 5, y: 4.5, n: 1, title: "Vault" }, { id: "n2", x: 13, y: 4.5, n: 2, title: "Hall" }],
      lights: [{ id: "g1", x: 13, y: 4.5, radius: 5 }],
      connectors: [{ id: "c1", kind: "stairs", x: 12, y: 9, w: 1, h: 2, to: "up" }],
    };
    const ps = mapProblems(doc, null, [{ doc, name: "Ground", bottom: 0, top: 10, image: "" }]);
    const what = ps.map((p) => p.what).join("\n");
    expect(what).toMatch(/Room 1 \(Vault\) has no door/);
    expect(what).not.toMatch(/Room 2 \(Hall\) has no door/);
    expect(what).toMatch(/A door that isn't on a wall/);
    expect(what).toMatch(/no level above/);
    const dark = ps.find((p) => /Room 1 \(Vault\) is dark/.test(p.what))!;
    expect(dark.fix?.patch?.upsertLights?.[0]).toMatchObject({ x: 5, y: 4.5 });
    expect(ps.some((p) => /Room 2 \(Hall\) is dark/.test(p.what))).toBe(false);
  });

  it("on a world map: a place off the map (moved back on by its fix) and one out at sea", () => {
    const doc = createDoc({ id: "w", name: "W", width: 100, height: 100, kmPerPx: 2 });
    doc.height.data.fill(-500);
    for (let y = 0; y < 100; y++) for (let x = 0; x < 50; x++) doc.height.data[y * 100 + x] = 200;
    doc.features = { places: [{ id: "p1", name: "Lost", type: "town", x: 130, y: 20 }, { id: "p2", name: "Drowned", type: "town", x: 80, y: 50 }, { id: "p3", name: "Fine", type: "town", x: 20, y: 50 }], labels: [] };
    const ps = mapProblems(doc, null, []);
    const off = ps.find((p) => p.id === "p1")!;
    expect(off.fix?.patch?.upsertPlaces?.[0].x).toBeLessThan(100);
    expect(ps.find((p) => p.id === "p2")?.what).toMatch(/out at sea/);
    expect(ps.some((p) => p.id === "p3")).toBe(false);
  });

  it("on a settlement: what check_city finds, a click away", () => {
    const doc = createCityDoc({ id: "c", name: "C", widthM: 200, heightM: 200, cellM: 2 });
    for (let y = 0; y < 100; y++) for (let x = 0; x < 30; x++) doc.height.data[y * 100 + x] = 8;
    doc.features = { places: [], labels: [], buildings: [{ id: "wet", points: [[10, 10], [20, 10], [20, 20], [10, 20]], look: "slate" } as never] };
    const ps = mapProblems(doc, null, []);
    expect(ps[0]).toMatchObject({ what: "A building stands in water.", id: "wet" });
    expect(ps[0].box).toBeTruthy();
  });
});
