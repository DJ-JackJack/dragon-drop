/**
 * Other maps' Where it lies on and Open it there (MapActions.tsx `WhereItLies`): what to bring into view and select on the other map, and how big this map is there.
 * A battlemap or a settlement covers less than a pixel of its world map, and an area that small isn't a selection (core `cleanSelection` wants a pixel a side),
 * so a map under `WHERE_MIN_AREA` of the other map's pixels is selected as a point at its middle, and the view shows a few dozen pixels round it.
 */
import { type LinkedMap, type Selection, type Units, fmtLen, mapSize, unitMetres } from "@mapmaker/core";

export const WHERE_MIN_AREA = 2;
/** How much of a world map round a map too small to see there is shown (map px either side). */
export const WHERE_TINY_PAD = 24;

type Rect = { x: number; y: number; w: number; h: number };

/** The box to bring into view on the other map, and what to select there (only on a world map, whose units are map px). */
export function whereFocus(rect: Rect, middle: { x: number; y: number }, units: string): { box: { x0: number; y0: number; x1: number; y1: number }; select: Selection | null } {
  const world = units === "map px", tiny = rect.w < WHERE_MIN_AREA || rect.h < WHERE_MIN_AREA;
  const pad = Math.max(Math.max(rect.w, rect.h) * 0.5 + 1, world && tiny ? WHERE_TINY_PAD : 0);
  const box = { x0: rect.x - pad, y0: rect.y - pad, x1: rect.x + rect.w + pad, y1: rect.y + rect.h + pad };
  if (!world) return { box, select: null };
  return { box, select: tiny ? { kind: "point", x: middle.x, y: middle.y } : { kind: "area", shape: { type: "rect", ...rect } } };
}

/** How big this map is, in lengths (the same on every map it lies on), and a note when it is smaller than a pixel of the other one. */
export function whereSize(meta: LinkedMap, rect: Rect, units: string, u: Units): string {
  const s = mapSize(meta), m = unitMetres(meta);
  const size = `${fmtLen(s.w * m, u)} × ${fmtLen(s.h * m, u)}`;
  return units === "map px" && rect.w < 1 && rect.h < 1 ? `${size}, smaller than one of its pixels` : size;
}
