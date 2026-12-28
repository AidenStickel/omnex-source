// Builds docs/Omnex_Updates_Guide.pdf: a living guide with one chapter per Omnex update, newest first.
// Layout and look follow docs/argus-guide/build.mjs (headless Edge via playwright-core, two passes for page numbers).
//
//   PLAYWRIGHT_CORE=<path to playwright-core> node docs/updates-guide/build.mjs [--png <dir>]
//   node docs/updates-guide/build.mjs --check [parts/<file>.html ...]     (no browser; validates the sources)
//
// Sources (see HOW_TO_ADD.md):
//   updates.json   one entry per update, newest first: id, date, title, summary, part, commits, status
//   front/*.html   front matter; {TOC} and {TIMELINE} are filled in here
//   parts/*.html   one chapter body per update (8 fixed h3 sections, {REFS}, a quick-reference JSON block)
//   back/*.html    back matter; {QUICKREF} is filled in here; the References chapter is generated
// Citations: {R:path/in/repo}, {R:git:<sha>} or {R:ext:<key>} with <!-- ref: ext:<key> | IEEE text -->.
// Optional nicer titles: <!-- title: path/in/repo | Title -->. Numbers follow first use, IEEE style.
import fs from "fs";
import path from "path";
import { execSync } from "child_process";
import { createRequire } from "module";
import { fileURLToPath, pathToFileURL } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const OUT = path.join(root, "docs", "Omnex_Updates_Guide.pdf");
const argv = process.argv.slice(2);
const pngDir = argv.includes("--png") ? argv[argv.indexOf("--png") + 1] : null;
const checkMode = argv.includes("--check");
const TMP = process.env.TEMP || process.env.TMP || here;
const TITLE = "Omnex Updates Guide";

const read = (...p) => fs.readFileSync(path.join(here, ...p), "utf8");
const list = (dir) => (fs.existsSync(path.join(here, dir)) ? fs.readdirSync(path.join(here, dir)).filter((f) => f.endsWith(".html")).sort() : []);
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const MONTHS = ["Jan.", "Feb.", "Mar.", "Apr.", "May", "Jun.", "Jul.", "Aug.", "Sep.", "Oct.", "Nov.", "Dec."];
const LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const ieeeDate = (d) => { const [y, m, dd] = d.split("-").map(Number); return `${MONTHS[m - 1]} ${dd}, ${y}`; };
const longDate = (d) => { const [y, m, dd] = d.split("-").map(Number); return `${LONG[m - 1]} ${dd}, ${y}`; };
const shortDate = (d) => { const [, m, dd] = d.split("-").map(Number); return `${LONG[m - 1].slice(0, 3)} ${dd}`; };

const { updates } = JSON.parse(read("updates.json"));
const REQUIRED = ["What it is and why", "What you can do with it", "How to use it, step by step", "Every feature and what it does", "Settings and defaults", "How to test it", "Known limits and what is not verified", "References"];

