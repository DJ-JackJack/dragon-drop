/** The AI's edits for one request, grouped (MapSession.claudeGroup) and undone together (undoGroup). */
import { describe, expect, it } from "vitest";
import { MapSession, createDoc, type ChangeEntry } from "../src/index.ts";

const place = (id: string, x: number) => ({ op: "features" as const, patch: { upsertPlaces: [{ id, name: id, type: "village" as const, x, y: 10 }] } });

describe("the AI's request, as one group", () => {
  it("marks the AI's edits made while it answers, not the DM's, and undoes them together as far as they are the latest", () => {
    const s = new MapSession(createDoc({ id: "w", name: "W", width: 64, height: 64, kmPerPx: 2 }));
    const log: ChangeEntry[] = [];
    s.on((e) => { if (e.type === "history") log.push(e.change); });
    s.execute(place("a", 1), "claude", "Add a");
    s.claudeGroup = "r1";
    s.execute(place("b", 2), "claude", "Add b");
    s.execute(place("c", 3), "claude", "Add c");
    s.execute(place("you", 4), "user", "Your place");
    s.execute(place("d", 5), "claude", "Add d");
    s.claudeGroup = null;
    expect(log.map((c) => c.group ?? "-")).toEqual(["-", "r1", "r1", "-", "r1"]);
    // the newest change is the request's: only it goes (the DM's own edit stops it)
    expect(s.undoGroup("r1", "user")).toBe(1);
    expect(s.doc.features!.places.map((p) => p.id)).toEqual(["a", "b", "c", "you"]);
    expect(s.undoGroup("r1", "user")).toBe(0);
    s.undo("user"); // (the DM's own)
    expect(s.undoGroup("r1", "user")).toBe(2);
    expect(s.doc.features!.places.map((p) => p.id)).toEqual(["a"]);
  });
});
