// Renders pages 13-18 x layouts 1-10 to docs/page-layouts/<folder>/layout-NN.png (1600x1000) and writes
// each folder's manifest.json. Starts its own server on port 4203 (serve.mjs).
// Usage: PLAYWRIGHT_CORE=<path to playwright-core> node docs/page-layouts/gen-c/render.mjs [--pages 13,14] [--layouts 1,2] [--check]
// --check also prints containers whose content overflows and text that is cut off with an ellipsis.
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";
import "./serve.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const outRoot = path.resolve(here, "..");
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const PAGES = (arg("--pages") ?? "13,14,15,16,17,18").split(",").map(Number);
const LAYOUTS = (arg("--layouts") ?? "1,2,3,4,5,6,7,8,9,10").split(",").map(Number);
const CHECK = process.argv.includes("--check");
const BASE = "http://localhost:4203/docs/page-layouts/gen-c/page.html";
const pad = (n) => String(n).padStart(2, "0");

const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
page.on("pageerror", (e) => console.error("Page error:", e.message));
let shots = 0;
for (const p of PAGES) {
  await page.goto(`${BASE}?p=${p}&l=1`, { waitUntil: "load" });
  const meta = await page.evaluate((p) => ({ folder: window.PAGES[p].folder, manifest: window.PAGES[p].manifest }), p);
  const dir = path.join(outRoot, meta.folder);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(meta.manifest, null, 2) + "\n");
  for (const n of LAYOUTS) {
    await page.goto(`${BASE}?p=${p}&l=${n}`, { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => Promise.all([...document.images].map((im) => (im.complete ? 0 : new Promise((r) => { im.onload = im.onerror = r; })))));
    await page.waitForTimeout(60);
    await page.screenshot({ path: path.join(dir, `layout-${pad(n)}.png`) });
    shots++;
    if (CHECK) {
      const issues = await page.evaluate(() => {
        const out = [];
        const area = document.querySelector(".x-page");
        const name = (el) => (el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).join(".") : el.tagName.toLowerCase());
        for (const el of area.querySelectorAll("*")) {
          const cs = getComputedStyle(el);
          if (cs.overflow === "hidden" || cs.overflowY === "hidden" || cs.overflowX === "hidden") {
            const r = el.getBoundingClientRect();
            if (r.width < 4 || r.height < 4) continue;
            const pb = parseFloat(cs.paddingBottom) || 0, pr = parseFloat(cs.paddingRight) || 0;
            for (const c of el.children) {
              const cr = c.getBoundingClientRect();
              if (cr.height === 0 || getComputedStyle(c).position === "absolute") continue;
              const by = Math.round(cr.bottom - (r.bottom - pb));
              const bx = Math.round(cr.right - (r.right - pr));
              if (by > 1 && !el.classList.contains("x-meter")) out.push(`overflow-y ${by}px: ${name(c)} in ${name(el)}`);
              if (bx > 1 && !el.classList.contains("x-meter")) out.push(`overflow-x ${bx}px: ${name(c)} in ${name(el)}`);
            }
          }
          if (cs.textOverflow === "ellipsis" && el.scrollWidth > el.clientWidth + 1 && el.textContent.trim()) out.push(`cut: "${el.textContent.trim().slice(0, 60)}"`);
        }
        return [...new Set(out)];
      });
      if (issues.length) console.log(`p${p} l${n}:\n  ` + issues.join("\n  "));
    }
  }
}
await browser.close();
console.log(`Wrote ${shots} images.`);
process.exit(0);
