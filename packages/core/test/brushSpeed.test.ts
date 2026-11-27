// Stage 1 of docs/BRUSH-SPEED.md in core: where two paintings of the ground differ and that part cut out (a Ground stroke sends only it), the paint engine
// taking it, and a mouse move's dabs as one command that changes the land exactly as the dabs one by one did, in one undo step.
import { describe, expect, it } from "vitest";
import {
  MapSession, PaintEngine, createDoc, cropGroundPlanes, decodeRealmCells, encodeRealmCells, generateTerrain, groundCode, groundGridOf, groundPaintPlanes,
  groundPlanesBox, paintRealmCells, type Derived,
} from "../src/index.ts";

const W = 256;
const world = () => {
  const d = createDoc({ id: "s", name: "S", width: W, height: W, kmPerPx: 4 });
  generateTerrain(d, { template: "continent", seed: 3 } as never);
  return d;
};

describe("a Ground stroke's part of the planes", () => {
  it("finds where two paintings differ, cuts that part out, and the paint engine takes it", () => {
    const doc = world();
    const g = groundGridOf(doc), cells = decodeRealmCells(g);
    paintRealmCells(cells, g, { n: groundCode("desert"), circle: { x: 80, y: 90, r: 20 } });
    doc.features = { places: [], labels: [], groundCells: encodeRealmCells(g, cells) };
    const before = groundPaintPlanes(doc)!;
    paintRealmCells(cells, g, { n: groundCode("moor"), circle: { x: 180, y: 160, r: 15 } });
    doc.features = { places: [], labels: [], groundCells: encodeRealmCells(g, cells) };
    const after = groundPaintPlanes(doc)!;

    expect(groundPlanesBox(before, before, W, W)).toBeNull();
    const box = groundPlanesBox(before, after, W, W)!;
    // only round the moor (with the painting's soft, wandering edge), not the desert painted before
    expect(box.x).toBeGreaterThan(140);
    expect(box.x + box.w).toBeLessThan(220);
    expect(box.y).toBeGreaterThan(120);
    // nothing painted before: the box is round everything
    const all = groundPlanesBox(null, after, W, W)!;
    expect(all.x).toBeLessThan(80);

    // the editor's engine holds the planes from before; the box brings it up to date
    const d = { W, H: W, seq: 1, ground: before.code.slice(), groundW: before.weight.slice() } as unknown as Derived;
    const eng = new PaintEngine(W, W, doc.height.data);
    eng.setDerived(d);
    expect(eng.setGroundRect(box, cropGroundPlanes(after, W, box))).toBe(true);
    expect(Array.from(eng.derived!.ground!)).toEqual(Array.from(after.code));
    expect(Array.from(eng.derived!.groundW!)).toEqual(Array.from(after.weight));
    // and an engine with no painted ground yet makes room for it
    const eng2 = new PaintEngine(W, W, doc.height.data);
    eng2.setDerived({ W, H: W, seq: 1 } as unknown as Derived);
    expect(eng2.setGroundRect(all, cropGroundPlanes(after, W, all))).toBe(true);
    expect(Array.from(eng2.derived!.groundW!)).toEqual(Array.from(after.weight));
  });
});

describe("a mouse move's dabs as one command", () => {
  it("changes the land as the dabs one by one did, in one undo step", () => {
    const dabs = Array.from({ length: 6 }, (_, i) => ({ mode: "raise" as const, shape: { type: "circle" as const, x: 60 + i * 9, y: 120, r: 30 }, amountM: 60, strength: 0.5, falloff: 0.6 }));
    const a = world(), b = world();
    const sa = new MapSession(a), sb = new MapSession(b);
    for (const p of dabs) sa.execute({ op: "sculpt", params: p }, "user");
    const r = sb.execute({ op: "sculpt_dabs", dabs }, "user");
    expect(Array.from(b.height.data)).toEqual(Array.from(a.height.data));
    expect(r.rect).not.toBeNull();
    expect(r.label).toMatch(/Raise terrain \(6 dabs\)/);
    const orig = world();
    sb.undo("user");
    expect(Array.from(b.height.data)).toEqual(Array.from(orig.height.data));
  });
});

describe("a Ground stroke shown as it is painted (stage 3)", () => {
  it("works out the painted ground of a box exactly as of the whole map, and a dab's box reaches every pixel its cells change", async () => {
    const { fillGroundPlanes, groundPrep, groundReach } = await import("../src/groundPaint.ts");
    const doc = world();
    const g = groundGridOf(doc), cells = decodeRealmCells(g);
    paintRealmCells(cells, g, { n: groundCode("desert"), circle: { x: 100, y: 110, r: 35 } });
    doc.features = { places: [], labels: [], groundCells: encodeRealmCells(g, cells) };
    const before = groundPaintPlanes(doc)!;

    // a box filled on its own: the same as the whole map's there, nothing outside it touched
    const code = new Uint8Array(W * W).fill(7), weight = new Uint8Array(W * W).fill(9);
    const rect = { x: 60, y: 70, w: 70, h: 60 };
    fillGroundPlanes(W, W, g, cells, groundPrep(g, cells), rect, code, weight);
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, inside = x >= rect.x && x < rect.x + rect.w && y >= rect.y && y < rect.y + rect.h;
      expect(code[i]).toBe(inside ? before.code[i] : 7);
      expect(weight[i]).toBe(inside ? before.weight[i] : 9);
    }

    // a dab of moor at the desert's edge: the box round the cells it changed, widened by groundReach, is all that changes
    const was = cells.slice();
    paintRealmCells(cells, g, { n: groundCode("moor"), circle: { x: 135, y: 110, r: 12 } });
    let cx0 = Infinity, cy0 = Infinity, cx1 = -1, cy1 = -1;
    for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (cells[y * g.w + x] !== was[y * g.w + x]) { cx0 = Math.min(cx0, x); cx1 = Math.max(cx1, x); cy0 = Math.min(cy0, y); cy1 = Math.max(cy1, y); }
    expect(cx1).toBeGreaterThanOrEqual(0);
    const m = groundReach(g.scale), box = { x: cx0 * g.scale - m, y: cy0 * g.scale - m, w: (cx1 - cx0 + 1) * g.scale + 2 * m, h: (cy1 - cy0 + 1) * g.scale + 2 * m };
    doc.features = { places: [], labels: [], groundCells: encodeRealmCells(g, cells) };
    const after = groundPaintPlanes(doc)!;
    const eng = new PaintEngine(W, W, doc.height.data);
    eng.setDerived({ W, H: W, seq: 1, ground: before.code.slice(), groundW: before.weight.slice() } as unknown as Derived);
    expect(eng.previewGround(g, cells, box)).toBe(true);
    expect(Array.from(eng.derived!.ground!)).toEqual(Array.from(after.code));
    expect(Array.from(eng.derived!.groundW!)).toEqual(Array.from(after.weight));
    // and the server's planes for that stroke, arriving after it, change nothing more
    expect(eng.setGroundRect(box, cropGroundPlanes(after, W, box))).toBe(false);
  });
});

