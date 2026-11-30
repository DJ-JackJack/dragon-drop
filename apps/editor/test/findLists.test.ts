/** Find anything's lists (findLists.ts): every section it scrolls to and every tool it chooses is in the editor (found trying 0.1.17: the new controls weren't found). */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SECTIONS, TOOL_CONTROLS } from "../src/findLists.ts";

const src = join(__dirname, "../src");
const all = readdirSync(src).filter((f) => /\.tsx?$/.test(f)).map((f) => readFileSync(join(src, f), "utf8")).join("\n");
const toolIds = (file: string) => new Set([...readFileSync(join(src, file), "utf8").matchAll(/\{ id: "([a-z]+)", label:/g)].map((m) => m[1]));
const TOOLS = { world: toolIds("toolDefs.ts"), city: toolIds("cityUi.ts") };

describe("Find anything", () => {
  it("scrolls only to sections that are in the Map panel", () => {
    for (const s of SECTIONS) expect(all.includes(`data-testid="${s.id}"`), s.id).toBe(true);
  });

  it("finds the controls in tools' bars, each choosing a tool that kind of map has", () => {
    for (const c of TOOL_CONTROLS) for (const k of c.kinds) if (k !== "battle") expect(TOOLS[k].has(c.tool), `${k}: ${c.tool}`).toBe(true);
    const names = TOOL_CONTROLS.map((c) => c.label.toLowerCase()).join(" | ");
    for (const w of ["sea level", "weather the whole map", "drain a lake", "reefs across the straits", "line a street with houses", "put back"]) expect(names).toContain(w);
    expect(SECTIONS.map((s) => s.label)).toEqual(expect.arrayContaining(["Notes", "Copy from another map"]));
  });
});
