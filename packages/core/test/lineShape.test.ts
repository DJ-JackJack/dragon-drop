/** lineShape.ts: Follow this line, a feature shaped along a drawn line and blended into the ground. */
import { describe, expect, it } from "vitest";
import { MapSession, createDoc, generateTerrain, lineSideDirection, resolveLineShape, shapeAlongLine, thinLine, type MapDoc } from "../src/index.ts";

const W = 200;
/** A map of flat ground at `h` metres (the sea at 0), 1 km a pixel unless said. */
function groundDoc(h: number | ((x: number, y: number) => number), kmPerPx = 1): MapDoc {
  const d = createDoc({ id: "l", name: "L", width: W, height: W, kmPerPx });
  generateTerrain(d, { template: "ocean", seed: 1 });
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) d.height.data[y * W + x] = typeof h === "number" ? h : h(x, y);
  return d;
}
const at = (d: MapDoc, x: number, y: number) => d.height.data[y * W + x];
const across: [number, number][] = [[40, 100], [160, 100]];

describe("a feature shaped along a line", () => {
  it("raises a range from the ground, tallest in its middle and lower at its ends, the same every time for a seed, nothing beyond its reach", () => {
    const a = groundDoc(200), b = groundDoc(200);
    const r = shapeAlongLine(a, { kind: "range", points: across, seed: 5, wander: 0 });
    shapeAlongLine(b, { kind: "range", points: across, seed: 5, wander: 0 });
    expect(r.error).toBeUndefined();
    expect(Array.from(a.height.data)).toEqual(Array.from(b.height.data));
    const H = r.resolved!.heightM;
    let mid = 0, end = 0;
    for (let y = 90; y <= 110; y++) { mid = Math.max(mid, at(a, 100, y)); end = Math.max(end, at(a, 42, y)); }
    expect(mid).toBeGreaterThan(200 + H * 0.4);
    expect(end).toBeLessThan(mid - H * 0.25);
    expect(at(a, 100, 5)).toBe(200); // (beyond the foothills' reach)
  });

  it("joins mountains already there instead of doubling them", () => {
    const flat = groundDoc(200), peak = (x: number, y: number) => 200 + 1500 * Math.max(0, 1 - Math.hypot(x - 100, y - 100) / 12);
    const hilly = groundDoc(peak);
    shapeAlongLine(flat, { kind: "range", points: across, seed: 5, wander: 0 });
    shapeAlongLine(hilly, { kind: "range", points: across, seed: 5, wander: 0 });
    const riseFlat = at(flat, 100, 100) - 200, riseHilly = at(hilly, 100, 100) - peak(100, 100);
    expect(riseHilly).toBeLessThan(riseFlat * 0.8);
    expect(at(hilly, 100, 100)).toBeGreaterThan(peak(100, 100));
  });

  it("cuts a valley below its banks with a floor that always falls from the higher end, and never below the sea", () => {
    const d = groundDoc((x) => 600 - x * 2); // (falling to the east)
    const r = shapeAlongLine(d, { kind: "valley", points: [[160, 100], [40, 100]], seed: 2, wander: 0, roughness: 0 }); // (drawn uphill: it runs from the high west end)
    expect(r.error).toBeUndefined();
    let prev = Infinity;
    for (let x = 50; x <= 150; x += 5) {
      const v = at(d, x, 100);
      expect(v).toBeLessThanOrEqual(prev + 0.01);
      prev = v;
    }
    expect(at(d, 100, 100)).toBeLessThan(600 - 200 - 100);
    const w = r.resolved!.widthPx;
    expect(at(d, 100, 100)).toBeLessThan(at(d, 100, Math.round(100 + w * 1.6)));
    const low = groundDoc(30);
    shapeAlongLine(low, { kind: "gorge", points: across, seed: 2, heightM: 400 });
    expect(Math.min(...low.height.data)).toBeGreaterThanOrEqual(0.5);
  });

  it("lifts a cliff's higher side (or the other), leaving the low side as it was", () => {
    const step = (_x: number, y: number) => (y < 100 ? 300 : 200);
    const d = groundDoc(step);
    const r = shapeAlongLine(d, { kind: "cliff", points: across, seed: 4, wander: 0 });
    expect(r.resolved!.side).toBe("left"); // going east, the higher north side is on the left
    expect(lineSideDirection(across, "left")).toBe("north");
    expect(at(d, 100, 100 - Math.round(r.resolved!.widthPx * 0.3))).toBeGreaterThan(300 + r.resolved!.heightM * 0.4);
    expect(at(d, 100, 100 + Math.round(r.resolved!.widthPx * 0.5))).toBe(200);
    const o = resolveLineShape(groundDoc(step), { kind: "cliff", points: across, seed: 4, side: "other" });
    expect("error" in o ? null : o.side).toBe("right");
  });

  it("makes a coast: the sea on the land side filled up to the land, the land on the sea side cut down to the sea", () => {
    const shore = (_x: number, y: number) => (y < 90 ? 100 : -200);
    const out = groundDoc(shore);
    const r = shapeAlongLine(out, { kind: "coast", points: [[20, 110], [180, 110]], seed: 7, wander: 0, roughness: 0 });
    expect(r.resolved!.side).toBe("left"); // (the land is north of the line)
    expect(at(out, 100, 100)).toBeGreaterThan(0); // the bay between the old coast and the line is land now
    expect(at(out, 100, 125)).toBeLessThan(0); // the sea beyond the line stays sea
    const inn = groundDoc(shore);
    shapeAlongLine(inn, { kind: "coast", points: [[20, 70], [180, 70]], seed: 7, wander: 0, roughness: 0 });
    expect(at(inn, 100, 82)).toBeLessThan(0); // the land between the line and the old coast is sea now
    expect(at(inn, 100, 50)).toBeGreaterThan(0); // and the land behind the line stays land
    const open = groundDoc(-300);
    shapeAlongLine(open, { kind: "coast", points: [[20, 100], [180, 100]], seed: 7 });
    expect(Math.max(...open.height.data)).toBeLessThan(0); // drawn over open sea it builds no slab of land
  });

  it("sizes itself from the map's scale and the line's length, and refuses lines it can't follow", () => {
    const near = resolveLineShape(groundDoc(200, 0.1), { kind: "range", points: across, seed: 1 });
    const far = resolveLineShape(groundDoc(200, 2), { kind: "range", points: across, seed: 1 });
    if ("error" in near || "error" in far) throw new Error("expected sizes");
    expect(far.widthPx).toBeLessThan(near.widthPx); // (the same km are fewer pixels on a map of bigger pixels)
    expect(near.heightM).toBeLessThan(far.heightM); // (a range a few hundred metres wide can't be 2 km tall)
    const big = resolveLineShape(groundDoc(200, 2), { kind: "hills", points: across, seed: 1, scale: 2 }), med = resolveLineShape(groundDoc(200, 2), { kind: "hills", points: across, seed: 1 });
    if ("error" in big || "error" in med) throw new Error("expected sizes");
    expect(big.widthPx).toBeGreaterThan(med.widthPx);
    expect(resolveLineShape(groundDoc(200), { kind: "range", points: [[10, 10]], seed: 1 })).toHaveProperty("error");
    expect(resolveLineShape(groundDoc(200), { kind: "range", points: [[-50, -50], [-20, -60]], seed: 1 })).toHaveProperty("error");
    expect(resolveLineShape(groundDoc(200), { kind: "volcano" as never, points: across, seed: 1 })).toHaveProperty("error");
  });

  it("is one undo step, and a lock keeps it inside the DM's area", () => {
    const d = groundDoc(200), s = new MapSession(d), before = Float32Array.from(d.height.data);
    const r = s.execute({ op: "shape_along_line", params: { kind: "hills", points: across, seed: 3 } }, "claude");
    expect(r.label).toBe("Hills along the line");
    expect(Array.from(d.height.data)).not.toEqual(Array.from(before));
    s.undo("claude");
    expect(Array.from(d.height.data)).toEqual(Array.from(before));
    const shape = { type: "rect" as const, x: 90, y: 80, w: 30, h: 40 };
    s.editLock = { shape, featherPx: 4 };
    s.execute({ op: "shape_along_line", params: { kind: "range", points: across, seed: 3 } }, "claude");
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
      const inside = x >= 90 && x < 120 && y >= 80 && y < 120;
      if (!inside) expect(d.height.data[y * W + x]).toBe(before[y * W + x]);
    }
    expect(() => s.execute({ op: "shape_along_line", params: { kind: "range", points: [[5, 5]], seed: 3 } }, "user")).toThrow(/two points/);
  });
});

describe("a freehand line, thinned", () => {
  it("keeps its ends and corners, drops points on straight stretches, and never has more than the most allowed", () => {
    const straight: [number, number][] = Array.from({ length: 50 }, (_, i) => [i, 10]);
    expect(thinLine(straight, 0.5)).toEqual([[0, 10], [49, 10]]);
    const corner: [number, number][] = [...Array.from({ length: 20 }, (_, i) => [i, 0] as [number, number]), ...Array.from({ length: 20 }, (_, i) => [19, i + 1] as [number, number])];
    expect(thinLine(corner, 0.5)).toEqual([[0, 0], [19, 0], [19, 20]]);
    const wiggle: [number, number][] = Array.from({ length: 2000 }, (_, i) => [i, Math.sin(i / 3) * 5]);
    expect(thinLine(wiggle, 0.01, 100).length).toBeLessThanOrEqual(100);
  });
});