describe("only the changed part of the climate (stage 3)", () => {
  it("a patch of what changed, written into the layers before it, gives exactly the layers after it", async () => {
    const { buildClimateNoise, computeDerived, derivedChange, derivedPlaneCount, packDerived, packDerivedPatch, unpackDerived, applyDerivedPatch, applyDerivedPatchPacked } = await import("../src/index.ts");
    const doc = world(), cn = buildClimateNoise(W, W, 3);
    const a = computeDerived(doc, cn, 1);
    new MapSession(doc).execute({ op: "sculpt", params: { mode: "raise", shape: { type: "circle", x: 120, y: 120, r: 25 }, amountM: 400, strength: 1, falloff: 0.6 } }, "user");
    const b = computeDerived(doc, cn, 2);
    const change = derivedChange(a, b);
    expect(typeof change).toBe("object");
    const box = change as { x: number; y: number; w: number; h: number }, n = derivedPlaneCount(b);
    expect(derivedPlaneCount(a)).toBe(n);
    const patch = packDerivedPatch(b, W, box, n);
    expect(patch.length).toBe(n * box.w * box.h);
    expect(patch.length).toBeLessThan(packDerived(b).length);
    // the editor's layers (unpacked from the whole frame it had)
    const held = unpackDerived(packDerived(a), W, W, 1, a.rivers);
    expect(applyDerivedPatch(held, W, box, patch, n)).toBe(true);
    expect(Array.from(packDerived(held))).toEqual(Array.from(packDerived(b)));
    // a whole frame still waiting to go to the worker
    const packed = packDerived(a);
    expect(applyDerivedPatchPacked(packed, W, W, box, patch, n)).toBe(true);
    expect(Array.from(packed)).toEqual(Array.from(packDerived(b)));
    // and the paint engine: patched in place, as a new set of layers, the new rivers
    const eng = new PaintEngine(W, W, doc.height.data);
    eng.setDerived(unpackDerived(packDerived(a), W, W, 1, a.rivers) as unknown as Derived);
    const before = eng.derived;
    expect(eng.applyDerivedPatch(box, patch, n, 2, b.rivers, box)).toEqual(box);
    expect(eng.derived).not.toBe(before);
    expect(eng.derived!.rivers).toBe(b.rivers);
    expect(Array.from(packDerived(eng.derived as never))).toEqual(Array.from(packDerived(b)));
    // more planes than the layers hold: nothing written
    expect(applyDerivedPatch(held, W, box, packDerivedPatch(b, W, box, 10), 10)).toBe(n === 10);
  });
});

describe("what a changed river needs painted again (stage 3)", () => {
  it("not a width change too small to see; from the first changed point down when its course changes", async () => {
    const { derivedChanges, RIVER_WIDTH_UNSEEN } = await import("../src/derivedDiff.ts");
    const plane = () => new Uint8Array(W * W);
    const base = { W, H: W, seq: 1, temp: plane(), moist: plane(), seaDist: plane(), landDist: plane(), lakes: plane(), snow: plane() };
    // a river from (20, 20) down to (20, 220), a point every 2 px
    const pts: number[] = [], widths: number[] = [];
    for (let y = 20; y <= 220; y += 2) { pts.push(20, y); widths.push(1); }
    const a = { ...base, rivers: [{ pts, widths }] } as unknown as Derived;
    const widen = (by: number) => ({ ...base, rivers: [{ pts: pts.slice(), widths: widths.map((w) => w + by) }] }) as unknown as Derived;
    expect(derivedChanges(a, widen(RIVER_WIDTH_UNSEEN / 2))).toEqual({ planes: "none", repaint: "none" });
    expect(derivedChanges(a, widen(0.2)).repaint).not.toBe("none");
    // the course moves from y = 150 down: only from there is painted again (with the river's reach round it), not from its head
    const moved = pts.slice();
    for (let k = 0; k < moved.length; k += 2) if (moved[k + 1] >= 150) moved[k] += 6;
    const c = derivedChanges(a, { ...base, rivers: [{ pts: moved, widths: widths.slice() }] } as unknown as Derived).repaint as { y: number; h: number };
    expect(c.y).toBeGreaterThan(110);
    expect(c.y + c.h).toBeGreaterThan(220);
  });
});
