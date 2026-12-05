// Builds the 20 feature-idea screens (img/NN-slug.png, 1600 x 1000) and docs/Omnex_20_Feature_Ideas.pdf.
// Deterministic, no network: a tiny static server on 127.0.0.1 (first free port above 4180) serves docs/,
// headless Microsoft Edge (playwright-core) renders the screens and prints the PDF, then the server stops.
//   PLAYWRIGHT_CORE=<path to playwright-core> node docs/feature-ideas-20/build.mjs
//   ONLY=3,7 renders just those screens. SKIP_PDF=1 skips the PDF.
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { IDEAS, AREAS, EFFORT } from "./ideas.mjs";
import { SCREENS, renderScreen } from "./screens.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const docsDir = path.resolve(here, "..");
const root = path.resolve(here, "../..");
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const pad = (n) => String(n).padStart(2, "0");
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const only = process.env.ONLY ? process.env.ONLY.split(",").map(Number) : null;

// ---------- checks ----------
const key = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
if (IDEAS.length !== 20) throw new Error(`Expected 20 ideas, got ${IDEAS.length}`);
if (new Set(IDEAS.map((x) => x.slug)).size !== 20 || new Set(IDEAS.map((x) => key(x.title))).size !== 20) throw new Error("Duplicate slug or title");
for (const x of IDEAS) {
  if (!SCREENS[x.slug]) throw new Error(`No screen for ${x.slug}`);
  if (!EFFORT[x.effort]) throw new Error(`Bad effort on ${x.slug}`);
  if (!AREAS.includes(x.area)) throw new Error(`Bad area on ${x.slug}`);
  const n = x.what.split(/(?<=[.!?])\s+(?=[A-Z])/).length;
  if (n < 2 || n > 4) throw new Error(`${x.slug}: "what" has ${n} sentences (2–4 wanted)`);
  for (const f of ["line", "where", "builds"]) if (!x[f]) throw new Error(`${x.slug}: missing ${f}`);
}
// Not a repeat of an existing idea list or a roadmap feature (by name).
const taken = new Map();
const { CATEGORIES } = await import(new URL("../ideas-next-200/ideas.mjs", import.meta.url));
CATEGORIES.forEach((c) => c.ideas.forEach((i) => taken.set(key(i[0]), "ideas-next-200")));
Object.values(JSON.parse(fs.readFileSync(path.join(docsDir, "roadmap.json"), "utf8")).features).forEach((f) => taken.set(key(f[0]), "roadmap.json"));
for (const x of IDEAS) if (taken.has(key(x.title))) throw new Error(`${x.title} repeats ${taken.get(key(x.title))}`);
// Mock data only.
const pages = IDEAS.map((x, i) => ({ ...x, n: i + 1, file: `${pad(i + 1)}-${x.slug}` }));
const html = Object.fromEntries(pages.map((p) => [p.slug, renderScreen(p)]));
// Mock data only: no email addresses and no Windows user folders in any screen.
for (const p of pages) {
  if (/[\w.+-]+@[\w-]+\.[a-z]{2,}/i.test(html[p.slug])) throw new Error(`${p.slug}: email address in mock data`);
  if (/C:\\\\?Users\\\\?/i.test(html[p.slug])) throw new Error(`${p.slug}: user folder in mock data`);
}

// ---------- pages ----------
const pageDir = path.join(here, "pages");
const imgDir = path.join(here, "img");
fs.mkdirSync(pageDir, { recursive: true });
fs.mkdirSync(imgDir, { recursive: true });
for (const p of pages) fs.writeFileSync(path.join(pageDir, `${p.file}.html`), html[p.slug]);

// ---------- static server (docs/ only, read-only) ----------
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".png": "image/png", ".woff2": "font/woff2" };
const freePort = (p) => new Promise((ok) => { const s = net.createServer().once("error", () => ok(freePort(p + 1))).once("listening", () => s.close(() => ok(p))).listen(p, "127.0.0.1"); });
const port = await freePort(4181);
const server = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url || "/").split("?")[0]);
  const file = path.normalize(path.join(docsDir, url));
  if (!file.startsWith(docsDir)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end("Not found"); }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
    res.end(data);
  });
});
await new Promise((ok) => server.listen(port, "127.0.0.1", ok));
const BASE = `http://127.0.0.1:${port}`;
console.log(`serving docs/ on ${BASE}`);

