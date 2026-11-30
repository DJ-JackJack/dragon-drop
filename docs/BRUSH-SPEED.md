# Faster painting and sculpting: measurements and plan

The person, 2026-11-26: "often I'm waiting several seconds for the brush to catch up with me." This page is what a stroke costs today, why it
falls behind, and what to change, in order. Measure with `pnpm bench:brush` (`scripts/brush-bench.ts`; a 2048 world map by default, `pnpm bench:brush 1024`
for another size) before and after each step.

## What a stroke costs (2026-11-26, a generated 2048 × 2048 continent, the person's PC)

| Step | Time |
|---|---|
| A sculpt dab on the server (the edit and its undo), radius 20 / 60 / 150 px | 0.1 / 0.8 / 3.7 ms |
| Painting the patch a dab changed (Painted style, in the editor's paint worker), radius 20 / 60 / 150 | **21 / 72 / 304 ms** |
| The whole climate and all the rivers worked out again (server, compute thread) | **2,280 ms** |
| The painted ground's own planes (all a Ground stroke needs) | 75 ms |
| The climate frame sent to the editor | **42 MB** (packing it: 7 ms) |
| The editor finding what changed in it | 47 ms |
| A whole-map repaint (Painted style) | 4,560 ms |
| The texture noise, made once per map (then cached on disk) | 8,100 ms |

## Why the brush falls behind

**Sculpting.** The server's part is tiny. The editor paints each dab's patch as it arrives, one after another, and never merges them. Dabs are spaced
0.3 of the radius apart (`MapView.tsx`, up to 20 per mouse move), so each dab's square overlaps the last by about two thirds and every pixel along a stroke is
painted 3 to 7 times. At radius 60 one quick mouse move of 300 px sends 16 dabs: about 1.2 s of painting for a move that took a fraction of that. The
queue grows for as long as the stroke lasts, and the picture catches up seconds after the mouse stops. At radius 150 each dab alone takes 0.3 s.

**The Ground brush.** A stroke is one edit when the mouse is let go. Because the painted ground was added to the climate's inputs (`Hub` regions key),
the server then works out the whole climate and all the rivers again (2.3 s), although painted ground changes neither (it is paint only), sends the
whole 42 MB frame, and the editor looks for what changed and repaints that box. The stroke's own preview is only the brush outline until all that is done.

**After a sculpt stroke** the same 2.3 s climate and rivers run (on the compute thread, so nothing freezes), then the 42 MB frame, then a repaint of
whatever changed, which is large when the rivers move.

## The plan, in order

### Stage 1: never fall behind (small changes, the biggest gain) *(done 2026-11-26)*

Measured the same way (`pnpm bench:brush`, 2048 map):

| | Before | After |
|---|---|---|
| A stroke of 16 dabs at radius 60 (0.3 r apart), painted | 865 ms, dab by dab | **138 ms**, the waiting patches joined |
| A Ground stroke: work on the server | 2,300 ms (the whole climate and rivers) | **86 ms** (its planes and the box that changed) |
| A Ground stroke: sent to the editor | 42 MB (every layer of the whole map) | **33 KB** (the two planes, in the box that changed) |

How: the paint worker keeps waiting patches (`rectQueue.ts`: a new one joins a box only while the box stays close to what its patches cover, so a
straight stroke is one box and a diagonal one a chain of small ones) and paints them with `setTimeout(0)`, after the messages waiting for it; the hub
keeps the painted ground out of the climate's inputs (`regionsKey`), works out `groundPaintPlanes` and the changed box (`groundPlanesBox`) on the painter
thread (compute job `ground_planes`), puts them in its climate layers and sends a `ground` frame (`cropGroundPlanes`; the editor's
`PaintEngine.setGroundRect`), and a request for the layers (get_selection, the ruler) waits for one in progress (`groundJob`); a whole recompute that
lands after a newer Ground stroke keeps the newer planes (`groundApplied`). The sculpt brush sends a mouse move's dabs as one `sculpt_dabs` command.

1. **The paint worker merges patches.** On a patch: take the heights at once (cheap), add the rect to what is waiting, and paint what is waiting once the
   worker's queue is empty (a `setTimeout(0)` after the last message), as one rect or a few. A stroke then paints each pixel about once per frame
   instead of 3 to 7 times, and the picture is never more than one paint behind the mouse. (`paintWorker.ts`, `case "patch"`.)
2. **A Ground stroke works out only the painted ground.** Keep `groundCells` out of the key that sets off the climate and rivers; when only it changed,
   the server works out `groundPaintPlanes` (75 ms) and sends just those two planes, only the box that changed. (`Hub` features handler, `refreshDerived`,
   a smaller frame message.) From 2.3 s and 42 MB to well under 0.2 s and a few hundred KB.
3. **Send the dabs of one mouse move together.** One `sculpt` command with all its dabs (or the server merging the patches of one message) gives one
   patch per mouse move instead of up to 20: fewer messages and fewer, larger rects for step 1 to merge.

### Stage 2: paint a patch faster *(steps 4 done 2026-11-26; 5 and 6 not needed yet)*

The profile (`node --cpu-prof`, Node's own TypeScript so the lines stay) of brush-sized patches on a 2048 map: the river raster 29%, `smoothstep` 24%
(called about sixty times a pixel from `biomeWeights` alone and not inlined there), the painter's own loop 13%, the grounds' weights and textures 13%, the
blurs worked out for each patch 6%. Three changes, **each giving exactly the same picture** (a whole map and 24 patches rendered before and after,
compared byte for byte):

- `rasterRivers` works only on the part of each river near the patch (heights sampled there and 6 px either side, not along the whole river), keeps each
  river's lengths, segments and box between patches (`riverGeom`, by path), and takes a square root only when a pixel gets closer (squared distances
  first; no `Math.hypot`): 3.5 times faster, identical output.
- `smoothstep` returns early outside its edges.
- `biomeWeights` works out the smoothsteps it uses more than once once, and stops each product at its first zero factor (same factors, same order).

| | After stage 1 | After stage 2 |
|---|---|---|
| A patch at radius 20 / 60 / 150 | 22 / 89 / 301 ms | **16 / 45 / 186 ms** |
| A 16-dab stroke at radius 60, joined | 138 ms | **92 ms** |
| A whole-map repaint | 4,530 ms | **3,340 ms** |

A radius-60 stroke now keeps within about a tenth of a second of the mouse. What is left of a patch's time is spread thinly over the painter's long
per-pixel loop and the grounds' textures; the blur's margin (3 sigma, 87 px on a 2048 map) could only shrink by changing the picture.

4. **Find where a patch's paint goes** (`node --cpu-prof` on `PaintEngine.tile`). Suspects: each tile works out the blurred layers again (`paintPrep`:
   the climate's blurs don't change while sculpting, so they can be kept between dabs), the rivers rasterised for every tile (`rasterRivers`), and the
   ground's weights per pixel (`biomeWeights`, with `applyPaintedGround`). Aim: 2 to 3 times faster.
