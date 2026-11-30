/** hexKey.ts: hexcrawl numbers and the key of hexes with places. */
import { describe, expect, it } from "vitest";
import { createDoc, gridCellPx, hexAt, hexCentre, hexDigits, hexKey, hexKeyPdf, hexLabel } from "../src/index.ts";

describe("hexcrawl numbering", () => {
  it("finds the hex a point is in, both ways up", () => {
    for (const orient of ["pointy", "flat"] as const) for (const [c, r] of [[0, 0], [3, 4], [7, 1], [2, 9]]) {
      const [x, y] = hexCentre(c, r, 20, orient);
      expect(hexAt(x + 3, y - 2, 20, orient)).toEqual([c, r]);
    }
  });

  it("numbers column then row from 01, with three digits on a big grid", () => {
    expect(hexLabel(0, 0)).toBe("0101");
    expect(hexLabel(11, 4)).toBe("1205");
    expect(hexLabel(4, 120, 3)).toBe("005121");
    expect(hexDigits(1000, 1000, 20)).toBe(2);
    expect(hexDigits(4000, 1000, 20)).toBe(3);
  });

  it("keys the hexes with places, in order, and makes a PDF of it", () => {
    const d = createDoc({ id: "w", name: "World", width: 400, height: 300, kmPerPx: 1 });
    d.meta.grid = { type: "hex", sizeMi: 6, orient: "pointy", numbers: true };
    const size = gridCellPx(d.meta.grid, 1), [ax, ay] = hexCentre(2, 3, size), [bx, by] = hexCentre(5, 1, size);
    d.features = { places: [{ id: "a", name: "Ford", type: "village", x: ax, y: ay }, { id: "b", name: "Keep", type: "castle", x: bx + 1, y: by }, { id: "c", name: "Mill", type: "village", x: ax + 1, y: ay + 1, gmOnly: true }], labels: [] };
    const key = hexKey(d);
    expect(key.map((e) => e.hex)).toEqual(["0304", "0602"]);
    expect(key[0].places.map((p) => p.name)).toEqual(["Ford", "Mill"]);
    const pdf = hexKeyPdf(d);
    expect(new TextDecoder().decode(pdf.subarray(0, 5))).toBe("%PDF-");
    expect(hexKey({ ...d, meta: { ...d.meta, grid: { type: "square", sizeMi: 6 } } })).toEqual([]);
  });
});
