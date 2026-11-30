/** The player screen's picture (Hub.playerPicture) and Claude's reveal_to_players. */
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { WebSocket } from "ws";
import { runTool } from "@mapmaker/tools";
import { Hub } from "../src/hub.ts";
import { ProjectStore } from "../src/store.ts";

const root = mkdtempSync(path.join(tmpdir(), "dd-player-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
let n = 0;
const fresh = () => { const dir = path.join(root, `p${++n}`); mkdirSync(dir, { recursive: true }); return new Hub(new ProjectStore(dir), null); };
const call = async (hub: Hub, name: string, input: Record<string, unknown> = {}) => {
  const r = await runTool(hub.toolContext("mcp"), name, input);
  const t = (r.content as { type: string; text?: string }[]).filter((c) => c.type === "text").map((c) => c.text).join("\n");
  if (r.isError) throw new Error(`${name}: ${t}`);
  return JSON.parse(t);
};

describe("the player screen", () => {
  it("gets a picture of the battlemap made once per change, not again for a reveal", async () => {
    const hub = fresh();
    await hub.createProject({ name: "World", width: 128, height: 128, kmPerPx: 4 });
    await call(hub, "create_battlemap", { name: "Hall", squares_x: 12, squares_y: 10 });
    await call(hub, "add_room", { x: 2, y: 2, w: 6, h: 5, doors: [{ side: "right", offset: 2 }] });
    const a = await hub.playerPicture();
    expect(a![0]).toBe(0xff); // (a JPEG)
    expect(await hub.playerPicture()).toBe(a);
    // revealing doesn't change the picture: the player screen draws the fog itself
    const r = await call(hub, "reveal_to_players", { action: "spot", x: 4, y: 4 });
    expect(r.fog).toBe(true);
    expect(hub.session.doc.meta.battle!.fog).toBe(true);
    expect(hub.session.doc.features!.reveals).toHaveLength(1);
    expect(await hub.playerPicture()).toBe(a);
    // a new light does
    await call(hub, "add_light", { x: 4, y: 4, radius: 4 });
    expect(await hub.playerPicture()).not.toBe(a);
    await call(hub, "reveal_to_players", { action: "hide_area", x: 0, y: 0, w: 3, h: 3 });
    expect(hub.session.doc.features!.reveals!.at(-1)!.hide).toBe(true);
    await call(hub, "reveal_to_players", { action: "hide_all" });
    expect(hub.session.doc.features!.reveals).toEqual([]);
    await call(hub, "reveal_to_players", { action: "fog_off" });
    expect(hub.session.doc.meta.battle!.fog).toBeUndefined();
    await hub.close();
  });

  it("shows a world map too: its picture made once, not again for names, places, roads or reveals, which the player screen draws itself", async () => {
    const hub = fresh();
    await hub.createProject({ name: "World", width: 128, height: 128, kmPerPx: 4 });
    await call(hub, "generate_terrain", { template: "continent", seed: 3 });
    const a = await hub.playerPicture();
    expect(a![0]).toBe(0xff); // (a JPEG)
    expect(await hub.playerPicture()).toBe(a);
    await call(hub, "add_place", { name: "Ford", type: "village", x: 60, y: 60 });
    const r = await call(hub, "reveal_to_players", { action: "circle", x: 60, y: 60, r: 20 });
    expect(r.fog).toBe(true);
    expect(hub.session.doc.meta.fog).toBe(true);
    await call(hub, "reveal_to_players", { action: "route", points: [[10, 10], [60, 60], [100, 70]], half: 6 });
    expect(hub.session.doc.features!.reveals!.length).toBeGreaterThan(2);
    expect(await hub.playerPicture()).toBe(a);
    // (a spot that sees round walls is a battlemap's)
    await expect(call(hub, "reveal_to_players", { action: "spot", x: 4, y: 4 })).rejects.toThrow(/battlemaps/);
    // the land changing does make a new picture
    await call(hub, "sculpt", { mode: "raise", shape: { type: "circle", x: 64, y: 64, r: 20 }, amount_m: 200 });
    expect(await hub.playerPicture()).not.toBe(a);
    // the fog is a setting Undo takes back
    await call(hub, "reveal_to_players", { action: "fog_off" });
    expect(hub.session.doc.meta.fog).toBe(false);
    hub.session.undo("user");
    expect(hub.session.doc.meta.fog).toBe(true);
    await hub.close();
  });

  it("shows a settlement, and the route the DM puts on it", async () => {
    const hub = fresh();
    await hub.createProject({ name: "World", width: 128, height: 128, kmPerPx: 4 });
    await call(hub, "create_city", { name: "Town", width_m: 400, height_m: 300 });
    const a = await hub.playerPicture();
    expect(a![0]).toBe(0xff);
    await call(hub, "reveal_to_players", { action: "area", x: 10, y: 10, w: 100, h: 80 });
    expect(hub.session.doc.meta.fog).toBe(true);
    expect(await hub.playerPicture()).toBe(a);
    const sent: unknown[] = [];
    const ws = { readyState: 1, OPEN: 1, send: (m: string) => sent.push(JSON.parse(m)) } as unknown as WebSocket;
    (hub as unknown as { clients: Set<WebSocket> }).clients.add(ws);
    await hub.handleClient(ws, { t: "player_route", route: { points: [[0, 0], [100, 50], [Number.NaN, 4]], label: "112 m" } });
    expect(sent).toContainEqual({ t: "player_route", route: { points: [[0, 0], [100, 50]], label: "112 m" } });
    await hub.handleClient(ws, { t: "player_route", route: { points: [[0, 0]], label: "x" } });
    expect(sent.at(-1)).toEqual({ t: "player_route", route: null });
    await hub.close();
  });
});
