// End-to-end smoke test: real server + built editor + headless Chromium.
// Uses a throwaway copy of the projects folder so your maps are never touched.
// Run: pnpm build && pnpm e2e        (needs Playwright installed)
// A slow PC: E2E_CORES=2 keeps this test, the server and the browser on two processor cores (Windows), E2E_CPU_SLOWDOWN=4 makes the editor's page four times slower.
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
if (process.env.E2E_CORES && process.platform === "win32") {
  // (set on this process before the server and the browser start: they inherit it)
  const mask = (1 << Math.max(1, Math.min(16, Number(process.env.E2E_CORES) || 2))) - 1;
  spawnSync("powershell", ["-NoProfile", "-Command", `(Get-Process -Id ${process.pid}).ProcessorAffinity = ${mask}`], { stdio: "ignore" });
  console.log(`Slow PC: ${process.env.E2E_CORES} cores`);
}
const { chromium } = require("playwright");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const port = 47900 + Math.floor(Math.random() * 90);
const key = randomBytes(24).toString("hex"); // the server is run with an access key, as the desktop app runs it: pages get in by opening /?t=<key> once
const tmp = mkdtempSync(path.join(tmpdir(), "mapmaker-e2e-"));
// (the projects folder starts empty: the server makes its generated "First Map", the same map a new install starts with)
const shots = process.env.E2E_SHOTS ?? tmp;

// a small asset pack file for the asset browser (generated here; nothing from a real pack)
const assetsDir = path.join(tmp, "Assets");
{
  const { PNG } = createRequire(path.join(root, "packages/tools/package.json"))("pngjs");
  const { mkdirSync, writeFileSync } = await import("node:fs");
  const png = (w, h, [r, g, b]) => { const p = new PNG({ width: w, height: h }); for (let i = 0; i < w * h; i++) p.data.set([r, g, b, 255], i * 4); return new Uint8Array(PNG.sync.write(p)); };
  const enc = new TextEncoder();
  const files = [
    { path: "packs/E2EPACK1.json", data: enc.encode(JSON.stringify({ name: "E2E Pack", id: "E2EPACK1", version: "1" })) },
    { path: "textures/objects/Oak_Table.png", data: png(512, 256, [150, 100, 50]) },
    { path: "textures/objects/Barrel.png", data: png(256, 256, [120, 80, 40]) },
    { path: "textures/terrain/Grass.png", data: png(1024, 1024, [50, 160, 50]) },
    { path: "textures/terrain/Cobbles.png", data: png(512, 512, [128, 128, 128]) },
    { path: "textures/walls/Stone_Wall.png", data: png(512, 64, [70, 90, 200]) },
    { path: "textures/portals/Oak_Door.png", data: png(256, 64, [40, 200, 60]) },
    { path: "textures/paths/Dirt_Road.png", data: png(512, 128, [150, 110, 60]) },
    { path: "textures/lights/Soft_Glow.png", data: png(64, 64, [255, 255, 255]) },
  ];
  const pad = (n, a) => (a - (n % a)) % a;
  const names = files.map((f) => enc.encode(`res://${f.path}`));
  let index = 4 + 4 + 12 + 64 + 4;
  for (const n of names) index += 4 + n.length + pad(n.length, 4) + 8 + 8 + 16;
  let cursor = index + pad(index, 16);
  const offsets = files.map((f) => { const o = cursor; cursor += f.data.length + pad(f.data.length, 16); return o; });
  const out = new Uint8Array(cursor), dv = new DataView(out.buffer);
  let at = 0;
  const u32 = (v) => { dv.setUint32(at, v, true); at += 4; };
  const u64 = (v) => { dv.setUint32(at, v, true); dv.setUint32(at + 4, 0, true); at += 8; };
  u32(0x43504447); u32(1); u32(3); u32(5); u32(0); for (let i = 0; i < 16; i++) u32(0); u32(files.length);
  files.forEach((f, i) => { u32(names[i].length + pad(names[i].length, 4)); out.set(names[i], at); at += names[i].length + pad(names[i].length, 4); u64(offsets[i]); u64(f.data.length); at += 16; });
  files.forEach((f, i) => out.set(f.data, offsets[i]));
  mkdirSync(assetsDir, { recursive: true });
  writeFileSync(path.join(assetsDir, "E2E.test_pack"), out);
  // a rough sketch (green land on blue sea) to attach as a reference: the generated first map has none of its own
  const sk = new PNG({ width: 256, height: 256 });
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const land = (x - 128) ** 2 + (y - 128) ** 2 < 80 ** 2 || (x - 60) ** 2 + (y - 190) ** 2 < 30 ** 2;
    sk.data.set(land ? [90, 160, 70, 255] : [40, 90, 170, 255], (y * 256 + x) * 4);
  }
  writeFileSync(path.join(tmp, "e2e-sketch.png"), PNG.sync.write(sk));
  // a made-up town seen from above (300 x 200 px: grass, a sandy street, a row of red tile roofs above it and a row of grey slate ones below), for the city picture reader
  const town = new PNG({ width: 300, height: 200 });
  for (let y = 0; y < 200; y++) for (let x = 0; x < 300; x++) {
    const k = (x - 20) % 30, house = x >= 20 && x < 290 && k < 8;
    const c = house && y >= 60 && y < 70 ? [178, 74, 52] : house && y >= 120 && y < 130 ? [96, 104, 112] : y >= 95 && y < 105 ? [196, 178, 140] : [100, 150, 70];
    town.data.set([...c, 255], (y * 300 + x) * 4);
  }
  writeFileSync(path.join(tmp, "e2e-town.png"), PNG.sync.write(town));
}

const env = { ...process.env, MAPMAKER_PORT: String(port), MAPMAKER_PROJECTS_DIR: tmp, ANTHROPIC_API_KEY: "", MAPMAKER_FAKE_MODEL: "1", MAPMAKER_ACCESS_TOKEN: key, MAPMAKER_ASSETS_DIR: assetsDir, MAPMAKER_STARTER_DIR: "", MAPMAKER_CACHE_DIR: path.join(tmp, "cache"), MAPMAKER_AUTO_BACKUP_MINUTES: "0.03" }; // (rolling backups every couple of seconds instead of every 15 minutes)
// E2E_APP=<an unpacked Dragon Drop folder> runs the test against that program's own server and editor (a test copy before a release), with the settings
// the desktop app gives them. (Through this Node: Dragon Drop.exe can't be run as Node any more, its RunAsNode switch is off.)
const appDir = process.env.E2E_APP ? path.resolve(process.env.E2E_APP) : null;
if (appDir) Object.assign(env, { MAPMAKER_NO_DOTENV: "1", MAPMAKER_HOST: "127.0.0.1", MAPMAKER_DEV_EDITOR_PORT: "", MAPMAKER_EDITOR_DIST: path.join(appDir, "resources", "editor") });
const server = appDir
  ? spawn(process.execPath, [path.join(appDir, "resources", "server", "main.mjs")], { cwd: appDir, env, stdio: ["ignore", "pipe", "pipe"] })
  : spawn(process.execPath, [path.join(root, "node_modules/tsx/dist/cli.mjs"), "src/main.ts"], { cwd: path.join(root, "apps/server"), env, stdio: ["ignore", "pipe", "pipe"] });
let log = "";
server.stdout.on("data", (d) => (log += d));
server.stderr.on("data", (d) => (log += d));

const fail = (msg) => { console.error(`E2E FAIL: ${msg}\n--- server log ---\n${log}`); cleanup(1); };
function cleanup(code) {
  server.kill();
  try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* the server may still be writing; the OS cleans /tmp */ }
  process.exit(code);
}

for (let i = 0; i < 60 && !log.includes("Dragon Drop"); i++) await new Promise((r) => setTimeout(r, 250));
if (!log.includes("Dragon Drop")) fail("server did not start");

