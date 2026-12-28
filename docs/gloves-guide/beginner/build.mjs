// Builds docs/Omnex_Beginner_Glove_Guide.pdf from parts/*.html (headless Edge via playwright-core), the same way
// docs/gloves-guide/build.mjs builds the Smart Glove Guide. This guide covers ONE no-solder test glove: an ESP32
// 30-pin DevKit, five RV097NS B10K dials on badge reels, jumper wires and a mini breadboard. The pages must match
// the firmware (docs/gloves/firmware), Settings → Gloves (src/components/gloves) and docs/gloves/BUILD.md.
// Run: PLAYWRIGHT_CORE=<path to playwright-core> node docs/gloves-guide/beginner/build.mjs [--png <dir>]
// Two passes: the first PDF finds the page of each <h2 id>/<h3 id>, the second fills the table of contents.
// --png <dir> renders every page to a PNG for a layout check (keep that folder outside the repo).
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath, pathToFileURL } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../../..");
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const OUT = path.join(root, "docs", "Omnex_Beginner_Glove_Guide.pdf");
const pngDir = process.argv.includes("--png") ? process.argv[process.argv.indexOf("--png") + 1] : null;
const TMP = process.env.TEMP || process.env.TMP || here;
const TITLE = "Omnex Beginner Glove Guide";

// ---------- the document ----------
const css = fs.readFileSync(path.join(here, "..", "style.css"), "utf8") + "\n" + fs.readFileSync(path.join(here, "beginner.css"), "utf8");
const parts = fs.readdirSync(path.join(here, "parts")).filter((f) => f.endsWith(".html")).sort();
let body = parts.map((f) => fs.readFileSync(path.join(here, "parts", f), "utf8")).join("\n");
// Shorthand tags turn into HTML spans, which break an SVG: they must stay outside <svg> blocks.
for (const m of body.matchAll(/<svg[\s\S]*?<\/svg>/g)) if (/\{[A-Z]+\}/.test(m[0])) console.log("A {TAG} sits inside an SVG:", m[0].match(/\{[A-Z]+\}/)[0], "near", m[0].slice(0, 80));
// Shorthand tags used in the parts.
body = body
  .replaceAll("{EST}", '<span class="est">Estimate</span>')
  .replaceAll("{HW}", '<span class="nt">Not tried on a real glove yet</span>')
  .replaceAll("{INF}", '<span class="inf2">Inference</span>')
  .replaceAll("{ASSUME}", '<span class="inf2">Assumption</span>')
  .replaceAll("{DL}", '<span class="dl">Download: ask first</span>')
  .replaceAll("{CB}", '<span class="cb"></span>');

// Pass 1 puts an invisible marker ("QQ<id>QQ") in each heading so its page can be found exactly.
const marked = (html) => html.replace(/<h([23]) id="([\w-]+)">/g, (m, n, id) => `${m}<span style="font-size:1px;color:transparent">QQ${id.replace(/-/g, "")}QQ</span>`);
const page = (toc, mark = false) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${TITLE}</title><style>${css}</style></head><body>
${(mark ? marked(body) : body).replace(/<span class="pg" data-pg="([\w-]+)">[^<]*<\/span>/g, (_, id) => `<span class="pg" data-pg="${id}">${toc[id] ?? "&nbsp;&nbsp;"}</span>`)}
</body></html>`;

const footer = `<div style="width:100%;font-family:Segoe UI,Arial,sans-serif;font-size:7.5px;color:#7a8090;padding:0 0.55in;display:flex;justify-content:space-between"><span>${TITLE} &middot; one no-solder test glove &middot; December 2026</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`;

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

// pdfjs from this checkout, or from the main checkout when this runs in a git worktree without node_modules.
const pdfjsPath = [root, path.resolve(root, "../../..")].map((r) => path.join(r, "node_modules/pdfjs-dist/legacy/build/pdf.mjs")).find((f) => fs.existsSync(f));
const pdfjs = await import(pathToFileURL(pdfjsPath).href);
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
const first = path.join(TMP, "omnex-beginner-glove-pass1.pdf");
await print(page({}, true), first);
const heads = [...body.matchAll(/<h[23] id="([\w-]+)">([\s\S]*?)<\/h[23]>/g)].map((m) => ({ id: m[1], text: m[2].replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&[a-z]+;/g, " ").replace(/\s+/g, " ").trim() }));
const { out: t1 } = await pagesText(first);
const toc = {};
const norm = (s) => s.replace(/[^A-Za-z0-9]/g, "").toLowerCase();
// The contents can run onto page 2: skip each of the first pages that lists five or more headings (the build
// overview table later lists the step names too, so only the first 3 pages count).
const keys = heads.map((h) => norm(h.text).slice(0, 40));
let tocLast = 0;
t1.slice(0, 3).forEach((t, i) => { if (keys.filter((k) => norm(t).includes(k)).length >= 5) tocLast = Math.max(tocLast, i); });
for (const h of heads) {
  const key = norm(h.text).slice(0, 40);
  const mk = `QQ${h.id.replace(/-/g, "")}QQ`;
  let idx = t1.findIndex((t) => t.replace(/\s+/g, "").includes(mk));
  if (idx < 0) idx = t1.findIndex((t, i) => i > tocLast && norm(t).includes(key));
  toc[h.id] = idx >= 0 ? String(idx + 1) : "?";
}
// Pass 2.
await print(page(toc), OUT);
const { doc, out: t2 } = await pagesText(OUT);
console.log(`PDF: ${OUT}\nPages: ${doc.numPages}`);
console.log("TOC:", heads.map((h) => `${h.text.slice(0, 50)} -> ${toc[h.id]}`).join("\n     "));
const blank = t2.map((t, i) => (t.replace(/Omnex Beginner Glove Guide · one no-solder test glove · December 2026 Page \d+ of \d+/, "").trim().length < 40 ? i + 1 : 0)).filter(Boolean);
if (blank.length) console.log("Nearly blank pages:", blank.join(", "));
// Privacy check: no e-mail addresses or "@" handles in the text.
const at = t2.flatMap((t, i) => (t.includes("@") ? [i + 1] : []));
if (at.length) console.log('"@" found on pages:', at.join(", "));
if (/BLUF/.test(t2.join(" "))) console.log('The word "BLUF" appears in the text.');
const missing = Object.entries(toc).filter(([, v]) => v === "?").map(([k]) => k);
if (missing.length) console.log("Headings not found for the contents:", missing.join(", "));

if (pngDir) {
  fs.mkdirSync(pngDir, { recursive: true });
  for (const f of fs.readdirSync(pngDir)) if (/^p\d+\.png$/.test(f)) fs.unlinkSync(path.join(pngDir, f));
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
