/** cityLandSculpt.ts and cityWater.ts: a settlement's land brushed by hand, and water that follows it. */
import { describe, expect, it } from "vitest";
import {
  LAND_SCULPT_TILE_CHARS, LandSculptEdit, MapSession, SCULPT_LIMIT_M, applyFeaturesPatch, cityWater, cleanCityWaterRequest, cleanLandform, createCityDoc, landAt, landGrid,
  landHeightAt, landShade, landShadeBox, landformGrid, mergeLandSculpt, primeLandGrid, sculptGeom, sculptHeights, sculptKey, sculptOnGround, type Features, type LandSculpt,
  type MapLandform,
} from "../src/index.ts";

const spec = { widthM: 600, heightM: 400, cellM: 2 };
const flatBase = () => 0;

function brush(start: LandSculpt | undefined, o: { mode: "raise" | "lower" | "smooth" | "flatten" | "roughen" | "restore"; points: [number, number][]; radius: number; strength: number; target?: number }, land?: MapLandform[]) {
  const e = new LandSculptEdit(sculptGeom(spec), start, (x, y) => landHeightAt(land, x, y));
  e.stroke(o.points, o);
  return e;
}

describe("brushing the land", () => {
  it("keeps the grid at most 512 cells a side, a whole number of ground cells a cell", () => {
    expect(sculptGeom(spec)).toMatchObject({ cell: 2, w: 300, h: 200, k: 1 });
    const big = sculptGeom({ widthM: 6000, heightM: 4000, cellM: 3 });
    expect(big.k).toBe(4);
    expect(big.cell).toBe(12);
    expect(Math.max(big.w, big.h)).toBeLessThanOrEqual(512);
  });

  it("raises the land by the strength in one pass, and a click by the strength", () => {
    const stroke = brush(undefined, { mode: "raise", points: [[100, 200], [500, 200]], radius: 40, strength: 5 });
    const g = sculptGeom(spec), at = (x: number, y: number) => stroke.data[Math.floor(y / g.cell) * g.w + Math.floor(x / g.cell)];
    expect(at(300, 200)).toBeGreaterThan(4.3);
    expect(at(300, 200)).toBeLessThan(5.7);
    expect(at(300, 250)).toBe(0); // (beyond the brush)
    const click = brush(undefined, { mode: "raise", points: [[300, 200]], radius: 40, strength: 5 });
    expect(click.data[Math.floor(200 / 2) * g.w + 150]).toBeCloseTo(5, 0);
    const lower = brush(undefined, { mode: "lower", points: [[300, 200]], radius: 40, strength: 5 });
    expect(lower.data[100 * g.w + 150]).toBeCloseTo(-5, 0);
  });

  it("smooths, flattens to the height where the stroke starts, roughens and restores", () => {
    const hill: MapLandform[] = [{ id: "h", kind: "hill", points: [[300, 200]], height: 30, radius: 120 }];
    const g = sculptGeom(spec), i = 100 * g.w + 150; // (the hill's top)
    const flat = brush(undefined, { mode: "flatten", points: [[200, 200], [400, 200]], radius: 60, strength: 1 }, hill);
    const startHeight = landHeightAt(hill, 201, 201);
    expect(landHeightAt(hill, 301, 201) + flat.data[i]).toBeCloseTo(startHeight, 0);
    const smooth = brush(undefined, { mode: "smooth", points: [[300, 200]], radius: 30, strength: 1 }, hill);
    expect(smooth.data[i]).toBeLessThan(0); // (the top is rounded down a little)
    const rough = brush(undefined, { mode: "roughen", points: [[150, 200], [450, 200]], radius: 50, strength: 4 });
    const vals = Array.from(rough.data).filter((v) => v !== 0);
    expect(Math.max(...vals)).toBeGreaterThan(0.5);
    expect(Math.min(...vals)).toBeLessThan(-0.5);
    const raised = brush(undefined, { mode: "raise", points: [[300, 200]], radius: 40, strength: 6 });
    const back = brush(raised.result(undefined), { mode: "restore", points: [[300, 200], [300, 201]], radius: 60, strength: 1 });
    expect(Math.abs(back.data[i])).toBeLessThan(0.5);
  });

  it("never goes past the limit", () => {
    const e = new LandSculptEdit(sculptGeom(spec), undefined, flatBase);
    for (let k = 0; k < 20; k++) e.stroke([[300, 200]], { mode: "raise", radius: 30, strength: 50 });
    expect(Math.max(...e.data)).toBe(SCULPT_LIMIT_M);
  });

  it("stores only the tiles brushed, in centimetres, and reads them back", () => {
    const e = brush(undefined, { mode: "raise", points: [[300, 200]], radius: 20, strength: 3.456 });
    const p = e.patch();
    const keys = Object.keys(p.tiles);
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.length).toBeLessThanOrEqual(4);
    for (const v of Object.values(p.tiles)) if (v) expect(v.length).toBe(LAND_SCULPT_TILE_CHARS);
    expect(Object.values(p.tiles).some((v) => v)).toBe(true);
    const s = mergeLandSculpt(undefined, p)!;
    const back = sculptHeights(s, sculptGeom(spec))!;
    for (let k = 0; k < back.length; k++) expect(Math.abs(back[k] - e.data[k])).toBeLessThanOrEqual(0.005 + 1e-6);
    // a tile brought back to nothing is taken away, and with it the whole brushing
    const undo = brush(s, { mode: "lower", points: [[300, 200]], radius: 20, strength: 3.456 });
    expect(mergeLandSculpt(s, undo.patch())).toBeUndefined();
  });

  it("refuses tiles that don't fit or aren't whole", () => {
    const e = brush(undefined, { mode: "raise", points: [[300, 200]], radius: 20, strength: 3 });
    const p = e.patch(), good = Object.values(p.tiles)[0]!;
    const bad = mergeLandSculpt(undefined, { ...p, tiles: { "99,99": good, "0,0": "abc", "x": good } });
    expect(bad).toBeUndefined();
  });

  it("is a features patch like any other: one undo step, and other edits keep it", () => {
    const doc = createCityDoc({ id: "c", name: "C", ...spec });
    const s = new MapSession(doc);
    const e = brush(undefined, { mode: "raise", points: [[100, 100], [200, 100]], radius: 30, strength: 4 });
    s.execute({ op: "features", patch: { setLandSculpt: e.patch() } }, "user");
    expect(landAt(doc, 150, 100).height).toBeGreaterThan(3);
    s.execute({ op: "features", patch: { upsertStreets: [{ id: "s1", points: [[0, 0], [100, 0]], width: 6 }] } }, "user");
    expect(doc.features!.landSculpt).toBeDefined();
    s.undo("user");
    s.undo("user");
    expect(doc.features!.landSculpt).toBeUndefined();
    expect(landGrid(doc)).toBeNull();
    const f: Features = applyFeaturesPatch({ places: [], labels: [] }, { setLandSculpt: e.patch() });
    expect(applyFeaturesPatch(f, { setLandSculpt: null }).landSculpt).toBeUndefined();
  });
});

