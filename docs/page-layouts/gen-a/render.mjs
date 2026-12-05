// Renders gen-a's pages (01-overview … 06-projects), 10 layouts each, to docs/page-layouts/<page>/layout-NN.png
// (1600x1000) plus manifest.json, and writes a layout check (clipped or overflowing elements) to qa-report.json.
// Usage: node docs/page-layouts/gen-a/render.mjs [01-overview,02-chat] [1,2,3]
// Needs playwright-core (PLAYWRIGHT_CORE=<path>, default: the session scratchpad copy) and Microsoft Edge.
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";
import { startServer, PORT } from "./serve.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const outRoot = path.resolve(here, "..");
const require = createRequire(import.meta.url);
const PW = process.env.PLAYWRIGHT_CORE || "C:/Users/Aiden/AppData/Local/Temp/claude/e6d89baa0e906ed4/fd153f1d-e438-4e98-98fa-86ac8668d216/scratchpad/node_modules/playwright-core";
const { chromium } = require(PW);
const ALL = ["01-overview", "02-chat", "03-code", "04-inbox", "05-history", "06-projects"];
const pages = process.argv[2] ? process.argv[2].split(",") : ALL;
const only = process.argv[3] ? process.argv[3].split(",").map(Number) : null;
const pad = (n) => String(n).padStart(2, "0");

const server = await startServer(PORT);
const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
const report = fs.existsSync(path.join(here, "qa-report.json")) ? JSON.parse(fs.readFileSync(path.join(here, "qa-report.json"), "utf8")) : {};
let count = 0;

for (const id of pages) {
  const dir = path.join(outRoot, id);
  fs.mkdirSync(dir, { recursive: true });
  for (let n = 1; n <= 10; n++) {
    if (only && !only.includes(n)) continue;
    errors.length = 0;
    await page.goto(`http://127.0.0.1:${PORT}/docs/page-layouts/gen-a/index.html?p=${id}&l=${n}`, { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(60);
    // Layout check: anything cut off by a clipping parent or running past the page area.
    const issues = await page.evaluate(() => {
      const out = [];
      const pg = document.querySelector(".pg");
      const P = pg.getBoundingClientRect();
      const name = (el) => (el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : el.tagName.toLowerCase()) + ` "${(el.textContent || "").trim().slice(0, 40)}"`;
      for (const el of pg.querySelectorAll("*")) {
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        const cs = getComputedStyle(el);
        if (cs.position === "absolute" && el.closest(".fab")) continue;
        if (r.right > P.right + 1 || r.bottom > P.bottom + 1 || r.left < P.left - 1) { out.push("outside page: " + name(el)); continue; }
        let p = el.parentElement;
        while (p && p !== pg) {
          const ps = getComputedStyle(p);
          if (ps.overflow !== "visible" || ps.overflowX !== "visible" || ps.overflowY !== "visible") break;
          p = p.parentElement;
        }
        if (p && p !== pg) {
          const pr = p.getBoundingClientRect();
          if (r.bottom > pr.bottom + 2 || r.right > pr.right + 2) out.push("clipped: " + name(el) + " in " + name(p).slice(0, 40));
        }
        if (cs.textOverflow === "ellipsis" && el.scrollWidth > el.clientWidth + 1) out.push("ellipsis: " + name(el));
        // Pokes out of a visible box (card, composer, chip, row with a border or background).
        const par = el.parentElement;
        if (par && par !== pg && cs.position !== "absolute") {
          const ps = getComputedStyle(par);
          const boxed = parseFloat(ps.borderRightWidth) > 0 || parseFloat(ps.borderBottomWidth) > 0 || (ps.backgroundColor !== "rgba(0, 0, 0, 0)" && ps.backgroundColor !== "transparent");
          const pr = par.getBoundingClientRect();
          if (boxed && (r.right > pr.right + 2 || r.bottom > pr.bottom + 2 || r.left < pr.left - 2)) out.push("pokes out: " + name(el) + " of " + name(par).slice(0, 40));
        }
      }
      return [...new Set(out)];
    });
    if (errors.length) issues.unshift(...errors.map((e) => "script error: " + e));
    report[`${id}/${n}`] = issues;
    await page.screenshot({ path: path.join(dir, `layout-${pad(n)}.png`) });
    count++;
    const bad = issues.filter((x) => !x.startsWith("ellipsis"));
    console.log(`${id} layout ${n}: ${bad.length ? bad.length + " issue(s)" : "ok"}${issues.length - bad.length ? `, ${issues.length - bad.length} ellipsis` : ""}`);
  }
  const manifest = await page.evaluate((pid) => window.PAGES[pid].layouts.map((l, i) => ({ n: i + 1, name: l.name, where: l.where, best: l.best })), id);
  fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
}
fs.writeFileSync(path.join(here, "qa-report.json"), JSON.stringify(report, null, 1) + "\n");
await browser.close();
server.close();
console.log(`Rendered ${count} images. Check: docs/page-layouts/gen-a/qa-report.json`);
