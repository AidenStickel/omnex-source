// Renders pages 07-12 (10 layouts each) to docs/page-layouts/<folder>/layout-NN.png (1600x1000)
// and writes each folder's manifest.json. Starts its own server on port 4202.
// Usage (from the repo root):
//   node docs/page-layouts/gen-b/render.mjs                 every page, every layout
//   PAGES=07,11 LAYOUTS=3,5 node docs/page-layouts/gen-b/render.mjs
// It also prints a layout check (text that overflows its box or runs past the page) for each image.
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";
import { startServer, ROOT, PORT } from "./serve.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const PW = process.env.PLAYWRIGHT_CORE || "C:/Users/Aiden/AppData/Local/Temp/claude/e6d89baa0e906ed4/fd153f1d-e438-4e98-98fa-86ac8668d216/scratchpad/node_modules/playwright-core";
const { chromium } = require(PW);

const FOLDERS = { "07": "07-documents", "08": "08-notes", "09": "09-automation", "10": "10-studio", "11": "11-usage", "12": "12-accounts" };
const pages = process.env.PAGES ? process.env.PAGES.split(",").map((s) => s.trim().padStart(2, "0")) : Object.keys(FOLDERS);
const layouts = process.env.LAYOUTS ? process.env.LAYOUTS.split(",").map(Number) : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const pad = (n) => String(n).padStart(2, "0");

const srv = await startServer();
const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
page.on("pageerror", (e) => console.log("  page error:", e.message));
let issues = 0;
for (const p of pages) {
  const dir = path.join(ROOT, "docs/page-layouts", FOLDERS[p]);
  fs.mkdirSync(dir, { recursive: true });
  for (const l of layouts) {
    await page.goto(`http://localhost:${PORT}/docs/page-layouts/gen-b/page.html?p=${p}&l=${l}`, { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(60);
    await page.screenshot({ path: path.join(dir, `layout-${pad(l)}.png`) });
    const found = await page.evaluate(() => window.QA());
    if (found.length) {
      issues += found.length;
      console.log(`${FOLDERS[p]} layout-${pad(l)}: ${found.length} issue(s)`);
      for (const f of found.slice(0, 12)) console.log("   ", f);
    } else console.log(`${FOLDERS[p]} layout-${pad(l)}: ok`);
  }
  const manifest = await page.evaluate((pp) => window.MANIFEST(pp), p);
  fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
}
await browser.close();
srv.close();
console.log(issues ? `Done with ${issues} layout issue(s) to review.` : "Done. No layout issues found.");
