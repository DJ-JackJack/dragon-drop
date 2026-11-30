/**
 * DeriveMemo (climate.ts, river plan A in docs/BRUSH-SPEED.md): what one derive keeps for the next must give exactly what working the whole map out again
 * gives, number for number, after any edit, in every wind.
 */
import { describe, expect, it } from "vitest";
import { type Derived, DeriveMemo, type MapDoc, type WindName, buildClimateNoise, computeDerived, createDoc, generateTerrain, sculpt } from "../src/index.ts";

function world(W: number, H: number, wind: WindName): MapDoc {
  const d = createDoc({ id: "m", name: "M", width: W, height: H, kmPerPx: 4, seed: 21 });
  generateTerrain(d, { template: "continent", seed: 21 });
  d.meta.climate = { ...(d.meta.climate ?? {}), wind };
  d.features = {
    places: [], labels: [],
    regions: [{ id: "r1", name: "Cold", polygon: [[W * 0.1, H * 0.1], [W * 0.4, H * 0.1], [W * 0.4, H * 0.5], [W * 0.1, H * 0.5]], temperature: 0.15, snow: 0.4, rock: 0.3 }],
  };
  return d;
}

/** Every layer of a derive, so two can be compared whole. */
const layers = (d: Derived) => {
  const { seq: _seq, ...rest } = d as Derived & { seq: number };
  return rest;
};

/** Edits a DM makes: a small raise inland, a lowering that reaches the sea (the coast moves), a big raise, and a stroke at the map's edge. */
function strokes(W: number, H: number) {
  return [
    { mode: "raise" as const, shape: { type: "circle" as const, x: W * 0.5, y: H * 0.5, r: Math.max(4, W * 0.03) }, amountM: 900 },
    { mode: "water" as const, shape: { type: "circle" as const, x: W * 0.3, y: H * 0.7, r: Math.max(5, W * 0.05) }, amountM: 200 },
    { mode: "raise" as const, shape: { type: "circle" as const, x: W * 0.7, y: H * 0.35, r: Math.max(8, W * 0.12) }, amountM: 1500 },
    { mode: "lower" as const, shape: { type: "circle" as const, x: W - 2, y: 3, r: 6 }, amountM: 300 },
  ];
}

function check(W: number, H: number, winds: WindName[]) {
  for (const wind of winds) {
    const doc = world(W, H, wind), noise = buildClimateNoise(W, H, 21), memo = new DeriveMemo();
    computeDerived(doc, noise, 1, {}, memo);
    const seen = new Set<string>();
    for (const s of strokes(W, H)) {
      sculpt(doc, s);
      const kept = computeDerived(doc, noise, 2, {}, memo);
      seen.add(`${memo.last.distances}/${memo.last.shadow}`);
      const fresh = computeDerived(doc, noise, 2);
      expect(layers(kept), `${wind} after ${s.mode} at ${s.shape.x},${s.shape.y}`).toEqual(layers(fresh));
    }
    // (nothing changed: everything kept)
    const again = computeDerived(doc, noise, 3, {}, memo);
    expect(memo.last).toMatchObject({ distances: "kept", shadow: wind === "none" ? "none" : "kept" });
    expect(layers(again)).toEqual(layers(computeDerived(doc, noise, 3)));
    if (wind !== "none") expect([...seen].some((x) => x.endsWith("/box"))).toBe(true); // (a stroke reworked only a box of the shadow)
    expect([...seen].some((x) => x.startsWith("worked out"))).toBe(true); // (the stroke at the sea moved the coast)
  }
}

describe("what a derive keeps for the next", () => {
  it("gives exactly the whole map's answer after edits inland and at the coast, in every wind (full-resolution shadow)", () => {
    check(240, 180, ["west", "east", "north", "south", "northwest", "northeast", "southwest", "southeast", "none"]);
  });

  it("and on a map wide enough to work the shadow out at half resolution", () => {
    check(1600, 260, ["west", "southeast", "north"]);
  }, 60000);

  it("keeps a region's weights and the painted ground only while they are the same", () => {
    const doc = world(120, 90, "west"), noise = buildClimateNoise(120, 90, 21), memo = new DeriveMemo();
    computeDerived(doc, noise, 1, {}, memo);
    doc.features!.regions![0] = { ...doc.features!.regions![0], temperature: 0.9 };
    expect(layers(computeDerived(doc, noise, 2, {}, memo))).toEqual(layers(computeDerived(doc, noise, 2)));
  });
});
