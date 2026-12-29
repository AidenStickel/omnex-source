// Builds docs/Omnex_Complete_Index.pdf: the written chapters (parts/*.html), the glossary (glossary/*.json) and the
// lists the generator wrote (data/*.json), printed by headless Edge through playwright-core like the other guides.
// Run:  node docs/omnex-index/generate.mjs
//       PLAYWRIGHT_CORE=<path to playwright-core> node docs/omnex-index/build.mjs [--png <dir> [--pages 1,5,20]]
// Every contents line, glossary link, index entry, citation and cross-reference is an <a href="#id">; Edge keeps them
// as internal PDF links. Page numbers: print once, read the page of every link target from the PDF's named
// destinations (pdf.js), fill the numbers in and print again, until the numbers stop moving.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mustExplain, slug } from "./collect.mjs";
import { indexGlossary, loadGlossary } from "./glossary.mjs";
import { anchors, esc, glossaryHtml, listsHtml, topicIndexHtml } from "./render.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const OUT = path.join(root, "docs", "Omnex_Complete_Index.pdf");
const arg = (n) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : null);
const pngDir = arg("--png");
const pngPages = arg("--pages");
const TMP = process.env.TEMP || process.env.TMP || here;
const TITLE = "Omnex Complete Index";
const warn = [];

// ---------- data ----------
const J = (f) => JSON.parse(fs.readFileSync(path.join(here, "data", f), "utf8"));
const g = J("gestures.json"), fl = J("files.json"), pa = J("pages.json"), rm = J("roadmap.json"), vs = J("versions.json");
const d = {
  phrases: J("voice-phrases.json"), actions: J("voice-actions.json"), settings: J("settings.json"),
  gestures: g.gestures, gestureActions: g.actions, gestureContexts: g.contexts, tauri: J("tauri-commands.json"),
  events: J("events.json"), ports: J("ports.json"), files: fl.appData, storage: fl.browserStorage, pages: pa.pages, places: pa.places,
  models: J("models.json"), roadmapReleases: rm.releases, roadmapFeatures: rm.features, versions: vs.versions,
};
const counts = J("counts.json");
const terms = loadGlossary();
const items = mustExplain(d);
const { owner } = indexGlossary(terms, items);
const anc = anchors(d);

// ---------- written parts ----------
const termByName = new Map();
for (const t of terms) {
  for (const k of [t.term, t.term.replace(/\s*\(.*\)\s*$/, ""), t.id]) if (!termByName.has(k.toLowerCase())) termByName.set(k.toLowerCase(), t);
}
const parts = fs.readdirSync(path.join(here, "parts")).filter((f) => f.endsWith(".html")).sort();
const tokens = (s) => s
  .replace(/\{g:([^}]+)\}/g, (_, name) => {
    const t = termByName.get(name.trim().toLowerCase()) || termByName.get(slug(name));
    if (!t) { warn.push(`No glossary term for {g:${name}}`); return name; }
    return `<a class="gl" href="#g-${t.id}">${name}</a>`;
  })
  .replaceAll("{NT}", '<span class="nt">Not tested on real hardware</span>')
  .replaceAll("{INF}", '<span class="inf2">Inference</span>')
  .replaceAll("{ASSUME}", '<span class="inf2">Assumption</span>')
  .replaceAll("{MEAS}", '<span class="meas">Measured</span>');
const part = (f) => tokens(fs.readFileSync(path.join(here, "parts", f), "utf8"));
const before = parts.filter((f) => f < "50"), after = parts.filter((f) => f >= "50");
const glossary = glossaryHtml(terms, d, anc, items);
const lists = listsHtml(d, terms, owner, anc.rows);
let body = [...before.map(part), glossary, lists, ...after.map(part), topicIndexHtml(terms)].join("\n");