5. **Use more cores for a stroke's patch.** Today one paint worker paints everything (the short-lived pool in `paintClient.ts` only builds the texture
   noise). A second or third painter would each need its own copy of the heights, the noise and the climate layers (hundreds of MB on a 2048 map) unless
   they can share memory (`SharedArrayBuffer`, which needs the page to be cross-origin isolated: a header change to try in the desktop app). Worth it
   only if steps 1 to 4 aren't enough.
6. **If still not enough: a quick look while the mouse is down.** Paint the stroke's patches at half resolution (a quarter of the work) and paint them
   properly when the stroke ends.

### Stage 3: what comes after a stroke *(steps 7 and 8 done 2026-11-26; 9 looked into; 10 not needed)*

- **The Ground stroke shows as it is painted** (step 8): core's painted-ground planes split into `groundPrep` (the whole grid) and
  `fillGroundPlanes` (any box); the Ground tool sends its cells once a frame (`groundCtl.setPreview`, requestAnimationFrame), and the paint worker
  works out the ground under the brush (`PaintEngine.previewGround`, a changed cell reaches `groundReach(scale)` px) and paints it; the stroke is kept
  over any climate frame or painted ground that arrives meanwhile (`reapplyPreview`), until its edit comes back (`paintingArrived`). The server's
  planes for the stroke then change nothing (`setGroundRect` reports whether anything changed): a test checks the box and the whole map agree.
