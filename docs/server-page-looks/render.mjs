// Renders the 5 server page designs x 3 screens to docs/server-page-looks/img/design-N-<screen>.png (1600x1000),
// checks each screen for clipped or overflowing elements (qa-report.json), then builds
// docs/Omnex_Server_Page_Designs.pdf from pdf.html.
// Usage: node docs/server-page-looks/render.mjs [1,2,3] [overview,docker,tailscale] [--no-pdf | --pdf-only]
// Needs playwright-core (PLAYWRIGHT_CORE=<path>, default: the session scratchpad copy) and Microsoft Edge.
import fs from "fs";
import os from "os";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";
import { startServer, PORT } from "./serve.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const PW = process.env.PLAYWRIGHT_CORE || "C:/Users/Aiden/AppData/Local/Temp/claude/e6d89baa0e906ed4/fd153f1d-e438-4e98-98fa-86ac8668d216/scratchpad/node_modules/playwright-core";
const { chromium } = require(PW);
const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const pos = args.filter((a) => !a.startsWith("--"));
const designs = pos[0] ? pos[0].split(",").map(Number) : [1, 2, 3, 4, 5];
const screens = pos[1] ? pos[1].split(",") : ["overview", "docker", "tailscale"];
const imgDir = path.join(here, "img");
fs.mkdirSync(imgDir, { recursive: true });

const server = await startServer(PORT);
const browser = await chromium.launch({ channel: "msedge" });
const base = `http://127.0.0.1:${PORT}/docs/server-page-looks`;

if (!flags.has("--pdf-only")) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  const reportFile = path.join(here, "qa-report.json");
  const report = fs.existsSync(reportFile) ? JSON.parse(fs.readFileSync(reportFile, "utf8")) : {};
  for (const d of designs) {
    for (const s of screens) {
      errors.length = 0;
      await page.goto(`${base}/page.html?d=${d}&s=${s}`, { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(80);
      // Layout check: anything cut off by a clipping parent, running past the page area, or ellipsized.
      const issues = await page.evaluate(() => {
        const out = [];
        const pg = document.querySelector(".pg");
        const P = pg.getBoundingClientRect();
        const name = (el) => (el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : el.tagName.toLowerCase()) + ` "${(el.textContent || "").trim().slice(0, 40)}"`;
        for (const el of pg.querySelectorAll("*")) {
          if (el.closest("svg") && el.tagName.toLowerCase() !== "svg") continue;
          const r = el.getBoundingClientRect();
          if (!r.width || !r.height) continue;
          const cs = getComputedStyle(el);
          if (cs.visibility === "hidden") continue;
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
          if (el.children.length === 0 && el.scrollWidth > el.clientWidth + 1 && cs.overflow !== "visible") out.push("text cut: " + name(el));
          if (cs.textOverflow === "ellipsis" && el.scrollWidth > el.clientWidth + 1) out.push("ellipsis: " + name(el));
        }
        return [...new Set(out)];
      });
      if (errors.length) issues.unshift(...errors.map((e) => "script error: " + e));
      report[`${d}/${s}`] = issues;
      await page.screenshot({ path: path.join(imgDir, `design-${d}-${s}.png`) });
      console.log(`design ${d} ${s}: ${issues.length ? issues.length + " issue(s)\n  " + issues.slice(0, 12).join("\n  ") : "ok"}`);
    }
  }
  fs.writeFileSync(reportFile, JSON.stringify(report, null, 1) + "\n");
  await page.close();
}

if (!flags.has("--no-pdf")) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  await page.goto(`${base}/pdf.html`, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => Promise.all([...document.images].map((im) => (im.complete ? 0 : new Promise((r) => (im.onload = im.onerror = r))))));
  const out = path.resolve(here, "..", "Omnex_Server_Page_Designs.pdf");
  await page.pdf({ path: out, width: "1600px", height: "1000px", printBackground: true, margin: { top: 0, right: 0, bottom: 0, left: 0 } });
  // A PNG of each PDF page for checking the layout (written to the temp folder, not the repo).
  const checkDir = path.join(os.tmpdir(), "omnex-server-page-pdf-check");
  fs.mkdirSync(checkDir, { recursive: true });
  const n = await page.evaluate(() => document.querySelectorAll(".pp").length);
  for (let i = 0; i < n; i++) {
    const el = (await page.$$(".pp"))[i];
    await el.screenshot({ path: path.join(checkDir, `pdf-page-${i + 1}.png`) });
  }
  console.log(`PDF: ${out} (${n} pages). Page previews: ${checkDir}`);
}
await browser.close();
server.close();