describe("the land's heights with the brushing", () => {
  it("adds the brushing to the landforms, exactly when a brushing cell is a ground cell", () => {
    const hill = cleanLandform({ id: "h", kind: "hill", points: [[300, 200]], height: 20, radius: 100 }, spec);
    if ("error" in hill) throw new Error(hill.error);
    const e = brush(undefined, { mode: "raise", points: [[100, 300]], radius: 30, strength: 6 }, [hill]);
    const features = { land: [hill], landSculpt: e.result(undefined) };
    const g = landGrid({ meta: { city: spec }, features })!;
    const form = landformGrid(spec, [hill])!, sd = sculptHeights(features.landSculpt, sculptGeom(spec))!;
    for (const [x, y] of [[50, 150], [10, 10], [150, 100]]) { const i = y * g.w + x; expect(g.data[i]).toBeCloseTo(form[i] + sd[i], 5); }
  });

  it("reads coarse brushing smoothly between its cells", () => {
    const big = { widthM: 6000, heightM: 3000, cellM: 3 }, sg = sculptGeom(big);
    const e = new LandSculptEdit(sg, undefined, flatBase);
    e.stroke([[3000, 1500]], { mode: "raise", radius: 200, strength: 20 });
    let prev = sculptOnGround(e.data, sg, 900, 500), steps = 0;
    for (let x = 901; x < 1100; x++) { const v = sculptOnGround(e.data, sg, x, 500); if (Math.abs(v - prev) > 0.6) steps++; prev = v; }
    expect(steps).toBe(0);
  });

  it("is cached by what the brushing is, whatever object holds it, and can be handed a grid worked out elsewhere", () => {
    const e = brush(undefined, { mode: "raise", points: [[300, 200]], radius: 30, strength: 4 });
    const a = e.result(undefined)!, b = structuredClone(a);
    expect(sculptKey(a)).toBe(sculptKey(b));
    const g1 = landGrid({ meta: { city: spec }, features: { landSculpt: a } });
    expect(landGrid({ meta: { city: spec }, features: { landSculpt: b } })).toBe(g1);
    const e2 = brush(a, { mode: "raise", points: [[100, 100]], radius: 30, strength: 4 });
    const next = e2.result(a)!, mine = { w: g1!.w, h: g1!.h, cellM: 2, data: new Float32Array(g1!.data.length), min: 0, max: 1 }, shade = new Float32Array(g1!.data.length);
    primeLandGrid({ meta: { city: spec }, features: { landSculpt: next } }, mine, shade);
    expect(landGrid({ meta: { city: spec }, features: { landSculpt: structuredClone(next) } })).toBe(mine);
    expect(landShade(mine)).toBe(shade);
  });

  it("shades a box the same as the whole grid does", () => {
    const e = brush(undefined, { mode: "raise", points: [[200, 200], [400, 150]], radius: 50, strength: 8 });
    const g = landGrid({ meta: { city: spec }, features: { landSculpt: e.result(undefined) } })!;
    const whole = landShade(g), part = new Float32Array(whole.length).fill(1);
    landShadeBox(g, part, { x0: 60, y0: 40, x1: 240, y1: 140 });
    for (let y = 40; y < 140; y += 7) for (let x = 60; x < 240; x += 7) expect(part[y * g.w + x]).toBe(whole[y * g.w + x]);
  });
});

