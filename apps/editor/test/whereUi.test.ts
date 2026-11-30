/** Other maps' Where it lies on and Open it there (whereUi.ts): found trying 0.1.17, a battlemap's Open it there selected a 0 x 0 area the server refused. */
import { describe, expect, it } from "vitest";
import { cleanSelection, type LinkedMap } from "@mapmaker/core";
import { WHERE_TINY_PAD, whereFocus, whereSize } from "../src/whereUi.ts";

const battle = { id: "b", name: "Cellar", width: 30, height: 20, kmPerPx: 1, battle: { squaresX: 30, squaresY: 20, feetPerSquare: 5 } } as unknown as LinkedMap;
const detail = { id: "d", name: "Detail", width: 512, height: 512, kmPerPx: 0.25 } as unknown as LinkedMap;

describe("Open it there", () => {
  it("selects a point, not a 0 x 0 area, where a battlemap lies on its world map, and shows some of the map round it", () => {
    const rect = { x: 400.21, y: 300.5, w: 0.04, h: 0.03 };
    const f = whereFocus(rect, { x: 400.23, y: 300.51 }, "map px");
    expect(f.select).toEqual({ kind: "point", x: 400.23, y: 300.51 });
    expect(cleanSelection(f.select, 2048, 2048)).not.toBeNull();
    expect(f.box.x1 - f.box.x0).toBeGreaterThanOrEqual(2 * WHERE_TINY_PAD);
    // the area it would have selected before is refused
    expect(cleanSelection({ kind: "area", shape: { type: "rect", ...rect } }, 2048, 2048)).toBeNull();
  });

  it("selects the area a detail map covers, and selects nothing on a battlemap or settlement", () => {
    const rect = { x: 100, y: 120, w: 128, h: 128 };
    const f = whereFocus(rect, { x: 164, y: 184 }, "map px");
    expect(f.select).toEqual({ kind: "area", shape: { type: "rect", ...rect } });
    expect(cleanSelection(f.select, 1024, 1024)).not.toBeNull();
    expect(f.box).toEqual({ x0: 35, y0: 55, x1: 293, y1: 313 });
    expect(whereFocus({ x: 10, y: 10, w: 4, h: 4 }, { x: 12, y: 12 }, "squares").select).toBeNull();
    expect(whereFocus({ x: 10, y: 10, w: 0.5, h: 0.5 }, { x: 10.25, y: 10.25 }, "metres").box.x1).toBeLessThan(13);
  });
});

describe("how big the map is there", () => {
  it("gives a battlemap's size in feet or metres, not 0 x 0 pixels", () => {
    expect(whereSize(battle, { x: 0, y: 0, w: 0.04, h: 0.03 }, "map px", "imperial")).toBe("150 ft × 100 ft, smaller than one of its pixels");
    expect(whereSize(battle, { x: 0, y: 0, w: 0.04, h: 0.03 }, "map px", "metric")).toBe("46 m × 30 m, smaller than one of its pixels");
    expect(whereSize(detail, { x: 0, y: 0, w: 128, h: 128 }, "map px", "metric")).toBe("128 km × 128 km");
  });
});
