// Renders the 10 popup + 10 page designs (designs20.mjs) to PNGs and docs/Omnex_Support_Popups_and_Pages.pdf.
// Usage: PLAYWRIGHT_CORE=<path to playwright-core> node docs/support-designs/build20.mjs   (uses Microsoft Edge)
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";
import { CSS } from "./screens.mjs";
import { CSS20, PAGES, POPUPS } from "./designs20.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const logo = "data:image/png;base64," + fs.readFileSync(path.join(root, "mobile/assets/omnex-mark.png")).toString("base64");
const shots = path.join(here, "shots20");
fs.mkdirSync(shots, { recursive: true });
const font = '<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">';
const html = (body, w, h) => `<!doctype html><html><head><meta charset="utf-8">${font}<style>${CSS}${CSS20} body{width:${w}px;height:${h}px;overflow:hidden}</style></head><body>${body.replaceAll("LOGO", logo)}</body></html>`;

const browser = await chromium.launch({ channel: "msedge" });
const ctx = await browser.newContext({ deviceScaleFactor: 2 });
const p = await ctx.newPage();
const only = process.env.ONLY;
for (const d of [...POPUPS, ...PAGES]) {
  if (only && d.id !== only) continue;
  for (const [kind, fn, w, h] of [["desktop", d.desk, 1440, 900], ["phone", d.phone, 400, 860]]) {
    await p.setViewportSize({ width: w, height: h });
    await p.setContent(html(fn(), w, h), { waitUntil: "networkidle" });
    await p.screenshot({ path: path.join(shots, `${d.id}-${kind}.png`) });
  }
}
if (only) { await browser.close(); process.exit(0); }

const img = (id, kind) => "data:image/jpeg;base64," + fs.readFileSync(path.join(shots, `${id}-${kind}.png`)).toString("base64").replace(/^/, "");
const designPage = (d, group) => `<div class="pg"><div class="k">${group} · ${d.id}</div><h2>${d.name}</h2><div class="m">${d.where}</div>
  <div class="shots"><img class="d" src="${img(d.id, "desktop").replace("image/jpeg", "image/png")}"><img class="ph" src="${img(d.id, "phone").replace("image/jpeg", "image/png")}"></div>
  <div class="m" style="margin-top:5mm;max-width:250mm">${d.note}</div></div>`;
const overview = (list, title, intro) => `<div class="pg"><div class="k">Overview</div><h2>${title}</h2><p class="m">${intro}</p><table>${list.map((d) => `<tr><td><b>${d.id}</b></td><td><b>${d.name}</b></td><td class="m">${d.where}</td></tr>`).join("")}</table></div>`;
const doc = `<!doctype html><html><head><meta charset="utf-8">${font}<style>
@page{size:297mm 210mm;margin:0}
body{margin:0;font-family:"Plus Jakarta Sans","Segoe UI",sans-serif;background:#111;color:#ededed}
.pg{width:297mm;height:210mm;page-break-after:always;padding:12mm 14mm;box-sizing:border-box;display:flex;flex-direction:column}
h1{font-size:30px;margin:0 0 6px}h2{font-size:21px;margin:2px 0}
.m{color:#9a9a9a;font-size:12.5px;line-height:1.5}
.k{font-size:10px;letter-spacing:.1em;text-transform:uppercase;color:#b49cfb}
.shots{display:flex;gap:8mm;align-items:center;flex:1;min-height:0;margin-top:5mm}
.shots img{border:1px solid #262626;border-radius:6px}.d{height:132mm}.ph{height:132mm}
table{border-collapse:collapse;margin-top:6mm;width:100%}td{border-bottom:1px solid #262626;padding:7px 8px;font-size:12.5px;vertical-align:top}
</style></head><body>
<div class="pg" style="justify-content:center"><div class="k">Omnex · design proposal</div><h1>Pay what you want: 10 popups and 10 pages</h1>
<p class="m" style="max-width:200mm;font-size:13.5px">Each design is shown on desktop and on Omnex Mobile, in the Carbon Pro look, in the place it would appear: the download page (before downloading), the Windows installer, the first launch of the app, or inside Omnex. Every design keeps all features free, allows paying nothing, opens payment in the browser (Omnex never handles cards) and shows no supporter counts or totals.</p>
<p class="m" style="max-width:200mm">Note: GitHub's own release page can't show popups. The "before downloading" designs need a small download page (the website idea you pocketed) or a link from the README; the installer and first-launch designs work without one.</p></div>
${overview(POPUPS, "10 popups", "Shown once at a natural moment and always easy to skip.")}
${POPUPS.map((d) => designPage(d, "Popup")).join("")}
${overview(PAGES, "10 pages", "A full page, reachable any time: in the app, in Accounts, in What's New, or as the download page.")}
${PAGES.map((d) => designPage(d, "Page")).join("")}
</body></html>`;
const pdf = path.join(root, "docs/Omnex_Support_Popups_and_Pages.pdf");
await p.setContent(doc, { waitUntil: "networkidle", timeout: 120000 });
await p.pdf({ path: pdf, width: "297mm", height: "210mm", printBackground: true });
await browser.close();
console.log("Wrote", pdf, "with", (POPUPS.length + PAGES.length) * 2, "screens");
