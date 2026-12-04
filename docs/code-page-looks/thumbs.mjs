// Small JPEG thumbnails of the 10 looks and 10 menus for Settings → Appearance (src/assets/looks).
// Needs the server (node docs/code-page-looks/serve.mjs). Usage: PLAYWRIGHT_CORE=<path> node docs/code-page-looks/thumbs.mjs
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(here, "../../src/assets/looks");
fs.mkdirSync(out, { recursive: true });
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const BASE = process.env.BASE || "http://localhost:4174";
const pad = (n) => String(n).padStart(2, "0");
const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 0.34 });
for (let n = 1; n <= 10; n++) {
  // Look n shown with the owner's default menu (10), as it opens in the app.
  await page.goto(`${BASE}/look.html?look=${n}&shot=1`, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(60);
  await page.screenshot({ path: path.join(out, `look-${pad(n)}.jpg`), type: "jpeg", quality: 72 });
}
const small = await browser.newPage({ viewport: { width: 420, height: 320 }, deviceScaleFactor: 0.75 });
for (let m = 1; m <= 10; m++) {
  const png = fs.readFileSync(path.join(here, "img", `menu-${pad(m)}.png`)).toString("base64");
  await small.setContent(`<body style="margin:0;background:#111;display:grid;place-items:center;height:100vh"><img src="data:image/png;base64,${png}" style="max-width:96%;max-height:96%"></body>`, { waitUntil: "load" });
  await small.screenshot({ path: path.join(out, `menu-${pad(m)}.jpg`), type: "jpeg", quality: 74 });
}
await browser.close();
console.log("Wrote", fs.readdirSync(out).length, "thumbnails to", out);