const browser = await chromium.launch({ channel: "msedge" });
try {
  // ---------- screens ----------
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
  const warnings = [];
  for (const p of pages) {
    if (only && !only.includes(p.n)) continue;
    await page.goto(`${BASE}/feature-ideas-20/pages/${p.file}.html`, { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(60);
    // Layout check: text cut off by its box, or anything poking past the screen edge.
    const issues = await page.evaluate(() => {
      const out = [];
      for (const el of document.querySelectorAll("body *")) {
        const cs = getComputedStyle(el);
        if (cs.display === "none" || cs.visibility === "hidden") continue;
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        const txt = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
        if (txt && (r.right > 1601 || r.bottom > 1001)) out.push(`off-screen: <${el.tagName.toLowerCase()} class="${el.className}"> "${el.textContent.trim().slice(0, 40)}"`);
        const clip = cs.overflow === "hidden" || cs.overflowX === "hidden" || cs.overflowY === "hidden";
        if (clip && txt && cs.textOverflow !== "ellipsis" && (el.scrollWidth > el.clientWidth + 2 || el.scrollHeight > el.clientHeight + 2)) out.push(`clipped: <${el.tagName.toLowerCase()} class="${el.className}"> "${el.textContent.trim().slice(0, 40)}"`);
        if (["tx", "xp-b", "cl-card", "pbody", "dlg-b", "list"].some((c) => el.classList.contains(c)) && el.scrollHeight > el.clientHeight + 2) out.push(`overflow: .${[...el.classList].join(".")} by ${el.scrollHeight - el.clientHeight}px`);
      }
      return out.slice(0, 12);
    });
    if (issues.length) warnings.push(`${p.file}:\n  ${issues.join("\n  ")}`);
    await page.screenshot({ path: path.join(imgDir, `${p.file}.png`) });
    console.log(`rendered img/${p.file}.png`);
  }
  if (warnings.length) console.log(`\nLayout warnings:\n${warnings.join("\n")}`);
  else console.log("No layout warnings.");

  // ---------- PDF (letter landscape) ----------
  if (!process.env.SKIP_PDF) {
    const img = (f) => `data:image/png;base64,${fs.readFileSync(path.join(imgDir, `${f}.png`)).toString("base64")}`;
    const font = (w) => `@font-face{font-family:PJS;font-weight:${w};src:url(data:font/woff2;base64,${fs.readFileSync(path.join(docsDir, `code-page-looks/fonts/pjs-${w}.woff2`)).toString("base64")})}`;
    const logo = `data:image/png;base64,${fs.readFileSync(path.join(root, "src/assets/omnex-logo.png")).toString("base64")}`;
    const dots = (e) => `<span class="eff">${[1, 2, 3].map((k) => `<i class="${k <= { S: 1, M: 2, L: 3 }[e] ? "on" : ""}"></i>`).join("")}<em>${EFFORT[e]}</em></span>`;
    const count = (e) => pages.filter((p) => p.effort === e).length;
    const css = `${[400, 500, 600, 700].map(font).join("")}
@page{size:11in 8.5in;margin:0}*{box-sizing:border-box;margin:0;padding:0}
body{font-family:PJS,"Segoe UI",sans-serif;color:#1d1b22;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.pg{width:11in;height:8.5in;position:relative;overflow:hidden;page-break-after:always;background:#fbfaf8;padding:.38in .5in .4in}
.k{font-size:8.5px;letter-spacing:2.2px;font-weight:700;text-transform:uppercase;color:#6d3fd9}
.mut{color:#6b6676}
.foot{position:absolute;left:.5in;right:.5in;bottom:.22in;display:flex;justify-content:space-between;font-size:8px;color:#9a95a3;border-top:1px solid #e7e4ec;padding-top:5px}
.eff{display:inline-flex;align-items:center;gap:3px}.eff i{width:6px;height:6px;border-radius:50%;background:#dcd8e3}.eff i.on{background:#6d3fd9}.eff em{font-style:normal;font-size:9px;color:#6b6676;margin-left:5px}
/* cover */
.cover{background:linear-gradient(150deg,#ffffff 0%,#f6f2fd 60%,#efe8fc 100%);display:flex;gap:.45in;padding:.6in .55in}
.cv-l{width:3.7in;flex:none;display:flex;flex-direction:column}
.cv-l img.lg{width:58px;height:58px;object-fit:contain}
.cv-l h1{font-size:40px;line-height:1.05;font-weight:700;letter-spacing:-1px;margin-top:1.1in}
.cv-l h1 span{color:#6d3fd9}
.cv-l .sub{font-size:12.5px;line-height:1.55;color:#4a4553;margin-top:14px}
.stats{display:flex;gap:22px;margin-top:26px}.stats div{border-left:2px solid #6d3fd9;padding-left:10px}.stats b{display:block;font-size:22px;font-weight:700}.stats span{font-size:9px;color:#6b6676}
.cv-l .fine{margin-top:auto;font-size:8.5px;line-height:1.5;color:#7a7484}
.mosaic{flex:1;display:grid;grid-template-columns:repeat(4,1fr);gap:8px;align-content:center}
.mosaic div{border-radius:5px;overflow:hidden;border:1px solid #d9d4e3;box-shadow:0 3px 10px rgba(40,20,80,.10);background:#111}
.mosaic img{width:100%;display:block}
/* index */
.ix-h{display:flex;align-items:baseline;gap:14px}.ix-h h2{font-size:24px;font-weight:700;letter-spacing:-.4px}
.ix{display:grid;grid-template-columns:1fr 1fr;grid-auto-flow:column;grid-template-rows:repeat(10,.655in);gap:.055in .3in;margin-top:.14in}
.ixc{display:flex;gap:10px;align-items:center;border-bottom:1px solid #ebe8f0;padding-bottom:.04in;min-width:0}
.ixc img{width:.98in;border-radius:4px;border:1px solid #d9d4e3;display:block;flex:none}
.ixc .n{font-weight:700;color:#6d3fd9;font-size:13px;width:.26in;flex:none}
.ixc .tx{min-width:0;display:flex;flex-direction:column;gap:1px}
.ixc .ar{font-size:7px;letter-spacing:1.3px;text-transform:uppercase;color:#8a8594;font-weight:700}
.ixc b{font-size:10.6px}
.ixc .ln{font-size:8.8px;color:#4a4553;line-height:1.35}
.ixc .wh{font-size:8px;color:#8a8594}
/* idea pages */
.ih{display:flex;justify-content:space-between;align-items:center;height:.22in}
.shot{margin:.08in auto 0;width:9.4in;border-radius:7px;overflow:hidden;border:1px solid #d6d1df;box-shadow:0 6px 20px rgba(30,20,60,.14);background:#111}
.shot img{width:100%;display:block}
.desc{display:flex;gap:.35in;margin:.16in .3in 0}
.dl{flex:1;min-width:0}
.dl h2{font-size:20px;font-weight:700;letter-spacing:-.3px;display:flex;align-items:baseline;gap:9px}
.dl h2 span{color:#6d3fd9;font-size:13px}
.dl p{font-size:10.6px;line-height:1.55;color:#36323e;margin-top:5px}
.dr{width:2.85in;flex:none;display:flex;flex-direction:column;gap:7px;border-left:1px solid #e3dfe9;padding-left:.2in;padding-top:3px}
.dr .lb{font-size:7.5px;letter-spacing:1.5px;text-transform:uppercase;color:#8a8594;font-weight:700}
.dr .vl{font-size:9.8px;line-height:1.45;color:#2a2731;margin-top:1px}`;
    let no = 0;
    const foot = () => `<div class="foot"><span>Omnex · 20 feature ideas · December 2026 · ideas, not commitments · mock data only</span><span>${++no}</span></div>`;
    const out = [];
    no++;
    out.push(`<div class="pg cover"><div class="cv-l"><img class="lg" src="${logo}"><div class="k" style="margin-top:14px">Feature ideas · December 2026</div>
      <h1>20 new features,<br>shown <span>in Omnex</span></h1>
      <p class="sub">Each idea is drawn into a real Omnex screen: the Carbon Pro look, the Split Panel side panel with the Menu button on Chat and Code, and the Carbon Pro sidebar on every other page. A short description follows each picture.</p>
      <div class="stats"><div><b>20</b><span>ideas</span></div><div><b>${count("S")}</b><span>small</span></div><div><b>${count("M")}</b><span>medium</span></div><div><b>${count("L")}</b><span>large</span></div></div>
      <p class="fine">None of these repeats the 200 ideas list, a roadmap.json feature, the complete-dashboard plan or the 5.11 Chrome update. Screens use mock data. The profile is Alex.</p></div>
      <div class="mosaic">${pages.map((p) => `<div><img src="${img(p.file)}"></div>`).join("")}</div></div>`);
    out.push(`<div class="pg"><div class="ix-h"><div class="k">Index</div><h2>The 20 ideas at a glance</h2></div>
      <div class="ix">${pages.map((p) => `<div class="ixc"><span class="n">${pad(p.n)}</span><img src="${img(p.file)}"><div class="tx"><span class="ar">${esc(p.area)} · effort ${p.effort}</span><b>${esc(p.title)}</b><span class="ln">${esc(p.line)}</span><span class="wh">${esc(p.where)}</span></div></div>`).join("")}</div>${foot()}</div>`);
    for (const p of pages) {
      out.push(`<div class="pg"><div class="ih"><span class="k">Idea ${pad(p.n)} of 20 · ${esc(p.area)}</span><span class="mut" style="font-size:8.5px">Omnex · 20 feature ideas</span></div>
        <div class="shot"><img src="${img(p.file)}"></div>
        <div class="desc"><div class="dl"><h2><span>${pad(p.n)}</span>${esc(p.title)}</h2><p>${esc(p.what)}</p></div>
        <div class="dr"><div><div class="lb">Where it lives</div><div class="vl">${esc(p.where)}</div></div><div><div class="lb">Builds on</div><div class="vl">${esc(p.builds)}</div></div><div><div class="lb">Effort</div><div class="vl">${dots(p.effort)}</div></div></div></div>${foot()}</div>`);
    }
    const pdfPage = await browser.newPage();
    await pdfPage.setContent(`<!doctype html><html><head><meta charset="utf-8"><title>Omnex: 20 feature ideas</title><style>${css}</style></head><body>${out.join("")}</body></html>`, { waitUntil: "load" });
    await pdfPage.evaluate(() => document.fonts.ready);
    const pdf = path.join(docsDir, "Omnex_20_Feature_Ideas.pdf");
    await pdfPage.pdf({ path: pdf, width: "11in", height: "8.5in", printBackground: true });
    if (process.env.PDF_PREVIEW) {
      // Optional: PNG previews of the PDF pages for checking the layout.
      const pv = path.join(process.env.PDF_PREVIEW);
      fs.mkdirSync(pv, { recursive: true });
      await pdfPage.setViewportSize({ width: 1056, height: 816 });
      await pdfPage.emulateMedia({ media: "print" });
      const n = await pdfPage.evaluate(() => document.querySelectorAll(".pg").length);
      for (let i = 0; i < n; i++) {
        await pdfPage.evaluate((k) => document.querySelectorAll(".pg")[k].scrollIntoView(), i);
        const el = (await pdfPage.$$(".pg"))[i];
        await el.screenshot({ path: path.join(pv, `pdf-${pad(i + 1)}.png`) });
      }
    }
    console.log(`wrote ${path.relative(root, pdf)} (${out.length} pages)`);
  }
} finally {
  await browser.close();
  server.close();
}