// ---------- references ----------
const gitCache = new Map();
const gitInfo = (sha) => {
  if (!gitCache.has(sha)) {
    try {
      const [h, d, s] = execSync(`git log -1 --format=%h%x09%ad%x09%s --date=short ${sha}`, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim().split("\t");
      gitCache.set(sha, { h, d, s });
    } catch { gitCache.set(sha, null); }
  }
  return gitCache.get(sha);
};
const defs = {}; const titles = {};
const collectDefs = (html) => {
  for (const m of html.matchAll(/<!--\s*ref:\s*(\S+)\s*\|\s*([\s\S]*?)\s*-->/g)) defs[m[1]] ??= m[2];
  for (const m of html.matchAll(/<!--\s*title:\s*(\S+)\s*\|\s*([\s\S]*?)\s*-->/g)) titles[m[1]] ??= m[2];
};
const refProblem = (key) => {
  if (key.startsWith("git:")) return gitInfo(key.slice(4)) ? null : `unknown commit ${key}`;
  if (key.startsWith("ext:")) return defs[key] ? null : `no <!-- ref: ${key} | ... --> definition`;
  return fs.existsSync(path.join(root, key)) ? null : `missing file ${key}`;
};
const refText = (key) => {
  if (defs[key]) return defs[key];
  if (key.startsWith("git:")) {
    const g = gitInfo(key.slice(4));
    return g ? `Omnex project, &ldquo;${esc(g.s)},&rdquo; Git commit ${g.h}, Omnex source repository, branch <i>overhaul</i>, ${ieeeDate(g.d)}.` : `Unknown commit ${esc(key)}.`;
  }
  if (key.startsWith("ext:")) return `${esc(key)} (definition missing).`;
  const full = path.join(root, key);
  let title = titles[key];
  if (!title && key.endsWith(".md") && fs.existsSync(full)) {
    const h = fs.readFileSync(full, "utf8").split(/\r?\n/).find((l) => /^#\s/.test(l));
    if (h) title = esc(h.replace(/^#\s+/, "").replace(/\*\*/g, "").trim());
  }
  if (!title && key.endsWith(".pdf")) title = esc(path.basename(key, ".pdf").replace(/_/g, " "));
  if (!title) title = esc(path.basename(key));
  const kind = key.endsWith(".pdf") ? "PDF guide" : key.endsWith(".md") ? "document" : fs.existsSync(full) && fs.statSync(full).isDirectory() ? "source folder" : "source file";
  return `Omnex project, &ldquo;${title},&rdquo; ${kind} <code>${esc(key)}</code>, Omnex source repository, branch <i>overhaul</i>, Dec. 2026.`;
};
const CITE = /\{R:([^}\s]+)\}/g;

// ---------- checks ----------
const tagCount = (html, tag) => [(html.match(new RegExp(`<${tag}[\\s>]`, "g")) || []).length, (html.match(new RegExp(`</${tag}>`, "g")) || []).length];
function checkPart(file, html) {
  const problems = [];
  const h3 = [...html.matchAll(/<h3[^>]*>([\s\S]*?)<\/h3>/g)].map((m) => m[1].replace(/<[^>]+>/g, "").trim());
  let at = 0;
  for (const want of REQUIRED) {
    const i = h3.findIndex((t, k) => k >= at && t.toLowerCase().startsWith(want.toLowerCase()));
    if (i < 0) problems.push(`missing or out-of-order h3 "${want}"`); else at = i + 1;
  }
  if ((html.match(/\{REFS\}/g) || []).length !== 1) problems.push("needs exactly one {REFS}");
  const q = html.match(/<script type="application\/json" class="quick">([\s\S]*?)<\/script>/);
  if (!q) problems.push('missing <script type="application/json" class="quick">');
  else {
    try {
      const rows = JSON.parse(q[1]);
      if (!Array.isArray(rows) || !rows.length || rows.some((r) => !Array.isArray(r) || r.length !== 2)) problems.push("quick JSON must be a non-empty array of [feature, how to start]");
    } catch (e) { problems.push(`quick JSON does not parse: ${e.message}`); }
  }
  const cites = [...html.matchAll(CITE)].map((m) => m[1]);
  if (new Set(cites).size < 3) problems.push("cite at least 3 different sources");
  for (const k of new Set(cites)) { const p = refProblem(k); if (p) problems.push(p); }
  for (const t of ["table", "ul", "ol", "div", "tr", "td", "th", "h3", "h4", "b", "i", "code", "span", "pre"]) {
    const [o, c] = tagCount(html, t); if (o !== c) problems.push(`<${t}> opened ${o}, closed ${c}`);
  }
  if (/<(section|h1|h2)[\s>]/.test(html)) problems.push("parts may not contain <section>, <h1> or <h2> (the build adds them)");
  const text = html.replace(/<!--[\s\S]*?-->/g, "");
  if (text.includes("@")) problems.push('contains "@" (no e-mail addresses or handles)');
  if (/BLUF/.test(text)) problems.push('contains "BLUF"');
  if (/\{(?!R:|REFS\}|AUTO\}|NTS\}|NT\}|INF\}|ASSUME\}|MEAS\}|ASK\}|NET\}|ARGUS\}|ON\})[A-Z]+\}/.test(text)) problems.push("unknown {TAG}");
  return problems;
}

