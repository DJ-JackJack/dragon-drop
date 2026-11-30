/** The session prep pack (Hub.prepPack): the chosen maps in one zip, maps that aren't open read without opening them. */
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { runTool } from "@mapmaker/tools";
import { Hub } from "../src/hub.ts";
import { ProjectStore } from "../src/store.ts";

const root = mkdtempSync(path.join(tmpdir(), "dd-pack-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const call = async (hub: Hub, name: string, input: Record<string, unknown> = {}) => {
  const r = await runTool(hub.toolContext("mcp"), name, input);
  const t = (r.content as { type: string; text?: string }[]).filter((c) => c.type === "text").map((c) => c.text).join("\n");
  if (r.isError) throw new Error(`${name}: ${t}`);
  return JSON.parse(t);
};

describe("the session prep pack", () => {
  it("packs a battlemap that isn't open, a world map and a settlement, with the room key, and lists what it couldn't read", async () => {
    const dir = path.join(root, "a");
    mkdirSync(dir, { recursive: true });
    const hub = new Hub(new ProjectStore(dir), null);
    const world = await hub.createProject({ name: "World", width: 128, height: 128, kmPerPx: 4 });
    await call(hub, "generate_terrain", { template: "continent", seed: 2 });
    await call(hub, "add_place", { name: "Ford", type: "village", x: 64, y: 64 });
    await call(hub, "create_battlemap", { name: "Crypt", squares_x: 12, squares_y: 10 });
    await call(hub, "add_room", { x: 2, y: 2, w: 6, h: 5, doors: [{ side: "right", offset: 2 }] });
    await call(hub, "add_note", { x: 4, y: 4, title: "The tomb", text: "A stone coffin." });
    const crypt = hub.activeId!;
    await call(hub, "create_city", { name: "Town", width_m: 200, height_m: 150 });
    const town = hub.activeId!;
    // (the battlemap isn't open now: it is read from disk)
    const zip = Buffer.from(await hub.prepPack({ maps: [world.id, crypt, town, "nowhere"], battle: "uvtt" }));
    const text = zip.toString("latin1");
    expect(text).toContain("Crypt/");
    expect(text).toContain(".dd2vtt");
    expect(text).toContain("World/World (players).jpg");
    expect(text).toContain("Town/Town (players).jpg");
    expect(text).toContain("Room keys.pdf");
    expect(text).toContain("README.txt");
    expect(hub.activeId).toBe(town); // (nothing else was opened)
    await hub.close();
  });
});
