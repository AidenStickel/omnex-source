// Builds docs/Omnex_Whats_New_Dec_27.pdf from parts/*.html (headless Edge via playwright-core), the same way
// docs/whats-new-dec26-pm/build.mjs does. Pictures, if any, are linked from docs/companion-commands-guide/img/ .
// Run: PLAYWRIGHT_CORE=<path to playwright-core> node docs/whats-new-dec27/build.mjs [--png <dir>]
// Two passes: the first PDF finds the page of each <h2 id>, the second fills the table of contents.
// Temporary files go to G:\OmnexWork\tmp when that drive exists (never C:).
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath, pathToFileURL } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const OUT = path.join(root, "docs", "Omnex_Whats_New_Dec_27.pdf");
const pngDir = process.argv.includes("--png") ? process.argv[process.argv.indexOf("--png") + 1] : null;
const TMP = fs.existsSync("G:\\OmnexWork") ? "G:\\OmnexWork\\tmp" : here;
fs.mkdirSync(TMP, { recursive: true });
const TITLE = "Omnex: What's New, December 27, 2026";

// ---------- the document ----------
const css = fs.readFileSync(path.join(here, "style.css"), "utf8");
const parts = fs.readdirSync(path.join(here, "parts")).filter((f) => f.endsWith(".html")).sort();
let body = parts.map((f) => fs.readFileSync(path.join(here, "parts", f), "utf8")).join("\n");
// Shorthand: {A:state} → the animation badge; {ON} → "companion on only"; {DEF:x} → a default badge.
body = body
  .replace(/\{A:([\w]+)\}/g, '<span class="an">$1</span>')
  .replace(/\{DEF:([^}]+)\}/g, '<span class="def">default: $1</span>')
  .replaceAll("{NV}", '<span class="nv">not verified live</span>')
  .replaceAll("{ON}", '<span class="on">companion on only</span>')
  .replaceAll("{NET}", '<span class="net">internet once</span>')
  .replaceAll("{INF}", '<span class="inf">inference</span>')
  // Status badges for this document.
  .replaceAll("{MRG}", '<span class="st live">Merged, not published</span>')
  .replaceAll("{LIVE}", '<span class="st live">Live in test copy</span>')
  .replaceAll("{BUILD}", '<span class="st build">Being built</span>')
  .replaceAll("{PLAN}", '<span class="st plan">Planned</span>')
  .replaceAll("{DONE}", '<span class="st done">Done</span>')
  .replaceAll("{APK}", '<span class="st apk">Test APK built</span>')
  .replaceAll("{D25}", '<span class="day d25">Dec 25</span>')
  .replaceAll("{D26}", '<span class="day d26">Dec 26</span>')
  .replaceAll("{MEAS}", '<span class="meas">measured</span>')
  .replace(/\{CRT:([\w-]+)\}/g, '<img class="crt" src="../companion-commands-guide/img/crt-$1.png" alt="CRT Bot $1">');

const page = (toc) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${TITLE}</title><style>${css}</style></head><body>
${body.replace(/<span class="pg" data-pg="([\w-]+)">[^<]*<\/span>/g, (_, id) => `<span class="pg" data-pg="${id}">${toc[id] ?? "&nbsp;&nbsp;"}</span>`)}
</body></html>`;

const footer = `<div style="width:100%;font-family:Segoe UI,Arial,sans-serif;font-size:7.5px;color:#7a8090;padding:0 0.55in;display:flex;justify-content:space-between"><span>${TITLE}</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`;

const browser = await chromium.launch({ channel: "msedge" });
const print = async (html, file) => {
  const htmlFile = path.join(here, "index.html");
  fs.writeFileSync(htmlFile, html);
  const p = await browser.newPage();
  await p.goto(pathToFileURL(htmlFile).href, { waitUntil: "load" });
  await p.evaluate(() => document.fonts.ready);
  await p.pdf({ path: file, format: "Letter", printBackground: true, displayHeaderFooter: true, headerTemplate: "<span></span>", footerTemplate: footer, margin: { top: "0.5in", bottom: "0.6in", left: "0.55in", right: "0.55in" } });
  await p.close();
};

const pdfjs = await import(pathToFileURL(path.join(root, "node_modules/pdfjs-dist/legacy/build/pdf.mjs")).href);
const pagesText = async (file) => {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(file)) }).promise;
  const out = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    out.push(tc.items.map((t) => t.str).join(" ").replace(/\s+/g, " "));
  }
  return { doc, out };
};

// Pass 1.
const first = path.join(TMP, "omnex-whats-new-dec27-pass1.pdf");
await print(page({}), first);
const heads = [...body.matchAll(/<h2 id="([\w-]+)">([\s\S]*?)<\/h2>/g)].map((m) => ({ id: m[1], text: m[2].replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&[a-z]+;/g, " ").replace(/\s+/g, " ").trim() }));
const { out: t1 } = await pagesText(first);
const toc = {};
const norm = (s) => s.replace(/[^A-Za-z0-9]/g, "").toLowerCase();
// The contents can run onto page 2: skip every page that lists five or more headings.
const keys = heads.map((h) => norm(h.text).slice(0, 40));
let tocLast = 0;
t1.forEach((t, i) => { if (keys.filter((k) => norm(t).includes(k)).length >= 5) tocLast = Math.max(tocLast, i); });
for (const h of heads) {
  const key = norm(h.text).slice(0, 40);
  const idx = t1.findIndex((t, i) => i > tocLast && norm(t).includes(key));
  toc[h.id] = idx >= 0 ? String(idx + 1) : "?";
}
// Pass 2.
await print(page(toc), OUT);
const { doc, out: t2 } = await pagesText(OUT);
console.log(`PDF: ${OUT}\nPages: ${doc.numPages}`);
console.log("TOC:", heads.map((h) => `${h.text.slice(0, 50)} -> ${toc[h.id]}`).join("\n     "));
const blank = t2.map((t, i) => (t.replace(new RegExp(`${TITLE} Page \\d+ of \\d+`), "").trim().length < 40 ? i + 1 : 0)).filter(Boolean);
if (blank.length) console.log("Nearly blank pages:", blank.join(", "));
// Privacy check: no e-mail addresses and no "@" handles in the text.
const mail = t2.flatMap((t, i) => (/@/.test(t) ? [i + 1] : []));
if (mail.length) console.log("Text with @ on pages:", mail.join(", "));

if (pngDir) {
  fs.mkdirSync(pngDir, { recursive: true });
  for (let i = 1; i <= doc.numPages; i++) {
    const pg = await doc.getPage(i);
    const vp = pg.getViewport({ scale: 1.25 });
    const { canvas, context } = doc.canvasFactory.create(Math.ceil(vp.width), Math.ceil(vp.height));
    await pg.render({ canvasContext: context, viewport: vp, canvas }).promise;
    fs.writeFileSync(path.join(pngDir, `p${String(i).padStart(2, "0")}.png`), canvas.toBuffer("image/png"));
  }
  console.log("PNG pages in", pngDir);
}
await browser.close();
fs.rmSync(first, { force: true });