for (const f of [...list("front"), ...list("parts"), ...list("back")]) {
  const dir = list("front").includes(f) ? "front" : list("back").includes(f) ? "back" : "parts";
  collectDefs(read(dir, f));
}

if (checkMode) {
  const targets = argv.filter((a) => a.endsWith(".html")).map((a) => path.basename(a));
  const files = targets.length ? targets : list("parts");
  let bad = 0;
  const ids = new Set();
  updates.forEach((u, i) => {
    const p = [];
    for (const k of ["id", "date", "title", "summary", "part", "commits"]) if (!u[k]) p.push(`missing ${k}`);
    if (ids.has(u.id)) p.push("duplicate id"); ids.add(u.id);
    if (u.part && !fs.existsSync(path.join(here, "parts", u.part))) p.push(`part file parts/${u.part} not written yet`);
    if (i && updates[i - 1].date < u.date) p.push("entries must be newest first");
    for (const c of u.commits || []) if (!gitInfo(c)) p.push(`unknown commit ${c}`);
    if (p.length) { bad++; console.log(`updates.json [${u.id}]: ${p.join("; ")}`); }
  });
  for (const f of list("parts")) if (!updates.some((u) => u.part === f)) console.log(`parts/${f}: not listed in updates.json`);
  for (const f of files) {
    const p = checkPart(f, read("parts", f));
    if (p.length) { bad++; console.log(`parts/${f}:\n  - ${p.join("\n  - ")}`); } else console.log(`parts/${f}: OK`);
  }
  process.exit(bad ? 1 : 0);
}

// ---------- the document ----------
const tags = (s) => s
  .replaceAll("{AUTO}", '<span class="auto">Automated tests</span>')
  .replaceAll("{NTS}", '<span class="nt">Untested on hardware</span>')
  .replaceAll("{NT}", '<span class="nt">Not tested on real hardware yet</span>')
  .replaceAll("{INF}", '<span class="inf2">Inference</span>')
  .replaceAll("{ASSUME}", '<span class="inf2">Assumption</span>')
  .replaceAll("{MEAS}", '<span class="meas">Measured</span>')
  .replaceAll("{ARGUS}", '<span class="arg">Argus out only</span>')
  .replaceAll("{ON}", '<span class="on">companion on only</span>')
  .replaceAll("{ASK}", '<span class="ask">asks first</span>')
  .replaceAll("{NET}", '<span class="net">uses the internet</span>');

const chunks = [];
const quick = [];
for (const f of list("front")) chunks.push({ html: read("front", f) });
for (const u of updates) {
  let body = read("parts", u.part);
  const q = body.match(/<script type="application\/json" class="quick">([\s\S]*?)<\/script>/);
  if (q) { try { quick.push({ u, rows: JSON.parse(q[1]) }); } catch { console.log(`Quick JSON does not parse in ${u.part}`); } body = body.replace(q[0], ""); }
  const commits = (u.commits || []).map((c) => `{R:git:${c}}`).join(", ");
  const head = `<section class="upd"><h2 id="u-${u.id}"><span class="date">${shortDate(u.date)}</span>${esc(u.title)}</h2>
<table class="glance"><tr><td>Date</td><td>${longDate(u.date)}</td></tr>
<tr><td>In one line</td><td>${u.summary}</td></tr>
<tr><td>Status</td><td>${u.status || "Built and merged on branch <i>overhaul</i>. Not in a published release yet (5.12.0 is the newest published version)."}</td></tr>
<tr><td>Main commits</td><td>${commits}</td></tr></table>`;
  chunks.push({ html: `${head}\n${body}\n</section>` });
}
const quickHtml = `<table class="qr"><colgroup><col class="f"><col class="s"></colgroup><thead><tr><th>Feature</th><th>How to start it</th></tr></thead><tbody>
${quick.map(({ u, rows }) => `<tr class="grp"><td colspan="2">${shortDate(u.date)} &middot; ${esc(u.title)} (page <span class="pg" data-pg="u-${u.id}">&nbsp;</span>)</td></tr>\n${rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join("\n")}`).join("\n")}
</tbody></table>`;
for (const f of list("back")) chunks.push({ html: read("back", f).replace("{QUICKREF}", quickHtml) });