const browser = await chromium.launch();
let failShot = async () => {};
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  if (process.env.E2E_CPU_SLOWDOWN) {
    await (await page.context().newCDPSession(page)).send("Emulation.setCPUThrottlingRate", { rate: Number(process.env.E2E_CPU_SLOWDOWN) });
    console.log(`Slow PC: the page runs ${process.env.E2E_CPU_SLOWDOWN} times slower`);
  }
  // The Map panel shows one tab at a time (Map, History). For the long walk through the editor below every tab body is shown at once, as the old single column was; one step checks the tabs themselves. The Assets panel is given room of its own so it does not shrink to nothing among them.
  await page.addInitScript(() => {
    const show = () => { const st = document.createElement("style"); st.id = "e2e-show-all-tabs"; st.textContent = ".tab-off { display: contents !important; } .side-body > .assets-panel { flex: none !important; min-height: 700px !important; }"; document.head.append(st); };
    if (document.head) show(); else document.addEventListener("DOMContentLoaded", show);
  });
  failShot = () => page.screenshot({ path: path.join(shots, "e2e-FAIL.png") }).catch(() => {}); // (what the page looked like when a step failed)
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  // the page is served with a content security policy: anything it blocks is a bug in the page (or the policy)
  const blocked = (m) => { if (/Content Security Policy|Refused to/i.test(m.text())) errors.push(`blocked by the security policy: ${m.text()}`); };
  page.on("console", blocked);
  /** Type into the app's own dialog (it replaced the browser's pop-up boxes) and confirm. */
  const answer = async (text) => {
    const input = page.getByTestId("dialog-input");
    await input.waitFor({ timeout: 10000 });
    await input.fill(text);
    await input.press("Enter");
    await page.getByTestId("dialog").waitFor({ state: "detached", timeout: 10000 });
  };
  // without the key the API says no; with it, yes; and opening the page with the key leaves no key in the address
  const bare = await fetch(`http://localhost:${port}/api/health`);
  if (bare.status !== 401) throw new Error(`/api/health with no access key answered ${bare.status}, not 401`);
  const keyed = await fetch(`http://localhost:${port}/api/health`, { headers: { authorization: `Bearer ${key}` } });
  if (keyed.status !== 200) throw new Error(`/api/health with the access key answered ${keyed.status}`);
  await page.goto(`http://localhost:${port}/?t=${key}`);
  if (new URL(page.url()).search.includes("t=")) throw new Error(`the access key was left in the address: ${page.url()}`);
  await page.getByText("Connected").waitFor({ timeout: 15000 });
  await page.waitForFunction(() => !document.querySelector(".mapview-empty"), null, { timeout: 15000 });
  await page.waitForTimeout(400);

  // the canvas actually shows the map (not just background)
  const varied = await page.evaluate(() => {
    const c = document.querySelector('[data-testid="map-canvas"]');
    const ctx = c.getContext("2d");
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    const seen = new Set();
    for (let i = 0; i < d.length; i += 4 * 997) seen.add(`${d[i] >> 4},${d[i + 1] >> 4},${d[i + 2] >> 4}`);
    return seen.size;
  });
  if (varied < 20) fail(`map canvas looks blank (${varied} colours)`);
  // Painted Relief arrives once the noise worker and the server's derived layers are ready
  await page.waitForFunction(() => !document.querySelector(".mapview-busy"), null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  await page.waitForFunction(() => !document.querySelector(".mapview-busy"), null, { timeout: 30000 });
  await page.screenshot({ path: path.join(shots, "e2e-1-loaded.png") });

  // save a checkpoint through the UI
  await page.getByRole("button", { name: "Save checkpoint" }).click();
  await answer("Before test");
  await page.getByTestId("checkpoints").getByText("Before test").waitFor({ timeout: 10000 });

  // switch style to Relief and back (undoable, shows in history)
  await page.getByRole("button", { name: "Relief", exact: true }).click();
  await page.getByTestId("history").getByText("Style: relief").waitFor({ timeout: 10000 });
  // the hand-drawn ink style: the map is painted on parchment (pale, warm) with the coast in ink
  await page.getByRole("button", { name: "Ink", exact: true }).click();
  await page.getByTestId("history").getByText("Style: ink").waitFor({ timeout: 10000 });
  await page.waitForFunction(() => {
    const c = document.querySelector(".mapview canvas");
    if (!c) return false;
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let warm = 0, n = 0;
    for (let i = 0; i < d.length; i += 4 * 211) { n++; if (d[i] > 200 && d[i + 1] > 185 && d[i] > d[i + 2] + 15) warm++; }
    return warm / n > 0.05;
  }, null, { timeout: 30000 }).catch(() => fail("the ink style didn't paint parchment"));
  await page.screenshot({ path: path.join(shots, "e2e-2b-ink.png") });
  await page.getByRole("button", { name: "Painted", exact: true }).click();
  await page.getByTestId("history").getByText("Style: painted").waitFor({ timeout: 10000 });

  // the Map panel: its tabs show one list at a time, and each panel can be hidden and shown again (the Claude panel is on by default, and the choice is remembered)
  {
    await page.evaluate(() => document.getElementById("e2e-show-all-tabs")?.remove());
    await page.getByTestId("places").waitFor({ timeout: 5000 }); // (the Map tab is showing)
    if (await page.getByTestId("history").isVisible()) fail("the History list shows on the Map tab");
    await page.getByTestId("mp-tab-history").click();
    await page.getByTestId("history").waitFor({ timeout: 5000 });
    if (await page.getByTestId("places").isVisible()) fail("the Places list shows on the History tab");
    await page.getByTestId("mp-tab-map").click();
    await page.getByTestId("places").waitFor({ timeout: 5000 });
    if ((await page.getByTestId("toggle-claude-panel").getAttribute("aria-pressed")) !== "true") fail("the Claude panel is not on by default");
    if (!(await page.locator(".right-panel").count())) fail("no Claude panel on a fresh page");
    await page.getByTestId("toggle-claude-panel").click();
    if (await page.locator(".right-panel").count()) fail("the Claude panel is still there after hiding it");
    await page.reload();
    await page.getByText("Connected").waitFor({ timeout: 15000 });
    if (await page.locator(".right-panel").count()) fail("the Claude panel came back after a reload: the choice was not remembered");
    await page.getByTestId("toggle-claude-panel").click();
    await page.locator(".right-panel").waitFor({ timeout: 5000 });
    await page.getByTestId("toggle-map-panel").click();
    if (await page.getByTestId("places").count()) fail("the Map panel is still showing after hiding it");
    await page.getByTestId("toggle-map-panel").click();
    await page.getByTestId("places").waitFor({ timeout: 5000 });
    // (the map is painted again after the reload: wait for it as the first load does)
    await page.waitForFunction(() => !document.querySelector(".mapview-empty"), null, { timeout: 15000 });
    await page.waitForFunction(() => !document.querySelector(".mapview-busy"), null, { timeout: 30000 });
    await page.waitForTimeout(1500);
    await page.waitForFunction(() => !document.querySelector(".mapview-busy"), null, { timeout: 30000 });
  }

  // paint a raise stroke across the map centre
  await page.getByRole("button", { name: "Raise" }).click();
  const box = await page.locator('[data-testid="map-canvas"]').boundingBox();
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  await page.mouse.move(cx - 80, cy);
  await page.mouse.down();
  for (let i = 0; i <= 16; i++) await page.mouse.move(cx - 80 + i * 10, cy + Math.sin(i / 3) * 20);
  await page.mouse.up();
  await page.getByTestId("history").getByText("Raise brush").first().waitFor({ timeout: 10000 });
  await page.screenshot({ path: path.join(shots, "e2e-2-brushed.png") });

  // undo through the UI
  await page.getByRole("button", { name: /Undo/ }).click();
  await page.getByTestId("history").getByText("Undo: Raise brush").waitFor({ timeout: 10000 });
  // rolling backups: the first save after an edit leaves an automatic checkpoint in the list, next to the ones a person saves
  await page.getByTestId("checkpoints").getByText(/^Auto \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/).first().waitFor({ timeout: 20000 });
  await page.getByTestId("checkpoints").getByText("Before test").waitFor({ timeout: 5000 });

  // the conventional keys: + and - zoom, the arrow keys pan, 0 fits the map again; Ctrl+S saves now; ? shows the keys
  {
    await page.waitForFunction(() => !document.querySelector(".mapview-busy"), null, { timeout: 60000 });
    await page.evaluate(() => (document.activeElement instanceof HTMLElement) && document.activeElement.blur());
    const sig = () => page.evaluate(() => {
      const c = document.querySelector('[data-testid="map-canvas"]');
      const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
      let h = 0;
      for (let i = 0; i < d.length; i += 4 * 211) h = (h * 31 + d[i] + d[i + 1] * 7 + d[i + 2] * 13) >>> 0;
      return h;
    });
    const canvasSize = () => page.evaluate(() => { const c = document.querySelector('[data-testid="map-canvas"]'); return `${c.clientWidth}x${c.clientHeight} (pixels ${c.width}x${c.height})`; });
    const sizeBefore = await canvasSize();
    // (the painted map can still be catching up after the Undo above: wait until two samples half a second apart agree)
    const settle = async () => { let prev = await sig(); for (let i = 0; i < 24; i++) { await page.waitForTimeout(500); const now = await sig(); if (now === prev) return now; prev = now; } return prev; };
    const fitted = await settle();
    await page.screenshot({ path: path.join(shots, "e2e-fit-before.png") });
    await page.keyboard.press("+");
    await page.keyboard.press("+");
    await page.waitForTimeout(400);
    const zoomed = await sig();
    if (zoomed === fitted) fail("pressing + twice didn't change the picture: keyboard zoom isn't working");
    await page.keyboard.press("ArrowLeft");
    await page.waitForTimeout(300);
    if ((await sig()) === zoomed) fail("an arrow key didn't move the view");
    await page.keyboard.press("0");
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(shots, "e2e-fit-after.png") });
    if ((await settle()) !== fitted) fail(`pressing 0 didn't bring back the fitted view (canvas ${sizeBefore} before, ${await canvasSize()} after)`);
    await page.keyboard.press("-");
    await page.waitForTimeout(300);
    if ((await sig()) === fitted) fail("pressing - didn't zoom out");
    await page.keyboard.press("Control+0");
    await page.waitForTimeout(600);
    if ((await settle()) !== fitted) fail("pressing Ctrl+0 didn't bring back the fitted view");

    await page.keyboard.press("Control+s");
    await page.getByTestId("saved").waitFor({ timeout: 10000 });

    await page.keyboard.press("Shift+Slash"); // the ? key
    await page.getByTestId("shortcuts").waitFor({ timeout: 5000 });
    const sheet = await page.getByTestId("shortcuts").innerText();
    for (const want of ["Ctrl+Z", "Ctrl+S", "Fit the whole map", "Raise", "Detail map"]) if (!sheet.includes(want)) fail(`the shortcut sheet doesn't mention "${want}"`);
    await page.keyboard.press("Escape");
    await page.getByTestId("shortcuts").waitFor({ state: "detached", timeout: 5000 });
    await page.getByTestId("shortcuts-button").click();
    await page.getByTestId("shortcuts").waitFor({ timeout: 5000 });
    await page.getByTestId("shortcuts").getByRole("button", { name: "Close" }).click();
    await page.getByTestId("shortcuts").waitFor({ state: "detached", timeout: 5000 });
  }

  // add a place with the Place tool, then change its type in the inspector
  await page.getByRole("button", { name: "Place", exact: true }).click();
  await page.getByTestId("tool-hint").getByText(/Click on the map where the place goes/).waitFor({ timeout: 5000 });
  await page.mouse.click(cx + 60, cy - 40);
  // cancelling the name box adds nothing, and the tool stays ready
  await page.getByTestId("dialog").getByText(/Name of this/).waitFor({ timeout: 5000 });
  await page.getByTestId("dialog").getByRole("button", { name: "Cancel" }).click();
  await page.getByTestId("dialog").waitFor({ state: "detached", timeout: 5000 });
  await page.mouse.click(cx + 60, cy - 40);
  await answer("Test Harbour");
  await page.getByTestId("places").getByText("Test Harbour").waitFor({ timeout: 10000 });
  // a new place starts as the kind picked in the Place tool (a town by default); the inspector's picker changes it
  await page.getByTestId("places").getByText("Town", { exact: true }).waitFor({ timeout: 10000 });
  await page.getByTestId("place-kind-current").click();
  await page.getByTestId("inspector-kind-port").click();
  await page.getByTestId("places").getByText("Port", { exact: true }).waitFor({ timeout: 10000 });
  // GM only: the place is marked (it shows faintly), and the export below offers a version for players without it
  // (a click, not check(): the box follows the map, so it ticks once the server has the change)
  await page.getByTestId("gm-only").click();
  await page.getByTestId("history").getByText("Make Test Harbour GM only").waitFor({ timeout: 10000 });
  if (!(await page.getByTestId("gm-only").isChecked())) fail("the place should show as GM only once marked");
  // its name's own size: the slider sends it when let go (one undo step), and "Usual size" puts it back
  await page.getByTestId("place-name-size").fill("2");
  await page.getByTestId("place-name-size").blur();
  await page.getByTestId("history").getByText("Name size of Test Harbour").first().waitFor({ timeout: 10000 });
  await page.getByTestId("place-name-size-reset").click();
  await page.getByTestId("history").getByText("Name size of Test Harbour").nth(1).waitFor({ timeout: 10000 });
  if ((await page.getByTestId("place-name-size").inputValue()) !== "1") fail("Usual size should put the place's name back to 1x");
  // a link to the DM's own notes: pasted and kept, with an Open button (not clicked here: it would open another program)
  await page.getByTestId("note-link-input").fill("https://example.com/wiki/Test_Harbour");
  await page.getByTestId("note-link-open").getByText(/example\.com/).waitFor({ timeout: 5000 }); // (Open shows as soon as the typed link is good: the playtest found it only after switching tabs)
  await page.getByTestId("note-link-input").press("Enter");
  await page.getByTestId("history").getByText("Link Test Harbour to notes").waitFor({ timeout: 10000 });
  // and one of the new pictures: choose a lighthouse in the Place tool, place one, see it in the list
  await page.getByRole("button", { name: "Place", exact: true }).click();
  await page.getByTestId("place-kind-menu").click(); // (the kinds open from a button in the tool bar, and it closes when one is chosen)
  await page.getByTestId("place-kind-lighthouse").click();
  await page.getByTestId("place-kind-menu-body").waitFor({ state: "detached", timeout: 5000 });
  await page.mouse.click(cx - 70, cy + 50);
  await answer("Test Light");
  await page.getByTestId("places").getByText("Lighthouse", { exact: true }).waitFor({ timeout: 10000 });
  // the picture is really drawn on the map: some of the pixels round the marker are the ink colour
  await page.waitForTimeout(600); // (the canvas redraws on the next frame)
  await page.screenshot({ path: path.join(shots, "e2e-place-kinds.png") });
  const inked = await page.evaluate(({ x, y }) => {
    const c = document.querySelector('[data-testid="map-canvas"]');
    const r = c.getBoundingClientRect(), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data, k = c.width / r.width;
    const ink = (px, py) => { // dark (ink coloured) pixels in a 17 x 17 px window round a screen point
      let n = 0;
      for (let yy = -8; yy <= 8; yy++) for (let xx = -8; xx <= 8; xx++) { const o = (Math.round((py - r.top + yy) * k) * c.width + Math.round((px - r.left + xx) * k)) * 4; if (d[o] < 40 && d[o + 1] < 40 && d[o + 2] < 50) n++; }
      return n;
    };
    return { marker: ink(x, y), sea: ink(x - 40, y + 5) };
  }, { x: cx - 70, y: cy + 50 });
  if (inked.marker < 8 || inked.sea > 2) throw new Error(`the lighthouse picture doesn't seem to be drawn on the map (${inked.marker} ink pixels at the marker, ${inked.sea} beside it)`);
  // the Label size setting is there and takes a value (names and markers are drawn from it)
  await page.getByTestId("label-size").fill("0.6");
  if ((await page.getByTestId("label-size").inputValue()) !== "0.6") throw new Error("the Label size slider did not take a value");
  await page.getByTestId("label-size").fill("1");
  // and a label with the Label tool
  await page.getByRole("button", { name: "Label", exact: true }).click();
  await page.mouse.click(cx - 140, cy + 90);
  await answer("Test Sea");
  await page.getByTestId("history").getByText("Add label Test Sea").waitFor({ timeout: 10000 });
  // drag with the Label tool: the label follows the line
  await page.mouse.move(cx - 230, cy + 160);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(cx - 230 + i * 14, cy + 160 + Math.sin(i / 3) * 18);
  await page.mouse.up();
  await answer("Test Range");
  await page.getByTestId("history").getByText("Add label Test Range").waitFor({ timeout: 10000 });
  await page.getByText(/Follows a line/).waitFor({ timeout: 5000 });
  // climate region: click corners, double-click to close, then make it frozen with snow
  await page.getByRole("button", { name: "Climate", exact: true }).click();
  for (const [dx, dy] of [[60, -150], [170, -140], [180, -60], [80, -50]]) await page.mouse.click(cx + dx, cy + dy);
  await page.mouse.dblclick(cx + 70, cy - 90);
  await answer("Test Frost");
  await page.getByTestId("regions").getByText("Test Frost").waitFor({ timeout: 10000 });
  await page.getByTestId("inspector").getByText("Temperature").click();
  await page.getByTestId("inspector").getByText("Ground snow").click();
  await page.getByTestId("regions").getByText(/frozen|cold/).waitFor({ timeout: 10000 });
  await page.getByTestId("history").getByText("Edit climate region Test Frost").first().waitFor({ timeout: 10000 });
  // grid: switch to hex, change the size, then back off
  await page.getByTestId("grid-panel").getByRole("button", { name: "Hex", exact: true }).click();
  await page.getByTestId("history").getByText(/Hex grid, \d/).first().waitFor({ timeout: 10000 });
  await page.getByTestId("grid-size").fill("60");
  await page.getByTestId("grid-size").press("Enter");
  await page.getByTestId("history").getByText("Hex grid, 60 mi").first().waitFor({ timeout: 10000 });
  await page.getByTestId("grid-panel").getByText(/One cell = 60 mi/).waitFor({ timeout: 5000 });
  await page.getByTestId("grid-panel").getByRole("button", { name: "Square", exact: true }).click();
  // (the server may still be working out the climate after the edits above: that can take 10 seconds or more)
  await page.getByTestId("history").getByText("Square grid, 60 mi").first().waitFor({ timeout: 40000 });
  // wait for the panel itself to show Square (the buttons follow the map, not the click) before switching back
  await page.locator('[data-testid="grid-panel"] .seg button.on', { hasText: "Square" }).waitFor({ timeout: 15000 });
  await page.getByTestId("grid-panel").getByRole("button", { name: "Hex", exact: true }).click();
  await page.locator('[data-testid="grid-panel"] .seg button.on', { hasText: "Hex" }).waitFor({ timeout: 5000 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(shots, "e2e-3b-hexgrid.png") });
  // a size too fine for this zoom says so, and the button zooms in until it can be seen
  await page.getByTestId("grid-panel").getByRole("button", { name: "6 mi", exact: true }).click();
  await page.getByTestId("grid-too-fine").waitFor({ timeout: 5000 });
  await page.getByTestId("grid-too-fine").getByRole("button").click();
  await page.getByTestId("grid-too-fine").waitFor({ state: "detached", timeout: 5000 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(shots, "e2e-3c-hex6.png") });
  // back to the whole map, grid off, for the steps that follow
  await page.getByTestId("grid-panel").getByRole("button", { name: "Off", exact: true }).click();
  await page.getByRole("button", { name: /Fit/ }).click();
  await page.waitForTimeout(300);
  // map extras: title, scale bar, compass; then export a real PNG
  await page.locator('[data-testid="extras-panel"] summary').click();
  await page.getByTestId("extras-title").fill("The Test Isles");
  await page.getByTestId("extras-title").press("Enter");
  await page.getByTestId("history").getByText(/Map extras: title/).first().waitFor({ timeout: 10000 });
  // one click each, waiting for every change to land before the next (the checkboxes follow the server's reply)
  await page.getByTestId("extras-panel").getByText("Scale bar", { exact: true }).click();
  await page.getByTestId("history").getByText("Map extras: title, scale bar").first().waitFor({ timeout: 10000 });
  await page.getByTestId("extras-panel").getByText("Compass rose").click();
  await page.getByTestId("history").getByText(/title, scale bar, compass/).first().waitFor({ timeout: 10000 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(shots, "e2e-3e-extras.png") });
  // the export follows the Label size setting (it used to draw every name at 1x whatever the setting)
  await page.getByTestId("label-size").fill("1.6");
  await page.getByTestId("export-button").click();
  await page.getByTestId("export-dialog").getByText(/4096 × 4096 px/).waitFor({ timeout: 5000 });
  if (!(await page.getByTestId("export-players").isChecked())) fail("the export should be for players by default when something is GM only"); // (the first map is 1024 px: its 4× size; tiling is covered by the exportPlan unit tests)
  if ((await page.getByTestId("export-label-size").inputValue()) !== "1.6") fail("the export's Label size should start at the Label size setting");
  await page.getByTestId("export-size-1").check();
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.getByTestId("export-go").click()]);
  if (!/\(1x\)\.png$/.test(download.suggestedFilename())) fail(`unexpected export name ${download.suggestedFilename()}`);
  const dpath = await download.path();
  const { statSync, readFileSync } = await import("node:fs");
  const png = readFileSync(dpath);
  if (png.subarray(1, 4).toString() !== "PNG" || png.readUInt32BE(16) !== 1024 || png.readUInt32BE(20) !== 1024) fail("the exported PNG isn't 1024 x 1024");
  if (statSync(dpath).size < 200000) fail("the exported PNG looks empty");
  await page.getByTestId("export-dialog").waitFor({ state: "detached", timeout: 10000 });
  {
    // the same export with the names at 0.6x: far less ink (names and markers are the only near-black on the map)
    const { PNG } = createRequire(path.join(root, "packages/tools/package.json"))("pngjs");
    const ink = (buf) => { const d = PNG.sync.read(buf).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 40 && d[i + 1] < 40 && d[i + 2] < 50) n++; return n; };
    await page.getByTestId("export-button").click();
    await page.getByTestId("export-size-1").check();
    await page.getByTestId("export-label-size").fill("0.6");
    const [small] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.getByTestId("export-go").click()]);
    const big = ink(png), little = ink(readFileSync(await small.path()));
    // (the title, scale bar and compass are drawn the same in both, so the names make the difference)
    if (!(big - little > 300)) fail(`names at Label size 1.6 should take much more ink in the export than at 0.6 (${big} against ${little} dark pixels)`);
    await page.getByTestId("export-dialog").waitFor({ state: "detached", timeout: 10000 });
    await page.getByTestId("label-size").fill("1");
  }
  // the gazetteer from the Export dialog (every named place as a text table), with no AI
  {
    await page.getByTestId("export-button").click();
    const [gz] = await Promise.all([page.waitForEvent("download", { timeout: 20000 }), page.getByTestId("export-gazetteer").click()]);
    if (!/gazetteer\.md$/.test(gz.suggestedFilename())) fail(`unexpected gazetteer name ${gz.suggestedFilename()}`);
    if (!/\| Name \| Kind \|/.test(readFileSync(await gz.path(), "utf8"))) fail("the gazetteer isn't a table of the places");
    await page.getByTestId("export-dialog").getByRole("button", { name: "Cancel" }).click();
    await page.getByTestId("export-dialog").waitFor({ state: "detached", timeout: 10000 });
  }
  // the Notes tab: the map's notes written and saved with no AI, and still there after switching tabs
  {
    await page.getByTestId("mp-tab-notes").click();
    await page.getByTestId("notes-text").fill("# The Test Isles\n\n- Settled: the inner sea is calm.");
    await page.getByTestId("notes-save").click();
    await page.getByTestId("notes-saved").waitFor({ timeout: 10000 });
    await page.getByTestId("mp-tab-map").click();
    await page.getByTestId("mp-tab-notes").click();
    await page.waitForFunction(() => document.querySelector('[data-testid="notes-text"]')?.value.includes("inner sea is calm"), null, { timeout: 10000 });
    await page.getByTestId("mp-tab-map").click();
  }
  // climate panel opens and shows its sliders
  await page.locator("details.climate").filter({ hasText: "Top edge latitude" }).locator("summary").click();
  await page.getByText(/^Snowline [\d,]+ ft/).waitFor(); // (Settings' imperial: heights in feet)
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(shots, "e2e-3-places.png") });

  // a full chat turn (scripted model): streamed text, tool chips, preview image, Claude's edit in history
  // a kind of picture the map tools can't read (GIF) is left out, with a note; a WebP (a real, tiny one) attaches, and so does a PNG
  await page.locator('.composer input[type="file"]').setInputFiles({ name: "left-out.gif", mimeType: "image/gif", buffer: Buffer.from("GIF89a\x01\x00\x01\x00\x00\x00\x00;", "binary") });
  await page.getByTestId("attach-note").waitFor({ timeout: 5000 });
  if ((await page.locator(".pending .thumb").count()) !== 0) throw new Error("a GIF picture was attached to the chat");
  const { readFileSync: readWebp } = await import("node:fs");
  await page.locator('.composer input[type="file"]').setInputFiles({ name: "tiny.webp", mimeType: "image/webp", buffer: readWebp(new URL("../../../packages/tools/test/fixtures/webp/lossless-1x1.webp", import.meta.url)) });
  await page.locator(".pending .thumb").first().waitFor({ timeout: 5000 });
  await page.locator(".pending .thumb button").first().click(); // (taken off again: the steps below attach the sketch)
  if ((await page.locator(".pending .thumb").count()) !== 0) throw new Error("the WebP thumbnail did not go away");
  await page.locator('.composer input[type="file"]').setInputFiles(path.join(tmp, "e2e-sketch.png")); // (kept in the project's references: the sketch step below uses it)
  await page.locator(".pending .thumb").first().waitFor({ timeout: 10000 }); // (read in the background: sent before it is ready, the message would go without it)
  await page.getByTestId("chat-input").fill("Add a small island in the inner sea");
  await page.keyboard.press("Enter");
  await page.getByText("Want hills on it, or a name?").waitFor({ timeout: 20000 });
  await page.getByText("Added land").waitFor();
  await page.getByText("Looked at the map").waitFor();
  await page.locator(".tool-image img").first().waitFor();
  await page.getByTestId("history").getByText(/Add landmass/).waitFor();
  const claudeBadge = await page.getByTestId("history").locator(".who.claude").count();
  if (claudeBadge < 1) fail("Claude's edit is not attributed in history");
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(shots, "e2e-4-chat.png") });

  // References: add pictures without the chat (the Add picture button, a drop anywhere, a paste on the map), refuse a GIF with a
  // note, look at one full size, rename it (its ending stays) and remove it
  {
    const refs = page.getByTestId("references");
    const gif = { name: "left-out.gif", mimeType: "image/gif", buffer: Buffer.from("GIF89a\x01\x00\x01\x00\x00\x00\x00;", "binary") };
    await refs.getByTestId("ref-file").setInputFiles(gif);
    const gifNote = page.locator(".toast").filter({ hasText: /"left-out\.gif" is a GIF/ });
    await gifNote.waitFor({ timeout: 10000 });
    await gifNote.click(); // (dismissed)
    const { readFileSync: readPng } = await import("node:fs");
    await refs.getByTestId("ref-file").setInputFiles({ name: "from button.png", mimeType: "image/png", buffer: readPng(path.join(tmp, "e2e-sketch.png")) });
    const card = refs.getByTestId("ref-card").filter({ hasText: "from button.png" });
    await card.waitFor({ timeout: 15000 });
    await card.getByText("256 × 256 px", { exact: false }).waitFor({ timeout: 5000 });
    await page.getByTestId("picture-note").filter({ hasText: "Added from button.png to References." }).waitFor({ timeout: 10000 });
    await card.locator(".ref-thumb").click();
    await page.getByTestId("picture-viewer").waitFor({ timeout: 5000 });
    await page.keyboard.press("Escape");
    await page.getByTestId("picture-viewer").waitFor({ state: "detached", timeout: 5000 });
    await card.getByTestId("ref-rename").click();
    await answer("Renamed by e2e");
    const renamed = refs.getByTestId("ref-card").filter({ hasText: "Renamed by e2e.png" });
    await renamed.waitFor({ timeout: 10000 });
    await renamed.getByTestId("ref-remove").click();
    await page.getByTestId("dialog").getByRole("button", { name: "Remove" }).click();
    await renamed.waitFor({ state: "detached", timeout: 10000 });
    if (!readdirSync(tmp).some((d) => existsSync(path.join(tmp, d, "backups", "removed-pictures", "Renamed by e2e.png")))) fail("a removed picture did not go to the map's backups folder");
    // a picture dropped on the map: the drop note shows while it is dragged over, then it is added
    const sendPicture = (how, name) => page.evaluate(async ({ how, name }) => {
      const c = document.createElement("canvas");
      c.width = 32; c.height = 24;
      c.getContext("2d").fillRect(4, 4, 8, 8);
      const blob = await new Promise((r) => c.toBlob(r, "image/png"));
      const dt = new DataTransfer();
      dt.items.add(new File([blob], name, { type: "image/png" }));
      const target = document.querySelector('[data-testid="map-canvas"]');
      if (how === "paste") { document.body.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); return true; }
      target.dispatchEvent(new DragEvent("dragover", { dataTransfer: dt, bubbles: true, cancelable: true }));
      const shown = !!document.querySelector('[data-testid="drop-overlay"]') || (await new Promise((r) => requestAnimationFrame(() => r(!!document.querySelector('[data-testid="drop-overlay"]')))));
      target.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
      return shown;
    }, { how, name });
    if (!(await sendPicture("drop", "dropped.png"))) fail("the drop note did not show while a picture was dragged over the map");
    await refs.getByTestId("ref-card").filter({ hasText: "dropped.png" }).waitFor({ timeout: 15000 });
    await page.getByTestId("drop-overlay").waitFor({ state: "detached", timeout: 5000 });
    await sendPicture("paste", "pasted.png");
    await refs.getByTestId("ref-card").filter({ hasText: "pasted.png" }).waitFor({ timeout: 15000 });
    await page.screenshot({ path: path.join(shots, "e2e-4a-references.png") });
    // (taken off again, so the sketch step below finds the sketch first)
    for (const n of ["dropped.png", "pasted.png"]) {
      await refs.getByTestId("ref-card").filter({ hasText: n }).getByTestId("ref-remove").click();
      await page.getByTestId("dialog").getByRole("button", { name: "Remove" }).click();
      await refs.getByTestId("ref-card").filter({ hasText: n }).waitFor({ state: "detached", timeout: 10000 });
    }
    // the trace picture: laid over the map, hidden and shown with U, dragged with Move (one undoable edit), locked, then taken off
    const sketchCard = refs.getByTestId("ref-card").filter({ hasText: "e2e-sketch.png" });
    await sketchCard.getByTestId("ref-trace").click();
    const bar = page.getByTestId("trace-bar");
    await bar.getByText("e2e-sketch.png").waitFor({ timeout: 10000 });
    await page.getByTestId("history").getByText("Trace picture e2e-sketch.png").first().waitFor({ timeout: 10000 });
    await page.keyboard.press("u");
    await bar.getByTestId("trace-shown").getByText("Show").waitFor({ timeout: 5000 });
    await page.keyboard.press("u");
    await bar.getByTestId("trace-shown").getByText("Hide").waitFor({ timeout: 5000 });
    await bar.getByTestId("trace-move").click();
    await bar.getByTestId("trace-help").waitFor({ timeout: 5000 });
    const mbox = await page.locator('[data-testid="map-canvas"]').boundingBox();
    await page.mouse.move(mbox.x + mbox.width / 2, mbox.y + mbox.height / 2);
    await page.mouse.down();
    await page.mouse.move(mbox.x + mbox.width / 2 + 60, mbox.y + mbox.height / 2 + 30, { steps: 5 });
    await page.mouse.up();
    await page.getByTestId("history").getByText("Move the trace picture").first().waitFor({ timeout: 10000 });
    await bar.getByTestId("trace-done").click();
    await bar.getByTestId("trace-lock").click();
    await bar.getByTestId("trace-lock").getByText("Locked").waitFor({ timeout: 5000 });
    if (!(await bar.getByTestId("trace-move").isDisabled())) fail("Move still works on a locked trace picture");
    await page.screenshot({ path: path.join(shots, "e2e-4b-trace.png") });
    await bar.getByTestId("trace-stop").click();
    await bar.waitFor({ state: "detached", timeout: 10000 });
    // the picture's own card stops it too: its button reads Stop tracing while it is over the map
    await sketchCard.getByTestId("ref-trace").click();
    await bar.waitFor({ timeout: 10000 });
    await sketchCard.getByTestId("ref-trace-stop").click();
    await bar.waitFor({ state: "detached", timeout: 10000 });
    await sketchCard.getByTestId("ref-trace").waitFor({ timeout: 5000 });
  }

  // roads and borders: a routed road over real terrain, then a closed border
  {
    const cbox = await page.locator('[data-testid="map-canvas"]').boundingBox();
    const fitScale = Math.min(cbox.width / 1024, cbox.height / 1024) * 0.95; // (the first map is 1024 px square)
    const sx = (mx) => cbox.x + (cbox.width - 1024 * fitScale) / 2 + mx * fitScale;
    const sy = (my) => cbox.y + (cbox.height - 1024 * fitScale) / 2 + my * fitScale;
    await page.getByRole("button", { name: "Roads", exact: true }).click();
    await page.getByTestId("tool-hint").getByText(/Click where the road starts/).waitFor({ timeout: 5000 });
    await page.mouse.click(sx(160), sy(476)); // two points on the big island, about 150 px apart
    await page.mouse.dblclick(sx(172), sy(320));
    const rows = (re) => page.getByTestId("lines").locator("button").filter({ hasText: re });
    await rows(/road/).first().waitFor({ timeout: 30000 });
    await page.getByTestId("history").getByText(/Add road \(\d+ mi\)/).first().waitFor({ timeout: 10000 });
    await page.getByTestId("inspector").getByText(/days on foot/).waitFor({ timeout: 10000 });
    await page.screenshot({ path: path.join(shots, "e2e-3d-road.png") });
    // a border: three points, then click the first point again to close it
    await page.getByTestId("line-kind").selectOption("border");
    await page.getByTestId("tool-hint").getByText(/Click the points along the border/).waitFor({ timeout: 5000 });
    for (const [mx, my] of [[100, 380], [260, 420], [220, 560]]) await page.mouse.click(sx(mx), sy(my));
    await page.mouse.click(sx(100) + 2, sy(380) + 2);
    await rows(/border/).first().waitFor({ timeout: 10000 });
    await page.getByTestId("inspector").getByText(/Closed \(joins back/).waitFor({ timeout: 10000 });
    if (!(await page.getByTestId("inspector").getByRole("checkbox", { name: /Closed \(joins back/ }).isChecked())) fail("the border did not close");
    // delete the border from the inspector; the road stays
    await page.getByTestId("inspector").getByRole("button", { name: "Delete" }).click();
    await rows(/border/).first().waitFor({ state: "detached", timeout: 10000 });
    if ((await rows(/road/).count()) < 1) fail("the road disappeared");
    // a reef: drawn straight through the clicked points (no route over the terrain), listed as a reef
    await page.getByTestId("line-kind").selectOption("reef");
    await page.getByTestId("tool-hint").getByText(/Click the points along the reef/).waitFor({ timeout: 5000 });
    await page.mouse.click(sx(60), sy(980)); // out at sea
    await page.mouse.dblclick(sx(150), sy(990));
    await page.getByTestId("history").getByText("Add reef").first().waitFor({ timeout: 10000 });
    await rows(/reef/).first().waitFor({ timeout: 10000 });
    await page.getByTestId("inspector").getByText("Reef").first().waitFor({ timeout: 5000 });
    await page.getByTestId("inspector").getByRole("button", { name: "Delete" }).click();
    await rows(/reef/).first().waitFor({ state: "detached", timeout: 10000 });
    // reefs found for you across the straits of a ring of islands (or a note that the map has no ring: its land isn't known here); taken back
    await page.getByTestId("reefs-straits").click();
    let reefsDone = false, noRing = false;
    for (let k = 0; k < 80 && !reefsDone && !noRing; k++) {
      reefsDone = (await page.getByTestId("history").getByText(/across the straits$/).count()) > 0;
      noRing = (await page.getByTestId("picture-note").getByText(/No ring of islands/).count()) > 0;
      if (!reefsDone && !noRing) await page.waitForTimeout(250);
    }
    if (!reefsDone && !noRing) fail("Reefs across the straits neither added reefs nor said why not");
    if (reefsDone) await page.getByRole("button", { name: /Undo/ }).click();
    // realms: the Realm tool adds a realm under the DM's name and paints it (land only off: the test map's land isn't known here), one undo step each
    await page.getByRole("button", { name: "Realm", exact: true }).click();
    // (the tool bar's + New realm, the playtest's first look for it; the list's own new-realm box stays)
    await page.getByTestId("realm-add").click();
    await answer("Test Realm");
    await page.getByTestId("history").getByText("Add realm Test Realm").first().waitFor({ timeout: 10000 });
    await page.getByLabel("Land only").uncheck();
    await page.mouse.move(sx(300), sy(300));
    await page.mouse.down();
    await page.mouse.move(sx(600), sy(500), { steps: 8 });
    await page.mouse.up();
    await page.getByTestId("history").getByText("Paint realm Test Realm").first().waitFor({ timeout: 10000 });
    await page.getByTestId("realm-menu").click();
    await page.getByTestId("realm-list").getByText(/km²/).waitFor({ timeout: 5000 });
    // every row's buttons fit in the list (the playtest found Remove pushed out of it)
    const listBox = await page.getByTestId("realm-list").boundingBox(), removeBox = await page.getByTestId("realm-list").getByRole("button", { name: "Remove" }).boundingBox();
    if (!listBox || !removeBox || removeBox.x + removeBox.width > listBox.x + listBox.width + 1) fail("a realm's Remove button should fit inside the realm list");
    // renaming shows its own Save and Cancel in place of the row's buttons
    await page.getByTestId("realm-list").getByRole("button", { name: "Rename" }).click();
    await page.getByTestId("realm-rename-save").waitFor({ timeout: 5000 });
    if (await page.getByTestId("realm-list").getByRole("button", { name: "Remove" }).count()) fail("renaming a realm should show Save and Cancel instead of the other buttons");
    await page.getByTestId("realm-list").getByRole("button", { name: "Cancel" }).click();
    // a link typed into a realm's box is kept when the list closes without the box losing focus (the playtest lost it)
    await page.getByTestId("realm-list").getByRole("button", { name: "Link" }).click();
    await page.getByTestId("realm-list").getByTestId("note-link-input").fill("https://example.com/wiki/Test_Realm");
    await page.keyboard.press("Escape");
    await page.getByTestId("history").getByText("Link Test Realm to notes").first().waitFor({ timeout: 10000 });
    await page.getByTestId("realm-menu").click();
    await page.getByTestId("realm-list").getByRole("button", { name: /Notes/ }).waitFor({ timeout: 5000 });
    await page.screenshot({ path: path.join(shots, "e2e-3e-realm.png") });
    await page.keyboard.press("Escape");
    await page.getByLabel("Land only").check();
    await page.getByRole("button", { name: /Undo/ }).click();
    await page.getByRole("button", { name: /Undo/ }).click();
    // the realm's Fill: a closed border drawn with the Roads tool, then the realm fills it in one click; both taken back
    await page.getByRole("button", { name: "Roads", exact: true }).click();
    await page.getByTestId("line-kind").selectOption("border");
    for (const [mx, my] of [[350, 330], [560, 340], [540, 520], [340, 500]]) await page.mouse.click(sx(mx), sy(my));
    await page.mouse.click(sx(350) + 2, sy(330) + 2);
    await rows(/border/).first().waitFor({ timeout: 10000 });
    await page.getByTestId("line-kind").selectOption("road");
    await page.getByRole("button", { name: "Realm", exact: true }).click();
    await page.getByLabel("Land only").uncheck();
    await page.getByTestId("realm-fill").click();
    await page.mouse.click(sx(450), sy(420));
    await page.getByTestId("history").getByText("Fill the border with realm Test Realm").first().waitFor({ timeout: 10000 });
    await page.getByTestId("realm-paint").click();
    await page.getByLabel("Land only").check();
    await page.getByRole("button", { name: /Undo/ }).click();
    await page.getByRole("button", { name: /Undo/ }).click();
    await rows(/border/).first().waitFor({ state: "detached", timeout: 10000 });
    // the Ground brush (biome brushes): a kind of ground painted over the climate's, one undo step a stroke, and Clear all
    await page.getByRole("button", { name: "Ground", exact: true }).click();
    await page.getByTestId("ground-menu").click();
    await page.getByTestId("ground-desert").click();
    // the brush size can be typed, and ] makes the active brush (here the Ground brush) larger
    await page.getByTestId("ground-brush-box").fill("100");
    await page.getByTestId("ground-brush-box").press("Enter");
    if ((await page.getByTestId("ground-brush-box").inputValue()) !== "100") fail("typing 100 into the Ground brush's size box should set it");
    await page.keyboard.press("]");
    await page.waitForFunction(() => Number(document.querySelector('[data-testid="ground-brush-box"]')?.value) > 100, null, { timeout: 5000 });
    await page.getByLabel("Land only").uncheck();
    await page.mouse.move(sx(320), sy(320));
    await page.mouse.down();
    await page.mouse.move(sx(520), sy(440), { steps: 8 });
    await page.mouse.up();
    await page.getByTestId("history").getByText("Paint ground: Desert").first().waitFor({ timeout: 10000 });
    await page.getByTestId("ground-clear").click();
    await page.getByTestId("dialog").getByRole("button", { name: "Clear all" }).click();
    await page.getByTestId("history").getByText("Clear painted ground").first().waitFor({ timeout: 10000 });
    await page.getByTestId("ground-clear").waitFor({ state: "detached", timeout: 5000 });
    await page.getByLabel("Land only").check();
    await page.getByRole("button", { name: /Undo/ }).click();
    await page.getByRole("button", { name: /Undo/ }).click();
    await page.getByRole("button", { name: "Select", exact: true }).click();
  }

  // a regional map: drag a box with the Detail map tool, name it, jump to it and back
  await page.getByRole("button", { name: "Detail map", exact: true }).click();
  await page.mouse.move(cx - 150, cy + 40);
  await page.mouse.down();
  await page.mouse.move(cx - 60, cy + 120, { steps: 6 });
  await page.mouse.up();
  await answer("Test Detail");
  await page.getByTestId("regional").getByText("Test Detail").waitFor({ timeout: 60000 }).catch(async () => {
    // the new map opens by itself: its sidebar then shows the parent link instead
    await page.getByTestId("regional").getByText("parent").waitFor({ timeout: 60000 });
  });
  await page.getByTestId("regional").getByText("parent").waitFor({ timeout: 60000 });
  await page.waitForFunction(() => !document.querySelector(".mapview-busy"), null, { timeout: 90000 });
  await page.screenshot({ path: path.join(shots, "e2e-4b-regional.png") });
  await page.getByTestId("regional").getByText("parent").click();
  await page.getByTestId("regional").getByText("Test Detail").waitFor({ timeout: 30000 });

  // a reference picture side by side with the map as it is now
  {
    await page.getByTestId("ref-side").first().click();
    await page.getByTestId("ref-side-dialog").waitFor({ timeout: 5000 });
    await page.waitForFunction(() => { const i = document.querySelector('[data-testid="ref-side-map"]'); return !!i && i.complete && i.naturalWidth > 0; }, null, { timeout: 30000 });
    await page.screenshot({ path: path.join(shots, "e2e-3f-side-by-side.png") });
    await page.getByTestId("ref-side-close").click();
    await page.getByTestId("ref-side-dialog").waitFor({ state: "detached", timeout: 5000 });
  }
  // sketch to terrain: open the dialog from a reference, check the preview, create, then undo
  {
    await page.getByTestId("sketch-open").first().click();
    await page.getByTestId("sketch-dialog").waitFor({ timeout: 10000 });
    await page.getByText(/% land/).waitFor({ timeout: 10000 });
    const lit = await page.evaluate(() => {
      const c = document.querySelector('[data-testid="sketch-preview"]');
      const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
      let land = 0, sea = 0;
      for (let i = 0; i < d.length; i += 4) { if (d[i + 1] > d[i + 2]) land++; else sea++; }
      return { land, sea };
    });
    if (lit.land < 500 || lit.sea < 500) fail(`the sketch preview looks wrong (${JSON.stringify(lit)})`);
    await page.getByTestId("sketch-go").click();
    await page.getByTestId("history").getByText(/Terrain from sketch/).first().waitFor({ timeout: 60000 });
    await page.getByTestId("checkpoints").getByText("Before sketch import").waitFor({ timeout: 10000 });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(shots, "e2e-4c-sketch.png") });
    await page.getByRole("button", { name: /Undo/ }).click();
    await page.getByTestId("history").getByText(/Undo: Terrain from sketch/).first().waitFor({ timeout: 20000 });
  }

  // copy, paste and duplicate on a world map: Ctrl+D makes a "(copy)" of the selected place a little along; Ctrl+C then Ctrl+V puts one under the pointer; Delete removes each
  {
    await page.getByTestId("places").getByText("Test Harbour", { exact: true }).click();
    await page.keyboard.press("Control+d");
    await page.getByTestId("places").getByText("Test Harbour (copy)").waitFor({ timeout: 10000 });
    await page.keyboard.press("Delete"); // (the copy is the selected place now)
    await page.getByTestId("places").getByText("Test Harbour (copy)").waitFor({ state: "detached", timeout: 10000 });
    await page.getByTestId("places").getByText("Test Harbour", { exact: true }).click();
    await page.keyboard.press("Control+c");
    const wb = await page.locator('[data-testid="map-canvas"]').boundingBox();
    await page.mouse.move(wb.x + wb.width * 0.3, wb.y + wb.height * 0.7);
    await page.keyboard.press("Control+v");
    await page.getByTestId("places").getByText("Test Harbour (copy)").waitFor({ timeout: 10000 });
    await page.keyboard.press("Delete");
    await page.getByTestId("places").getByText("Test Harbour (copy)").waitFor({ state: "detached", timeout: 10000 });
    // arrow keys nudge the selected place (three quick presses are one undo step); with nothing selected they move the view instead
    await page.getByTestId("places").getByText("Test Harbour", { exact: true }).click();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowDown");
    await page.getByTestId("history").getByText("Nudge Test Harbour").waitFor({ timeout: 10000 });
    await page.waitForTimeout(600);
    if ((await page.getByTestId("history").getByText("Nudge Test Harbour").count()) !== 1) fail("three quick arrow presses should be one nudge");
    await page.keyboard.press("Control+z");
    await page.getByTestId("history").getByText("Undo: Nudge Test Harbour").waitFor({ timeout: 10000 });
    // several at once: with the Select tool, Shift-drag a box round the whole map: every place and label in it joins the group; Delete removes them in one step, Undo brings them back
    await page.getByRole("button", { name: "Select", exact: true }).click();
    await page.keyboard.down("Shift");
    // (starting clear of the "Selected: ..." bar over the map's top-left corner, and of the Export and Fit buttons at the bottom right)
    await page.mouse.move(wb.x + 20, wb.y + 170);
    await page.mouse.down();
    await page.mouse.move(wb.x + wb.width / 2, wb.y + wb.height / 2, { steps: 5 });
    await page.mouse.move(wb.x + wb.width - 20, wb.y + wb.height - 90, { steps: 5 });
    await page.mouse.up();
    await page.keyboard.up("Shift");
    await page.getByTestId("world-group").waitFor({ timeout: 5000 });
    await page.keyboard.press("Delete");
    await page.getByTestId("history").getByText(/Delete \d+ items/).first().waitFor({ timeout: 10000 });
    await page.getByTestId("places").getByText("Test Harbour", { exact: true }).waitFor({ state: "detached", timeout: 10000 });
    await page.keyboard.press("Control+z");
    await page.getByTestId("history").getByText(/Undo: Delete \d+ items/).first().waitFor({ timeout: 10000 });
    await page.getByTestId("places").getByText("Test Harbour", { exact: true }).waitFor({ timeout: 10000 });
  }

  // battlemaps: create one, build a room, cut a door, add a light and floor, export for a tabletop, then back to the world map
  {
    const worldId = await page.locator("select.project").inputValue();
    // a battlemap made from a spot on the world map, then back
    {
      const wbox = await page.getByTestId("map-canvas").boundingBox();
      await page.getByRole("button", { name: "Battlemap here", exact: true }).click();
      await page.mouse.click(wbox.x + wbox.width / 2, wbox.y + wbox.height / 2);
      await answer("E2E Scene");
      await page.getByTestId("battle-canvas").waitFor({ timeout: 30000 });
      await page.getByTestId("battle-origin").getByText(/Made from/).waitFor({ timeout: 10000 });
      await page.waitForFunction(() => !document.querySelector(".mapview-empty") && !document.querySelector(".mapview-busy"), null, { timeout: 30000 });
      await page.getByTestId("battle-summary").getByText(/30 × 20 squares/).waitFor({ timeout: 5000 });
      await page.screenshot({ path: path.join(shots, "e2e-4f-scene.png") });
      await page.getByRole("button", { name: /Back to/ }).click();
      await page.getByTestId("map-canvas").waitFor({ timeout: 15000 });
      await page.waitForFunction(() => !document.querySelector(".mapview-empty"), null, { timeout: 15000 });
    }
    await page.getByRole("button", { name: "+ New map" }).click();
    await page.getByTestId("new-kind-battle").click();
    await page.getByTestId("new-name").fill("E2E Cellar");
    await page.getByTestId("new-sx").fill("24");
    await page.getByTestId("new-sy").fill("16");
    await page.getByTestId("new-create").click();
    await page.getByTestId("battle-canvas").waitFor({ timeout: 15000 });
    await page.waitForFunction(() => !document.querySelector(".mapview-empty") && !document.querySelector(".mapview-busy"), null, { timeout: 30000 });
    await page.getByTestId("battle-summary").getByText(/24 × 16 squares/).waitFor({ timeout: 5000 });
    // Imperial or metric: Settings' choice is imperial here; the map can choose metric for itself (the tabletop's 1.5 m a 5 ft square), and back
    await page.getByTestId("battle-summary").getByText(/at 5 ft = 120 ft × 80 ft/).waitFor({ timeout: 5000 });
    await page.getByTestId("map-units").selectOption("metric");
    await page.getByTestId("battle-summary").getByText(/at 1\.5 m = 36 m × 24 m/).waitFor({ timeout: 5000 });
    await page.getByTestId("map-units").selectOption("");
    await page.getByTestId("battle-summary").getByText(/at 5 ft = 120 ft × 80 ft/).waitFor({ timeout: 5000 });
    const box = await page.getByTestId("battle-canvas").boundingBox();
    // where a grid square is on screen (the view fits the map at 95%)
    const k = Math.min(box.width / 24, box.height / 16) * 0.95;
    const sq = (x, y) => ({ x: box.x + (box.width - 24 * k) / 2 + x * k, y: box.y + (box.height - 16 * k) / 2 + y * k });
    const drag = async (a, b) => {
      const p = sq(...a), q = sq(...b);
      await page.mouse.move(p.x, p.y);
      await page.mouse.down();
      await page.mouse.move((p.x + q.x) / 2, (p.y + q.y) / 2, { steps: 4 });
      await page.mouse.move(q.x, q.y, { steps: 4 });
      await page.mouse.up();
    };
    const click = async (x, y) => { const p = sq(x, y); await page.mouse.click(p.x, p.y); };
    const painted = async () => page.evaluate(() => {
      const c = document.querySelector('[data-testid="battle-canvas"]');
      const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
      const seen = new Set();
      for (let i = 0; i < d.length; i += 4 * 997) seen.add(`${d[i] >> 4},${d[i + 1] >> 4},${d[i + 2] >> 4}`);
      return seen.size;
    });
    if ((await painted()) < 12) fail("battlemap canvas looks blank");
    // a wooden room inside the starting room
    await page.getByTestId("btool-room").click();
    await page.getByTestId("floor-material-menu").click(); // (the floors open from a button in the tool bar; it closes when one is chosen)
    await page.getByTestId("material-wood-planks").click();
    // its walls of brick (what walls are built of opens from a button in the tool bar too)
    await page.getByTestId("wall-look-menu").click();
    await page.getByTestId("wall-look-brick").click();
    await page.getByTestId("wall-look-menu").getByText("Brick").waitFor({ timeout: 5000 });
    await drag([10, 5], [14, 9]);
    await page.getByTestId("history").getByText("Room walls (4×4)").waitFor({ timeout: 10000 });
    // its left wall, built again of a wall picture from the pack (chosen in the inspector, where the picker opens in the panel)
    await page.getByTestId("btool-select").click();
    await click(10, 7.5);
    await page.getByTestId("wall-built-of").getByText("Brick").waitFor({ timeout: 5000 });
    await page.getByTestId("wall-built-of").click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="pack-wall"]').length === 1, null, { timeout: 15000 });
    await page.getByTestId("pack-wall").click();
    await page.getByTestId("history").getByText("Wall built of Stone Wall").waitFor({ timeout: 10000 });
    await page.getByTestId("wall-built-of").getByText("Stone Wall").waitFor({ timeout: 5000 });
    await page.keyboard.press("Escape"); // (a chosen wall is drawn highlighted)
    await page.waitForTimeout(1200); // the picture loads, then the walls are drawn again
    const wallAt = (pt) => page.evaluate(({ x, y }) => {
      const c = document.querySelector('[data-testid="battle-canvas"]'), r = c.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
      const d = c.getContext("2d").getImageData(Math.round((x - r.left) * dpr), Math.round((y - r.top) * dpr), 1, 1).data;
      return [d[0], d[1], d[2]];
    }, pt);
    const blueWall = await wallAt(sq(10, 7.5)), brickWall = await wallAt(sq(14, 7.5));
    if (!(blueWall[2] > blueWall[0] + 40)) fail(`the wall's pack picture isn't drawn (got ${blueWall})`);
    if (!(brickWall[0] > brickWall[2] + 30)) fail(`the room's other walls aren't brick (got ${brickWall})`);
    // a cobbled road with the Path tool (click the points, Enter finishes), then made of the pack's road picture in the inspector
    await page.getByTestId("btool-path").click();
    await page.getByTestId("path-look-menu").click();
    await page.getByTestId("path-look-cobble").click();
    await page.getByTestId("path-look-menu").getByText("Cobblestones").waitFor({ timeout: 5000 });
    await click(16, 3); await click(20, 3); await click(22, 6);
    await page.keyboard.press("Enter");
    await page.getByTestId("history").getByText("Add path").waitFor({ timeout: 10000 });
    await page.getByTestId("path-made-of").getByText("Cobblestones").waitFor({ timeout: 5000 });
    await page.getByTestId("path-made-of").click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="pack-path"]').length === 1, null, { timeout: 15000 });
    await page.getByTestId("pack-path").click();
    await page.getByTestId("history").getByText("Path made of Dirt Road").waitFor({ timeout: 10000 });
    await page.getByTestId("btool-select").click();
    await page.keyboard.press("Escape");
    // a door in its top wall; then try one on bare floor, which should explain itself
    await page.getByTestId("btool-door").click();
    // a door picture from the pack (doors open from a button in the tool bar, like walls)
    await page.getByTestId("door-look-menu").click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="pack-portal"]').length === 1, null, { timeout: 15000 });
    await page.getByTestId("pack-portal").click();
    await page.getByTestId("door-look-menu").getByText("Oak Door").waitFor({ timeout: 5000 });
    await click(12, 5);
    await page.getByTestId("history").getByText("Add door").waitFor({ timeout: 10000 });
    await page.getByTestId("portal-look").getByText("Oak Door").waitFor({ timeout: 5000 });
    await page.getByTestId("battle-inspector").getByText("Door").first().waitFor({ timeout: 5000 });
    await page.getByTestId("wall-open").click(); // a controlled checkbox: it ticks when the server echoes the change
    await page.getByTestId("history").getByText("Change door").first().waitFor({ timeout: 10000 });
    await click(5, 11);
    await page.getByTestId("battle-note").waitFor({ timeout: 5000 });
    // a torch, and water painted with the brush (one undoable stroke)
    await page.getByTestId("btool-light").click();
    await click(12, 7);
    await page.getByTestId("history").getByText("Add light").waitFor({ timeout: 10000 });
    // its shape from the pack's light picture, then round again (the light-level checks below expect a round light)
    await page.getByTestId("light-shape").click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="pack-glow"]').length === 1, null, { timeout: 15000 });
    await page.getByTestId("pack-glow").click();
    await page.getByTestId("history").getByText("Light shape: Soft Glow").waitFor({ timeout: 10000 });
    await page.getByTestId("light-shape").click();
    await page.getByTestId("glow-round").click();
    await page.getByTestId("history").getByText("Light shape: Round").waitFor({ timeout: 10000 });
    await page.getByTestId("light-radius").waitFor({ timeout: 5000 });
    // duplicate and copy/paste: the torch is selected. Ctrl+D puts a copy a square along and down; Ctrl+C then Ctrl+V pastes one under the pointer
    {
      await page.keyboard.press("Control+d");
      await page.getByTestId("history").getByText("Duplicate 1 item").waitFor({ timeout: 10000 });
      await page.keyboard.press("Control+c");
      const at = sq(19, 12);
      await page.mouse.move(at.x, at.y);
      await page.keyboard.press("Control+v");
      await page.getByTestId("history").getByText("Paste 1 item").waitFor({ timeout: 10000 });
      // back to the one torch: undo the paste and the duplicate
      await page.keyboard.press("Control+z");
      await page.getByTestId("history").getByText("Undo: Paste 1 item").waitFor({ timeout: 10000 });
      await page.keyboard.press("Control+z");
      await page.getByTestId("history").getByText("Undo: Duplicate 1 item").waitFor({ timeout: 10000 });
    }
    // several things at once: a second torch, then Shift-click joins the two, a box round them does too, one drag moves both, Delete removes both
    {
      await page.getByTestId("btool-light").click();
      await click(13, 8);
      await page.getByTestId("history").getByText("Add light").nth(1).waitFor({ timeout: 10000 });
      await page.getByTestId("btool-select").click();
      await click(12, 7); // the first torch alone
      await page.getByTestId("light-radius").waitFor({ timeout: 5000 });
      const at = sq(13, 8);
      await page.keyboard.down("Shift");
      await page.mouse.click(at.x, at.y);
      await page.keyboard.up("Shift");
      await page.getByTestId("battle-group").getByText("2 things selected").waitFor({ timeout: 5000 });
      await page.keyboard.press("Escape");
      await page.getByTestId("battle-group").waitFor({ state: "detached", timeout: 5000 });
      // a box on bare floor round both (it must not wholly contain the room's walls, so they aren't taken)
      await drag([10.6, 6.3], [13.6, 8.7]);
      await page.getByTestId("battle-group").getByText("2 things selected").waitFor({ timeout: 5000 });
      if (!(await page.getByTestId("battle-group").innerText()).includes("2 lights")) fail("the group panel doesn't say what is selected");
      // one drag moves both
      await drag([12, 7], [12, 8]);
      await page.getByTestId("history").getByText("Move 2 items").waitFor({ timeout: 10000 });
      await page.keyboard.press("Control+z");
      await page.getByTestId("history").getByText("Undo: Move 2 items").waitFor({ timeout: 10000 });
      // Delete takes both away in one step, and Undo brings them back
      await page.keyboard.press("Delete");
      await page.getByTestId("history").getByText("Delete 2 items").waitFor({ timeout: 10000 });
      await page.keyboard.press("Control+z");
      await page.getByTestId("history").getByText("Undo: Delete 2 items").waitFor({ timeout: 10000 });
      // and back to the one torch the rest of the test expects: undo the second torch
      await page.keyboard.press("Control+z");
      await page.getByTestId("history").getByText("Undo: Add light").first().waitFor({ timeout: 10000 });
      await page.keyboard.press("Escape");
    }
    // arrow keys: with the torch selected they nudge it (quick presses are one undo step); with nothing selected they move the view
    {
      const sigB = () => page.evaluate(() => {
        const c = document.querySelector('[data-testid="battle-canvas"]');
        const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
        let h = 0;
        for (let i = 0; i < d.length; i += 4 * 211) h = (h * 31 + d[i] + d[i + 1] * 7 + d[i + 2] * 13) >>> 0;
        return h;
      });
      await page.getByTestId("btool-select").click();
      await click(12, 7);
      await page.getByTestId("light-radius").waitFor({ timeout: 5000 });
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("ArrowRight");
      await page.getByTestId("history").getByText("Nudge light").waitFor({ timeout: 10000 });
      await page.waitForTimeout(600);
      if ((await page.getByTestId("history").getByText("Nudge light").count()) !== 1) fail("two quick arrow presses should be one nudge");
      await page.keyboard.press("Control+z");
      await page.getByTestId("history").getByText("Undo: Nudge light").waitFor({ timeout: 10000 });
      await page.keyboard.press("Escape");
      await page.waitForTimeout(300);
      const before = await sigB();
      await page.keyboard.press("ArrowLeft");
      await page.waitForTimeout(300);
      if ((await sigB()) === before) fail("an arrow key with nothing selected didn't move the view");
      await page.keyboard.press("0"); // fit again, as the rest of the test expects
      await page.waitForTimeout(300);
    }
    // snapping: a small drag snaps back to nothing; with Shift held once the drag has started, the light lands where it was let go
    {
      await page.getByTestId("btool-select").click();
      const a = sq(12, 7), b = sq(12.2, 7); // (a fifth of a square: less than the half-square snap)
      const dragWith = async (shift) => {
        await page.mouse.move(a.x, a.y);
        await page.mouse.down();
        await page.mouse.move((a.x + b.x) / 2, a.y, { steps: 3 });
        if (shift) await page.keyboard.down("Shift");
        await page.mouse.move(b.x, b.y, { steps: 3 });
        await page.mouse.up();
        if (shift) await page.keyboard.up("Shift");
      };
      const moves = () => page.getByTestId("history").getByText(/^Move light$/).count();
      await dragWith(false);
      await page.waitForTimeout(600);
      if ((await moves()) !== 0) fail("a drag smaller than the snap should have snapped back to nothing");
      await dragWith(true);
      await page.getByTestId("history").getByText(/^Move light$/).first().waitFor({ timeout: 10000 });
      await page.keyboard.press("Control+z");
      await page.getByTestId("history").getByText("Undo: Move light").waitFor({ timeout: 10000 });
      await page.keyboard.press("Escape");
    }
    // the light level: Dim darkens the map except where the torch reaches; Bright restores it
    const lum = async (x, y) => {
      const p = sq(x, y);
      return page.evaluate(([cx, cy]) => { const c = document.querySelector('[data-testid="battle-canvas"]'); const d = c.getContext("2d").getImageData(cx, cy, 1, 1).data; return d[0] + d[1] + d[2]; }, [Math.round(p.x - box.x), Math.round(p.y - box.y)]);
    };
    const farBefore = await lum(3.5, 12.5), litBefore = await lum(11, 8); // the torch is inside the wooden room at (12, 7)
    await page.getByTestId("ambient-dim").click();
    await page.getByTestId("history").getByText("Light level: dim").first().waitFor({ timeout: 10000 });
    await page.waitForTimeout(500);
    const farDim = await lum(3.5, 12.5), litDim = await lum(11, 8);
    if (!(farDim < farBefore * 0.8)) fail(`Dim did not darken the map away from the light (${farBefore} -> ${farDim})`);
    if (!(litDim > farDim * 1.3)) fail(`the torch's pool is not brighter than the dark around it (${litDim} vs ${farDim})`);
    if (!(litDim > litBefore * 0.6)) fail(`the lit floor went dark in Dim (${litBefore} -> ${litDim})`);
    await page.screenshot({ path: path.join(shots, "e2e-4d2-dim.png") });
    await page.getByTestId("ambient-bright").click();
    await page.getByTestId("history").getByText("Light level: bright").first().waitFor({ timeout: 10000 });
    await page.waitForTimeout(500);
    const farBack = await lum(3.5, 12.5);
    if (Math.abs(farBack - farBefore) > farBefore * 0.1) fail(`Bright did not restore the map (${farBefore} -> ${farBack})`);
    // time-of-day presets carry a colour; a light zone gives an area its own level; notes make the key
    await page.getByTestId("ambient-night").click();
    await page.getByTestId("history").getByText("Light level: night").first().waitFor({ timeout: 10000 });
    await page.waitForTimeout(400);
    const nightLum = await lum(3.5, 12.5);
    if (!(nightLum < farBefore * 0.6)) fail(`Night did not darken the map (${farBefore} -> ${nightLum})`);
    await page.getByTestId("btool-zone").click();
    await drag([3, 11], [8, 14]); // a rectangle in the bottom-left corner of the room
    await page.getByTestId("history").getByText("Add light zone").first().waitFor({ timeout: 10000 });
    await page.getByTestId("zone-level").waitFor({ timeout: 5000 });
    await page.waitForTimeout(400);
    const zoneLum = await lum(5.5, 12.5);
    const outsideZone = await lum(10.5, 12.5);
    if (!(zoneLum > outsideZone * 1.4)) fail(`the light zone is not brighter than the night around it (${zoneLum} vs ${outsideZone})`);
    await page.getByTestId("zone-delete").click();
    await page.getByTestId("history").getByText("Delete light zone").first().waitFor({ timeout: 10000 });
    await page.getByTestId("ambient-bright").click();
    await page.getByTestId("history").getByText("Light level: bright").first().waitFor({ timeout: 10000 });
    await page.getByTestId("btool-note").click();
    await click(12, 7);
    await page.getByTestId("history").getByText("Add note 1").first().waitFor({ timeout: 10000 });
    await page.getByTestId("note-title").fill("Wooden room");
    await page.getByTestId("note-text").fill("A torch burns here.");
    await page.getByTestId("note-text").blur();
    await page.getByTestId("history").getByText("Change note 1").first().waitFor({ timeout: 10000 });
    await page.getByTestId("battle-key").getByText("Wooden room").waitFor({ timeout: 5000 });
    await page.screenshot({ path: path.join(shots, "e2e-4d3-key.png") });
    await page.getByTestId("btool-brush").click();
    await page.getByTestId("floor-material-menu").click();
    await page.getByTestId("material-shallow-water").click();
    await drag([4, 11], [9, 12]);
    await page.getByTestId("history").getByText("Paint shallow water").waitFor({ timeout: 10000 });
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(shots, "e2e-4d-battlemap.png") });
    // the summary counts what we built
    await page.getByTestId("battle-summary").getByText(/1 door/).waitFor({ timeout: 5000 });
    await page.getByTestId("battle-summary").getByText(/1 light/).waitFor({ timeout: 5000 });
    await page.getByRole("button", { name: /Undo/ }).click();
    await page.getByTestId("history").getByText(/Undo: Paint shallow water/).first().waitFor({ timeout: 10000 });
    // pack assets: browse, search, use a floor texture and place an object
    await page.getByTestId("tab-assets").click();
    await page.getByTestId("assets-panel").waitFor({ timeout: 10000 });
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="asset-item"]').length >= 2, null, { timeout: 15000 });
    await page.getByTestId("assets-search").fill("table");
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="asset-item"]').length === 1, null, { timeout: 10000 });
    await page.getByTestId("assets-search").fill("");
    await page.getByTestId("assets-cat-terrain").click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="asset-item"]').length === 2, null, { timeout: 10000 });
    await page.getByTestId("asset-item").filter({ hasText: "Grass" }).click(); // adds the texture to the palette and picks the brush
    await page.getByTestId("history").getByText("Add floor texture Grass").waitFor({ timeout: 10000 });
    // the floor picker lists every floor texture in the packs too: search, pick one (it is added to the map), then go back to Grass
    await page.getByTestId("floor-material-menu").click();
    await page.getByTestId("material-tex-Grass").waitFor({ timeout: 10000 });
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="pack-floor"]').length === 2, null, { timeout: 10000 });
    if (await page.locator('[data-testid="pack-floor"].added').count() !== 1) fail("the floor picker doesn't mark the pack texture already on this map");
    await page.getByTestId("pack-floors-search").fill("cobb");
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="pack-floor"]').length === 1, null, { timeout: 10000 });
    // star it (right-click), then find it again among the starred
    await page.getByTestId("pack-floor").click({ button: "right" });
    await page.locator('[data-testid="pack-floor"].starred').waitFor({ timeout: 5000 });
    await page.getByTestId("pack-floors-search").fill("");
    await page.getByTestId("pack-floors-only-favourites").click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="pack-floor"]').length === 1, null, { timeout: 10000 });
    await page.getByTestId("pack-floor").click();
    await page.getByTestId("history").getByText("Add floor texture Cobbles").waitFor({ timeout: 10000 });
    if (await page.getByTestId("pack-floors").count()) fail("the floor picker stayed open after a pack texture was chosen");
    await page.getByTestId("floor-material-menu").getByText("Cobbles").waitFor({ timeout: 5000 });
    await page.getByTestId("floor-material-menu").click();
    await page.getByTestId("material-tex-Grass").click();
    await drag([4, 12], [8, 12]);
    await page.getByTestId("history").getByText("Paint Grass").first().waitFor({ timeout: 10000 });
    await page.waitForTimeout(1500); // the texture loads, then the floor repaints
    const pixelAt = (pt) => page.evaluate(({ x, y }) => {
      const c = document.querySelector('[data-testid="battle-canvas"]');
      const dpr = window.devicePixelRatio || 1;
      const d = c.getContext("2d").getImageData(Math.round(x * dpr), Math.round(y * dpr), 1, 1).data;
      return [d[0], d[1], d[2]];
    }, { x: pt.x - box.x, y: pt.y - box.y });
    const green = await pixelAt(sq(6, 12));
    if (!(green[1] > green[0] + 40 && green[1] > green[2] + 40)) fail(`the pack texture isn't painted (got ${green})`);
    await page.getByTestId("assets-cat-objects").click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="asset-item"]').length === 2, null, { timeout: 10000 });
    await page.getByTestId("asset-item").filter({ hasText: "Oak Table" }).click();
    // words for it (searched with its name)
    await page.getByTestId("asset-words-input").fill("tavern, round");
    await page.getByTestId("asset-words-add").click();
    await page.getByTestId("asset-word").filter({ hasText: "tavern" }).waitFor({ timeout: 5000 });
    await page.getByTestId("btool-prop").waitFor();
    await page.getByTestId("prop-options").waitFor({ timeout: 5000 });
    await click(16, 4);
    await page.getByTestId("history").getByText("Add object").waitFor({ timeout: 10000 });
    await page.waitForTimeout(800);
    await page.getByTestId("battle-summary").getByText(/1 object/).waitFor({ timeout: 5000 });
    await page.screenshot({ path: path.join(shots, "e2e-4e-assets.png") });
    const brown = await pixelAt(sq(16, 4));
    if (!(brown[0] > brown[2] + 40)) fail(`the object isn't drawn (got ${brown})`);
    await page.getByTestId("btool-select").click();
    await click(16, 4);
    await page.getByTestId("battle-inspector").getByText("Object").first().waitFor({ timeout: 5000 });
    await page.keyboard.press("e");
    await page.getByTestId("history").getByText("Change object").first().waitFor({ timeout: 10000 });
    // a drop shadow and a tint (the box follows the map: a click, then it is ticked once the server has it)
    await page.getByTestId("prop-shadow").click();
    await page.waitForFunction(() => document.querySelector('[data-testid="prop-shadow"]')?.checked === true, null, { timeout: 10000 });
    await page.getByTestId("prop-tint").fill("#3366ff");
    await page.getByTestId("prop-tint-clear").waitFor({ timeout: 10000 });
    const tintedPx = await pixelAt(sq(16, 4));
    if (!(tintedPx[2] > tintedPx[0])) fail(`the tinted object isn't blue (got ${tintedPx})`);
    await page.getByTestId("prop-delete").click();
    await page.getByTestId("history").getByText("Delete object").waitFor({ timeout: 10000 });
    // the Object tool's Scatter mode: a drag strews several tables in one undo step
    await page.getByTestId("btool-prop").click();
    await page.getByTestId("prop-mode-scatter").click();
    await page.getByLabel("Only on floor").uncheck();
    await drag([3, 3], [14, 3]);
    await page.getByTestId("history").getByText(/^Scatter \d+ objects$/).waitFor({ timeout: 10000 });
    const strewn = Number(/(\d+) objects?/.exec(await page.getByTestId("battle-summary").textContent())?.[1] ?? 0);
    if (strewn < 4) fail(`Scatter strewed only ${strewn} objects`);
    await page.getByRole("button", { name: /Undo/ }).click();
    await page.getByTestId("battle-summary").getByText(/ 0 objects/).waitFor({ timeout: 10000 });
    await page.getByTestId("prop-mode-one").click();
    // the ruler goes from square middle to square middle: points clicked off the middle, at different heights, still measure whole squares, 5 ft each
    // (the 0.1.13 playtest read 69 ft for 14 squares)
    await page.getByTestId("btool-measure").click();
    await click(2.3, 3.6);
    { const p = sq(16.2, 3.4); await page.mouse.dblclick(p.x, p.y); }
    await page.getByTestId("measure-result").getByText(/^\d+ ft \(\d+ squares\)/).waitFor({ timeout: 5000 });
    {
      const m = /^(\d+) ft \((\d+) squares\)/.exec(await page.getByTestId("measure-result").innerText());
      if (!m || Number(m[1]) !== 5 * Number(m[2])) fail(`the battlemap ruler should measure whole squares at 5 ft each (got ${m?.[0]})`);
    }
    await page.keyboard.press("Escape");
    // prefabs: save the wooden room by name, place it again turned a quarter (one undo step), and undo it
    const wallPieces = async () => Number(/(\d+) wall pieces?/.exec(await page.getByTestId("battle-summary").textContent())?.[1] ?? -1);
    await page.getByTestId("btool-prefab").click();
    await page.getByTestId("prefab-mode-save").click();
    await drag([10, 5], [14, 9]);
    await page.getByTestId("prefab-name").fill("Wooden room");
    await page.getByTestId("prefab-save").click();
    await page.getByTestId("prefab-menu").getByText("Wooden room").waitFor({ timeout: 15000 }); // (saved: back to Place, with it chosen)
    const piecesBefore = await wallPieces();
    await page.keyboard.press("e");
    await click(19, 11);
    await page.getByTestId("history").getByText("Place prefab Wooden room, turned 90°").waitFor({ timeout: 10000 });
    await page.screenshot({ path: path.join(shots, "e2e-4e2-prefab.png") });
    const piecesAfter = await wallPieces();
    if (!(piecesBefore > 0 && piecesAfter > piecesBefore)) fail(`the prefab brought no walls (${piecesBefore} -> ${piecesAfter})`);
    await page.getByRole("button", { name: /Undo/ }).click();
    await page.waitForFunction((n) => new RegExp(`(^|[^0-9])${n} wall piece`).test(document.querySelector('[data-testid="battle-summary"]')?.textContent ?? ""), piecesBefore, { timeout: 10000 });
    // the Generate box: a cave over the level (it asks first: there is floor), one undo step
    const summaryBefore = await page.getByTestId("battle-summary").textContent();
    await page.getByTestId("gen-cave").click();
    await page.getByTestId("gen-seed").fill("7");
    await page.getByTestId("gen-go").click();
    await page.getByTestId("gen-confirm").click();
    await page.getByTestId("history").getByText("Generate a cave (seed 7)").first().waitFor({ timeout: 15000 });
    await page.screenshot({ path: path.join(shots, "e2e-4e3-cave.png") });
    await page.getByRole("button", { name: /Undo/ }).click();
    await page.waitForFunction((t) => document.querySelector('[data-testid="battle-summary"]')?.textContent === t, summaryBefore, { timeout: 10000 });
    // the player screen: the Reveal tool shows the players the wooden room (the fog comes on with it), and the player screen's own page draws the map
    await page.getByTestId("btool-reveal").click();
    await click(12, 7);
    await page.getByTestId("history").getByText("Reveal what can be seen from a spot").first().waitFor({ timeout: 10000 });
    if (!(await page.getByTestId("fog-on").first().isChecked())) fail("revealing should turn the fog on");
    // (a page of its own, as the player screen's window is: the access key once, then the player screen)
    const playerContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const players = await playerContext.newPage();
    await players.goto(`http://localhost:${port}/?t=${key}`);
    const pictureLoaded = players.waitForResponse((r) => r.url().includes("/api/player.jpg") && r.status() === 200, { timeout: 30000 });
    await players.goto(`http://localhost:${port}/?player=1`);
    await players.getByTestId("player-screen").waitFor({ timeout: 15000 });
    await pictureLoaded;
    await players.waitForTimeout(800);
    const lit = await players.evaluate(() => {
      const c = document.querySelector('[data-testid="player-canvas"]');
      const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4 * 97) if (d[i] + d[i + 1] + d[i + 2] > 60) n++;
      return n / (d.length / (4 * 97));
    });
    // (the wooden room shows; most of the map stays black)
    if (!(lit > 0.003 && lit < 0.5)) fail(`the player screen should show the revealed room and little else (lit share ${lit})`);
    if (await players.locator(".toolrail, [data-testid='battle-canvas']").count()) fail("the player screen shows the editor");
    await players.screenshot({ path: path.join(shots, "e2e-4e4-player-screen.png") });
    await playerContext.close();
    await page.getByRole("button", { name: /Undo/ }).click();
    await page.getByRole("button", { name: /Undo/ }).click();
    await page.getByTestId("history").getByText("Reveal what can be seen from a spot").first().waitFor({ state: "detached", timeout: 10000 }).catch(() => {});
    await page.getByTestId("btool-select").click();
    // object layers: a new one from the Map panel's list (new objects go into it), hidden, then both undone
    await page.getByTestId("olayer-new-name").fill("Clutter");
    await page.getByTestId("olayer-new").click();
    await page.getByTestId("history").getByText("Add object layer Clutter").first().waitFor({ timeout: 10000 });
    await page.getByTestId("olayer-Clutter").getByText("✎ new").waitFor({ timeout: 5000 });
    await page.getByTestId("olayer-Clutter").getByRole("checkbox").click();
    await page.getByTestId("history").getByText("Hide layer Clutter").first().waitFor({ timeout: 10000 });
    await page.getByRole("button", { name: /Undo/ }).click();
    await page.getByRole("button", { name: /Undo/ }).click();
    await page.getByTestId("olayer-Clutter").waitFor({ state: "detached", timeout: 10000 });
    await page.getByTestId("bgrid-hex").click();
    await page.getByTestId("history").getByText("Grid: hex").waitFor({ timeout: 10000 });
    await page.getByTestId("bgrid-square").click();
    // export for tabletops: Universal VTT carries the walls, door and light
    await page.getByTestId("battle-export-button").click();
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 30000 }), page.getByTestId("battle-export-uvtt").click()]);
    if (!dl.suggestedFilename().endsWith(".dd2vtt")) fail(`unexpected export name ${dl.suggestedFilename()}`);
    const uvtt = JSON.parse(await (await import("node:fs/promises")).readFile(await dl.path(), "utf8"));
    if (uvtt.resolution.map_size.x !== 24 || uvtt.resolution.pixels_per_grid !== 70) fail("bad Universal VTT resolution");
    if (uvtt.portals.length !== 1 || uvtt.portals[0].closed !== false) fail(`expected one open door, got ${JSON.stringify(uvtt.portals)}`);
    if (uvtt.lights.length !== 1 || uvtt.line_of_sight.length < 2) fail("Universal VTT is missing the light or walls");
    await page.getByTestId("battle-export-dialog").waitFor({ state: "detached", timeout: 10000 });
    // the key: the numbered notes as Markdown (and they are not in the Universal VTT picture's walls or lights)
    await page.getByTestId("battle-export-button").click();
    const [keyDl] = await Promise.all([page.waitForEvent("download", { timeout: 30000 }), page.getByTestId("battle-export-key").click()]);
    if (!keyDl.suggestedFilename().endsWith("-key.md")) fail(`unexpected key name ${keyDl.suggestedFilename()}`);
    const keyText = await (await import("node:fs/promises")).readFile(await keyDl.path(), "utf8");
    if (!keyText.includes("1. **Wooden room**") || !keyText.includes("A torch burns here.")) fail(`the key is missing the note: ${keyText}`);
    await page.getByTestId("battle-export-dialog").waitFor({ state: "detached", timeout: 10000 });
    // printing at table scale: the dialog says how many pages, and the PDF has them
    await page.getByTestId("battle-export-button").click();
    await page.getByTestId("print-pages").getByText(/pages? of US Letter/).waitFor({ timeout: 5000 });
    await page.getByTestId("print-paper").selectOption("a4");
    const printNote = await page.getByTestId("print-pages").textContent();
    if (!/of A4/.test(printNote)) fail(`the print note didn't follow the paper: ${printNote}`);
    const [pdfDl] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.getByTestId("battle-export-print").click()]);
    if (!pdfDl.suggestedFilename().endsWith("-print.pdf")) fail(`unexpected print name ${pdfDl.suggestedFilename()}`);
    const pdfText = (await (await import("node:fs/promises")).readFile(await pdfDl.path())).toString("latin1");
    const wanted = Number(/^(\d+) pages?/.exec(printNote)[1]) + 1;
    if (!pdfText.startsWith("%PDF") || (pdfText.match(/\/Type \/Page /g) ?? []).length !== wanted) fail(`the PDF should have ${wanted} pages`);
    await page.getByTestId("battle-export-dialog").waitFor({ state: "detached", timeout: 10000 });
    // levels: add one above (it starts empty, with the room below showing faintly through it), switch with Page Down / Page Up, and the Foundry export has a picture for each
    await page.getByTestId("level-bar").waitFor({ timeout: 5000 });
    const isOn = (id) => page.evaluate((i) => !!document.querySelector(`[data-testid="level-row-${i}"].on`), id);
    const waitOn = (id) => page.waitForFunction((i) => !!document.querySelector(`[data-testid="level-row-${i}"].on`), id, { timeout: 15000 });
    await page.getByTestId("level-add-above").click();
    await waitOn("level-2");
    await page.getByTestId("battle-summary").getByText(/0 doors/).waitFor({ timeout: 10000 });
    // (the faint picture of the level below is fetched from the server: give a busy PC up to 15 s)
    for (let t = 0; t < 30 && (await painted()) < 12; t++) await page.waitForTimeout(500);
    if ((await painted()) < 12) fail("the upper level's canvas looks blank (the level below should show through it)");
    await page.screenshot({ path: path.join(shots, "e2e-4e-levels.png") });
    await page.keyboard.press("PageDown");
    await waitOn("level-1");
    await page.getByTestId("battle-summary").getByText(/1 door/).waitFor({ timeout: 10000 });
    // stairs, ladders and holes between levels: stairs on this (the lower) level lead up to the Upper floor; a hole in the Upper floor is open to the level below
    await page.getByTestId("btool-stairs").click();
    await page.getByTestId("tool-hint").getByText(/Change Level/).waitFor({ timeout: 5000 });
    await drag([18, 10], [19, 12]);
    await page.getByTestId("battle-inspector").getByRole("heading", { name: "Stairs" }).waitFor({ timeout: 5000 });
    await page.getByTestId("connector-target").getByText(/Leads up to Upper floor/).waitFor({ timeout: 5000 });
    await page.getByTestId("battle-summary").getByText(/1 stair, ladder or hole/).waitFor({ timeout: 5000 });
    // its size boxes fit in the panel (the 0.1.13 playtest found the Stairs panel overflowing)
    {
      const panel = await page.getByTestId("battle-inspector").boundingBox(), wide = await page.getByTestId("connector-w").boundingBox();
      if (!panel || !wide || wide.x + wide.width > panel.x + panel.width + 1) fail("the Stairs panel's size boxes should fit inside it");
    }
    await page.getByTestId("connector-lead").selectOption("down");
    await page.getByTestId("connector-target").getByText(/no level below/).waitFor({ timeout: 5000 });
    await page.getByTestId("connector-lead").selectOption("up");
    await page.getByTestId("connector-target").getByText(/Leads up to Upper floor/).waitFor({ timeout: 5000 });
    await page.getByTestId("btool-hole").click();
    await page.keyboard.press("PageUp");
    await waitOn("level-2");
    await page.getByTestId("battle-summary").getByText(/0 doors/).waitFor({ timeout: 10000 }); // (the level's own map has arrived: the row lights up a moment before)
    await click(18, 11); // (a click makes one square)
    await page.getByTestId("battle-inspector").getByRole("heading", { name: "Hole" }).waitFor({ timeout: 5000 });
    await page.getByTestId("connector-target").getByText(/Leads down to Ground floor/).waitFor({ timeout: 5000 });
    await page.screenshot({ path: path.join(shots, "e2e-4e2-hole.png") });
    // a roof on the upper floor: drawn, changed to clay tile, shown solid, and exported as a tile with a ceiling
    await page.getByTestId("btool-roof").click();
    await page.getByTestId("tool-hint").getByText(/fades out of the way/).waitFor({ timeout: 5000 });
    await drag([12, 3], [20, 9]);
    await page.getByTestId("battle-inspector").getByRole("heading", { name: "Roof" }).waitFor({ timeout: 5000 });
    await page.getByTestId("roof-style").selectOption("tile");
    await page.getByTestId("battle-summary").getByText(/1 roof/).waitFor({ timeout: 5000 });
    await page.getByTestId("roof-view").selectOption("solid");
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(shots, "e2e-4e3-roof.png") });
    await page.keyboard.press("PageUp"); // (nothing above: stays)
    await page.waitForTimeout(300);
    if (!(await isOn("level-2"))) fail("Page Up above the highest level should stay on it");
    // the picture and the Universal VTT file are of one level, chosen in the dialog and named with it
    await page.getByTestId("battle-export-button").click();
    await page.getByTestId("export-level").waitFor({ timeout: 5000 });
    await page.getByTestId("export-level").locator("select").selectOption({ label: "Ground floor" });
    const [udl] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.getByTestId("battle-export-uvtt").click()]);
    if (!udl.suggestedFilename().endsWith("-ground-floor.dd2vtt")) fail(`the Universal VTT file of the Ground floor should be named with it, got ${udl.suggestedFilename()}`);
    await page.getByTestId("battle-export-dialog").waitFor({ state: "detached", timeout: 10000 });
    await page.getByTestId("battle-export-button").click();
    const [fdl] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.getByTestId("battle-export-foundry").click()]);
    const zipText = (await import("node:fs")).readFileSync(await fdl.path()).toString("latin1");
    if (!zipText.includes("-1-ground-floor.png") || !zipText.includes("-2-upper-floor.png")) fail("the Foundry export should hold a picture for each level");
    if (!zipText.includes("-2-upper-floor-roof-1.png")) fail("the Foundry export should hold the upper floor's roof as a picture of its own");
    await page.getByTestId("battle-export-dialog").waitFor({ state: "detached", timeout: 10000 });
    // remove the upper level again (a checkpoint is saved first), leaving the map as it was
    await page.getByLabel("Remove Upper floor").click();
    await page.getByRole("button", { name: "Remove level", exact: true }).click();
    await waitOn("level-1");
    await page.getByTestId("level-row-level-2").waitFor({ state: "detached", timeout: 10000 });
    await page.getByTestId("battle-summary").getByText(/1 door/).waitFor({ timeout: 10000 });
    await page.getByTestId("btool-select").click();
    await click(18.5, 11);
    await page.getByTestId("connector-delete").click();
    await page.getByTestId("battle-summary").getByText(/1 door, 0 windows/).waitFor({ timeout: 10000 });
    // back to the world map (the viewer test below expects it)
    await page.locator("select.project").selectOption(worldId);
    await page.getByTestId("map-canvas").waitFor({ timeout: 15000 });
    await page.waitForFunction(() => !document.querySelector(".mapview-empty"), null, { timeout: 15000 });
  }

  // a smaller window (a laptop, or the window dragged narrower): the top bar stays on one line with nothing spilling sideways, and the map keeps room with both panels open
  {
    const measure = () => page.evaluate(() => ({ page: document.documentElement.scrollWidth - innerWidth, top: Math.max(...[...document.querySelectorAll(".top")].map((e) => e.scrollWidth - e.clientWidth)), canvas: document.querySelector('[data-testid="map-canvas"]').getBoundingClientRect().width, wide: [...document.querySelectorAll("body *")].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).slice(0, 5).map((e) => `${e.tagName}.${String(e.className).slice(0, 30)} right=${Math.round(e.getBoundingClientRect().right)}`) }));
    for (const [w, h] of [[1024, 768], [900, 700]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(500);
      const o = await measure();
      if (o.page > 0 || o.top > 1) fail(`at ${w} px wide the top bar spills sideways: ${JSON.stringify(o)}`);
      if (o.canvas < 380) fail(`at ${w} px wide the map is only ${Math.round(o.canvas)} px wide`);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(500);
  }

  // The map is painted in a worker: a brush stroke comes back as painted pixels, and Undo paints the old land back (the climate catches up a few seconds later)
  {
    await page.bringToFront();
    const spot = await page.evaluate(() => {
      const c = document.querySelector('[data-testid="map-canvas"]'), ctx = c.getContext("2d"), dpr = c.width / c.clientWidth, rc = c.getBoundingClientRect();
      for (let y = 40; y < c.clientHeight - 40; y += 10) for (let x = 40; x < c.clientWidth - 40; x += 10) {
        const d = ctx.getImageData(Math.round((x - 14) * dpr), Math.round((y - 14) * dpr), Math.round(28 * dpr), Math.round(28 * dpr)).data;
        let green = 0, n = 0;
        for (let i = 0; i < d.length; i += 4) { n++; if (d[i + 1] > d[i + 2] + 6 && d[i + 1] > d[i] + 4 && d[i + 1] > 55) green++; }
        if (green >= n * 0.9) return [rc.left + x, rc.top + y]; // (mostly green: the generated map's forest is textured, never one flat colour)
      }
      return null;
    });
    if (!spot) fail("painted map: no plain land found to test a brush stroke on");
    const probe = ([x, y]) => page.evaluate(([x, y]) => {
      const c = document.querySelector('[data-testid="map-canvas"]'), ctx = c.getContext("2d"), dpr = c.width / c.clientWidth, rc = c.getBoundingClientRect();
      const d = ctx.getImageData(Math.round((x - rc.left - 5) * dpr), Math.round((y - rc.top - 5) * dpr), Math.round(10 * dpr), Math.round(10 * dpr)).data;
      let r = 0, g = 0, b = 0, n = 0;
      for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
      return [r / n, g / n, b / n];
    }, [x, y]);
    const apart = (p, q) => Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) + Math.abs(p[2] - q[2]);
    // the land's colour once the picture has settled: no repaint in progress, and the same over a second (a climate frame from an earlier step can still
    // be on its way; a "before" read ahead of it made Undo look as if it never painted the land back)
    await page.waitForFunction(() => !document.querySelector(".mapview-busy"), null, { timeout: 30000 });
    let before = await probe(spot);
    for (let i = 0, steady = 0; i < 60 && steady < 6; i++) { // (steady for 3 s: longer than the climate's wait and its work on this map)
      await page.waitForTimeout(500);
      const now = await probe(spot);
      steady = apart(now, before) < 3 ? steady + 1 : 0;
      before = now;
    }
    await page.getByRole("button", { name: "Raise", exact: true }).click();
    await page.mouse.move(spot[0] - 30, spot[1]);
    await page.mouse.down();
    for (let i = 0; i <= 30; i++) await page.mouse.move(spot[0] - 30 + i * 2, spot[1] + Math.sin(i / 3) * 3);
    await page.mouse.up();
    await page.waitForTimeout(1500);
    const raised = await probe(spot);
    if (apart(before, raised) < 8) fail(`painted map: a brush stroke didn't change the pixels it touched (${before.map(Math.round)} -> ${raised.map(Math.round)})`);
    await page.getByRole("button", { name: /Undo/ }).first().click();
    let back = false;
    for (let i = 0; i < 50 && !back; i++) { await page.waitForTimeout(400); back = apart(await probe(spot), before) < 14; }
    if (!back) fail(`painted map: Undo didn't paint the old land back (${before.map(Math.round)} vs ${(await probe(spot)).map(Math.round)})`);
    await page.screenshot({ path: path.join(shots, "e2e-7-paint-worker.png") });
  }

  // Rivers are painted into the map by the worker (not drawn over it): switching the Rivers layer off and on repaints, and changes the picture
  {
    await page.bringToFront();
    await page.getByRole("button", { name: "Pan", exact: true }).click();
    const snap = () => page.evaluate(() => {
      const c = document.querySelector('[data-testid="map-canvas"]'), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data, out = [];
      for (let i = 1; i < d.length; i += 28) out.push(d[i]);
      return out;
    });
    const apart = (a, b) => { let t = 0; for (let i = 0; i < a.length; i++) t += Math.abs(a[i] - b[i]); return t; };
    const box = page.getByRole("checkbox", { name: "Rivers" }).first();
    await page.waitForTimeout(1500);
    const on1 = await snap();
    await box.uncheck();
    await page.waitForTimeout(3500);
    const off = await snap();
    await box.check();
    await page.waitForTimeout(3500);
    const on2 = await snap();
    const withOff = apart(on1, off), again = apart(on1, on2);
    if (withOff < 3000) fail(`rivers: switching the Rivers layer off changed the picture by only ${withOff} (rivers should be painted into the map)`);
    if (again > withOff * 0.25) fail(`rivers: switching them back on didn't restore the picture (off ${withOff}, back-on ${again})`);
  }

  // The ground legend (painted style): open it and read the kinds of ground
  {
    await page.bringToFront();
    const legend = page.getByTestId("ground-legend");
    await legend.waitFor({ timeout: 5000 });
    await legend.locator("summary").click();
    for (const name of ["Conifer forest", "Temperate rainforest", "Glacier", "Volcanic ground", "Beach"]) await legend.getByText(name, { exact: true }).waitFor({ timeout: 5000 });
    await legend.locator("summary").click();
  }

  // The ruler: two clicks and Enter give the route's length and the time on foot, and the line below says what it crosses (worked out by the server)
  {
    await page.bringToFront();
    await page.getByRole("button", { name: "Ruler", exact: true }).click();
    const rb = await page.locator('[data-testid="map-canvas"]').boundingBox();
    await page.mouse.click(rb.x + rb.width * 0.35, rb.y + rb.height * 0.4);
    await page.mouse.click(rb.x + rb.width * 0.65, rb.y + rb.height * 0.6);
    await page.keyboard.press("Enter");
    await page.getByTestId("measure-result").getByText(/mi \(.*km\) · On foot: about/).waitFor({ timeout: 10000 });
    await page.getByTestId("tool-hint").getByText(/^[\d.,]+ mi \([\d.,]+ km\)/).waitFor({ timeout: 10000 });
    await page.keyboard.press("Escape");
    await page.getByTestId("measure-result").getByText("Click to start a route").waitFor({ timeout: 5000 });
  }

  // The player screen on a world map (overland travel): the ruler's route goes on it, the Reveal tool shows the land along that route (the fog comes on with it),
  // and the player screen's own page draws the map, mostly dark, with the route on it
  {
    await page.bringToFront();
    await page.getByRole("button", { name: "Ruler", exact: true }).click();
    const rb = await page.locator('[data-testid="map-canvas"]').boundingBox();
    await page.mouse.click(rb.x + rb.width * 0.4, rb.y + rb.height * 0.45);
    await page.mouse.click(rb.x + rb.width * 0.6, rb.y + rb.height * 0.55);
    await page.keyboard.press("Enter");
    await page.getByTestId("measure-to-players").click();
    await page.getByTestId("player-route-note").getByText(/a route of [\d.,]+ mi/).waitFor({ timeout: 5000 });
    await page.getByRole("button", { name: "Reveal", exact: true }).click();
    await page.getByTestId("reveal-route").click();
    await page.getByTestId("history").getByText("Reveal along the route").first().waitFor({ timeout: 10000 });
    if (!(await page.getByTestId("reveal-fog").isChecked())) fail("revealing on a world map should turn the fog on");
    const playerContext = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const players = await playerContext.newPage();
    await players.goto(`http://localhost:${port}/?t=${key}`);
    const pictureLoaded = players.waitForResponse((r) => r.url().includes("/api/player.jpg") && r.status() === 200, { timeout: 60000 });
    await players.goto(`http://localhost:${port}/?player=1`);
    await players.getByTestId("player-screen").waitFor({ timeout: 15000 });
    await pictureLoaded;
    await players.locator(".player-wait").waitFor({ state: "detached", timeout: 20000 });
    await players.waitForTimeout(500);
    const shown = await players.evaluate(() => {
      const c = document.querySelector('[data-testid="player-canvas"]');
      const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
      // (the middle of the screen, where the route is: the land beside it, not the route itself, nor the fog's soft edge at the map's borders)
      let lit = 0, red = 0, n = 0;
      for (let y = Math.round(c.height * 0.2); y < c.height * 0.8; y += 3) for (let x = Math.round(c.width * 0.2); x < c.width * 0.8; x += 3) {
        const i = (y * c.width + x) * 4, isRed = d[i] > 150 && d[i + 1] < 90 && d[i + 2] < 80;
        n++;
        if (isRed) red++; else if (d[i] + d[i + 1] + d[i + 2] > 90 && !(d[i] > 200 && d[i + 1] > 200 && d[i + 2] > 200)) lit++;
      }
      return { lit: lit / n, red };
    });
    // (the land along the route shows, with the route drawn in red; most of the map stays dark)
    if (!(shown.lit > 0.003 && shown.lit < 0.6)) fail(`the world map's player screen should show the land along the route and little else (lit share ${shown.lit})`);
    if (!shown.red) fail("the player screen should draw the route the DM sent");
    await players.screenshot({ path: path.join(shots, "e2e-1x-world-player-screen.png") });
    await playerContext.close();
    await page.getByTestId("player-route-hide").click();
    await page.getByTestId("player-route-note").waitFor({ state: "detached", timeout: 5000 });
    // (the reveals and the fog undone, so the map below is as it was)
    await page.getByRole("button", { name: /Undo/ }).click();
    await page.getByRole("button", { name: /Undo/ }).click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="reveal-fog"]')?.checked, null, { timeout: 10000 });
    await page.getByRole("button", { name: "Ruler", exact: true }).click();
    await page.keyboard.press("Escape");
  }

  // Find anything (Ctrl+K) picks a tool by name; Check my map lists what it finds (or that nothing needs a look)
  {
    await page.bringToFront();
    await page.locator('[data-testid="map-canvas"]').click({ position: { x: 5, y: 5 }, button: "middle" }); // (the keyboard on the map, not in a box)
    await page.keyboard.press("Control+k");
    await page.getByTestId("find-input").fill("ruler");
    await page.getByTestId("find-results").getByText("Ruler", { exact: true }).waitFor({ timeout: 5000 });
    await page.keyboard.press("Enter");
    await page.getByTestId("find-anything").waitFor({ state: "detached", timeout: 5000 });
    await page.getByTestId("measure-result").waitFor({ timeout: 5000 });
    await page.getByTestId("check-map-run").click();
    await page.locator('[data-testid="check-map-none"], [data-testid="check-map-list"]').first().waitFor({ timeout: 30000 });
    await page.getByRole("button", { name: "Pan", exact: true }).click();
  }

  // A line for "along here": the Select area tool's Line, clicked point by point and finished with a double-click; the selection bar says what it is and makes a
  // mountain range along it (one undo step, taken back)
  {
    await page.bringToFront();
    await page.getByRole("button", { name: "Select area", exact: true }).click();
    await page.getByTestId("area-line").click();
    const rb = await page.locator('[data-testid="map-canvas"]').boundingBox();
    await page.mouse.click(rb.x + rb.width * 0.35, rb.y + rb.height * 0.5);
    await page.mouse.click(rb.x + rb.width * 0.5, rb.y + rb.height * 0.45);
    await page.mouse.dblclick(rb.x + rb.width * 0.65, rb.y + rb.height * 0.5);
    await page.getByTestId("selection-text").getByText(/a line of 3 points, [\d,]+ km/).waitFor({ timeout: 5000 });
    await page.getByTestId("selection-make-range").click();
    await page.getByTestId("history").getByText("Mountain range along the line").first().waitFor({ timeout: 10000 });
    await page.getByTestId("selection-bar").waitFor({ state: "detached", timeout: 5000 });
    await page.getByRole("button", { name: /Undo/ }).click();
    await page.getByTestId("history").getByText("Mountain range along the line").first().waitFor({ state: "detached", timeout: 10000 }).catch(() => {});
    // Follow this line, freehand: a drag draws the line, Large and Coast shape a coast along it (one undo step, taken back)
    await page.mouse.move(rb.x + rb.width * 0.3, rb.y + rb.height * 0.62);
    await page.mouse.down();
    await page.mouse.move(rb.x + rb.width * 0.45, rb.y + rb.height * 0.68, { steps: 8 });
    await page.mouse.move(rb.x + rb.width * 0.62, rb.y + rb.height * 0.6, { steps: 8 });
    await page.mouse.up();
    await page.getByTestId("selection-text").getByText(/a line of \d+ points, [\d,]+ km/).waitFor({ timeout: 5000 });
    await page.getByTestId("line-make-size-large").click();
    await page.getByTestId("selection-make-coast").click();
    await page.getByTestId("history").getByText("Coast along the line").first().waitFor({ timeout: 10000 });
    await page.getByTestId("selection-bar").waitFor({ state: "detached", timeout: 5000 });
    await page.screenshot({ path: path.join(shots, "e2e-4b-follow-line-coast.png") });
    await page.getByRole("button", { name: /Undo/ }).click();
    await page.getByTestId("history").getByText("Coast along the line").first().waitFor({ state: "detached", timeout: 10000 }).catch(() => {});
    await page.getByTestId("area-rect").click();
    // an area's Make it row: weathered, new land, and the land put back from a checkpoint (one undo step each, all taken back)
    await page.mouse.move(rb.x + rb.width * 0.4, rb.y + rb.height * 0.4);
    await page.mouse.down();
    await page.mouse.move(rb.x + rb.width * 0.55, rb.y + rb.height * 0.55, { steps: 6 });
    await page.mouse.up();
    await page.getByTestId("selection-make-weather").click();
    await page.getByTestId("history").getByText("Weather the selected area").first().waitFor({ timeout: 30000 });
    await page.getByTestId("selection-make-land").click();
    await page.getByTestId("history").getByText("Land in the selected area").first().waitFor({ timeout: 10000 });
    await page.getByTestId("area-restore-from").selectOption({ label: "Before test" });
    await page.getByTestId("area-restore").click();
    await page.getByTestId("history").getByText('Put back the land of an area from "Before test"').first().waitFor({ timeout: 10000 });
    await page.screenshot({ path: path.join(shots, "e2e-4c-area-make.png") });
    for (let k = 0; k < 3; k++) await page.getByRole("button", { name: /Undo/ }).click();
    // copy the land from the detail map back into this map (Other maps), taken back
    await page.getByTestId("copy-from-select").selectOption({ label: "Test Detail" });
    await page.getByTestId("copy-in-area").uncheck(); // (the whole detail map: the test's selected area lies outside it)
    await page.getByTestId("copy-from-go").click();
    await page.getByTestId("dialog-ok").click();
    let copied = false, nothing = false;
    for (let k = 0; k < 80 && !copied && !nothing; k++) {
      copied = (await page.getByTestId("history").getByText(/^Copy terrain from Test Detail/).count()) > 0;
      nothing = (await page.getByText(/Nothing to copy/).count()) > 0;
      if (!copied && !nothing) await page.waitForTimeout(250);
    }
    if (!copied && !nothing) fail("Copy from Test Detail neither copied nor said why not");
    if (copied) await page.getByRole("button", { name: /Undo/ }).click();
    if (nothing) await page.getByText(/Nothing to copy/).click(); // (an error stays until dismissed, and hides the notes later steps wait for)
    await page.getByTestId("selection-clear").click();
    // the sea level, beside the Land and Water brushes (one undo step, taken back)
    await page.getByRole("button", { name: "Land", exact: true }).click();
    await page.getByTestId("sea-level").fill("100");
    await page.getByTestId("sea-level").press("Enter");
    await page.getByTestId("history").getByText(/^Sea level: 100 /).first().waitFor({ timeout: 10000 });
    await page.getByRole("button", { name: /Undo/ }).click();
    await page.getByRole("button", { name: "Select area", exact: true }).click();
  }

  // Selecting: drag an area (rectangle, circle, freehand), click for a point, see the bar and the gold outline, lock and unlock, Esc clears; the server shares it with Claude
  {
    await page.bringToFront();
    const serverSel = () => page.evaluate(() => new Promise((resolve) => {
      const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
      ws.onmessage = (ev) => { if (typeof ev.data !== "string") return; const m = JSON.parse(ev.data); if (m.t === "selection") { ws.close(); resolve(m); } };
      setTimeout(() => { ws.close(); resolve(null); }, 5000);
    }));
    const waitServerSel = async (test, what) => {
      let m = null;
      for (let i = 0; i < 40; i++) { m = await serverSel(); if (m && test(m)) return m; await page.waitForTimeout(150); }
      fail(`selection: the server never had ${what} (last: ${JSON.stringify(m)})`);
    };
    const goldNear = (x, y) => page.evaluate(([x, y]) => {
      const c = document.querySelector('[data-testid="map-canvas"]'), ctx = c.getContext("2d"), dpr = c.width / c.clientWidth, rc = c.getBoundingClientRect();
      const d = ctx.getImageData(Math.round((x - rc.left - 3) * dpr), Math.round((y - rc.top - 3) * dpr), Math.round(6 * dpr), Math.round(6 * dpr)).data;
      for (let i = 0; i < d.length; i += 4) if (d[i] > 225 && d[i + 1] > 175 && d[i + 2] < 140) return true;
      return false;
    }, [x, y]);
    await page.getByRole("button", { name: "Select area", exact: true }).click();
    await page.getByTestId("tool-hint").getByText(/Drag out an area/).waitFor({ timeout: 5000 });
    const sb = await page.locator('[data-testid="map-canvas"]').boundingBox();
    const mx = sb.x + sb.width / 2, my = sb.y + sb.height / 2;
    // a rectangle
    await page.mouse.move(mx - 100, my - 60);
    await page.mouse.down();
    await page.mouse.move(mx + 60, my + 50, { steps: 6 });
    await page.mouse.up();
    await page.getByTestId("selection-text").getByText(/rectangle/).waitFor({ timeout: 5000 });
    if (!(await page.getByTestId("selection-lock").isChecked())) fail("selection: the lock should be on by default when an area is selected");
    await page.getByTestId("selection-bar").getByText(/locked to this area/).waitFor({ timeout: 5000 });
    let m = await waitServerSel((q) => q.selection?.kind === "area" && q.selection.shape.type === "rect" && q.lock === true, "the locked rectangle");
    if (m.selection.shape.w < 10 || m.selection.shape.h < 10) fail(`selection: the rectangle is too small: ${JSON.stringify(m.selection)}`);
    await page.waitForTimeout(200);
    if (!(await goldNear(mx - 100 + 40, my - 60))) fail("selection: no gold outline along the top edge of the selected rectangle");
    if (await goldNear(mx - 100 + 40, my - 60 - 40)) fail("selection: gold drawn well outside the rectangle");
    await page.screenshot({ path: path.join(shots, "e2e-8-selection.png") });
    // unlocking tells the server
    await page.getByTestId("selection-lock").uncheck();
    await waitServerSel((q) => q.selection?.kind === "area" && q.lock === false, "the unlocked rectangle");
    await page.getByTestId("selection-bar").getByText(/Lock Claude's edits to this area/).waitFor({ timeout: 5000 });
    await page.getByTestId("selection-lock").check();
    await waitServerSel((q) => q.lock === true, "the lock back on");
    // without the desktop app there is no terminal to type into: the bar says how to point Claude at it instead
    await page.getByTestId("selection-bar").getByText(/Claude can see this selection/).waitFor({ timeout: 5000 });
    // a circle, from its centre
    await page.getByTestId("area-circle").click();
    await page.mouse.move(mx, my);
    await page.mouse.down();
    await page.mouse.move(mx + 70, my + 10, { steps: 5 });
    await page.mouse.up();
    await page.getByTestId("selection-text").getByText(/circle of radius/).waitFor({ timeout: 5000 });
    await waitServerSel((q) => q.selection?.kind === "area" && q.selection.shape.type === "circle", "the circle");
    // freehand round a triangle
    await page.getByTestId("area-free").click();
    await page.mouse.move(mx - 80, my + 70);
    await page.mouse.down();
    await page.mouse.move(mx + 40, my + 75, { steps: 8 });
    await page.mouse.move(mx - 20, my - 10, { steps: 8 });
    await page.mouse.move(mx - 78, my + 68, { steps: 8 });
    await page.mouse.up();
    await page.getByTestId("selection-text").getByText(/a polygon of \d+ points/).waitFor({ timeout: 5000 });
    await waitServerSel((q) => q.selection?.kind === "area" && q.selection.shape.type === "polygon" && q.selection.shape.points.length >= 3, "the freehand area");
    // a polygon outlined corner by corner: click the corners, Enter closes it
    await page.getByTestId("area-poly").click();
    for (const [dx, dy] of [[-60, -40], [60, -50], [80, 40], [-40, 60]]) await page.mouse.click(mx + dx, my + dy);
    await page.keyboard.press("Enter");
    await page.getByTestId("selection-text").getByText(/a polygon of 4 points/).waitFor({ timeout: 5000 });
    await waitServerSel((q) => q.selection?.kind === "area" && q.selection.shape.type === "polygon" && q.selection.shape.points.length === 4, "the four-corner polygon");
    // (and a half-drawn outline can be backed out of corner by corner: two corners, one taken back, no selection change)
    await page.mouse.click(mx - 100, my - 80);
    await page.mouse.click(mx - 60, my - 80);
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Backspace");
    await page.getByTestId("selection-text").getByText(/a polygon of 4 points/).waitFor({ timeout: 5000 });
    // a click without dragging picks a point (no area, so nothing to lock)
    await page.getByTestId("area-rect").click();
    await page.mouse.click(mx + 90, my - 70);
    await page.getByTestId("selection-text").getByText(/the point \(/).waitFor({ timeout: 5000 });
    if (await page.getByTestId("selection-lock").count()) fail("selection: a point has no area to lock to, but the lock box is showing");
    await waitServerSel((q) => q.selection?.kind === "point" && q.lock === false, "the point");
    // the Select tool: a place, then bare ground; Esc clears
    await page.getByRole("button", { name: "Select", exact: true }).click();
    // (earlier steps put places, labels and a climate region on the map: try a few spots until one is bare ground)
    let picked = false;
    for (const [dx, dy] of [[150, -100], [200, 100], [-200, -100], [100, 120], [-150, 100], [220, -40]]) {
      await page.mouse.click(mx + dx, my + dy);
      await page.waitForTimeout(250);
      if (/the point \(/.test((await page.getByTestId("selection-text").textContent().catch(() => "")) ?? "")) { picked = true; break; }
    }
    if (!picked) fail("selection: clicking bare ground with the Select tool never picked a point");
    await waitServerSel((q) => q.selection?.kind === "point", "the point picked with the Select tool");
    await page.keyboard.press("Escape");
    await page.getByTestId("selection-bar").waitFor({ state: "detached", timeout: 5000 });
    await waitServerSel((q) => q.selection === null, "nothing selected after Esc");
  }

  // a city map: made from the New map dialog, buildings and streets drawn with the mouse, selected, turned, moved, undone and deleted
  {
    await page.getByRole("button", { name: "+ New map" }).click();
    await page.getByTestId("new-kind-city").click();
    await page.getByTestId("new-name").fill("E2E City");
    await page.getByTestId("new-city-land").selectOption("flat"); // (the steps below shape the land by hand)
    // in imperial a new settlement starts at round figures in feet (it was 1,969 x 1,312 ft); the steps below want 600 x 400 m, typed in feet
    if ((await page.getByTestId("new-cw").inputValue()) !== "2000" || (await page.getByTestId("new-ch").inputValue()) !== "1300") fail("a new settlement should start at 2,000 x 1,300 ft in imperial");
    await page.getByTestId("new-cw").fill("1969");
    await page.getByTestId("new-ch").fill("1312");
    await page.getByTestId("new-create").click();
    await page.getByTestId("city-canvas").waitFor({ timeout: 20000 });
    // Imperial or metric: in Settings' imperial the settlement's size is in feet; it chooses metric for itself (one undo step), and the rest of this part reads metres
    await page.getByTestId("city-status").getByText(/1,969 ft × 1,312 ft · 0 buildings · 0 streets/).waitFor({ timeout: 10000 });
    await page.getByTestId("map-units").selectOption("metric");
    await page.getByTestId("history").getByText("Measurements: metric").first().waitFor({ timeout: 5000 });
    await page.getByTestId("city-status").getByText(/600 m × 400 m · 0 buildings · 0 streets/).waitFor({ timeout: 10000 });
    const cb = await page.getByTestId("city-canvas").boundingBox();
    const fitS = Math.min(cb.width / 600, cb.height / 400) * 0.95;
    const cx = (m) => cb.x + (cb.width - 600 * fitS) / 2 + m * fitS, cy = (m) => cb.y + (cb.height - 400 * fitS) / 2 + m * fitS;
    const status = (re) => page.getByTestId("city-status").getByText(re).waitFor({ timeout: 10000 });
    // a click with the Building tool places a house; a drag sizes one
    await page.getByTestId("ctool-building").click();
    await page.mouse.click(cx(100), cy(100));
    await status(/\b1 building\b/);
    await page.mouse.move(cx(200), cy(100));
    await page.mouse.down();
    await page.mouse.move(cx(240), cy(130), { steps: 5 });
    await page.mouse.up();
    await status(/2 buildings/);
    // a street, finished by a double-click
    await page.keyboard.press("s");
    await page.mouse.click(cx(50), cy(200));
    await page.mouse.click(cx(250), cy(220));
    await page.mouse.dblclick(cx(450), cy(200));
    await status(/\b1 street\b/);
    // select the first house, turn it, move it, delete it; each is one undo step
    await page.keyboard.press("v");
    await page.mouse.click(cx(100), cy(100));
    await page.getByTestId("city-inspector").getByText("Building").first().waitFor({ timeout: 5000 });
    await page.waitForTimeout(400);
    await page.keyboard.press("e");
    await page.getByTestId("history").getByText("Turn building").first().waitFor({ timeout: 5000 });
    await page.mouse.move(cx(100), cy(100));
    await page.mouse.down();
    await page.mouse.move(cx(120), cy(160), { steps: 5 });
    await page.mouse.up();
    await page.getByTestId("history").getByText(/^Move$/).first().waitFor({ timeout: 5000 });
    await page.keyboard.press("Delete");
    await status(/\b1 building\b/);
    await page.keyboard.press("Control+z");
    await status(/2 buildings/);
    // its roof picture, chosen by sight (this pack has no roof textures, so from any picture of the pack: a floor texture)
    await page.mouse.click(cx(120), cy(160));
    await page.getByTestId("city-inspector").getByText("Building").first().waitFor({ timeout: 5000 });
    await page.getByTestId("city-roof-choose-one").click();
    await page.getByTestId("roof-picture-any").click();
    await page.getByTestId("pack-roofs-kind-terrain").click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="pack-roof"]').length >= 1, null, { timeout: 15000 });
    await page.getByTestId("pack-roof").first().click();
    await page.getByTestId("history").getByText(/^Roof picture /).first().waitFor({ timeout: 10000 });
    await page.getByTestId("city-roof-picture").waitFor({ timeout: 5000 });
    await page.keyboard.press("Escape");
    // the ground: pick water and paint a stroke
    await page.keyboard.press("p");
    await page.getByTestId("city-ground-menu").click();
    await page.getByTestId("city-material-deep-water").click();
    await page.mouse.move(cx(500), cy(50));
    await page.mouse.down();
    await page.mouse.move(cx(520), cy(350), { steps: 6 });
    await page.mouse.up();
    await page.getByTestId("history").getByText("Paint deep water").first().waitFor({ timeout: 5000 });
    // a street across that water becomes a bridge: wooden, as chosen in the tool bar, and the street's inspector says so
    await page.keyboard.press("s");
    await page.getByTestId("city-street-bridge").selectOption("wood");
    await page.mouse.click(cx(460), cy(300));
    await page.mouse.dblclick(cx(575), cy(300));
    await status(/2 streets/);
    await page.getByTestId("city-street-edit-bridge").evaluate((s) => s.value === "wood" || Promise.reject(new Error(`bridge setting: ${s.value}`)));
    await page.getByTestId("city-street-edit-bridge").selectOption("stone");
    await page.getByTestId("history").getByText("Bridge: stone").first().waitFor({ timeout: 5000 });
    await page.getByTestId("city-street-bridge").selectOption("auto");
    // the land: a hill by a click with the Land tool, a valley by points; the status reads the height; the hill is selected by its top and made higher in the inspector
    await page.keyboard.press("l");
    await page.getByTestId("tool-hint").getByText(/raise the land under the brush/).waitFor({ timeout: 5000 }); // (it opens on its brushes)
    await page.getByTestId("city-land-hill").click();
    await page.getByTestId("tool-hint").getByText(/drag out from its top/).waitFor({ timeout: 5000 });
    await page.mouse.click(cx(380), cy(120));
    await page.getByTestId("history").getByText("Add hill").first().waitFor({ timeout: 5000 });
    await page.getByTestId("city-land-valley").click();
    await page.mouse.click(cx(20), cy(330));
    await page.mouse.click(cx(200), cy(300));
    await page.mouse.dblclick(cx(420), cy(340));
    await page.getByTestId("history").getByText("Add valley").first().waitFor({ timeout: 5000 });
    await page.mouse.move(cx(370), cy(130));
    await page.getByTestId("city-status").getByText(/m above the sea/).waitFor({ timeout: 5000 });
    await page.mouse.click(cx(380), cy(120));
    await page.getByTestId("city-inspector").getByText("Hill").first().waitFor({ timeout: 5000 });
    await page.getByTestId("city-land-edit-height").fill("30");
    await page.getByTestId("city-land-edit-height").press("Tab");
    await page.getByTestId("history").getByText("Hill: 30 m").first().waitFor({ timeout: 5000 });
    // brushing the land: three strokes of the Lower brush dig a hollow (an edit each), and the Water tool fills it up to its rim
    await page.getByTestId("ctool-hills").click();
    await page.getByTestId("city-land-lower").click();
    for (let k = 0; k < 3; k++) {
      await page.mouse.move(cx(525), cy(70));
      await page.mouse.down();
      await page.mouse.move(cx(555), cy(70), { steps: 6 });
      await page.mouse.up();
    }
    await page.getByTestId("history").getByText("Lower the land").nth(2).waitFor({ timeout: 5000 });
    await page.getByTestId("ctool-citywater").click();
    await page.getByTestId("city-water-lake").click();
    await page.mouse.click(cx(540), cy(70));
    await page.getByTestId("history").getByText("Fill a hollow with water").first().waitFor({ timeout: 10000 });
    await page.mouse.move(cx(540), cy(72));
    await page.getByTestId("city-status").getByText(/water/).waitFor({ timeout: 5000 });
    // the Line tool: a line dragged freehand is the selection too (cleared again); then a line clicked out and finished with a double-click, and the selection bar
    // makes a street along it
    await page.getByTestId("ctool-cityline").click();
    await page.mouse.move(cx(40), cy(340));
    await page.mouse.down();
    await page.mouse.move(cx(200), cy(350), { steps: 8 });
    await page.mouse.move(cx(350), cy(338), { steps: 8 });
    await page.mouse.up();
    await page.getByTestId("selection-text").getByText(/a line of \d+ points, [\d,]+ m/).waitFor({ timeout: 5000 });
    await page.getByTestId("selection-clear").click();
    await page.getByTestId("selection-bar").waitFor({ state: "detached", timeout: 5000 });
    await page.mouse.click(cx(40), cy(380));
    await page.mouse.click(cx(200), cy(386));
    await page.mouse.dblclick(cx(350), cy(380));
    await page.getByTestId("selection-text").getByText(/a line of 3 points, [\d,]+ m/).waitFor({ timeout: 5000 });
    await page.getByTestId("selection-make-street").click();
    await page.getByTestId("history").getByText("Street along the line").first().waitFor({ timeout: 10000 });
    await status(/3 streets/);
    // that street, selected and lined with houses (one undo step, taken back)
    await page.getByTestId("ctool-select").click();
    await page.mouse.click(cx(200), cy(385));
    await page.getByTestId("city-line-houses-go").click();
    await page.getByTestId("history").getByText(/^Line the street with \d+ buildings/).first().waitFor({ timeout: 10000 });
    await page.getByRole("button", { name: /Undo/ }).click();
    await status(/3 streets/);
    // the Street tool's Follow the land: routed between the clicked points (one undo step, taken back)
    await page.getByTestId("ctool-street").click();
    await page.getByTestId("city-street-follow").check();
    await page.mouse.click(cx(60), cy(330));
    await page.mouse.dblclick(cx(330), cy(320));
    await page.getByTestId("history").getByText(/^Add street following the land/).first().waitFor({ timeout: 20000 });
    await status(/4 streets/);
    await page.getByRole("button", { name: /Undo/ }).click();
    await status(/3 streets/);
    await page.getByTestId("city-street-follow").uncheck();
    // trees: a wood (an outline finished by a double-click) and one tree; then a cold climate
    await page.getByTestId("ctool-trees").click(); // (the rail: the keyboard is still in the height box)
    await page.mouse.click(cx(60), cy(40));
    await page.mouse.click(cx(170), cy(40));
    await page.mouse.click(cx(170), cy(130));
    await page.mouse.dblclick(cx(60), cy(130));
    await page.getByTestId("history").getByText("Add a wood").first().waitFor({ timeout: 5000 });
    await page.getByTestId("city-trees-tree").click();
    await page.mouse.click(cx(300), cy(60));
    await page.getByTestId("history").getByText("Add a tree").first().waitFor({ timeout: 5000 });
    await page.getByTestId("city-climate").selectOption("cold");
    await page.getByTestId("history").getByText("Climate: Cold").first().waitFor({ timeout: 5000 });
    await page.getByTestId("city-land").getByText(/firs and pines/i).waitFor({ timeout: 5000 });
    await page.getByTestId("city-summary").getByText("2 groups").waitFor({ timeout: 5000 });
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(shots, "e2e-5b-city-land.png") });
    // the climate is one undo step
    await page.getByRole("button", { name: /Undo/ }).click(); // (the keyboard is in the climate list, where Ctrl+Z is the list's own)
    await page.getByTestId("history").getByText("Undo: Climate: Cold").first().waitFor({ timeout: 5000 });
    await page.waitForFunction(() => document.querySelector('[data-testid="city-climate"]')?.value === "temperate", null, { timeout: 5000 });
    // a start for the land replaces the hill and the valley in one step, after asking; Undo brings them back
    await page.getByTestId("city-land-start").getByText("2", { exact: true }).waitFor({ timeout: 5000 });
    await page.getByTestId("city-land-style").selectOption("hilltop");
    await page.getByTestId("city-land-make").click();
    await page.getByTestId("city-land-confirm").click();
    await page.getByTestId("history").getByText("Land: hilltop").first().waitFor({ timeout: 5000 });
    await page.getByRole("button", { name: /Undo/ }).click();
    await page.getByTestId("history").getByText("Undo: Land: hilltop").first().waitFor({ timeout: 5000 });
    await page.getByTestId("city-land-start").getByText("2", { exact: true }).waitFor({ timeout: 5000 });
    // the trace picture works on a city map too (a new map has no pictures of its own: add one first)
    await page.getByTestId("references").getByTestId("ref-file").setInputFiles(path.join(tmp, "e2e-sketch.png"));
    await page.getByTestId("references").getByTestId("ref-card").first().waitFor({ timeout: 15000 });
    await page.getByTestId("references").getByTestId("ref-card").first().getByTestId("ref-trace").click();
    await page.getByTestId("trace-bar").waitFor({ timeout: 10000 });
    // the ground in the trace picture's colours (one edit, one Undo), and a colour by hand, then the climate's colours again
    await page.getByTestId("city-ground-colours").locator("summary").click();
    await page.getByTestId("city-ground-from-picture").click();
    await page.getByTestId("history").getByText(/^Ground colours from the picture/).first().waitFor({ timeout: 15000 });
    await page.getByRole("button", { name: /Undo/ }).click();
    await page.getByTestId("history").getByText(/^Undo: Ground colours from the picture/).first().waitFor({ timeout: 5000 });
    await page.getByTestId("city-ground-grass").fill("#b4d0a0");
    await page.getByTestId("history").getByText("Ground colour: grass").first().waitFor({ timeout: 5000 });
    // a kind's look: its gradient's pattern, then a ground texture of the packs (the test pack has two), then its usual look again
    await page.getByTestId("city-ground-look-grass").click();
    await page.getByTestId("ground-pattern").selectOption("edges");
    await page.getByTestId("history").getByText("Ground look: grass from the edges").first().waitFor({ timeout: 5000 });
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="ground-tex"]').length === 2, null, { timeout: 10000 });
    await page.getByTestId("ground-tex").first().click();
    await page.getByTestId("history").getByText(/^Ground look: grass with the texture/).first().waitFor({ timeout: 5000 });
    await page.getByTestId("ground-tile").waitFor({ timeout: 5000 });
    await page.screenshot({ path: path.join(shots, "e2e-5c-city-ground-look.png") });
    await page.getByTestId("ground-look-reset").click();
    await page.getByTestId("history").getByText("Ground look: grass as it usually is").first().waitFor({ timeout: 5000 });
    await page.getByTestId("city-ground-reset").click();
    await page.getByTestId("history").getByText("Ground as the climate makes it").first().waitFor({ timeout: 5000 });
    // How close? measures the settlement against the picture (on the compute thread) and tints its squares; the streets measure, then hidden
    await page.getByTestId("compare-trace").click();
    await page.getByTestId("compare-totals").waitFor({ timeout: 20000 });
    if (!/Roofs .* covered/.test(await page.getByTestId("compare-totals").innerText())) fail("How close? should give the roofs' measure");
    await page.getByTestId("compare-metric").selectOption("streets");
    await page.screenshot({ path: path.join(shots, "e2e-5d-city-how-close.png") });
    await page.getByTestId("compare-shown").click();
    await page.getByTestId("trace-stop").click();
    await page.getByTestId("trace-bar").waitFor({ state: "detached", timeout: 10000 });
    // the picture reader: a town picture laid over the whole city (2 m a pixel), one red roof and one grey one clicked, the grass and the street clicked as ground,
    // Find shows what it found, Accept adds it as one edit (the house the town's row runs into is left out: it is already there)
    await page.getByTestId("references").getByTestId("ref-file").setInputFiles(path.join(tmp, "e2e-town.png"));
    const townCard = page.getByTestId("references").getByTestId("ref-card").filter({ hasText: "e2e-town.png" });
    await townCard.waitFor({ timeout: 15000 });
    await townCard.getByTestId("ref-trace").click();
    await page.getByTestId("trace-bar").getByText("e2e-town.png").waitFor({ timeout: 10000 });
    await page.getByTestId("reader-start").click();
    await page.getByTestId("reader-whole").click();
    await page.waitForTimeout(500); // (the trace picture loads in the page before its colours can be read)
    // the picture's colours as chips (picture_palette on the compute thread): grass, street, river and two roofs make at least four swatches
    await page.getByTestId("reader-palette").click();
    await page.getByTestId("reader-swatch-4").waitFor({ timeout: 15000 });
    await page.mouse.click(cx(2 * 24), cy(2 * 65));
    await page.mouse.click(cx(2 * 84), cy(2 * 125));
    await page.getByTestId("reader-roof").nth(1).waitFor({ timeout: 5000 });
    const looks = await page.getByTestId("reader-roof").locator("select").evaluateAll((ss) => ss.map((x) => x.value));
    if (looks.join() !== "tile,slate") fail(`the reader guessed the roofs as ${looks.join()} (red tile and grey slate expected)`);
    await page.getByTestId("reader-ground").click();
    await page.mouse.click(cx(2 * 10), cy(2 * 30));
    await page.mouse.click(cx(2 * 150), cy(2 * 100));
    await page.getByTestId("reader-ground").getByText("3 Ground (2)").waitFor({ timeout: 5000 });
    await page.getByTestId("reader-find").click();
    await page.getByTestId("reader-help").getByText(/^Found \d+ buildings/).waitFor({ timeout: 20000 });
    const found = Number((await page.getByTestId("reader-accept").textContent()).replace(/\D/g, ""));
    if (!(found >= 15 && found <= 18)) fail(`the reader found ${found} buildings in the town picture (about 17 expected)`);
    await page.screenshot({ path: path.join(shots, "e2e-5c-city-reader.png") });
    await page.getByTestId("reader-accept").click();
    await page.getByTestId("history").getByText(`Read ${found} buildings from the picture`).first().waitFor({ timeout: 10000 });
    await status(new RegExp(`${2 + found} buildings`));
    // every roof painted like a hand-drawn town map (Map panel: Roofs), and back: one undo step each way
    await page.getByTestId("city-roof-look-painted").click();
    await page.getByTestId("history").getByText("Roofs: painted").first().waitFor({ timeout: 5000 });
    await page.screenshot({ path: path.join(shots, "e2e-5d-city-painted-roofs.png") });
    await page.getByTestId("city-roof-look-pictures").click();
    await page.getByTestId("history").getByText("Roofs: pictures").first().waitFor({ timeout: 5000 });
    // the same reader for streets: the picture's sandy street, in a box on the right (away from the wall drawn below), read by a click on it and on the grass and the river beside it
    await page.getByTestId("reader-what-streets").click();
    await page.getByTestId("reader-roofs").getByText("2 Streets (0)").waitFor({ timeout: 5000 });
    await page.getByTestId("reader-area").click();
    await page.mouse.move(cx(460), cy(150));
    await page.mouse.down();
    await page.mouse.move(cx(598), cy(250), { steps: 5 });
    await page.mouse.up();
    await page.mouse.click(cx(560), cy(200));
    await page.getByTestId("reader-ground").click();
    await page.mouse.click(cx(480), cy(170));
    await page.mouse.click(cx(510), cy(240));
    await page.getByTestId("reader-find").click();
    await page.getByTestId("reader-help").getByText(/^(Found \d+ streets?|No streets found)/).waitFor({ timeout: 20000 });
    if (await page.getByTestId("reader-accept").isEnabled()) {
      await page.getByTestId("reader-accept").click();
      await page.getByTestId("history").getByText(/Read \d+ streets? from the picture/).first().waitFor({ timeout: 10000 });
    }
    await page.getByTestId("reader-done").click();
    await page.getByTestId("reader-samples").waitFor({ state: "detached", timeout: 5000 });
    await page.getByTestId("trace-stop").click();
    await page.getByTestId("trace-bar").waitFor({ state: "detached", timeout: 10000 });
    // a city wall: a ring clicked out with the Wall tool and closed on its first point; the street crossing it twice makes two gates (gatehouses); an earth rampart instead has no towers
    await page.getByTestId("ctool-citywall").click();
    for (const [x, y] of [[100, 100], [250, 90], [260, 270], [95, 265], [100, 100]]) await page.mouse.click(cx(x), cy(y));
    await page.getByTestId("history").getByText("Add stone wall").first().waitFor({ timeout: 5000 });
    await page.getByTestId("city-wall-info").getByText(/· 2 gates/).waitFor({ timeout: 5000 });
    await page.getByTestId("city-wall-edit-kind").selectOption("earth");
    await page.getByTestId("history").getByText("Wall: Earth rampart").first().waitFor({ timeout: 5000 });
    await page.getByTestId("city-wall-info").getByText(/0 towers · 2 gates/).waitFor({ timeout: 5000 });
    await page.screenshot({ path: path.join(shots, "e2e-5d-city-wall.png") });
    await page.getByRole("button", { name: /Undo/ }).click();
    await page.getByTestId("city-summary").getByText(/1 · 2 gates · \d+ towers/).waitFor({ timeout: 5000 });
    // a district clicked out with the District tool and left unnamed is still added (the 0.1.13 playtest: an empty name counted as Cancel)
    await page.getByTestId("ctool-district").click();
    for (const [x, y] of [[120, 120], [220, 120], [220, 220], [120, 120]]) await page.mouse.click(cx(x), cy(y));
    await page.getByTestId("dialog-input").waitFor({ timeout: 5000 });
    await page.getByTestId("dialog-input").press("Enter");
    await page.getByTestId("history").getByText("Add district").first().waitFor({ timeout: 5000 });
    await page.getByRole("button", { name: /Undo/ }).click();
    // the Generate box: a hamlet in place of the streets and buildings (it asks first), one undo step
    const cityCounts = async () => /Buildings\d+Streets\d+/.exec(await page.getByTestId("city-summary").textContent())?.[0];
    const citySummary = await cityCounts();
    await page.getByTestId("generate-box").getByTestId("gen-size").selectOption("hamlet");
    await page.getByTestId("gen-seed").fill("5");
    await page.getByTestId("gen-go").click();
    await page.getByTestId("gen-confirm").click();
    await page.getByTestId("history").getByText("Generate a village (seed 5)").first().waitFor({ timeout: 20000 });
    await page.screenshot({ path: path.join(shots, "e2e-5d2-village.png") });
    await page.getByRole("button", { name: /Undo/ }).click();
    for (let k = 0; ; k++) {
      const now = await cityCounts();
      if (now === citySummary) break;
      if (k > 40) fail(`Undo did not bring the settlement back: ${now} (was ${citySummary})`);
      await page.waitForTimeout(250);
    }
    // names: the Name tool names the street it clicks, and writes a district's name on open ground; that label's panel makes it name water instead, and Delete removes it
    await page.getByTestId("ctool-citylabel").click();
    await page.mouse.click(cx(150), cy(210));
    await answer("Harbour Road");
    await page.getByTestId("history").getByText("Name street Harbour Road").first().waitFor({ timeout: 5000 });
    await page.mouse.click(cx(420), cy(330));
    await answer("Old Town");
    await page.getByTestId("history").getByText("Name Old Town").first().waitFor({ timeout: 5000 });
    await page.getByTestId("city-label-edit-kind").selectOption("water");
    await page.getByTestId("history").getByText("Name kind: water").first().waitFor({ timeout: 5000 });
    await page.screenshot({ path: path.join(shots, "e2e-5e-city-names.png") });
    await page.getByTestId("city-delete").click();
    await page.getByTestId("history").getByText("Delete name Old Town").first().waitFor({ timeout: 5000 });
    // the city as a picture: 1 px per metre is 600 x 400 px
    await page.getByTestId("export-button").click();
    await page.getByTestId("export-dialog").getByText(/4,800 × 3,200 px/).waitFor({ timeout: 5000 });
    await page.getByTestId("export-size-1").check();
    const [cityPng] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.getByTestId("export-go").click()]);
    if (!/E2E City \(1 px per m\)\.png$/.test(cityPng.suggestedFilename())) fail(`unexpected city export name ${cityPng.suggestedFilename()}`);
    {
      const { readFileSync } = await import("node:fs");
      const png = readFileSync(await cityPng.path());
      if (png.subarray(1, 4).toString() !== "PNG" || png.readUInt32BE(16) !== 600 || png.readUInt32BE(20) !== 400) fail("the exported city PNG isn't 600 x 400");
    }
    await page.getByTestId("export-dialog").waitFor({ state: "detached", timeout: 10000 });
    // the bottom bar: the map is saved a moment after an edit; zoom in changes the zoom shown; the Names switch hides the names
    await page.getByTestId("save-state").getByText(/^Saved/).waitFor({ timeout: 15000 });
    const zoomWas = await page.getByTestId("zoom-level").innerText();
    await page.getByRole("button", { name: "Zoom in" }).click();
    await page.waitForFunction((z) => document.querySelector('[data-testid="zoom-level"]')?.textContent !== z, zoomWas, { timeout: 5000 });
    await page.getByRole("button", { name: /Fit/ }).click();
    await page.getByTestId("bar-names").click();
    await page.waitForFunction(() => !document.querySelector('[data-testid="city-names"]')?.checked, null, { timeout: 5000 });
    await page.getByTestId("bar-names").click();
    // the Objects tab lists what is on the city by kind; the filter finds a street by its name, and a click selects it
    await page.getByTestId("mp-tab-objects").click();
    await page.getByTestId("objects-list").getByText("Buildings").first().waitFor({ timeout: 5000 });
    await page.getByTestId("objects-filter").fill("harbour");
    await page.getByTestId("objects-list").getByText("Harbour Road").click();
    await page.getByTestId("city-inspector").getByRole("heading", { name: "Street" }).waitFor({ timeout: 5000 });
    await page.getByTestId("objects-filter").fill("");
    await page.screenshot({ path: path.join(shots, "e2e-5h-city-objects.png") });
    await page.getByTestId("mp-tab-map").click();
    await page.keyboard.press("Escape");
    // the tool rail as pictures only, and back; the choice is remembered
    await page.getByTestId("rail-names").click();
    await page.locator(".main.rail-icons").waitFor({ timeout: 5000 });
    if ((await page.evaluate(() => localStorage.getItem("dd-rail-names"))) !== "0") fail("the pictures-only rail isn't remembered");
    await page.getByTestId("rail-names").click();
    await page.locator(".main.rail-icons").waitFor({ state: "detached", timeout: 5000 });
    await page.getByRole("button", { name: /Fit/ }).click(); // (the Objects list moved the view onto the street: the clicks below expect the whole city)
    await page.waitForTimeout(300);
    await page.getByTestId("ctool-building").click();
    await page.mouse.click(cx(540), cy(40));
    await status(/20 buildings/);
    await page.bringToFront();
    await page.screenshot({ path: path.join(shots, "e2e-5-city.png") });
    // a battlemap of part of the city: a box dragged with Battlemap here and named opens as a battlemap made from the city, which leads back to it
    await page.getByTestId("ctool-citybattle").click();
    await page.mouse.move(cx(80), cy(170));
    await page.mouse.down();
    await page.mouse.move(cx(180), cy(250), { steps: 6 });
    await page.mouse.up();
    await page.getByTestId("dialog").getByText(/6\d × 5\d squares/).waitFor({ timeout: 5000 });
    await answer("E2E Street Fight");
    await page.getByTestId("battle-canvas").waitFor({ timeout: 20000 });
    await page.getByTestId("battle-origin").getByText(/E2E City/).waitFor({ timeout: 10000 });
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(shots, "e2e-5g-city-battle.png") });
    await page.getByRole("button", { name: /Back to E2E City/ }).click();
    await page.getByTestId("city-canvas").waitFor({ timeout: 20000 });
    // a city map is its own kind of project, listed as such, and the other kinds' tools are not on screen
    if (!(await page.locator("select.project").evaluate((s) => s.selectedOptions[0].textContent)).includes("(settlement)")) fail("a settlement map is not listed as a settlement");
    if (await page.getByRole("button", { name: "Raise", exact: true }).count()) fail("the world map's terrain tools are showing on a city map");
    // delete it: Cancel keeps it; Delete moves it aside, another map opens, and a note says where it went
    await page.getByTestId("delete-map-open").click();
    await page.getByTestId("delete-map-dialog").getByText(/Deleted maps/).waitFor({ timeout: 5000 });
    await page.getByTestId("delete-map-cancel").click();
    if ((await page.getByTestId("delete-map-dialog").count()) !== 0) fail("Cancel left the delete dialog open");
    await page.getByTestId("delete-map-open").click();
    await page.getByTestId("delete-map-confirm").click();
    await page.getByTestId("picture-note").getByText(/"E2E City" was deleted/).waitFor({ timeout: 15000 });
    await page.waitForFunction(() => ![...document.querySelectorAll("select.project option")].some((o) => o.textContent.includes("E2E City")), null, { timeout: 10000 });
    await page.getByTestId("map-canvas").or(page.getByTestId("battle-canvas")).first().waitFor({ timeout: 20000 });
  }

  // the world map's labels and place markers can be hidden (and the choice is remembered); the map is drawn without them
  {
    await page.locator("select.project").selectOption(await page.locator("select.project option").filter({ hasText: /^First Map$/ }).first().getAttribute("value")) // (the generated first map);
    await page.getByTestId("map-canvas").waitFor({ timeout: 15000 });
    await page.waitForFunction(() => !document.querySelector(".mapview-empty"), null, { timeout: 15000 });
    await page.waitForTimeout(800);
    const shot = () => page.getByTestId("map-canvas").screenshot();
    const withLabels = await shot();
    await page.getByTestId("show-labels").uncheck();
    await page.getByTestId("show-markers").uncheck();
    await page.waitForTimeout(400);
    const bare = await shot();
    if (Buffer.compare(withLabels, bare) === 0) fail("hiding the labels and markers changed nothing on the map");
    if ((await page.evaluate(() => [localStorage.getItem("dd.showLabels"), localStorage.getItem("dd.showMarkers")].join())) !== "0,0") fail("the label and marker switches are not remembered");
    await page.getByTestId("show-labels").check();
    await page.getByTestId("show-markers").check();
    // City here: a click on the world map asks for a city map's name and size (Cancel makes nothing; the making itself is tested on the server, where a spot on land is known)
    await page.getByRole("button", { name: "Settlement here" }).click();
    await page.getByTestId("tool-hint").getByText(/town's marker or any spot on land/).waitFor({ timeout: 5000 });
    const wb = await page.getByTestId("map-canvas").boundingBox();
    await page.mouse.click(wb.x + wb.width / 2, wb.y + wb.height / 2);
    await page.getByTestId("city-here-dialog").waitFor({ timeout: 5000 });
    if ((await page.getByTestId("city-here-w").inputValue()) === "") fail("the City here box has no width");
    await page.getByTestId("city-here-dialog").getByRole("button", { name: "Cancel" }).click();
    await page.getByTestId("city-here-dialog").waitFor({ state: "detached", timeout: 5000 });
    await page.keyboard.press("h");
  }

  // the River tool: it opens on Add a river; a click starts a great river on land, name it by clicking it, see it in the inspector and the Rivers and lakes list;
  // lowland rivers, the carve dialog (Where: along the selected river), and a river drawn with a drag
  {
    await page.keyboard.press("0");
    const cb = await page.getByTestId("map-canvas").boundingBox();
    // find land a little way inland: the bottom bar says the height under the pointer ("390 ft" or "120 m", "40 m deep" at sea)
    let land = null;
    for (let gy = 0.3; gy <= 0.7 && !land; gy += 0.1) for (let gx = 0.3; gx <= 0.7 && !land; gx += 0.05) {
      await page.mouse.move(cb.x + cb.width * gx, cb.y + cb.height * gy);
      const t = await page.getByTestId("status-bar").first().innerText();
      const m = /y \d+ · ([\d,]+) (m|ft)(?! deep)/.exec(t);
      if (m && Number(m[1].replace(/,/g, "")) / (m[2] === "ft" ? 3.28084 : 1) >= 60) land = { x: cb.x + cb.width * gx, y: cb.y + cb.height * gy };
    }
    if (!land) fail("no land found on the first map for the River tool");
    await page.keyboard.press("i");
    await page.getByTestId("river-modes").waitFor({ timeout: 5000 });
    await page.getByTestId("tool-hint").getByText(/Drag from where a river starts/).waitFor({ timeout: 5000 });
    if (!(await page.getByTestId("river-mode-add").getAttribute("class"))?.includes("on")) fail("the Rivers tool doesn't open on Add a river");
    await page.getByTestId("river-size").selectOption("great");
    await page.mouse.click(land.x, land.y);
    await page.getByTestId("inspector").getByRole("heading", { name: "River source" }).waitFor({ timeout: 5000 });
    if ((await page.getByTestId("source-size").inputValue()) !== "great") fail("the new river source isn't a great river");
    // name the river it feeds: click round the source until the River tool finds the river (the rivers are worked out again first)
    await page.getByTestId("river-mode-name").click();
    let box = false;
    for (let tries = 0; tries < 30 && !box; tries++) {
      await page.waitForTimeout(500);
      for (const r of [14, 22, 32]) {
        for (let a = 0; a < 16 && !box; a++) {
          await page.mouse.click(land.x + Math.cos((a / 16) * Math.PI * 2) * r, land.y + Math.sin((a / 16) * Math.PI * 2) * r);
          box = (await page.getByTestId("water-name-box").count()) > 0;
        }
        if (box) break;
      }
    }
    if (!box) fail("clicking near the new river never found it with the River tool");
    await page.getByTestId("water-facts").getByText(/[\d,]+ mi \([\d,]+ km\) long/).waitFor({ timeout: 5000 });
    await page.getByTestId("water-name-input").fill("E2E River");
    await page.getByTestId("water-name-save").click();
    await page.getByTestId("inspector").getByRole("heading", { name: "River" }).waitFor({ timeout: 10000 });
    if ((await page.getByTestId("water-rename").inputValue()) !== "E2E River") fail("the inspector doesn't show the river's name");
    await page.getByTestId("water-names").getByText("E2E River").waitFor({ timeout: 10000 });
    await page.getByTestId("water-inspector-facts").getByText(/long/).waitFor({ timeout: 15000 });
    await page.screenshot({ path: path.join(shots, "river-named.png") });
    // lowland rivers switch on and off (each an undoable change of the map's climate)
    await page.getByTestId("lowland-rivers").click(); // (the box follows the server's reply)
    await page.waitForFunction(() => document.querySelector('[data-testid="lowland-rivers"]')?.checked === true, null, { timeout: 10000 });
    await page.getByTestId("lowland-rivers").click();
    await page.waitForFunction(() => document.querySelector('[data-testid="lowland-rivers"]')?.checked === false, null, { timeout: 10000 });
    // the carve dialog opens with Where: along the selected river, and cancels (carving itself is tested on the server)
    await page.getByTestId("carve-valleys").click();
    await page.getByTestId("carve-dialog").waitFor({ timeout: 5000 });
    await page.getByTestId("carve-where").getByText("Only along E2E River").waitFor({ timeout: 5000 });
    if (!(await page.getByTestId("carve-where-selection").isChecked())) fail("the carve dialog doesn't offer the selected river first");
    await page.getByTestId("carve-dialog").getByRole("button", { name: "Cancel" }).click();
    await page.getByTestId("carve-dialog").waitFor({ state: "detached", timeout: 5000 });
    // remove the name (the river stays) and the source
    await page.getByTestId("water-remove").click();
    await page.getByTestId("water-names").getByText("E2E River").waitFor({ state: "detached", timeout: 10000 });
    await page.getByTestId("river-mode-add").click();
    await page.mouse.click(land.x, land.y);
    await page.getByTestId("inspector").getByRole("heading", { name: "River source" }).waitFor({ timeout: 5000 });
    await page.keyboard.press("Delete");
    await page.getByTestId("inspector").waitFor({ state: "detached", timeout: 5000 });
    // (the server confirms the source is gone before the next press: a press on its dot would select it instead of drawing)
    await page.getByTestId("history").getByText("Remove a river source").first().waitFor({ timeout: 10000 });
    // a drag draws a river: the land is cut along the line and a note says how long it is; it is one step in the History, and Undo takes it back
    const from = { x: land.x + 14, y: land.y - 10 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let k = 1; k <= 12; k++) await page.mouse.move(from.x + k * 9, from.y + k * 6);
    await page.mouse.up();
    await page.getByTestId("picture-note").getByText(/River drawn/).waitFor({ timeout: 10000 });
    await page.getByTestId("history").getByText("Draw a great river").first().waitFor({ timeout: 10000 });
    await page.screenshot({ path: path.join(shots, "river-drawn.png") });
    await page.getByRole("button", { name: /Undo/ }).click();
    await page.getByTestId("history").getByText("Undo: Draw a great river").waitFor({ timeout: 10000 });
    await page.keyboard.press("h");
  }

  // other maps: copy the open map (the copy opens and says what it is a copy of), compare it with its original (Fade, Swipe, Side by side, Stop), and go back
  {
    const originalName = await page.locator("select.project option:checked").innerText();
    await page.getByTestId("duplicate-map").click();
    await page.getByTestId("dialog-input").fill("E2E Copy");
    await page.getByTestId("dialog-ok").click();
    await page.getByTestId("copied-from").getByText(originalName.trim()).waitFor({ timeout: 20000 });
    await page.getByTestId("picture-note").getByText(/is a copy of/).waitFor({ timeout: 10000 });
    if ((await page.locator("select.project option:checked").innerText()).trim() !== "E2E Copy") fail("the copy isn't the open map");
    await page.getByTestId("compare-original").click();
    await page.getByTestId("compare-bar").getByText(/a copy of/).waitFor({ timeout: 30000 });
    await page.getByTestId("compare-swipe").click();
    await page.getByTestId("compare-amount").fill("30");
    await page.screenshot({ path: path.join(shots, "compare-swipe.png") });
    await page.getByTestId("compare-side").click();
    await page.waitForFunction(() => { const i = document.querySelector('[data-testid="compare-side-other"]'); return !!i && i.complete && i.naturalWidth > 0; }, null, { timeout: 30000 });
    await page.getByTestId("compare-side-window").getByRole("button", { name: "Close" }).click();
    await page.getByTestId("compare-stop").click();
    await page.getByTestId("compare-bar").waitFor({ state: "detached", timeout: 5000 });
    // where the copy lies on its original (Other maps), then the original opened there
    await page.getByTestId("where-ask").first().click();
    await page.getByTestId("where-answer").getByText(/Its middle is at/).waitFor({ timeout: 10000 });
    await page.getByTestId("where-open").click();
    await page.getByTestId("copied-from").waitFor({ state: "detached", timeout: 20000 });
    if ((await page.locator("select.project option:checked").innerText()).trim() !== originalName.trim()) fail("Open it there didn't open the original");
    // (on a world map the box it covers is selected: clear it for the steps after)
    for (let k = 0; k < 12 && !(await page.getByTestId("selection-bar").count()); k++) await page.waitForTimeout(250);
    if (await page.getByTestId("selection-bar").count()) await page.getByTestId("selection-clear").click();
  }

  // the AI asks before a risky action: removing a named place through the map tools waits for the DM's answer in the editor (Don't allow, then Allow)
  {
    const post = (body) => fetch(`http://localhost:${port}/mcp`, {
      method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${key}` }, body: JSON.stringify(body),
    }).then((r) => r.json());
    const mcp = async (name, args) => {
      await post({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "e2e", version: "1" } } });
      return (await post({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: args } })).result;
    };
    const made = await mcp("add_place", { name: "E2E Askton", type: "village", x: 40, y: 40 });
    if (made.isError) fail(`add_place: ${JSON.stringify(made.content)}`);
    const refused = mcp("remove_place", { place: "E2E Askton" });
    await page.getByTestId("ask-box").getByText(/Remove the place "E2E Askton"/).waitFor({ timeout: 10000 });
    await page.screenshot({ path: path.join(shots, "ask-box.png") });
    await page.getByTestId("ask-refuse").click();
    if (!(await refused).isError) fail("the place was removed although the DM said no");
    await page.getByTestId("ask-box").waitFor({ state: "detached", timeout: 5000 });
    const allowed = mcp("remove_place", { place: "E2E Askton" });
    await page.getByTestId("ask-allow").click({ timeout: 10000 });
    const done = await allowed;
    if (done.isError) fail(`with the DM's OK the place wasn't removed: ${JSON.stringify(done.content)}`);
    await page.getByTestId("ask-box").waitFor({ state: "detached", timeout: 5000 });
    // the question says what Allow does; Allow all lets the next one through without asking, says so, and Ask me again ends it
    for (const name of ["E2E Fenby", "E2E Moorby"]) if ((await mcp("add_place", { name, type: "village", x: 44, y: 44 })).isError) fail(`add_place ${name}`);
    const first = mcp("remove_place", { place: "E2E Fenby" });
    await page.getByTestId("ask-note").getByText(/Undo brings it back/).waitFor({ timeout: 10000 });
    await page.getByTestId("ask-allow-all").click();
    if ((await first).isError) fail("Allow all didn't allow the question it answered");
    await page.getByTestId("allow-all-bar").waitFor({ timeout: 5000 });
    const second = await mcp("remove_place", { place: "E2E Moorby" });
    if (second.isError) fail(`with Allow all on the next removal should go ahead without asking: ${JSON.stringify(second.content)}`);
    if (await page.getByTestId("ask-box").count()) fail("Allow all should not ask again in the same request");
    await page.getByTestId("allow-all-stop").click();
    await page.getByTestId("allow-all-bar").waitFor({ state: "detached", timeout: 5000 });
  }

  if (errors.length) fail(`page errors: ${errors.join("; ")}`);
  console.log(`E2E OK (screenshots in ${shots})`);
  await browser.close();
  if (shots === tmp) cleanup(0);
  server.kill();
  process.exit(0);
} catch (e) {
  await failShot();
  await browser.close();
  fail(e.stack ?? String(e));
}
