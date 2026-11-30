/** lineSelection.ts: a line the DM drew ("along here") and what lies along it, on a world map and on a settlement. */
import { describe, expect, it } from "vitest";
import {
  type CityLineFacts, type WorldLineFacts, cityLineFacts, cleanSelection, createCityDoc, createDoc, describeSelection, generateTerrain, selectionFocusRect, selectionReport, selectionShape,
} from "../src/index.ts";

describe("a line selection", () => {
  it("comes in from the wire with 2 to 500 points, clamped to the map, and has no area to lock", () => {
    const s = cleanSelection({ kind: "line", points: [[10, 10], [250, 40.04]] }, 200, 200);
    expect(s).toEqual({ kind: "line", points: [[10, 10], [200, 40]] });
    for (const bad of [{ kind: "line", points: [[1, 1]] }, { kind: "line", points: [[1, 1], [1, 1]] }, { kind: "line", points: [[1, 1], ["a", 2]] },
      { kind: "line", points: Array.from({ length: 501 }, (_, i) => [i % 200, 5]) }]) expect(cleanSelection(bad, 200, 200)).toBeNull();
    expect(selectionShape(s)).toBeNull();
    expect(describeSelection(s, undefined, 4)).toBe("a line of 2 points, 769 km (478 mi) long, from (10, 10) to (200, 40)");
    expect(describeSelection({ kind: "line", points: [[0, 0], [300, 400]] }, undefined, 0.001)).toMatch(/^a line of 2 points, 500 m \(1,640 ft\) long/);
  });

  it("tells Claude what lies along it on a world map: heights, sea, places near, roads crossed", () => {
    const d = createDoc({ id: "w", name: "W", width: 200, height: 200, kmPerPx: 2 });
    generateTerrain(d, { template: "ocean", seed: 1 });
    // land on the left half, sea on the right
    for (let y = 0; y < 200; y++) for (let x = 0; x < 200; x++) d.height.data[y * 200 + x] = x < 100 ? 300 + x * 5 : -200;
    d.features = { places: [{ id: "p1", name: "Ford", type: "village", x: 60, y: 52 }, { id: "p2", name: "Far", type: "town", x: 60, y: 150 }], labels: [],
      lines: [{ id: "r1", kind: "road", name: "Old Road", points: [[50, 0], [50, 200]] }] };
    const sel = { kind: "line" as const, points: [[20, 50], [180, 50]] as [number, number][] };
    const rep = selectionReport(d, null, sel), line = rep.line as WorldLineFacts;
    expect(line.lengthKm).toBe(320);
    expect(line.from).toMatchObject({ land: true });
    expect(line.to).toMatchObject({ land: false });
    expect(line.seaShare).toBeGreaterThan(0.4);
    expect(line.seaShare).toBeLessThan(0.6);
    expect(line.placesNear.map((p) => p.name)).toEqual(["Ford"]);
    expect(line.placesNear[0].alongKm).toBeCloseTo(80, -1);
    expect(line.linesCrossed).toEqual([{ id: "r1", kind: "road", name: "Old Road" }]);
    expect(selectionFocusRect(d, sel)).not.toBeNull();
  });

  it("and on a settlement: heights, water and streets crossed, buildings in the way", () => {
    const d = createCityDoc({ id: "c", name: "C", widthM: 400, heightM: 300, cellM: 2 });
    for (let x = 100; x < 110; x++) for (let y = 0; y < 150; y++) d.height.data[y * 200 + x] = 8; // a river across, 20 m wide
    d.features = {
      places: [], labels: [],
      land: [{ id: "s", kind: "slope", points: [[0, 0], [400, 0]], height: 20, radius: 0 }],
      streets: [{ id: "st", name: "High Street", kind: "street", points: [[300, 0], [300, 300]], width: 7 }],
      buildings: [{ id: "b", points: [[340, 90], [360, 90], [360, 110], [340, 110]], look: "slate" } as never],
    };
    const f = cityLineFacts(d, [[20, 100], [380, 100]]) as CityLineFacts;
    expect(f.lengthM).toBe(360);
    expect(f.risesM).toBeGreaterThan(15);
    expect(f.waterM).toBeGreaterThan(15);
    expect(f.waterM).toBeLessThan(26);
    expect(f.waterCrossings).toBe(1);
    expect(f.streetsCrossed).toEqual([{ id: "st", kind: "street", name: "High Street" }]);
    expect(f.buildingsInTheWay).toBe(1);
  });
});