// Timeline and contents.
const timeline = `<table class="tl"><colgroup><col class="d"><col class="u"><col class="o"></colgroup><thead><tr><th>Date</th><th>Update (page)</th><th>In one line</th></tr></thead><tbody>
${updates.map((u) => `<tr><td class="nw">${shortDate(u.date)}</td><td><b>${esc(u.title)}</b> (<span class="pg" data-pg="u-${u.id}">&nbsp;</span>)</td><td>${u.summary}</td></tr>`).join("\n")}
</tbody></table>`;

// Number the citations by first use.
const order = [];
for (const c of chunks) for (const m of c.html.matchAll(CITE)) if (!order.includes(m[1])) order.push(m[1]);
const num = Object.fromEntries(order.map((k, i) => [k, i + 1]));
for (const k of order) { const p = refProblem(k); if (p) console.log(`Reference problem: ${p}`); }
const refLine = (k) => `<p>[${num[k]}] ${refText(k)}</p>`;
for (const c of chunks) {
  const mine = [...new Set([...c.html.matchAll(CITE)].map((m) => m[1]))].sort((a, b) => num[a] - num[b]);
  c.html = c.html.replace("{REFS}", `<div class="chrefs">${mine.map(refLine).join("\n")}</div>`).replace(CITE, (_, k) => `[${num[k]}]`);
}
chunks.push({ html: `<section><h2 id="refs">References</h2><p class="small">Every source cited in this guide, numbered in order of first use, IEEE style. Paths are relative to the root of the Omnex source repository. Commit entries name the change that built the feature.</p><div class="refs">${order.map(refLine).join("\n")}</div></section>` });

let body = tags(chunks.map((c) => c.html).join("\n"));
// Invisible page markers inside each h2 locate the headings in the PDF text.
const heads = [];
body = body.replace(/<h2 id="([\w-]+)">([\s\S]*?)<\/h2>/g, (_, id, inner) => {
  heads.push({ id, text: inner.replace(/<span class="date">([^<]*)<\/span>/, "$1 · ").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&[a-z]+;/g, " ").replace(/\s+/g, " ").trim() });
  return `<h2 id="${id}">${inner}<span class="mk">QQ${heads.length}QQ</span></h2>`;
});
const tocHtml = `<div class="toc">${heads.filter((h) => h.id !== "toc").map((h) => `<div${h.id.startsWith("u-") ? ' class="sub"' : ""}><span class="t">${esc(h.text)}</span><span class="dots"></span><span class="pg" data-pg="${h.id}"></span></div>`).join("\n")}</div>`;
body = body.replace("{TOC}", tocHtml).replace("{TIMELINE}", timeline).replaceAll("{COUNT}", String(updates.length));

