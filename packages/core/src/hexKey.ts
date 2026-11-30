/**
 * Hexcrawl numbering: the world map's hex grid numbered the way hexcrawl games write it, column then row, two digits each from the top-left ("0101", "0102"...; three
 * each on a grid more than 99 hexes wide or tall), shown in each hex when the grid's numbers are on (MapGrid.numbers), and a key sheet of the numbered hexes that
 * have a place in them (a PDF to print, or a list for Claude: hex_key).
 */
import type { MapDoc } from "./doc.ts";
import { type HexOrient, type MapGrid, gridCellPx, hexCentre } from "./grid.ts";
import { type PdfPage, writePdf } from "./pdf.ts";

/** The hex (column, row) a point (map px) is in: the nearest hex middle. */
export function hexAt(x: number, y: number, sizePx: number, orient: HexOrient = "pointy"): [number, number] {
  const k = Math.sqrt(3) / 2;
  let c0: number, r0: number;
  if (orient === "pointy") { r0 = Math.round(y / (sizePx * k)); c0 = Math.round((x - (r0 & 1 ? sizePx / 2 : 0)) / sizePx); }
  else { c0 = Math.round(x / (sizePx * k)); r0 = Math.round((y - (c0 & 1 ? sizePx / 2 : 0)) / sizePx); }
  let best: [number, number] = [c0, r0], bd = Infinity;
  for (let r = r0 - 1; r <= r0 + 1; r++) for (let c = c0 - 1; c <= c0 + 1; c++) {
    const [cx, cy] = hexCentre(c, r, sizePx, orient), d = (cx - x) ** 2 + (cy - y) ** 2;
    if (d < bd) { bd = d; best = [c, r]; }
  }
  return best;
}

/** How many digits each of a hex number's column and row has on this map (2, or 3 on a grid more than 99 hexes across or down). */
export function hexDigits(W: number, H: number, sizePx: number, orient: HexOrient = "pointy"): number {
  const k = Math.sqrt(3) / 2, cols = orient === "pointy" ? W / sizePx : W / (sizePx * k), rows = orient === "pointy" ? H / (sizePx * k) : H / sizePx;
  return Math.max(cols, rows) + 1 >= 99 ? 3 : 2;
}

/** A hex's number: its column then its row, counted from 1 ("0304"). */
export function hexLabel(c: number, r: number, digits = 2): string {
  const pad = (n: number) => String(Math.max(0, n)).padStart(digits, "0");
  return `${pad(c + 1)}${pad(r + 1)}`;
}

export interface HexKeyEntry {
  hex: string;
  c: number;
  r: number;
  places: { id: string; name: string; type: string; gmOnly?: boolean }[];
}

/** The numbered hexes that have a place in them, in order (an empty list when the map has no hex grid). */
export function hexKey(doc: MapDoc): HexKeyEntry[] {
  const g = doc.meta.grid;
  if (!g || g.type !== "hex") return [];
  const size = gridCellPx(g, doc.meta.kmPerPx), orient = g.orient ?? "pointy", digits = hexDigits(doc.meta.width, doc.meta.height, size, orient);
  const by = new Map<string, HexKeyEntry>();
  for (const p of doc.features?.places ?? []) {
    if (p.x < 0 || p.y < 0 || p.x > doc.meta.width || p.y > doc.meta.height) continue;
    const [c, r] = hexAt(p.x, p.y, size, orient), hex = hexLabel(c, r, digits);
    const e = by.get(hex) ?? { hex, c, r, places: [] };
    e.places.push({ id: p.id, name: p.name, type: p.type, ...(p.gmOnly && { gmOnly: true }) });
    by.set(hex, e);
  }
  return [...by.values()].sort((a, b) => a.c - b.c || a.r - b.r);
}

/** The hex key as a PDF to print: US Letter pages, a hex's number and the places in it on each line. */
export function hexKeyPdf(doc: MapDoc): Uint8Array {
  const key = hexKey(doc), g = doc.meta.grid as MapGrid | undefined;
  const W = 612, H = 792, M = 54, pages: PdfPage[] = [];
  let page: PdfPage | null = null, y = 0;
  const newPage = () => {
    page = { w: W, h: H, ops: [] };
    pages.push(page);
    y = H - M;
    page.ops.push({ t: "text", x: M, y, size: 16, text: `${doc.meta.name}: hex key` });
    y -= 18;
    page.ops.push({ t: "text", x: M, y, size: 9, gray: 0.35, text: g ? `Hexes ${+g.sizeMi.toFixed(2)} miles across, numbered column then row from the top left. Only the hexes with a place in them are listed.` : "" });
    y -= 22;
  };
  newPage();
  if (!key.length) page!.ops.push({ t: "text", x: M, y, size: 11, text: g?.type === "hex" ? "No places lie in the hexes yet." : "The map has no hex grid: turn one on in the Map panel's Grid." });
  for (const e of key) {
    const lines: string[] = [];
    let cur = "";
    for (const p of e.places) {
      const bit = `${p.name} (${p.type}${p.gmOnly ? ", GM only" : ""})`;
      if (cur && (cur.length + bit.length) > 78) { lines.push(cur); cur = ""; }
      cur = cur ? `${cur}; ${bit}` : bit;
    }
    if (cur) lines.push(cur);
    if (y - 14 * lines.length < M) newPage();
    page!.ops.push({ t: "text", x: M, y, size: 12, text: e.hex });
    lines.forEach((l, i) => page!.ops.push({ t: "text", x: M + 48, y: y - i * 14, size: 11, text: l }));
    y -= 14 * lines.length + 6;
    page!.ops.push({ t: "line", x1: M, y1: y + 2, x2: W - M, y2: y + 2, width: 0.3, gray: 0.75 });
    y -= 4;
  }
  return writePdf(pages, `${doc.meta.name}: hex key`);
}
