/** cityProblems, fit for a redraw: judged by how much of a building lies on a street, another building or a wall, and trees on buildings reported. */
import { describe, expect, it } from "vitest";
import { cityProblems, createCityDoc, rectPolygon, type MapBuilding } from "../src/index.ts";

const house = (id: string, x: number, y: number, w = 8, h = 10): MapBuilding => ({ id, points: rectPolygon(x, y, w, h, 0) as [number, number][], look: "slate" } as MapBuilding);

describe("check_city for redraws", () => {
  it("lets a house reach half a metre into a street or touch another, but not stand in the street or sit on another", () => {
    const doc = createCityDoc({ id: "c", name: "C", widthM: 200, heightM: 200, cellM: 2 });
    doc.features = {
      places: [], labels: [],
      streets: [{ id: "s", points: [[0, 100], [200, 100]], width: 8, kind: "street" }],
      // street from y 96 to 104: "edge" reaches 0.5 m into it; "inside" stands in it; "a" and "b" share half a metre; "c" sits half on "a"
      buildings: [house("edge", 20, 91.5), house("inside", 60, 99), house("a", 100, 40), house("b", 107.5, 40), house("c", 104, 44)],
    };
    const r = cityProblems(doc);
    expect(r.on_streets.examples.map((e) => e.id)).toEqual(["inside"]);
    expect(r.overlapping.examples.map((e) => e.id)).toEqual(["c"]);
  });

  it("reports trees whose crown stands on a building", () => {
    const doc = createCityDoc({ id: "c", name: "C", widthM: 200, heightM: 200, cellM: 2 });
    doc.features = {
      places: [], labels: [],
      buildings: [house("h", 60, 60, 20, 20)],
      trees: [{ id: "t1", kind: "tree", points: [[60, 60]] }, { id: "t2", kind: "tree", points: [[150, 150]] }],
    };
    expect(cityProblems(doc).trees_on_buildings.examples.map((e) => e.id)).toEqual(["t1"]);
  });
});