const latest = updates[0]?.date || "2026-12-28";
const page = (toc) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${TITLE}</title><style>${read("style.css")}</style></head><body>
${body.replace(/<span class="pg" data-pg="([\w-]+)">[^<]*<\/span>/g, (_, id) => `<span class="pg" data-pg="${id}">${toc[id] ?? "&nbsp;&nbsp;"}</span>`)}
</body></html>`;
const footer = `<div style="width:100%;font-family:Segoe UI,Arial,sans-serif;font-size:7.5px;color:#7a8090;padding:0 0.55in;display:flex;justify-content:space-between"><span>${TITLE} &middot; updated ${longDate(latest)}</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`;

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const browser = await chromium.launch({ channel: "msedge" });
const htmlFile = path.join(TMP, "omnex-updates-guide.html");
const print = async (html, file) => {
  fs.writeFileSync(htmlFile, html);
  const p = await browser.newPage();
  await p.goto(pathToFileURL(htmlFile).href, { waitUntil: "load" });
  await p.evaluate(() => document.fonts.ready);
  await p.pdf({ path: file, format: "Letter", printBackground: true, displayHeaderFooter: true, headerTemplate: "<span></span>", footerTemplate: footer, margin: { top: "0.5in", bottom: "0.6in", left: "0.55in", right: "0.55in" } });
  await p.close();
};
const pdfjsPath = [root, path.resolve(root, "../../..")].map((r) => path.join(r, "node_modules/pdfjs-dist/legacy/build/pdf.mjs")).find((f) => fs.existsSync(f));
const pdfjs = await import(pathToFileURL(pdfjsPath).href);
const pagesText = async (file) => {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(file)) }).promise;
  const out = [];
  for (let i = 1; i <= doc.numPages; i++) out.push((await (await doc.getPage(i)).getTextContent()).items.map((t) => t.str).join(" ").replace(/\s+/g, " "));
  return { doc, out };
};

const first = path.join(TMP, "omnex-updates-guide-pass1.pdf");
await print(page({}), first);
const { out: t1 } = await pagesText(first);
const flat = t1.map((t) => t.replace(/\s/g, ""));
const toc = {};
heads.forEach((h, i) => {
  const mark = `QQ${i + 1}QQ`;
  const idx = flat.findIndex((t) => t.includes(mark));
  toc[h.id] = idx >= 0 ? String(idx + 1) : "?";
});
await print(page(toc), OUT);
const { doc, out: t2 } = await pagesText(OUT);
console.log(`PDF: ${OUT}\nPages: ${doc.numPages}\nChapters: ${updates.length} updates, ${order.length} references`);
console.log("TOC:\n     " + heads.map((h) => `${h.text.slice(0, 64)} -> ${toc[h.id]}`).join("\n     "));
const missing = heads.filter((h) => toc[h.id] === "?");
if (missing.length) console.log("Headings not found in the PDF text:", missing.map((h) => h.id).join(", "));
const blank = t2.map((t, i) => (t.replace(/Omnex Updates Guide · updated .*? Page \d+ of \d+/, "").replace(/QQ\d+QQ/g, "").trim().length < 40 ? i + 1 : 0)).filter(Boolean);
if (blank.length) console.log("Nearly blank pages:", blank.join(", "));
const at = t2.flatMap((t, i) => (t.includes("@") ? [i + 1] : []));
if (at.length) console.log('"@" found on pages:', at.join(", "));
if (/BLUF/.test(t2.join(" "))) console.log('The word "BLUF" appears in the text.');

if (pngDir) {
  fs.mkdirSync(pngDir, { recursive: true });
  for (const f of fs.readdirSync(pngDir)) if (/^p\d+\.png$/.test(f)) fs.unlinkSync(path.join(pngDir, f));
  for (let i = 1; i <= doc.numPages; i++) {
    const pg = await doc.getPage(i);
    const vp = pg.getViewport({ scale: 1.25 });
    const { canvas, context } = doc.canvasFactory.create(Math.ceil(vp.width), Math.ceil(vp.height));
    await pg.render({ canvasContext: context, viewport: vp, canvas }).promise;
    fs.writeFileSync(path.join(pngDir, `p${String(i).padStart(3, "0")}.png`), canvas.toBuffer("image/png"));
  }
  console.log("PNG pages in", pngDir);
}
await browser.close();
