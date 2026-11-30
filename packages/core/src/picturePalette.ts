/**
 * A picture's palette: its colours grouped into a few swatches (k-means in Lab over a sample of the area's pixels), each with its share of the area and spots where it
 * is (picture pixels, spread over the area, where the colour is most like the swatch). The DM or Claude says what each swatch is (a roof of some look, open ground,
 * a street, water, trees, the drawing's ink), and the readers take the spots as their examples: so no kind of roof goes unsampled.
 */
import { type ReaderPicture, rgbToLab } from "./cityReader.ts";

type Pt = [number, number];
type RGB = [number, number, number];

export interface Swatch {
  id: number;
  rgb: RGB;
  /** Its share of the area (0..1). */
  share: number;
  /** Up to six spots where it is, picture pixels: the most typical of its pixels, spread over the area. */
  spots: Pt[];
}

function seeded(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** The palette of a picture's area (a polygon in picture pixels): `k` swatches (default 10), biggest first; colours under 0.5% of the area are left out. */
export function picturePalette(img: ReaderPicture, area: readonly Pt[], k = 10): Swatch[] {
  let x0 = img.w, y0 = img.h, x1 = 0, y1 = 0;
  for (const [x, y] of area) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0)); x1 = Math.min(img.w - 1, Math.ceil(x1)); y1 = Math.min(img.h - 1, Math.ceil(y1));
  const inArea = (x: number, y: number) => {
    let inside = false;
    for (let i = 0, j = area.length - 1; i < area.length; j = i++) { const [xi, yi] = area[i], [xj, yj] = area[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside; }
    return inside;
  };
  // a sample of the area's pixels on a grid (about 40,000)
  const step = Math.max(1, Math.round(Math.sqrt(((x1 - x0 + 1) * (y1 - y0 + 1)) / 40000)));
  const lab: [number, number, number][] = [], at: Pt[] = [], rgb: RGB[] = [];
  for (let y = y0; y <= y1; y += step) for (let x = x0; x <= x1; x += step) {
    if (!inArea(x + 0.5, y + 0.5)) continue;
    const o = (y * img.w + x) * 4, c: RGB = [img.data[o], img.data[o + 1], img.data[o + 2]];
    rgb.push(c); lab.push(rgbToLab(c)); at.push([x + 0.5, y + 0.5]);
  }
  if (!lab.length) return [];
  // k-means, seeded by spreading the first centres apart (k-means++ with a fixed seed: the same picture gives the same palette)
  const rnd = seeded(7), n = lab.length, K = Math.min(k, n);
  const d2 = (a: number[], b: number[]) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  const centres: [number, number, number][] = [[...lab[Math.floor(rnd() * n)]]];
  const near = new Float64Array(n).fill(Infinity);
  while (centres.length < K) {
    let sum = 0;
    for (let i = 0; i < n; i++) { near[i] = Math.min(near[i], d2(lab[i], centres[centres.length - 1])); sum += near[i]; }
    let r = rnd() * sum, pick = 0;
    for (let i = 0; i < n; i++) { r -= near[i]; if (r <= 0) { pick = i; break; } }
    centres.push([...lab[pick]]);
  }
  const of = new Int32Array(n);
  for (let it = 0; it < 12; it++) {
    for (let i = 0; i < n; i++) { let best = 0, bd = Infinity; for (let c = 0; c < K; c++) { const d = d2(lab[i], centres[c]); if (d < bd) { bd = d; best = c; } } of[i] = best; }
    const sums = centres.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < n; i++) { const s = sums[of[i]]; s[0] += lab[i][0]; s[1] += lab[i][1]; s[2] += lab[i][2]; s[3]++; }
    sums.forEach((s, c) => { if (s[3]) centres[c] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; });
  }
  const out: Swatch[] = [];
  for (let c = 0; c < K; c++) {
    const members: number[] = [];
    for (let i = 0; i < n; i++) if (of[i] === c) members.push(i);
    if (members.length < n * 0.005) continue;
    const mean: RGB = [0, 0, 0];
    for (const i of members) { mean[0] += rgb[i][0]; mean[1] += rgb[i][1]; mean[2] += rgb[i][2]; }
    // spots: the most typical members (nearest the centre), then spread out: each spot at least a sixth of the area's size from the others
    const typical = members.sort((a, b) => d2(lab[a], centres[c]) - d2(lab[b], centres[c])).slice(0, Math.max(30, Math.floor(members.length * 0.3)));
    const spread = Math.max(x1 - x0, y1 - y0) / 6, spots: Pt[] = [];
    for (const i of typical) { if (spots.every((s) => Math.hypot(s[0] - at[i][0], s[1] - at[i][1]) >= spread)) spots.push(at[i]); if (spots.length >= 6) break; }
    if (spots.length < 6) for (const i of typical) { if (!spots.some((s) => s[0] === at[i][0] && s[1] === at[i][1])) spots.push(at[i]); if (spots.length >= 6) break; }
    out.push({ id: 0, rgb: [Math.round(mean[0] / members.length), Math.round(mean[1] / members.length), Math.round(mean[2] / members.length)], share: Math.round((members.length / n) * 1000) / 1000, spots });
  }
  return out.sort((a, b) => b.share - a.share).map((s, i) => ({ ...s, id: i + 1 }));
}