// ---------- citations (IEEE numbers in order of first use) ----------
const refs = {};
for (const f of fs.readdirSync(path.join(here, "refs")).filter((n) => n.endsWith(".json")).sort()) Object.assign(refs, JSON.parse(fs.readFileSync(path.join(here, "refs", f), "utf8")));
// Keys with the same reference text share one number.
const order = [];
const textNo = new Map();
body = body.replace(/\{cite:([\w.-]+)\}/g, (_, k) => {
  if (!refs[k]) { warn.push(`Missing reference ${k}`); return "[?]"; }
  const norm = refs[k].replace(/\s+/g, " ").trim().toLowerCase();
  let n = textNo.get(norm);
  if (!n) { order.push(k); n = order.length; textNo.set(norm, n); }
  return `<a class="cite" href="#ref-${n}">[${n}]</a>`;
}).replace(/<\/a><a class="cite"/g, '</a>, <a class="cite"');
body += `<section><h2 id="references" class="nonum">References</h2><p class="small">Source files are in the Omnex repository (branch overhaul). Line numbers change as the code changes. Style: IEEE [${order.indexOf("core-ieee") + 1 || "—"}].</p><div class="refs">${order.map((k, i) => `<p id="ref-${i + 1}">[${i + 1}] ${esc(refs[k]).replace(/&#123;|&#125;/g, "")}</p>`).join("")}</div></section>`;
if (!textNo.has(refs["core-ieee"].replace(/\s+/g, " ").trim().toLowerCase())) { order.push("core-ieee"); body = body.replace("Style: IEEE [—]", `Style: IEEE [${order.length}]`).replace(/<\/div><\/section>$/, `<p id="ref-${order.length}">[${order.length}] ${esc(refs["core-ieee"])}</p></div></section>`); }

// ---------- chapter numbers and contents ----------
let chap = 0;
body = body.replace(/<h2 id="([\w-]+)"( class="([^"]*)")?>/g, (m, id, _c, cls = "") => (/notoc|nonum/.test(cls) ? m : `${m}${++chap}. `));
const plain = (h) => h.replace(/<span class="cnt">[\s\S]*?<\/span>/g, "").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&#123;/g, "{").replace(/&#125;/g, "}").replace(/\s+/g, " ").trim();
const heads = [...body.matchAll(/<(h2|h3) id="([\w-]+)"(?: class="([^"]*)")?>([\s\S]*?)<\/\1>/g)].filter((m) => !/notoc/.test(m[3] || "")).map((m) => ({ lvl: m[1], id: m[2], text: plain(m[4]) }));
const toc = heads.map((h) => `<div class="${h.lvl === "h2" ? "h2" : "sub"}"><a href="#${h.id}">${esc(h.text)}</a><span class="dots"></span><span class="pg" data-pg="${h.id}"></span></div>`).join("");
const rows = d.phrases.length + d.actions.length + d.settings.length + d.gestures.length + d.gestureActions.length + d.tauri.length + d.events.length + d.ports.length + d.files.length + d.storage.length + d.pages.length + d.models.length + d.roadmapFeatures.length + d.versions.length;
const kpi = (n, t, id) => `<a class="kpi" href="#${id}"><b>${n}</b><span>${t}</span></a>`;
const kpis = [kpi(d.phrases.length, "voice phrase entries", "tbl-voice"), kpi(d.settings.length, "settings", "tbl-settings"), kpi(d.tauri.length, "Tauri commands", "tbl-tauri"), kpi(terms.length, "glossary terms", "glossary"), kpi(d.actions.length, "voice actions", "tbl-actions"), kpi(d.gestures.length + d.gestureActions.length, "gestures and actions", "tbl-gestures"), kpi(d.events.length, "events", "tbl-events"), kpi(d.ports.length, "ports", "tbl-ports")].join("");
const SRC = { "voice phrases": ["src/lib/voice/catalog.ts and every phrase list", "tbl-voice"], "voice actions": ["src/lib/voice/commands.ts and installed parts", "tbl-actions"], settings: ["settings.tsx, settings modules, tune/*.ts, *_KEY constants", "tbl-settings"], gestures: ["src/lib/camera/gestureList.ts", "tbl-gestures"], "gesture actions": ["src/lib/camera/gestureCfg.ts", "tbl-gesture-actions"], "Tauri commands": ["src-tauri/src/**/*.rs, handlers.rs", "tbl-tauri"], events: ["string literals in src and src-tauri", "tbl-events"], ports: ["addresses and PORT constants", "tbl-ports"], "data files": ["data_dir joins in src-tauri", "tbl-files"], "browser keys": ["omnex.* keys in src", "tbl-storage"], pages: ["src/lib/hubs.ts", "tbl-pages"], models: ["src/lib/modelCatalog.ts", "tbl-models"], "roadmap features": ["docs/roadmap.json", "tbl-roadmap-features"], versions: ["CHANGELOG.md and git tags", "tbl-versions"] };
const countRows = Object.entries(counts).map(([k, v]) => `<tr><td><a href="#${SRC[k]?.[1] || "overview"}">${esc(k)}</a></td><td class="num">${v}</td><td class="fl"><code>${esc(SRC[k]?.[0] || "")}</code></td></tr>`).join("");
const git = (...a) => { try { return execFileSync("git", a, { cwd: root, encoding: "utf8" }).trim(); } catch { return ""; } };
const day = git("log", "-1", "--format=%cs") || "2026-12-27";
const date = new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
body = body.replace("{TOC}", toc).replace("{KPIS}", kpis).replace("{COUNTS}", countRows).replace("{DATE}", date).replace("{COMMIT}", git("rev-parse", "--short", "HEAD")).replace("{TERMS}", String(terms.length)).replace("{ROWS}", rows.toLocaleString("en-US"));
const kpiCss = ".kpis a.kpi{color:inherit;display:block}";

// ---------- checks on the HTML ----------
const ids = new Set([...body.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]));
const hrefs = [...body.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]);
const broken = [...new Set(hrefs.filter((h) => !ids.has(h)))];
if (broken.length) warn.push(`Links to missing anchors (${broken.length}): ${broken.slice(0, 20).join(", ")}`);
const dupIds = [...body.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]).filter((x, i, a) => a.indexOf(x) !== i);
if (dupIds.length) warn.push(`Duplicate ids: ${[...new Set(dupIds)].slice(0, 20).join(", ")}`);
const pgIds = [...new Set([...body.matchAll(/<span class="pg" data-pg="([^"]+)"><\/span>/g)].map((m) => m[1]))];
const unlinkedPg = pgIds.filter((id) => !hrefs.includes(id));
if (unlinkedPg.length) warn.push(`Page numbers without a link to their target: ${unlinkedPg.slice(0, 10).join(", ")}`);

// ---------- print ----------
const css = fs.readFileSync(path.join(here, "style.css"), "utf8") + kpiCss;
const html = (nums) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${TITLE}</title><style>${css}</style></head><body>
${body.replace(/<span class="pg" data-pg="([^"]+)"><\/span>/g, (_, id) => `<span class="pg">${nums[id] ?? "000"}</span>`)}
</body></html>`;
const footer = `<div style="width:100%;font-family:Segoe UI,Arial,sans-serif;font-size:7.5px;color:#7a8090;padding:0 0.55in;display:flex;justify-content:space-between"><span>${TITLE} &middot; ${date}</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`;
const browser = await chromium.launch({ channel: "msedge" });
const htmlFile = path.join(TMP, "omnex-complete-index.html");
const print = async (nums, file) => {
  fs.writeFileSync(htmlFile, html(nums));
  const p = await browser.newPage();
  await p.goto(pathToFileURL(htmlFile).href, { waitUntil: "load", timeout: 300000 });
  await p.evaluate(() => document.fonts.ready);
  await p.pdf({ path: file, format: "Letter", printBackground: true, displayHeaderFooter: true, headerTemplate: "<span></span>", footerTemplate: footer, margin: { top: "0.5in", bottom: "0.6in", left: "0.55in", right: "0.55in" }, timeout: 600000 });
  await p.close();
};
const pdfjsPath = [root, path.resolve(root, "../../..")].map((r) => path.join(r, "node_modules/pdfjs-dist/legacy/build/pdf.mjs")).find((f) => fs.existsSync(f));
const pdfjs = await import(pathToFileURL(pdfjsPath).href);
const open = async (file) => pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(file)) }).promise;
/** The page (1-based) of every link target, from the PDF's named destinations. */
const destPages = async (doc) => {
  const out = {};
  for (const id of pgIds) {
    const dest = await doc.getDestination(id);
    if (dest) out[id] = String((await doc.getPageIndex(dest[0])) + 1);
  }
  return out;
};

let nums = {};
let pass = 0;
const tmpPdf = path.join(TMP, "omnex-complete-index-pass.pdf");
for (;;) {
  pass++;
  await print(nums, tmpPdf);
  const doc = await open(tmpPdf);
  const found = await destPages(doc);
  const moved = pgIds.filter((id) => found[id] !== nums[id]).length;
  console.log(`Pass ${pass}: ${doc.numPages} pages, ${moved} page numbers changed`);
  await doc.cleanup?.();
  nums = found;
  if (moved === 0 || pass >= 5) break;
}
fs.copyFileSync(tmpPdf, OUT);
const missingDest = pgIds.filter((id) => !nums[id]);
if (missingDest.length) warn.push(`No PDF destination for ${missingDest.length} targets: ${missingDest.slice(0, 10).join(", ")}`);

// ---------- checks on the PDF ----------
const doc = await open(OUT);
let internal = 0, external = 0, badDest = 0;
const text = [];
for (let i = 1; i <= doc.numPages; i++) {
  const page = await doc.getPage(i);
  for (const a of await page.getAnnotations()) {
    if (a.subtype !== "Link") continue;
    if (a.dest) { internal++; if (typeof a.dest === "string" && !(await doc.getDestination(a.dest))) badDest++; } else if (a.url) external++;
  }
  text.push((await page.getTextContent()).items.map((t) => t.str).join(" ").replace(/\s+/g, " "));
}
console.log(`PDF: ${OUT}\nPages: ${doc.numPages}\nLinks: ${internal} internal, ${external} external, ${badDest} internal links without a destination`);
console.log(`Chapters: ${heads.filter((h) => h.lvl === "h2").map((h) => `${h.text.slice(0, 40)} (p. ${nums[h.id] ?? "?"})`).join("; ")}`);
const at = text.flatMap((t, i) => (t.includes("@") ? [i + 1] : []));
if (at.length) warn.push(`"@" found on pages: ${at.join(", ")}`);
if (/BLUF/.test(text.join(" "))) warn.push('The word "BLUF" appears in the text.');
const blank = text.map((t, i) => (t.replace(/Omnex Complete Index · .*? Page \d+ of \d+/, "").trim().length < 40 ? i + 1 : 0)).filter(Boolean);
if (blank.length) warn.push(`Nearly blank pages: ${blank.join(", ")}`);
fs.writeFileSync(path.join(TMP, "omnex-complete-index-stats.json"), JSON.stringify({ pages: doc.numPages, internal, external, badDest, rows, terms: terms.length, refs: order.length }, null, 1));

if (pngDir) {
  fs.mkdirSync(pngDir, { recursive: true });
  const list = pngPages ? pngPages.split(",").map(Number) : Array.from({ length: doc.numPages }, (_, i) => i + 1);
  for (const i of list) {
    const pg = await doc.getPage(i);
    const vp = pg.getViewport({ scale: 1.3 });
    const { canvas, context } = doc.canvasFactory.create(Math.ceil(vp.width), Math.ceil(vp.height));
    await pg.render({ canvasContext: context, viewport: vp, canvas }).promise;
    fs.writeFileSync(path.join(pngDir, `p${String(i).padStart(3, "0")}.png`), canvas.toBuffer("image/png"));
  }
  console.log("PNG pages in", pngDir);
}
await browser.close();
if (warn.length) console.log("Warnings:\n  " + warn.join("\n  "));
