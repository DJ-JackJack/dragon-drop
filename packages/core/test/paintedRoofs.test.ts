/** A settlement's painted roofs (CitySpec.roofLook): flat colour, hipped when near square, a dark edge; no roof pictures. */
import { describe, expect, it } from "vitest";
import { buildingToRoof, createCityDoc, rectPolygon, renderCity, type MapBuilding } from "../src/index.ts";

describe("painted roofs", () => {
  it("never take a picture, and are drawn with a dark edge and darker hip lines", () => {
    const b: MapBuilding = { id: "b1", points: rectPolygon(20, 20, 16, 16, 0) as [number, number][], roof: "slate", asset: "pack:roof.png" } as MapBuilding;
    expect(buildingToRoof(b, true, true)).toMatchObject({ painted: true });
    expect(buildingToRoof(b, true, true).asset).toBeUndefined();
    expect(buildingToRoof(b, true).asset).toBe("pack:roof.png");
    const doc = createCityDoc({ id: "c", name: "C", widthM: 40, heightM: 40, cellM: 1 });
    doc.features = { places: [], labels: [], buildings: [{ ...b, asset: undefined }] };
    const plain = renderCity(doc, { maxSize: 400 }).img;
    doc.meta.city = { ...doc.meta.city!, roofLook: "painted" };
    const painted = renderCity(doc, { maxSize: 400 }).img;
    const px = painted.w / 40, at = (img: typeof painted, x: number, y: number) => { const o = (Math.round(y * px) * img.w + Math.round(x * px)) * 4; return img.data[o] + img.data[o + 1] + img.data[o + 2]; };
    // (the roof's edge is dark; a point on the diagonal from a corner to the middle, a hip line, is darker than the middle of the slope beside it)
    expect(at(painted, 12, 20)).toBeLessThan(at(painted, 16, 20) * 0.8);
    expect(at(painted, 16, 16)).toBeLessThan(at(painted, 16, 13.5));
    expect(painted.data).not.toEqual(plain.data);
  });
});
