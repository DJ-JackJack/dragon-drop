/** cityReader.ts: outlines squared up along the building's own direction, and huts drawn only as ink outlines. */
import { describe, expect, it } from "vitest";
import { readBuildings, squareUp } from "../src/index.ts";

type Pt = [number, number];
function picture(w: number, h: number, paint: (x: number, y: number) => [number, number, number]) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = paint(x, y), o = (y * w + x) * 4; data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = 255; }
  return { w, h, data };
}
const GRASS: [number, number, number] = [96, 140, 70], ROOF: [number, number, number] = [170, 70, 50], INK: [number, number, number] = [20, 18, 16];
const area: Pt[] = [[0, 0], [200, 0], [200, 200], [0, 200]];

describe("straight outlines", () => {
  it("squares up a wobbly outline into right angles along its direction", () => {
    const wobbly: Pt[] = [[0, 0], [20, 0.6], [20.4, 10], [10.2, 9.7], [9.8, 20], [0.3, 20.2]];
    const sq = squareUp(wobbly, 0)!;
    expect(sq).toHaveLength(6);
    for (let i = 0; i < sq.length; i++) {
      const a = sq[i], b = sq[(i + 1) % sq.length];
      expect(Math.abs(a[0] - b[0]) < 1e-9 || Math.abs(a[1] - b[1]) < 1e-9).toBe(true);
    }
  });

  it("reads an L-shaped roof as an L with right angles", () => {
    const img = picture(200, 200, (x, y) => ((x >= 40 && x < 100 && y >= 40 && y < 70) || (x >= 40 && x < 70 && y >= 70 && y < 120) ? ROOF : GRASS));
    const r = readBuildings(img, { area, roofs: [{ x: 50, y: 50, look: "tile" }], ground: [{ x: 150, y: 150 }], minArea: 100, maxArea: 20000 });
    expect(r.buildings).toHaveLength(1);
    const p = r.buildings[0].points;
    expect(p).toHaveLength(6);
    for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; expect(Math.min(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]))).toBeLessThan(0.6); }
  });
});

describe("huts drawn as ink outlines", () => {
  it("finds closed ink loops of a building's size on ground of one colour", () => {
    // three huts: ink squares 14 px across on the grass, and an open ink line that is no hut
    const hut = (x: number, y: number, hx: number, hy: number) => (x === hx || x === hx + 14 || y === hy || y === hy + 14) && x >= hx && x <= hx + 14 && y >= hy && y <= hy + 14;
    const roof = (x: number, y: number) => x >= 120 && x < 150 && y >= 30 && y < 50;
    const img = picture(200, 200, (x, y) => (roof(x, y) ? ROOF : hut(x, y, 30, 30) || hut(x, y, 60, 30) || hut(x, y, 30, 80) || (y === 150 && x > 20 && x < 180) ? INK : GRASS));
    const opts = { area, roofs: [{ x: 130, y: 40, look: "tile" as const }], ground: [{ x: 100, y: 100 }], minArea: 50, maxArea: 2000 };
    expect(readBuildings(img, opts).buildings).toHaveLength(1);
    const r = readBuildings(img, { ...opts, huts: "thatch" });
    const huts = r.buildings.filter((b) => b.look === "thatch");
    expect(huts).toHaveLength(3);
    expect(huts.every((b) => b.points.length === 4)).toBe(true);
  });
});
