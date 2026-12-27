// Builds docs/Omnex_Backup_and_New_PC_Guide.pdf from parts/*.html (headless Edge via playwright-core), the same way
// docs/new-pc-setup-guide/build.mjs does.
// Run: PLAYWRIGHT_CORE=<path to playwright-core> node docs/migration-guide/build.mjs [--png <dir>]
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
const OUT = path.join(root, "docs", "Omnex_Backup_and_New_PC_Guide.pdf");
const pngDir = process.argv.includes("--png") ? process.argv[process.argv.indexOf("--png") + 1] : null;
const TMP = fs.existsSync("G:\\OmnexWork") ? "G:\\OmnexWork\\tmp" : here;
fs.mkdirSync(TMP, { recursive: true });
const TITLE = "Omnex Backup and New PC Guide";

// ---------- the document ----------
const css = fs.readFileSync(path.join(here, "style.css"), "utf8");
const parts = fs.readdirSync(path.join(here, "parts")).filter((f) => f.endsWith(".html")).sort();
let body = parts.map((f) => fs.readFileSync(path.join(here, "parts", f), "utf8")).join("\n");
// Shorthand: {INF} inference, {E} estimate, {NV} not verified, {NET} internet once, {DEF:x} a default,
// {OK} {MISS} {OPT} {OFF} the checklist's state chips.
body = body
  .replace(/\{DEF:([^}]+)\}/g, '<span class="def">default: $1</span>')
  .replaceAll("{NV}", '<span class="nv">not verified</span>')
  .replaceAll("{NET}", '<span class="net">internet once</span>')
  .replaceAll("{INF}", '<span class="inf">inference</span>')
  .replaceAll("{E}", '<span class="est">estimate</span>')
  .replaceAll("{OK}", '<span class="st ok">Ready</span>')
  .replaceAll("{MISS}", '<span class="st miss">Missing</span>')
  .replaceAll("{OPT}", '<span class="st opt">Optional</span>')
  .replaceAll("{OFF}", '<span class="st off">Not running</span>')
  .replaceAll("{MEAS}", '<span class="meas">measured</span>')
  .replaceAll("{ASM}", '<span class="inf">assumption</span>')
  .replaceAll("{DON}", '<span class="st ok">on by default</span>')
  .replaceAll("{DOFF}", '<span class="st off">off by default</span>')
  .replaceAll("{SEC}", '<span class="st miss">secret: by hand</span>');

const page = (toc) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${TITLE}</title><style>${css}</style></head><body>
${body.replace(/<span class="pg" data-pg="([\w-]+)">[^<]*<\/span>/g, (_, id) => `<span class="pg" data-pg="${id}">${toc[id] ?? "&nbsp;&nbsp;"}</span>`)}
</body></html>`;

const footer = `<div style="width:100%;font-family:Segoe UI,Arial,sans-serif;font-size:7.5px;color:#7a8090;padding:0 0.55in;display:flex;justify-content:space-between"><span>${TITLE} &middot; December 2026</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`;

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

// pdfjs-dist from this checkout, else from a parent folder's node_modules (a git worktree has none of its own).
const pdfjsPath = (() => {
  for (let d = root; ; d = path.dirname(d)) {
    const p = path.join(d, "node_modules/pdfjs-dist/legacy/build/pdf.mjs");
    if (fs.existsSync(p)) return p;
    if (path.dirname(d) === d) throw new Error("pdfjs-dist not found; run npm install");
  }
})();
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
const first = path.join(TMP, "omnex-migration-guide-pass1.pdf");
await print(page({}), first);
const heads = [...body.matchAll(/<h2 id="([\w-]+)">([\s\S]*?)<\/h2>/g)].map((m) => ({ id: m[1], text: m[2].replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&[a-z]+;/g, " ").replace(/\s+/g, " ").trim() }));
const { out: t1 } = await pagesText(first);
const toc = {};
const norm = (s) => s.replace(/[^A-Za-z0-9]/g, "").toLowerCase();
for (const h of heads) {
  const key = norm(h.text).slice(0, 40);
  const idx = t1.findIndex((t, i) => i > 0 && norm(t).includes(key));
  toc[h.id] = idx >= 0 ? String(idx + 1) : "?";
}
// Pass 2.
await print(page(toc), OUT);
const { doc, out: t2 } = await pagesText(OUT);
console.log(`PDF: ${OUT}\nPages: ${doc.numPages}`);
console.log("TOC:", heads.map((h) => `${h.text.slice(0, 50)} -> ${toc[h.id]}`).join("\n     "));
const blank = t2.map((t, i) => (t.replace(new RegExp(`${TITLE} · December 2026 Page \\d+ of \\d+`), "").trim().length < 40 ? i + 1 : 0)).filter(Boolean);
if (blank.length) console.log("Nearly blank pages:", blank.join(", "));
// Privacy check: no e-mail addresses and no "@" handles in the text. npm package scopes (@scope/name) are allowed.
const mail = t2.flatMap((t, i) => (/@(?![\w-]+\/)/.test(t) ? [i + 1] : []));
if (mail.length) console.log("Text with @ on pages:", mail.join(", "));
// No IP addresses other than 127.0.0.1, and no real tailnet names (only the your-tailnet placeholder).
const ips = t2.flatMap((t, i) => ((t.match(/\b\d{1,3}(\.\d{1,3}){3}\b/g) || []).some((ip) => ip !== "127.0.0.1") ? [i + 1] : []));
if (ips.length) console.log("IP addresses on pages:", ips.join(", "));
const tn = t2.flatMap((t, i) => ((t.match(/[\w-]+\.ts\.net/g) || []).some((n) => n !== "your-tailnet.ts.net") ? [i + 1] : []));
if (tn.length) console.log("Tailnet names on pages:", tn.join(", "));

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