- **Only what changed of the climate** (step 7): the compute thread keeps its last result (`JobRunner.lastDerived`, by a tag the hub gives each
  job) and compares the next with it when that is the one the editors hold (`DeriveTags`, `Derived.diff`); the hub then sends a `derived_patch`
  (`packDerivedPatch`): only the box where the layers changed, the rivers, and what to paint again; the whole frame whenever it isn't sure (another
  number of planes, a result it didn't keep, an editor joining). The editor writes it into the layers it holds (`applyDerivedPatch`, or
  `applyDerivedPatchPacked` into a whole frame still waiting) as a new set of layers (so the lava is worked out again).
- **What a changed river needs painted again** (found while measuring step 7): after one sculpt stroke the layers changed in 2% of a 2048 map, but
  the repaint box was 53%: a river's width is scaled by the whole map's runoff, so every river's width moved by about 0.01 px and counted as changed.
  Now (`derivedChanges`) a river is matched by its head and counts from its first changed point to its end (its streaks follow the distance from
  the head), and width changes under `RIVER_WIDTH_UNSEEN` (0.05 px) on an unchanged course don't count: measured, that leaves about 60 edge pixels
  of a 2048 map up to 17 shades off, and 4,000 by 1 or 2, until that part is next painted. One stroke's repaint went from 53% of the map to 17%.
  The person chose to keep this tolerance rather than repaint exactly (2026-11-26).

| After a sculpt stroke (2048 map) | Before | After |
|---|---|---|
| Climate sent to the editor, one stroke | 42 MB | about 0.5 MB (the layers' box, 2% of the map) |
| ... three strokes of `pnpm bench:brush` | 42 MB | 4 MB |
| Painted again, one stroke | 53% of the map | 17% |

- **Step 9, the climate and rivers worked out after a stroke** (2.4 s on a 2048 map, on the compute thread): profiled, the time is spread out (the
  hollows filled and the flow traced 35%, the distances to the sea and land 15%, the rain shadow 13%, and a long tail). No exact quick win: a faster
  queue for the hollow filling would take equal cells in another order and add the flow up in another order (rivers could move a cell), and the
  distance transform is already linear (its time is reading the map down its columns). Reworking only the rivers near an edit stays a bigger piece
  of work to plan with the person.
- Step 10 (the dab drawn by the editor at once) isn't needed: the server's part of a dab is under 4 ms.

7. **Send only what changed of the climate frame**: the planes and the box that differ (usually a few MB at most instead of 42), and let the editor skip
   its own comparison for them.
8. **Show the Ground stroke as it is painted**: the paint worker works out the painted ground for the stroke's box itself (`groundPaintPlanes` is pure
   core code) and repaints it while dragging, with step 1's merging.
9. **Look into the rivers after a sculpt stroke**: whether small edits can skip the climate (it barely moves) and rework only the rivers near the edit.
10. **Optional: the sculpt dab drawn by the editor at once** (the same core `sculpt` on its own heights) before the server's patch arrives. On one PC the
    round trip is short, so this matters only on slow PCs; it comes last.

## Rivers near an edit: the choices (2026-11-29, to decide with the person)

After a sculpt stroke the brush and the picture keep up, but the climate and the rivers are worked out again for the whole map: 2.4 s on a 2048 map
(less on smaller maps, roughly in proportion to their area), so the rivers move about 3 s after letting go.

**What one stroke can change, and how far:**

- The temperature in the stroke's box (it follows the height), and a few pixels round it through the blurs.
- The rain shadow downwind of the box, as far as the shadow reaches (90 px on a 1024 map, twice that on a 2048), in a band as wide as the box.
- The distances to the sea and to land, only if the coast moved.
- Where water pools (the flood surface), only for ground whose way to the sea passes through the box: the lake behind a raised dam, or a hollow
  drained by a cut.
- The flow: downstream from the box to the sea or the map's edge, and upstream wherever the way out changed.
- The river threshold is a share of the whole map's runoff, so a stroke that changes the rain moves it a hair everywhere: a river right at the
  threshold could appear or vanish far away. Checking every cell against it is quick; tracing every river again is not.

