/** A line the DM drew ("along here"): kept by the hub on world maps and settlements, read by Claude with get_selection. */
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { WebSocket } from "ws";
import { runTool } from "@mapmaker/tools";
import { Hub } from "../src/hub.ts";
import { ProjectStore } from "../src/store.ts";

const root = mkdtempSync(path.join(tmpdir(), "dd-line-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
let n = 0;
const fresh = () => { const dir = path.join(root, `p${++n}`); mkdirSync(dir, { recursive: true }); return new Hub(new ProjectStore(dir), null); };
const call = async (hub: Hub, name: string, input: Record<string, unknown> = {}) => {
  const r = await runTool(hub.toolContext("mcp"), name, input);
  const t = (r.content as { type: string; text?: string }[]).filter((c) => c.type === "text").map((c) => c.text).join("\n");
  if (r.isError) throw new Error(`${name}: ${t}`);
  return JSON.parse(t);
};
const ws = { readyState: 1, OPEN: 1, send: () => {} } as unknown as WebSocket;

describe("a line selection", () => {
  it("on a world map: what lies along it", async () => {
    const hub = fresh();
    await hub.createProject({ name: "World", width: 128, height: 128, kmPerPx: 4 });
    await call(hub, "generate_terrain", { template: "continent", seed: 4 });
    await hub.handleClient(ws, { t: "selection", selection: { kind: "line", points: [[10, 64], [118, 64]] }, lock: true });
    const r = await call(hub, "get_selection");
    expect(r.kind).toBe("line");
    expect(r.locked).toBe(false); // (a line has no area to hold the AI's edits to)
    expect(r.line.lengthKm).toBe(432);
    expect(r.line.elevationM.max).toBeGreaterThan(r.line.elevationM.min);
    expect(r.description).toMatch(/^a line of 2 points, 432 km/);
    await hub.close();
  });

  it("Follow this line: Claude's shape_along_line follows the selected line and says where the land went (one undo step)", async () => {
    const hub = fresh();
    await hub.createProject({ name: "World", width: 128, height: 128, kmPerPx: 4 });
    await call(hub, "generate_terrain", { template: "continent", seed: 4 });
    await expect(call(hub, "shape_along_line", { kind: "range" })).rejects.toThrow(/draw the line first/);
    await hub.handleClient(ws, { t: "selection", selection: { kind: "line", points: [[20, 50], [108, 60]] }, lock: false });
    const before = Float32Array.from(hub.session.doc.height.data);
    const r = await call(hub, "shape_along_line", { kind: "coast", size: "large", side: "right" });
    expect(r).toMatchObject({ kind: "coast", side: "right", facing: "the land to the south" });
    expect(r.width_km).toBeCloseTo(r.width_px * 4, 0);
    expect(Array.from(hub.session.doc.height.data)).not.toEqual(Array.from(before));
    await runTool(hub.toolContext("mcp"), "undo", {}); // (it answers in words)
    expect(Array.from(hub.session.doc.height.data)).toEqual(Array.from(before));
    const v = await call(hub, "shape_along_line", { kind: "valley", points: [[20, 64], [108, 64]], height_m: 120 });
    expect(v).toMatchObject({ kind: "valley", height_m: 120, done: "Valley along the line" });
    await hub.close();
  });

  it("on a settlement, in metres: only a line or a point, never held to an area", async () => {
    const hub = fresh();
    await hub.createProject({ name: "World", width: 128, height: 128, kmPerPx: 4 });
    await call(hub, "create_city", { name: "Town", width_m: 400, height_m: 300 });
    await call(hub, "add_streets", { streets: [{ points: [[200, 0], [200, 300]], kind: "street", name: "Long Street" }] });
    await hub.handleClient(ws, { t: "selection", selection: { kind: "line", points: [[20, 150], [380, 150]] }, lock: true });
    const r = await call(hub, "get_selection");
    expect(r).toMatchObject({ selected: true, kind: "line", units: "metres from the settlement's top-left corner" });
    expect(r.line.lengthM).toBe(360);
    expect(r.line.streetsCrossed[0].name).toBe("Long Street");
    expect(r.description).toMatch(/360 m \(1,181 ft\) long/);
    await expect(hub.handleClient(ws, { t: "selection", selection: { kind: "area", shape: { type: "rect", x: 0, y: 0, w: 50, h: 50 } }, lock: true })).resolves.toBeUndefined();
    // (the area was refused: the line is still the selection)
    expect((await call(hub, "get_selection")).kind).toBe("line");
    await hub.close();
  });
});
