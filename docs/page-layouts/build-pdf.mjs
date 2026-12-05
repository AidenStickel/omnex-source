// Combines the page layouts (10 per page, docs/page-layouts/<NN-page>/layout-NN.png + manifest.json) into
// docs/Omnex_Page_Layouts.pdf. Pages that aren't rendered yet are skipped, so it can run at any time.
// Usage: PLAYWRIGHT_CORE=<path to playwright-core> node docs/page-layouts/build-pdf.mjs
import fs from "fs";
import os from "os";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");

const PAGES = [
  ["01-overview", "Overview"], ["02-chat", "AI Chat"], ["03-code", "Code"], ["04-inbox", "Inbox"], ["05-history", "History"],
  ["06-projects", "Projects"], ["07-documents", "Documents"], ["08-notes", "Notes"], ["09-automation", "Automation"], ["10-studio", "Studio"],
  ["11-usage", "Usage & Stats"], ["12-accounts", "Accounts"], ["13-connections", "Connections"], ["14-installs", "Installs"], ["15-models", "AI models"],
  ["16-settings", "Settings"], ["17-whatsnew", "What's New and Roadmap"], ["18-developer", "Developer tools"],
];
const pad = (n) => String(n).padStart(2, "0");
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const ready = PAGES.map(([dir, title]) => {
  const d = path.join(here, dir);
  const mf = path.join(d, "manifest.json");
  if (!fs.existsSync(mf)) return null;
  const items = JSON.parse(fs.readFileSync(mf, "utf8")).filter((x) => fs.existsSync(path.join(d, `layout-${pad(x.n)}.png`)));
  return items.length ? { dir, title, items } : null;
}).filter(Boolean);

const browser = await chromium.launch({ channel: "msedge" });
// JPEG copies keep the PDF small (PNG screenshots would make it several times bigger).
const cache = path.join(os.tmpdir(), "omnex-layout-jpg");
fs.mkdirSync(cache, { recursive: true });
const conv = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
for (const p of ready) {
  for (const x of p.items) {
    const png = path.join(here, p.dir, `layout-${pad(x.n)}.png`);
    const jpg = path.join(cache, `${p.dir}-${pad(x.n)}.jpg`);
    if (fs.existsSync(jpg) && fs.statSync(jpg).mtimeMs >= fs.statSync(png).mtimeMs) continue;
    const b64 = fs.readFileSync(png).toString("base64");
    await conv.setContent(`<body style="margin:0"><img src="data:image/png;base64,${b64}" style="display:block;width:1600px;height:1000px"></body>`, { waitUntil: "load" });
    await conv.screenshot({ path: jpg, type: "jpeg", quality: 84 });
  }
}
const img = (p, n) => `data:image/jpeg;base64,${fs.readFileSync(path.join(cache, `${p.dir}-${pad(n)}.jpg`)).toString("base64")}`;
const total = ready.reduce((a, p) => a + p.items.length, 0);

const css = `
@page { size: 13.333in 7.5in; margin: 0; }
* { box-sizing: border-box; }
body { margin: 0; font-family: "Segoe UI", Inter, system-ui, sans-serif; background: #111; color: #ededed; }
.pg { width: 13.333in; height: 7.5in; page-break-after: always; position: relative; overflow: hidden; padding: 0.35in 0.45in; }
.cover { display: flex; flex-direction: column; justify-content: center; background: radial-gradient(120% 90% at 0% 0%, #1f1b2b, #111 60%); }
.cover h1 { font-size: 46px; margin: 0 0 10px; letter-spacing: -0.02em; }
.cover p { font-size: 18px; color: #a3a3a3; margin: 4px 0; max-width: 9in; line-height: 1.5; }
.idx h2, .sec h2 { font-size: 28px; margin: 0 0 16px; }
.idx ol { columns: 2; font-size: 15px; line-height: 2; color: #d4d4d4; margin: 0; }
.idx li span { color: #8b8b8b; }
.sec { display: flex; flex-direction: column; justify-content: center; }
.sec .k { color: #a78bfa; font-size: 14px; letter-spacing: 0.12em; text-transform: uppercase; }
.sec h2 { font-size: 40px; }
.sec ul { columns: 2; color: #bdbdbd; font-size: 15px; line-height: 1.9; }
.lay { padding: 0.22in 0.45in; display: flex; flex-direction: column; gap: 8px; }
.lay img { width: 100%; height: 5.6in; object-fit: contain; border-radius: 8px; border: 1px solid #2a2a2a; background: #0c0c0c; }
.cap { display: grid; grid-template-columns: 2.6in 1fr 1fr; gap: 18px; font-size: 12.5px; line-height: 1.45; }
.cap b { font-size: 15px; display: block; }
.cap .t { color: #8b8b8b; text-transform: uppercase; font-size: 10.5px; letter-spacing: 0.08em; display: block; margin-bottom: 2px; }
.cap .muted { color: #a3a3a3; }
`;
let html = `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body>`;
html += `<section class="pg cover"><h1>Omnex page layouts</h1><p>Ten layouts for each Omnex page, as real Omnex screens in the Carbon Pro look: ${ready.length} pages, ${total} layouts.</p><p>Each layout keeps the page's real features and moves them into a cleaner, more organized arrangement. Under each image: where the buttons are and what the layout is best for.</p><p style="margin-top:24px;color:#6b6b6b">Made ${new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })} for Omnex 5.11.</p></section>`;
html += `<section class="pg idx"><h2>Pages</h2><ol>${ready.map((p) => `<li>${esc(p.title)} <span>· ${p.items.length} layouts</span></li>`).join("")}</ol></section>`;
for (const p of ready) {
  html += `<section class="pg sec"><div class="k">Page</div><h2>${esc(p.title)}</h2><ul>${p.items.map((x) => `<li>${x.n}. ${esc(x.name)}</li>`).join("")}</ul></section>`;
  for (const x of p.items) {
    html += `<section class="pg lay"><img src="${img(p, x.n)}" alt=""><div class="cap"><div><span class="t">${esc(p.title)}</span><b>Layout ${x.n}: ${esc(x.name)}</b></div><div><span class="t">Where the buttons are</span><span class="muted">${esc(x.where)}</span></div><div><span class="t">Best for</span><span class="muted">${esc(x.best)}</span></div></div></section>`;
  }
}
html += `</body></html>`;
const page = await browser.newPage();
await page.setContent(html, { waitUntil: "load" });
const out = path.resolve(here, "..", "Omnex_Page_Layouts.pdf");
await page.pdf({ path: out, width: "13.333in", height: "7.5in", printBackground: true });
await browser.close();
console.log(`Wrote ${out}: ${ready.length} pages, ${total} layouts, ${(fs.statSync(out).size / 1048576).toFixed(1)} MB`);
