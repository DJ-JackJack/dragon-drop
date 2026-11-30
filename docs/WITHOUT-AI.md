# Dragon Drop without an AI

**The standing rule** (the person, 2026-11-30): "where possible, every feature should be available with no ai present. The core of this idea is a mapmaker that can work alongside ai, not one that relies on it for a significant portion of its features." So everything that makes, changes or measures something on a map has a control in the editor, in the tool or panel it belongs with; a new AI tool ships with its control, sharing the same core code; and only what needs words stays with the AI. This page keeps the list of what is still the AI's alone.

The person, 2026-11-29: "let's start considering what tools that currently rely on AI could be made to function whether an AI is connected or not."

**Done 2026-11-30**: all fourteen (marked ✓ below) have controls in the editor, so nothing that makes, changes or measures something on a map is the AI's alone. `packages/tools/src/controls.ts` lists every AI tool's editor control (or why it stays the AI's), and `controls.test.ts` fails when a new tool has neither, or a control it names is gone.

Most of Dragon Drop already works with no assistant connected: every brush, the place, label, road, river, region, realm and ground tools, battlemaps, settlements, the picture readers, the generators, Follow this line, Check my map, the ruler, the player screen and the exports. But some things can only be done by asking the AI, because they exist only as one of its tools. This page lists them (checked against the editor's code, 2026-11-30) and what each would look like as a button, with a suggested order.

The rule of thumb: **anything that changes the map should have a button**. The AI stays for what needs words: a request in the DM's own terms, planning a whole town or dungeon from a description, explaining why a river goes where it does, and proposing names (which are always the DM's to accept).

## Only the AI can do these today

| What | The AI's tool | Without an AI, it could be | Where | Size |
|---|---|---|---|---|
| ✓ **Move the sea level** (raise or lower every coast at once) | `set_sea_level` | **Sea level** box (metres or feet), one undo step | Beside the Land and Water brushes | small |
| ✓ **Weather the land** (erosion: valleys cut by water, ridges sharpened) | `erode` (with an area, keeping peaks) | **Weather it** for the selected area (soft edge); **Weather the whole map…** | Selection bar's Make it for an area; beside the Smooth brush | small |
| ✓ **Land from a shape** (an island or a peninsula with a natural coast, hills inside) | `add_landmass` | **Land**, **Hilly land** and **Sea** in a Make it row for a selected area or climate region, with the land's height | Selection bar | small |
| ✓ **Drain a lake** you don't want (give it a way out, or fill it in) | `drain_lake` | **Give it a way out** in Check my map; **Drain it: a way out** and **Fill it in** in the Rivers tool's lake boxes | Check my map; Rivers tool | small |
| ✓ **Houses along a street**, facing it, in a character (dense, town, village, farm) | `line_streets` | **Line it with houses** for the selected street (or streets), with the character and which side | Settlement: the street's panel | small |
| ✓ **A street that follows the land** (round hills, square across water) | `route_street` | The Street tool's **Follow the land**: the street is routed between the clicked points, as world-map roads already are | Settlement: Street tool | small |
| ✓ **Restore one area from a checkpoint** (undo a bad experiment in one place only) | `restore_area` | **Put back the land from** a checkpoint, for the selected area | Selection bar's Make it for an area | medium |
| ✓ **The brief**: the facts the DM established, the measured facts and open questions | `get_brief`, `update_brief` | The **Notes** tab: the brief, read and edited, saved with Save (or on leaving the box); a detail map shows its world map's notes too | Map panel: Notes | medium |
| ✓ **Copy land or places from another map** (rebuilding a map on its own outline) | `copy_from_map` | **Copy from** a map, with what to copy and only inside the selected area | Map panel, Other maps | medium |
| ✓ **Paint a realm inside a border or a climate region** in one go | `paint_realm` with `inside` | The Realm tool's **Fill**: click inside a closed border line or a region | Realm tool | small |
| ✓ **Straits and coastal reefs found for you** | `find_straits`, `add_strait_reefs`, `add_coast_reefs` | **Reefs across the straits** and **Reefs along the outer coasts** (a selected point is the ring's middle; a selected area is left clear) | Roads tool, Reef | medium |
| ✓ **A gazetteer** (every named place, with its kind, where it is and its notes, as text) | `export_gazetteer` | **Download the gazetteer** in the world map's Export dialog (a Markdown table, in the map's units) | Export | small |
| ✓ **How close the map is to a sketch** | `compare_to_reference` | **Side by side** (the picture beside the map as it is now) on each reference, and **Trace over map** to lay it over the map, see-through | References panel | small |
| ✓ **Where one map lies on another** | `where_on_map` | **Where it lies on** its world map, original or the map it was made on, and **Open it there** (that map opened with the place in view, selected on a world map) | Other maps | small |

## What stays with the AI

- Requests in the DM's own words ("a snowy range, tallest in the north, with a pass for the old road") and many steps from one request.
- Planning a whole town, a dungeon with a theme, or a redraw of a found map from start to finish (the generators, the readers and Fill like these are the pieces without it).
- Explaining the water and the climate in words, and proposing names (never canon until the DM says so).

## Suggested order

1. The small ones that change the map: **sea level**, **Weather it** and **Land / Hills** for a selected area, **Drain it**, **Line it with houses**, **Follow the land** for settlement streets, the realm **Fill**, the **gazetteer**.
2. The **Notes** panel (the brief), so the DM's own facts are in front of them without the AI.
3. **Restore this area** and **Copy from this map**.
4. **Straits and reefs**, **How close to a sketch**, and the small link for where a map lies.

Each would follow the house rules: one undo step, held to a locked area where that applies, units shown in the DM's choice, and a test, with the AI's tool and the button sharing one piece of core code.
