// Renders every look and menu to PNG (docs/code-page-looks/img) and a PDF of them all
// (docs/Omnex_Code_Page_Looks.pdf). Needs the server: node docs/code-page-looks/serve.mjs
// Usage: PLAYWRIGHT_CORE=<path> node docs/code-page-looks/shots.mjs   (uses Microsoft Edge)
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const BASE = process.env.BASE || "http://localhost:4174";
const out = path.join(here, "img");
fs.mkdirSync(out, { recursive: true });
const pad = (n) => String(n).padStart(2, "0");
const only = process.env.ONLY ? process.env.ONLY.split(",").map(Number) : null;

const browser = await chromium.launch({ channel: "msedge" });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1.5 });
const shot = async (url, file) => {
  await page.goto(`${BASE}/${url}&shot=1`, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(80);
  await page.screenshot({ path: path.join(out, file) });
};
const STATES = [["code", "code"], ["menu", "menu"], ["new", "new"], ["chat", "chat"], ["import", "import"]];
for (let n = 1; n <= 10; n++) {
  if (only && !only.includes(n)) continue;
  for (const [st, name] of STATES) await shot(`look.html?look=${n}&state=${st}`, `look-${pad(n)}-${name}.png`);
}
// Each menu on its own: open it on its home look and crop to the menu.
for (let m = 1; m <= 10; m++) {
  if (only && !only.includes(m)) continue;
  const looks = await page.evaluate(() => 0).catch(() => 0);
  const lookFor = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10][m - 1];
  await page.goto(`${BASE}/look.html?look=${lookFor}&state=menu&shot=1`, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  const el = (await page.$(".float-menu")) ?? (await page.$(".mn"));
  const box = await el.boundingBox();
  // Include the Menu button above inline menus so the crop shows how it opens.
  const btn = await page.$(".menubtn, .rb.on");
  const b = btn ? await btn.boundingBox() : null;
  const inline = !(await page.$(".float-menu")) && !(await page.$(".mn5"));
  const top = inline && b ? Math.min(b.y, box.y) - 6 : box.y - 6;
  const clip = { x: Math.max(0, box.x - 6), y: Math.max(0, top), width: box.width + 12, height: Math.min(900, box.y + box.height + 6) - Math.max(0, top) };
  await page.screenshot({ path: path.join(out, `menu-${pad(m)}.png`), clip });
  void looks;
}

// Contact sheet PDF: one page per look (code, menu, new environment, chat), then the menus.
const LOOKS = await (async () => { await page.goto(`${BASE}/index.html`); return page.evaluate(() => ({ looks: window.LOOKS, menus: window.MENUS })); })();
const img = (f) => `data:image/png;base64,${fs.readFileSync(path.join(out, f)).toString("base64")}`;
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const font = (w) => `@font-face{font-family:PJS;font-weight:${w};src:url(data:font/woff2;base64,${fs.readFileSync(path.join(here, `fonts/pjs-${w}.woff2`)).toString("base64")})}`;
const html = `<!doctype html><meta charset="utf-8"><style>${[400, 600, 700].map(font).join("")}
@page{size:A4 landscape;margin:0}*{box-sizing:border-box}body{margin:0;background:#111;color:#ededed;font:11px/1.45 PJS,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.pg{width:297mm;height:210mm;padding:12mm 12mm 8mm;page-break-after:always;display:flex;flex-direction:column;gap:6px;overflow:hidden}
h1{font-size:22px;margin:0}h2{font-size:17px;margin:0}.m{color:#9a9a9a}.k{font-size:9px;text-transform:uppercase;letter-spacing:.1em;color:#b49cfb;font-weight:600}
.g{display:grid;grid-template-columns:1fr 1fr;gap:6px;flex:1;min-height:0}.g img{width:100%;border:1px solid #2a2a2a;border-radius:6px;display:block}
.cap{font-size:9.5px;color:#9a9a9a;margin:2px 0 0}.mg{display:grid;grid-template-columns:repeat(5,1fr);gap:8px}.mc{border:1px solid #2a2a2a;border-radius:8px;padding:6px;background:#181818}.mc .im{height:62mm;display:flex;align-items:center;justify-content:center;overflow:hidden}.mc img{max-width:100%;max-height:100%}.mc b{display:block;margin-top:4px}</style>
<div class="pg"><div class="k">Omnex 5.10 · design options</div><h1>Code page, environments and menus: 10 looks, 10 menus</h1><p class="m">Every look is a working prototype at http://localhost:4174 (run node docs/code-page-looks/serve.mjs). Any menu works with any look. Pick a look and a menu for the next update.</p>
<div class="mg">${LOOKS.looks.map((l, i) => `<div class="mc"><div class="im"><img src="${img(`look-${pad(i + 1)}-code.png`)}"></div><b>${i + 1}. ${esc(l.name)}</b><span class="m">${esc(l.blurb)}</span></div>`).join("")}</div></div>
${LOOKS.looks.map((l, i) => `<div class="pg"><div class="k">Look ${i + 1} of 10 · Menu ${l.o.menu}: ${esc(LOOKS.menus[l.o.menu - 1].name)}</div><h2>${i + 1}. ${esc(l.name)}</h2><p class="m">${esc(l.blurb)} <b>Where:</b> ${esc(l.where)} <b>Best for:</b> ${esc(l.best)}</p>
<div class="g"><div><img src="${img(`look-${pad(i + 1)}-code.png`)}"><p class="cap">Code page with Choose environment open</p></div><div><img src="${img(`look-${pad(i + 1)}-menu.png`)}"><p class="cap">Chat page with the Menu open</p></div><div><img src="${img(`look-${pad(i + 1)}-new.png`)}"><p class="cap">New environment (local folder, create one, choose where)</p></div><div><img src="${img(`look-${pad(i + 1)}-import.png`)}"><p class="cap">Import from Claude Code or Codex, and export</p></div></div></div>`).join("")}
<div class="pg"><div class="k">The 10 menus</div><h2>Every page in Omnex, organized ten ways</h2><div class="mg">${LOOKS.menus.map((m, i) => `<div class="mc"><div class="im"><img src="${img(`menu-${pad(i + 1)}.png`)}"></div><b>${i + 1}. ${esc(m.name)}</b><span class="m">${esc(m.how)}</span></div>`).join("")}</div></div>`;
const p2 = await browser.newPage();
await p2.setContent(html, { waitUntil: "load" });
await p2.evaluate(() => document.fonts.ready);
const pdf = path.join(root, "docs/Omnex_Code_Page_Looks.pdf");
await p2.pdf({ path: pdf, width: "297mm", height: "210mm", printBackground: true });
await browser.close();
console.log("Wrote", fs.readdirSync(out).length, "images and", pdf);
