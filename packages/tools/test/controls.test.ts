/**
 * The standing rule (CLAUDE.md, docs/WITHOUT-AI.md; the person, 2026-11-30): where possible, every feature works with no AI present. Every tool of the AI's only looks, or
 * has a control in the editor (EDITOR_CONTROLS, controls.ts), or says why it stays the AI's; and each control named is really in the editor.
 */
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AI_ONLY, AI_SIDE, EDITOR_CONTROLS, LOOK_ONLY_TOOLS, TOOLS } from "../src/index.ts";

const editor = new URL("../../../apps/editor/src/", import.meta.url);
const names = TOOLS.map((t) => t.name);

describe("the standing rule: every feature works with no AI present", () => {
  it("every AI tool only looks, has a control in the editor, or says why it stays the AI's", () => {
    const unplaced = names.filter((n) => !LOOK_ONLY_TOOLS.has(n) && !(n in EDITOR_CONTROLS) && !(n in AI_ONLY) && !(n in AI_SIDE));
    expect(unplaced, "Give each of these a control in the editor, in the tool or panel it belongs with, sharing the tool's core code, and list it in EDITOR_CONTROLS " +
      "(packages/tools/src/controls.ts). Only what needs words goes in AI_ONLY, with why (CLAUDE.md: the standing rule)").toEqual([]);
  });

  it("puts each tool in one list only, and names only tools that are there", () => {
    const lists = [Object.keys(EDITOR_CONTROLS), Object.keys(AI_ONLY), Object.keys(AI_SIDE), [...LOOK_ONLY_TOOLS]];
    const seen = new Map<string, number>();
    for (const l of lists) for (const n of l) seen.set(n, (seen.get(n) ?? 0) + 1);
    expect([...seen].filter(([, k]) => k > 1).map(([n]) => n), "a tool in two of the lists").toEqual([]);
    expect([...seen.keys()].filter((n) => !names.includes(n)), "a listed tool that doesn't exist (renamed or removed?)").toEqual([]);
  });

  it("finds each control in the editor: its file has its text", () => {
    const gone: string[] = [];
    for (const [tool, c] of Object.entries(EDITOR_CONTROLS)) {
      const f = new URL(c.file, editor);
      if (!existsSync(f) || !readFileSync(f, "utf8").includes(c.find)) gone.push(`${tool}: "${c.find}" in ${c.file}`);
      expect(c.where.length, `${tool}: where the DM finds it`).toBeGreaterThan(5);
    }
    expect(gone, "a control the list names that isn't in the editor any more").toEqual([]);
  });

  it("says why anything stays the AI's", () => {
    for (const [tool, why] of Object.entries({ ...AI_ONLY, ...AI_SIDE })) expect(why.length, tool).toBeGreaterThan(20);
  });
});
