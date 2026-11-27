// Stage 3 of docs/BRUSH-SPEED.md: after the first climate frame, the editors get only the part that changed (a derived_patch frame), which written into
// what they hold gives exactly what the server has; whenever the server isn't sure what they hold, the whole frame as before.
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { type Derived, applyDerivedPatch, decodeFrame, packDerived, unpackDerived } from "@mapmaker/core";
import { Hub } from "../src/hub.ts";
import { InlineCompute } from "../src/compute.ts";
import { ProjectStore } from "../src/store.ts";

const root = mkdtempSync(path.join(tmpdir(), "dd-derivedpatch-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

type Internals = { clients: Set<unknown>; open: { derived: Derived | null; derivedTag: string | null }; refreshDerived(op: unknown, force?: boolean): Promise<Derived | null> };

describe("only the changed part of the climate", () => {
  it("sends a patch after a sculpt edit that gives exactly the server's layers, and the whole frame when it can't be sure", async () => {
    const dir = path.join(root, "maps");
    mkdirSync(dir, { recursive: true });
    const hub = new Hub(new ProjectStore(dir), null, new InlineCompute());
    await hub.createProject({ name: "Patch World", width: 256, height: 256, kmPerPx: 4 });
    const h = hub as unknown as Internals;
    const frames: ArrayBuffer[] = [];
    const take = () => frames.splice(0).map((b) => decodeFrame(b)).filter((f) => f.header.t === "derived" || f.header.t === "derived_patch");
    const sculpt = (x: number) => hub.session.execute({ op: "sculpt", params: { mode: "raise", shape: { type: "circle", x, y: 128, r: 20 }, amountM: 500, strength: 1, falloff: 0.6 } }, "user");

    // the first climate goes out whole (nothing to compare with yet); an editor joining later is sent the whole of what the server has, as on connecting
    h.open.derivedTag = null;
    sculpt(100);
    await h.refreshDerived(h.open, true);
    h.clients.add({ readyState: 1, OPEN: 1, send: (d: unknown) => { if (typeof d !== "string") frames.push(d as ArrayBuffer); } });
    const held = unpackDerived(packDerived(h.open.derived!), 256, 256, h.open.derived!.seq, h.open.derived!.rivers);

    sculpt(160);
    await h.refreshDerived(h.open, true);
    const second = take();
    expect(second.map((f) => f.header.t)).toEqual(["derived_patch"]);
    const p = second[0];
    expect(p.bytes.length).toBeLessThan(packDerived(h.open.derived!).length / 2);
    expect(applyDerivedPatch(held, 256, p.header.rect, p.bytes, p.header.planes!)).toBe(true);
    expect(Array.from(packDerived(held))).toEqual(Array.from(packDerived(h.open.derived!)));
    expect(p.header.rivers).toEqual(h.open.derived!.rivers);

    // the server no longer knows what the editors hold (as after a result it didn't keep): the whole frame again
    h.open.derivedTag = "elsewhere";
    sculpt(60);
    await h.refreshDerived(h.open, true);
    expect(take().map((f) => f.header.t)).toEqual(["derived"]);
  });
});
