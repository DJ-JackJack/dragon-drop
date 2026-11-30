/** cityFill.ts: an area filled with buildings like a few examples. */
import { describe, expect, it } from "vitest";
import { cityProblems, createCityDoc, fillLike, pointInPolygon, rectPolygon, type MapBuilding } from "../src/index.ts";

describe("fill like these", () => {
  it("fills an area with buildings of the examples' size and roof, off the street through it, none overlapping, the same each time", () => {
    const doc = createCityDoc({ id: "c", name: "C", widthM: 200, heightM: 200, cellM: 1 });
    const stall = (id: string, x: number): MapBuilding => ({ id, points: rectPolygon(x, 20, 3, 2, 0) as [number, number][], roof: "thatch", kind: "shop" } as MapBuilding);
    doc.features = { places: [], labels: [], buildings: [stall("e1", 20), stall("e2", 24.5)], streets: [{ id: "s", points: [[60, 0], [60, 200]], width: 6, kind: "street" }] };
    const area: [number, number][] = [[40, 60], [100, 60], [100, 100], [40, 100]];
    let n = 0;
    const made = fillLike(doc, area, doc.features.buildings!, { newId: () => `n${++n}`, seed: 7 });
    expect(made.length).toBeGreaterThan(40);
    for (const b of made) {
      expect(b.roof).toBe("thatch");
      for (const [x, y] of b.points) { expect(pointInPolygon(x, y, area)).toBe(true); expect(Math.abs(x - 60)).toBeGreaterThan(2.9); }
    }
    const r = cityProblems({ ...doc, features: { ...doc.features, buildings: [...doc.features.buildings!, ...made] } });
    expect(r.overlapping.count).toBe(0);
    expect(r.on_streets.count).toBe(0);
    n = 0;
    expect(fillLike(doc, area, doc.features.buildings!, { newId: () => `n${++n}`, seed: 7 })).toEqual(made);
    // sparser when asked
    expect(fillLike(doc, area, doc.features.buildings!, { newId: () => `m${++n}`, seed: 7, density: 0.5 }).length).toBeLessThan(made.length);
  });

  it("lines the outline first, facing it", () => {
    const doc = createCityDoc({ id: "c", name: "C", widthM: 200, heightM: 200, cellM: 1 });
    const house: MapBuilding = { id: "h", points: rectPolygon(10, 10, 10, 6, 0) as [number, number][], roof: "tile" } as MapBuilding;
    doc.features = { places: [], labels: [], buildings: [house] };
    let n = 0;
    const made = fillLike(doc, [[50, 50], [150, 50], [150, 120], [50, 120]], [house], { newId: () => `n${++n}`, edgeFirst: true, seed: 3 });
    // the first ones stand along the top edge, their long side along it
    const first = made[0].points, ys = first.map((p) => p[1]);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(50);
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(8);
  });
});
