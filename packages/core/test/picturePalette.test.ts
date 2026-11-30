/** picturePalette.ts: a picture's colours grouped into swatches with spots where each is. */
import { describe, expect, it } from "vitest";
import { picturePalette } from "../src/index.ts";

describe("a picture's palette", () => {
  it("finds each colour with its share and spots on it, the biggest first, the same each time", () => {
    const w = 200, h = 100, data = new Uint8ClampedArray(w * h * 4);
    const colour = (x: number, y: number): [number, number, number] => (x < 100 ? [96, 140, 70] : y < 50 ? [170, 70, 50] : [90, 100, 120]);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = colour(x, y), o = (y * w + x) * 4; data.set([c[0], c[1], c[2], 255], o); }
    const img = { w, h, data }, area: [number, number][] = [[0, 0], [w, 0], [w, h], [0, h]];
    const p = picturePalette(img, area, 3);
    expect(p).toHaveLength(3);
    expect(p[0].rgb).toEqual([96, 140, 70]);
    expect(p[0].share).toBeCloseTo(0.5, 1);
    for (const s of p) for (const [x, y] of s.spots) expect(colour(Math.floor(x), Math.floor(y))).toEqual(s.rgb);
    expect(picturePalette(img, area, 3)).toEqual(p);
  });
});