**Found while looking:** where water pools doesn't depend on the order the queue takes equal cells in (each cell's level is its lowest way out, a
unique answer), so part of the map can be reworked exactly. That makes A and B below possible without a river moving a cell.

**The choices:**

- **A. Reuse what a stroke can't reach** (exact, small). Keep the distance fields when the coast didn't move. Work out temperature, moisture and the
  rain shadow only in a box round the stroke (plus the shadow's reach downwind) and paste them into the last result. Saves about a third of the 2.4 s
  (distances 15%, rain shadow 13%, part of the blurs); where water pools and the flow (35%) are still whole-map.
- **B. A, plus water reworked only where the stroke reaches** (exact, the big piece). The compute thread keeps the last flood surface and flow, and
  which cell flooded which. A raised stroke reopens only the cells that depended on it and floods them again from their edge. A lowered one spreads
  its lower levels outward until nothing improves. The flow is added up again only in the basins the stroke drains into (before and after). Lakes
  and rivers are traced again only where their cells changed; every cell is still checked against the threshold. A test makes random strokes and
  compares with the whole-map answer, byte for byte. Expected: a small stroke inland in a fraction of a second (to measure). A stroke near the mouth
  of a big river reworks its whole basin, so it wins less there. Anything wider (sea level, climate settings, regions, the coast moved, generating
  or copying land) does the whole map as now.
- **C. A quick look first, the exact answer after** (approximate, medium). Right after the stroke, rivers are worked out in a box round it with the
  old climate. The whole-map answer replaces them about 3 s later, as now. It feels quicker, but a river can jump when the exact answer comes.
- **D. Leave it.** Only the rivers and the climate wait, and only on big maps.

**Recommended:** A first (small, exact, easy to measure), then B if a 2048 map still waits too long. Not C: a river that jumps after you let go
looks like a bug, and the pictures have stayed byte for byte the same through every speed-up so far. Measured with `pnpm bench:brush` (from letting
go to the rivers' patch), the byte-for-byte test, and the person's hand test on a big map.

**Chosen: A, then B if needed** (the person, 2026-11-29). **A is in** (2026-11-30): core `DeriveMemo` (climate.ts), kept by the compute thread's
`JobRunner` and passed to `computeDerived`:

- the distances to the sea and to land are kept while the land and sea are the same cell for cell (`distances`);
- the rain shadow is worked out again only round what changed and downwind of it (`rainShadow`): the changed box (`diffBox` of the heights it was
  given), widened by twice the spires' radius and carried downwind by the shadow's reach, worked out on a part of the map wide enough round it that
  every cell kept is the whole map's (`shadowGeom`, `coarseElev`, `shadowLow`, `upsampleShadow` are the same code the whole map uses; `removeSpires`
  doesn't keep the lines of a part, `keepLines`); more than a quarter of the map changed, or another size or wind, and it is worked out whole;
- each climate region's weights (`regionWeight`, through `RegionWeightOf` on `applyClimateRegions`, `regionRock`, `regionVolcanic`) and the painted
  ground's planes are kept while they are the same (neither depends on the heights).

Exact: `deriveMemo.test.ts` makes strokes inland, at the coast and at the map's edge in all nine winds, at full and half resolution, and compares every
layer and river with working the map out again. Measured (a small raise inland, a generated continent with one region, this PC):

| Derive after one stroke | Before | With A |
|---|---|---|
| 2048 map | 2.1 s | 1.47 s (30% less) |
| 1024 map | 0.65 s | 0.36 s (44% less) |

What is left is where water pools and the flow (about 40%) and the rivers traced from it (about 10%): that is B.

## How we'll know it worked

- `pnpm bench:brush` before and after each step; the numbers go into this page.
- A stroke at radius 60 on a 2048 map keeps up with the mouse (the picture is never more than about a tenth of a second behind it).
- A Ground stroke shows painted within about 0.3 s of letting go.
- The browser test can play a slow PC (`E2E_CORES=2`, `E2E_CPU_SLOWDOWN=4`): a step that strokes the brush and waits for the paint to settle, timed.
