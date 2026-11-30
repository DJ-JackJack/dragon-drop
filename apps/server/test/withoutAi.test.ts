/**
 * What only the AI's tools could do before, done from the editor (docs/WITHOUT-AI.md): the hub's drain_lake, restore_area, copy_from_map and route_street messages,
 * each one edit by the DM, and Check my map's fix for a lake with no way out.
 */
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { WebSocket } from "ws";
import { type ClientMsg, type Derived, createDoc } from "@mapmaker/core";
import { runTool } from "@mapmaker/tools";
import { Hub } from "../src/hub.ts";
import { worldProblems } from "../src/mapCheck.ts";
import { ProjectStore } from "../src/store.ts";

const root = mkdtempSync(path.join(tmpdir(), "dd-noai-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
let n = 0;
const fresh = () => { const dir = path.join(root, `p${++n}`); mkdirSync(dir, { recursive: true }); return new Hub(new ProjectStore(dir), null); };
/** What the hub said back to the editor (errors come back as messages, not throws). */
const heard: { t: string; message?: string }[] = [];
const ws = { readyState: 1, OPEN: 1, send: (d: unknown) => { if (typeof d === "string") heard.push(JSON.parse(d)); } } as unknown as WebSocket;
const send = (hub: Hub, msg: ClientMsg) => hub.handleClient(ws, msg);
/** Send, and give back the error the hub answered with (or null). */
const refused = async (hub: Hub, msg: ClientMsg) => { heard.length = 0; await send(hub, msg); return heard.find((m) => m.t === "error")?.message ?? null; };
const call = async (hub: Hub, name: string, input: Record<string, unknown> = {}) => {
  const r = await runTool(hub.toolContext("mcp"), name, input);
  const t = (r.content as { type: string; text?: string }[]).filter((c) => c.type === "text").map((c) => c.text).join("\n");
  if (r.isError) throw new Error(`${name}: ${t}`);
  return JSON.parse(t);
};
const newest = (hub: Hub) => { const c = hub.session.changesSince(0); return c[c.length - 1]; };

describe("the editor's own buttons for what only the AI could do", () => {
  it("drains a lake (and Check my map offers to), puts an area's land back from a checkpoint, and copies from another map", async () => {
    const hub = fresh();
    await hub.createProject({ name: "Island", width: 256, height: 256, kmPerPx: 4 });
    await send(hub, { t: "cmd", cmd: { op: "add_landmass", params: { shape: { type: "circle", x: 128, y: 128, r: 95 }, heightM: 300, seed: 5 } } });
    // a range closed on itself traps a lake
    await send(hub, { t: "cmd", cmd: { op: "add_mountain_range", params: { path: [[150, 150], [175, 150], [175, 175], [150, 175], [150, 150]], widthPx: 5, peakM: 1500, roughness: 0, seed: 9 } } });
    let lake = null as null | { x: number; y: number };
    for (let i = 0; i < 40 && !lake; i++) {
      const w = await call(hub, "check_hydrology");
      lake = (w.every_lake as { x: number; y: number }[]).find((l) => Math.abs(l.x - 162) < 12 && Math.abs(l.y - 162) < 12) ?? null;
      if (!lake) await new Promise((r) => setTimeout(r, 250));
    }
    expect(lake, "the closed ring of mountains holds a lake").not.toBeNull();
    await send(hub, { t: "drain_lake", x: lake!.x, y: lake!.y });
    expect(newest(hub)).toMatchObject({ author: "user" });
    expect(newest(hub).label).toMatch(/^(Drain|Fill) the lake/);
    const sea = await refused(hub, { t: "drain_lake", x: 3, y: 3 }); // (open sea)
    expect(sea).toMatch(/no lake/);
    expect(sea).not.toMatch(/check_hydrology|max_cut_m|mode fill/); // (the DM's words, not the AI's tools': found trying 0.1.17)

    // a mistake, put back from a checkpoint in one area only
    await send(hub, { t: "checkpoint_save", name: "Before" });
    const before = Float32Array.from(hub.session.doc.height.data);
    await send(hub, { t: "cmd", cmd: { op: "sculpt", params: { mode: "raise", shape: { type: "circle", x: 80, y: 120, r: 12 }, amountM: 900 } } });
    await send(hub, { t: "cmd", cmd: { op: "sculpt", params: { mode: "raise", shape: { type: "circle", x: 190, y: 120, r: 12 }, amountM: 900 } } });
    await send(hub, { t: "restore_area", checkpoint: "Before", area: { type: "circle", x: 80, y: 120, r: 30 } });
    const h = hub.session.doc.height.data;
    expect(h[120 * 256 + 80]).toBeCloseTo(before[120 * 256 + 80], 2);
    expect(h[120 * 256 + 190]).toBeGreaterThan(before[120 * 256 + 190] + 300); // (the other one stays)
    expect(newest(hub).label).toBe('Put back the land of an area from "Before"');
    expect(await refused(hub, { t: "restore_area", checkpoint: "Nope", area: { type: "circle", x: 80, y: 120, r: 30 } })).toMatch(/no checkpoint/);

    // a copy changed, then the original's land copied back over part of it
    const island = hub.session.doc.meta.id;
    await hub.duplicateProject({ name: "Island after", open: true });
    expect(hub.session.doc.meta.id).not.toBe(island);
    await send(hub, { t: "cmd", cmd: { op: "sculpt", params: { mode: "raise", shape: { type: "circle", x: 110, y: 90, r: 10 }, amountM: 700 } } });
    await send(hub, { t: "cmd", cmd: { op: "features", patch: { upsertPlaces: [{ id: "p-copytest1", name: "Mill", type: "village", x: 100, y: 100 }] } } });
    const orig = Float32Array.from(h);
    await send(hub, { t: "copy_from_map", map: island, what: ["terrain"], area: { type: "circle", x: 110, y: 90, r: 25 } });
    expect(hub.session.doc.height.data[90 * 256 + 110]).toBeCloseTo(orig[90 * 256 + 110], 1);
    expect(hub.session.doc.features?.places.some((p) => p.name === "Mill")).toBe(true); // (only the land was copied)
    expect(newest(hub).label).toMatch(/^Copy terrain from Island \(the selected area\)/);
    expect(await refused(hub, { t: "copy_from_map", map: island, what: [] })).toMatch(/what to copy/);
    await hub.close();
  }, 60000);

  it("the Notes tab: the DM reads and saves the map's notes, and an open editor is sent them whenever they change (the AI's update_brief too)", async () => {
    const hub = fresh();
    await hub.createProject({ name: "World", width: 64, height: 64, kmPerPx: 4 });
    const editor: { t: string; text?: string }[] = [];
    const open = { readyState: 1, OPEN: 1, send: (d: unknown) => { if (typeof d === "string") editor.push(JSON.parse(d)); }, on: () => {} } as unknown as WebSocket;
    await hub.addClient(open);
    heard.length = 0;
    await send(hub, { t: "brief_get" });
    expect(heard.find((m) => m.t === "brief")).toBeTruthy();
    editor.length = 0;
    await send(hub, { t: "brief_set", text: "# World\n\n- The capital is Ost." });
    expect(editor.filter((m) => m.t === "brief").pop()?.text).toBe("# World\n\n- The capital is Ost.");
    const read = await runTool(hub.toolContext("mcp"), "get_brief", {});
    expect((read.content as { text: string }[])[0].text).toContain("The capital is Ost.");
    editor.length = 0;
    await runTool(hub.toolContext("mcp"), "update_brief", { mode: "append", text: "- The river is the Lune." });
    expect(editor.filter((m) => m.t === "brief").pop()?.text).toContain("The river is the Lune.");
    expect(await refused(hub, { t: "brief_set", text: "x".repeat(500_001) })).toMatch(/too long/);
    await hub.close();
  });

  it("Other maps: where a settlement lies on the world map it was made on", async () => {
    const hub = fresh();
    await hub.createProject({ name: "World", width: 128, height: 128, kmPerPx: 4 });
    await call(hub, "generate_terrain", { template: "continent", seed: 4 });
    const world = hub.session.doc.meta.id;
    let land: [number, number] = [64, 64];
    const h = hub.session.doc.height;
    for (let y = 40; y < 90; y++) for (let x = 40; x < 90; x++) if (h.data[y * 128 + x] > hub.session.doc.meta.seaLevel + 50) land = [x, y];
    await call(hub, "create_city_here", { x: land[0], y: land[1], name: "Town" });
    expect(hub.session.doc.meta.id).not.toBe(world);
    heard.length = 0;
    await send(hub, { t: "where_on_map", map: world });
    const w = heard.find((m) => m.t === "where") as unknown as { name: string; middle: { x: number; y: number }; rect: { w: number }; units: string };
    expect(w).toMatchObject({ name: "World", units: "map px" });
    expect(Math.hypot(w.middle.x - land[0], w.middle.y - land[1])).toBeLessThan(2);
    expect(w.rect.w).toBeGreaterThan(0);
    expect(await refused(hub, { t: "where_on_map", map: "nowhere" })).toMatch(/isn't there/);
    await hub.close();
  });

  it("Check my map offers to drain a lake with no way out", () => {
    const doc = createDoc({ id: "c", name: "C", width: 100, height: 100, kmPerPx: 2 });
    const derived = { hydro: { lakes: [{ x: 40, y: 50, areaKm2: 400, outflow: "none" }, { x: 70, y: 20, areaKm2: 400, outflow: "river" }], rivers: [] } } as unknown as Derived;
    const fixes = worldProblems(doc, derived).flatMap((p) => (p.fix?.drain ? [p.fix] : []));
    expect(fixes).toEqual([{ label: "Give it a way out", drain: { x: 40, y: 50 } }]);
  });

  it("routes a settlement street over the land (the Street tool's Follow the land)", async () => {
    const hub = fresh();
    await hub.createProject({ name: "World", width: 128, height: 128, kmPerPx: 4 });
    await call(hub, "create_city", { name: "Hilltown", width_m: 600, height_m: 400 });
    await call(hub, "shape_land", { landforms: [{ kind: "hill", x: 300, y: 200, height: 60, radius: 120 }] });
    await send(hub, { t: "route_street", points: [[20, 200], [580, 200]], kind: "street", id: "t-followtest1" });
    const s = hub.session.doc.features?.streets?.find((x) => x.id === "t-followtest1");
    expect(s?.points.length).toBeGreaterThan(2);
    expect(newest(hub).label).toMatch(/^Add street following the land/);
    expect(await refused(hub, { t: "route_street", points: [[20, 200]], kind: "street" })).toMatch(/start and an end/);
    await hub.close();
  });
});