describe("the player screen's shapes", () => {
  it("makes circles and bands along a route that never cross themselves", async () => {
    const { circlePoints, routeReveal, isRevealed } = await import("../src/index.ts");
    const c = circlePoints(50, 50, 10);
    expect(isRevealed([{ id: "a", points: c }], 50, 58)).toBe(true);
    expect(isRevealed([{ id: "a", points: c }], 50, 62)).toBe(false);
    const legs = routeReveal([[0, 0], [100, 0], [100, 100]], 5);
    expect(legs).toHaveLength(2);
    const rs = legs.map((points, i) => ({ id: String(i), points }));
    expect(isRevealed(rs, 50, 4)).toBe(true);
    expect(isRevealed(rs, 104, 60)).toBe(true);
    expect(isRevealed(rs, 50, 7)).toBe(false);
    expect(isRevealed(rs, 103, -3)).toBe(true); // (the corner is round)
    expect(routeReveal(Array.from({ length: 500 }, (_, i) => [i, 0] as [number, number]), 3).length).toBeLessThanOrEqual(60);
  });
});

describe("water that follows the land", () => {
  const ground = () => new Float32Array(300 * 200).fill(5);
  const hollow = () => brush(undefined, { mode: "lower", points: [[300, 200]], radius: 80, strength: 6 }).result(undefined);

  it("fills a hollow up to its rim, deep in the middle", () => {
    const features = { landSculpt: hollow() };
    const r = cityWater({ meta: { city: spec }, features, ground: ground() }, { kind: "lake", x: 300, y: 200 });
    if ("error" in r) throw new Error(r.error);
    expect(r.idx.length).toBeGreaterThan(100);
    expect([...r.mat].filter((m) => m === 8).length).toBeGreaterThan(0);
    expect([...r.mat].every((m) => m === 7 || m === 8)).toBe(true);
    // every cell filled is below the level, and none beyond the hollow
    const g = landGrid({ meta: { city: spec }, features })!;
    for (const i of r.idx) expect(g.data[i]).toBeLessThan(0);
  });

  it("fills the hollow round a spot on its rough side, not one small pit", () => {
    const e = new LandSculptEdit(sculptGeom(spec), undefined, flatBase);
    e.stroke([[300, 200]], { mode: "lower", radius: 100, strength: 8 });
    e.stroke([[250, 200], [350, 200]], { mode: "roughen", radius: 100, strength: 1.5 });
    const r = cityWater({ meta: { city: spec }, features: { landSculpt: e.result(undefined) }, ground: ground() }, { kind: "lake", x: 340, y: 215 });
    if ("error" in r) throw new Error(r.error);
    expect(r.report.area_m2 as number).toBeGreaterThan(4000);
  });

  it("fills a hollow dug in a big flat settlement without flooding the flat round it", () => {
    const big = { widthM: 2000, heightM: 2000, cellM: 1 }, e = new LandSculptEdit(sculptGeom(big), undefined, flatBase);
    e.stroke([[1000, 1000]], { mode: "lower", radius: 40, strength: 6 });
    const r = cityWater({ meta: { city: big }, features: { landSculpt: e.result(undefined) }, ground: new Float32Array(2000 * 2000).fill(5) }, { kind: "lake", x: 1000, y: 1000 });
    if ("error" in r) throw new Error(r.error);
    expect(r.report.area_m2 as number).toBeGreaterThan(2000);
    expect(r.report.area_m2 as number).toBeLessThan(6000);
  });

  it("says when a spot isn't in a hollow, or is already water", () => {
    const slope: MapLandform[] = [{ id: "s", kind: "slope", points: [[0, 0], [600, 0]], height: 20, radius: 0 }];
    const r = cityWater({ meta: { city: spec }, features: { land: slope }, ground: ground() }, { kind: "lake", x: 300, y: 200 });
    expect("error" in r ? r.error : "").toMatch(/isn't in a hollow/);
    const flat = cityWater({ meta: { city: spec }, features: {}, ground: ground() }, { kind: "lake", x: 300, y: 200 });
    expect("error" in flat ? flat.error : "").toMatch(/flat/);
    const g = ground();
    g[100 * 300 + 150] = 8;
    const wet = cityWater({ meta: { city: spec }, features: { landSculpt: hollow() }, ground: g }, { kind: "lake", x: 300, y: 200 });
    expect("error" in wet ? wet.error : "").toMatch(/already water/);
  });

  it("runs a stream from a spring downhill to the map's edge, filling a dip on its way into a pond", () => {
    // land falling to the east, with a dip half way
    const land: MapLandform[] = [{ id: "s", kind: "slope", points: [[600, 200], [0, 200]], height: 30, radius: 0 }];
    const dip = new LandSculptEdit(sculptGeom(spec), undefined, (x, y) => landHeightAt(land, x, y));
    dip.stroke([[300, 200]], { mode: "lower", radius: 40, strength: 5 });
    const features = { land, landSculpt: dip.result(undefined) };
    const r = cityWater({ meta: { city: spec }, features, ground: ground() }, { kind: "spring", x: 60, y: 200, width: 4 });
    if ("error" in r) throw new Error(r.error);
    expect(r.report.ends).toMatch(/edge/);
    expect((r.report.ponds as unknown[]).length).toBe(1);
    const xs = [...r.idx].map((i) => i % 300);
    expect(Math.max(...xs)).toBe(299);
  });

  it("cuts a river's bed so it always falls, turning round a course drawn uphill", () => {
    const land: MapLandform[] = [{ id: "s", kind: "slope", points: [[0, 200], [600, 200]], height: 20, radius: 0 }, { id: "b", kind: "ridge", points: [[300, 0], [300, 400]], height: 6, radius: 40 }];
    const req = { kind: "river" as const, points: [[20, 100], [580, 300]] as [number, number][], width: 8, depth: 1.5 };
    const r = cityWater({ meta: { city: spec }, features: { land }, ground: ground() }, req);
    if ("error" in r) throw new Error(r.error);
    expect(r.report.turned_round).toBeTruthy(); // (drawn from the low end up)
    expect(r.sculpt).not.toBeNull();
    const features = { land, landSculpt: mergeLandSculpt(undefined, r.sculpt!) };
    // walking down the river (from its last point to its first), the land under its middle never rises (more than a hair) and it cuts through the bump
    let prev = Infinity;
    for (let t = 0; t <= 1.0001; t += 0.02) {
      const x = 580 - 560 * t, y = 300 - 200 * t, h = landAt({ meta: { city: spec }, features }, x, y).height;
      expect(h).toBeLessThan(prev + 0.3);
      prev = h;
    }
    expect(landAt({ meta: { city: spec }, features }, 300, 200).height).toBeLessThan(landAt({ meta: { city: spec }, features: { land } }, 300, 200).height - 5);
  });

  it("checks what an editor sends", () => {
    expect(cleanCityWaterRequest({ kind: "lake", x: 1, y: 2 })).toEqual({ kind: "lake", x: 1, y: 2 });
    expect(cleanCityWaterRequest({ kind: "spring", x: 1, y: Number.NaN })).toBeNull();
    expect(cleanCityWaterRequest({ kind: "river", points: [[0, 0]] })).toBeNull();
    expect(cleanCityWaterRequest({ kind: "river", points: [[0, 0], [5, 5]], width: 9999 })).toEqual({ kind: "river", points: [[0, 0], [5, 5]], width: 6, depth: 1.5 });
    expect(cleanCityWaterRequest({ kind: "flood" })).toBeNull();
  });
});
