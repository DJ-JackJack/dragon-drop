/** gazetteer.ts: the named places as a table, for the Export dialog and the AI's export_gazetteer. */
import { describe, expect, it } from "vitest";
import { gazetteerTable } from "../src/index.ts";

describe("the gazetteer", () => {
  it("lists every place by name with its kind, its spot, how far from the top-left in the map's units, and its notes (on one line)", () => {
    const places = [
      { id: "p-1", name: "Westmarch", type: "city", x: 100, y: 50, notes: "Walled.\nOn the river | ford" },
      { id: "p-2", name: "Ash Keep", type: "castle", x: 10.4, y: 20.6 },
    ] as const;
    const t = gazetteerTable(places as never, 2, "metric").split("\n");
    expect(t[0]).toBe("| Name | Kind | Map px | From the top-left corner | Notes |");
    expect(t[2]).toBe("| Ash Keep | Castle | (10, 21) | 21 km east, 41 km south |  |");
    expect(t[3]).toBe("| Westmarch | City | (100, 50) | 200 km east, 100 km south | Walled. On the river / ford |");
    expect(gazetteerTable(places as never, 2, "imperial")).toContain("124 mi east, 62 mi south");
    expect(gazetteerTable([], 2, "metric")).toBe("");
  });
});
