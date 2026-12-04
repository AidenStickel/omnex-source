// Renders the pay-what-you-want designs (screens.mjs) to PNGs and docs/Omnex_Support_Designs.pdf.
// Usage: node docs/support-designs/build.mjs   (needs playwright-core and Microsoft Edge)
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath, pathToFileURL } from "url";
import { CSS, DESIGNS } from "./screens.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const require = createRequire(import.meta.url);
const pwPath = process.env.PLAYWRIGHT_CORE || "playwright-core";
const { chromium } = require(pwPath);
const logo = "data:image/png;base64," + fs.readFileSync(path.join(root, "mobile/assets/omnex-mark.png")).toString("base64");
const shots = path.join(here, "shots");
fs.mkdirSync(shots, { recursive: true });

const page = (body, w, h) => `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>${CSS} body{width:${w}px;height:${h}px;overflow:hidden}</style></head><body>${body.replaceAll("LOGO", logo)}</body></html>`;

const browser = await chromium.launch({ channel: "msedge" });
const ctx = await browser.newContext({ deviceScaleFactor: 2 });
const p = await ctx.newPage();
const out = [];
for (const d of DESIGNS) {
  for (const [kind, fn, w, h] of [["desktop", d.desk, 1440, 900], ["phone", d.phone, 400, 860]]) {
    await p.setViewportSize({ width: w, height: h });
    await p.setContent(page(fn(), w, h), { waitUntil: "networkidle" });
    const file = path.join(shots, `design-${d.id}-${kind}.png`);
    await p.screenshot({ path: file });
    out.push(file);
  }
}

const img = (f) => "data:image/png;base64," + fs.readFileSync(f).toString("base64");
const docHtml = `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>
@page{size:A4 landscape;margin:0}
body{margin:0;font-family:"Plus Jakarta Sans","Segoe UI",sans-serif;background:#111;color:#ededed}
.pg{width:297mm;height:210mm;page-break-after:always;padding:12mm 14mm;box-sizing:border-box;display:flex;flex-direction:column}
h1{font-size:26px;margin:0 0 4px}h2{font-size:20px;margin:0}
.m{color:#9a9a9a;font-size:12px;line-height:1.5}
.k{font-size:10px;letter-spacing:.1em;text-transform:uppercase;color:#b49cfb;margin-bottom:6px}
.shots{display:flex;gap:10mm;align-items:center;flex:1;min-height:0;margin-top:6mm}
.shots img{border:1px solid #262626;border-radius:6px}
.d{height:118mm}.ph{height:118mm}
.notes{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8mm;margin-top:6mm}
.notes b{display:block;font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:#bdbdbd;margin-bottom:3px}
ul{margin:6px 0 0 18px;padding:0}li{margin:4px 0}
</style></head><body>
<div class="pg" style="justify-content:center">
  <div class="k">Omnex · design proposal</div>
  <h1>Pay what you want: two designs</h1>
  <p class="m" style="max-width:190mm;font-size:13px">Each design shown on the real Omnex desktop app (Carbon Pro) and on Omnex Mobile. Both keep every feature free, open payment in the browser (Omnex never handles cards), use GitHub Sponsors and Ko-fi, and keep PayPal as a backup. No supporter totals or counts are shown.</p>
  <ul class="m" style="font-size:13px">${DESIGNS.map((d) => `<li><b style="color:#ededed">Design ${d.id}: ${d.name}.</b> ${d.best}</li>`).join("")}</ul>
</div>
${DESIGNS.map((d) => `<div class="pg">
  <div class="k">Design ${d.id}</div><h2>${d.name}</h2>
  <div class="shots"><img class="d" src="${img(path.join(shots, `design-${d.id}-desktop.png`))}"><img class="ph" src="${img(path.join(shots, `design-${d.id}-phone.png`))}"></div>
  <div class="notes"><div class="m"><b>Where the buttons are</b>${d.where}</div><div class="m"><b>Best for</b>${d.best}</div><div class="m"><b>Trade-off</b>${d.tradeoff}</div></div>
</div>`).join("")}
</body></html>`;
const pdfPath = path.join(root, "docs/Omnex_Support_Designs.pdf");
await p.setContent(docHtml, { waitUntil: "networkidle" });
await p.pdf({ path: pdfPath, width: "297mm", height: "210mm", printBackground: true });
await browser.close();
console.log("Wrote", pdfPath, "and", out.length, "screens");
