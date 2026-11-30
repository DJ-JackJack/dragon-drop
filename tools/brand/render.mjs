// The final logo files and their preview in place. The app icon (the eye-D with the gold drop about to fall, on the navy tile) rendered at each size by
// Chromium; the top-bar mark (the same without the tile, cream ink for the dark bar); the full traced logo. Then a sheet: a dark and a light taskbar, a
// desktop shortcut, a browser tab, the editor's top bar, and the full logo, light and dark.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const [S, repo] = process.argv.slice(2);
const { chromium } = createRequire(path.join(repo, "apps/editor/package.json"))("playwright");
const F = path.join(S, "final");
mkdirSync(F, { recursive: true });
const tile = readFileSync(path.join(S, "v8/tile-dark-hanging-gold.svg"), "utf8");
// the bare mark for the dark top bar: the navy tile's drawing without the tile, at the mark's own size
const bare = readFileSync(path.join(S, "v8/tile-dark-hanging-gold.svg"), "utf8").replace(/<rect[^>]*\/>/, "").replace(/translate\(128 128\) scale\(0\.86\)/, "translate(128 128) scale(1.0)");
writeFileSync(path.join(F, "favicon.svg"), tile);
writeFileSync(path.join(F, "mark-dark.svg"), bare);
writeFileSync(path.join(F, "logo.svg"), readFileSync(path.join(S, "traced/logo-light.svg"), "utf8"));
writeFileSync(path.join(F, "logo-dark.svg"), readFileSync(path.join(S, "traced/logo-dark.svg"), "utf8"));
const uri = (svg) => `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
// each icon size drawn at that size (crisper than shrinking one big picture)
for (const s of [16, 24, 32, 48, 64, 128, 192, 256, 512]) {
  await page.setViewportSize({ width: s, height: s });
  await page.setContent(`<html><body style="margin:0;background:transparent"><img src="${uri(tile)}" width="${s}" height="${s}" style="display:block"></body></html>`);
  await page.waitForFunction(() => document.images[0].complete);
  await page.screenshot({ path: path.join(F, `icon-${s}.png`), omitBackground: true });
}
// the full logo as a picture too (for the store page), 1200 px tall, light and dark
const vb = readFileSync(path.join(F, "logo.svg"), "utf8").match(/viewBox="([^"]+)"/)[1].split(" ").map(Number);
const lw = Math.round((1200 * vb[2]) / vb[3]);
for (const [name, bg] of [["logo", null], ["logo-dark", "#14213D"]]) {
  await page.setViewportSize({ width: lw + 80, height: 1280 });
  await page.setContent(`<html><body style="margin:0;background:${bg ?? "transparent"}"><img src="${uri(readFileSync(path.join(F, `${name}.svg`), "utf8"))}" width="${lw}" height="1200" style="display:block;margin:40px"></body></html>`);
  await page.waitForFunction(() => document.images[0].complete);
  await page.screenshot({ path: path.join(F, `${name}-1200.png`), omitBackground: !bg });
}
// the preview sheet
const img = (f, s) => `<img src="data:image/png;base64,${readFileSync(path.join(F, f)).toString("base64")}" width="${s}" height="${s}">`;
const html = `<!doctype html><html><body style="margin:0;font:14px 'Segoe UI',sans-serif;background:#fff">
<style>
  h2{font:600 15px 'Segoe UI',sans-serif;margin:18px 16px 8px}
  .taskbar{display:flex;align-items:center;gap:14px;height:48px;padding:0 16px;margin:0 16px 8px;border-radius:6px}
  .taskbar .app{display:flex;align-items:center;justify-content:center;width:44px;height:40px;border-radius:5px}
  .dark{background:#202020}.dark .on{background:#3a3a3a}.light{background:#e9eef3}.light .on{background:#fff}
  .desk{display:flex;gap:40px;padding:16px 20px;margin:0 16px;background:#2b4f6e;border-radius:6px;color:#fff;text-align:center}
  .desk div{width:84px}.desk span{display:block;margin-top:4px;font-size:12px;text-shadow:0 1px 2px #000}
  .tabs{display:flex;gap:2px;margin:0 16px;background:#dee1e6;padding:6px 6px 0;border-radius:6px 6px 0 0}
  .tab{display:flex;align-items:center;gap:8px;background:#fff;padding:7px 14px;border-radius:8px 8px 0 0;font-size:12px}.tab.off{background:transparent;color:#555}
  .bar{display:flex;align-items:center;gap:10px;background:#0e0e12;color:#e9dcb8;height:44px;padding:0 14px;margin:0 16px;border-radius:6px;font:600 16px Georgia,serif;letter-spacing:.18em}
</style>
<h2>1. The taskbar (dark and light), the app icon at 24 px</h2>
<div class="taskbar dark"><div class="app"><span style="color:#888">⊞</span></div><div class="app on">${img("icon-24.png", 24)}</div><div class="app">${img("icon-24.png", 24)}</div></div>
<div class="taskbar light"><div class="app"><span style="color:#555">⊞</span></div><div class="app on">${img("icon-24.png", 24)}</div></div>
<h2>2. A desktop shortcut (48 px) and the Start menu (32 px)</h2>
<div class="desk"><div>${img("icon-48.png", 48)}<span>Dragon Drop</span></div><div>${img("icon-32.png", 32)}<span>Dragon Drop</span></div><div>${img("icon-256.png", 96)}<span>Large icons</span></div></div>
<h2>3. A browser tab (16 px)</h2>
<div class="tabs"><div class="tab">${img("icon-16.png", 16)} Dragon Drop</div><div class="tab off">Another page</div></div>
<h2>4. The editor's top bar (the mark without the tile, beside the wordmark)</h2>
<div class="bar"><img src="${uri(bare)}" width="30" height="30"><span>DRAGON DROP</span></div>
<h2>5. The full logo (store page, installer, About), light and dark</h2>
<div style="display:flex;gap:24px;padding:0 16px 16px;align-items:flex-start">
  <img src="${uri(readFileSync(path.join(F, "logo.svg"), "utf8"))}" height="420">
  <div style="background:#14213D;padding:16px;border-radius:10px"><img src="${uri(readFileSync(path.join(F, "logo-dark.svg"), "utf8"))}" height="388"></div>
  <div>${img("icon-256.png", 200)}<div style="font-size:12px;color:#555;margin-top:4px">The app icon, 256 px</div></div>
</div>
</body></html>`;
await page.setViewportSize({ width: 1000, height: 900 });
await page.setContent(html);
await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0));
await page.screenshot({ path: path.join(S, "final-sheet.png"), fullPage: true });
await browser.close();
console.log("final files in", F);
