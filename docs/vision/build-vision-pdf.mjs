// Builds docs/Omnex_Vision_Roadmap.pdf: 150 new features, 10 new design concepts
// (rendered to PNG by headless Edge) and a future updates guide.
// Deterministic, no network, no AI.   node docs/vision/build-vision-pdf.mjs
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { designs } from "./designs.mjs";
import { updates } from "./updates.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const features = JSON.parse(readFileSync(join(here, "features-150.json"), "utf8"));
const MOCK = join(here, "mockups"), SHOTS = join(here, "shots");
const OUT = join(here, "..", "Omnex_Vision_Roadmap.pdf");
const DATE = "November 28, 2026";

const edgePath = ["C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"].find(existsSync);
if (!edgePath) throw new Error("Microsoft Edge not found");
const edge = (args) => {
  const profile = mkdtempSync(join(tmpdir(), "omnex-edge-"));
  try { execFileSync(edgePath, ["--headless", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--no-default-browser-check", `--user-data-dir=${profile}`, ...args], { stdio: "pipe", timeout: 120000 }); }
  finally { try { rmSync(profile, { recursive: true, force: true }); } catch { /* Edge may hold locks briefly */ } }
};
const url = (p) => "file:///" + p.replace(/\\/g, "/");
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// ---------- checks ----------
const all = Object.values(features).flat();
if (all.length !== 150) throw new Error(`Expected 150 features, found ${all.length}`);
const names = new Set(all.map((f) => f[0]));
if (names.size !== 150) throw new Error("Duplicate feature names");
if (designs.length !== 10) throw new Error(`Expected 10 designs, found ${designs.length}`);
for (const u of updates) for (const f of u.features) if (!names.has(f)) throw new Error(`Update ${u.v} lists unknown feature "${f}"`);
const numbered = new Map(all.map((f, i) => [f[0], i + 1]));

// ---------- screenshots ----------
mkdirSync(MOCK, { recursive: true }); mkdirSync(SHOTS, { recursive: true });
if (process.argv[2] !== "pdf") for (const [i, d] of designs.entries()) {
  const html = join(MOCK, `${String(i + 1).padStart(2, "0")}-${d.slug}.html`), png = join(SHOTS, `${String(i + 1).padStart(2, "0")}-${d.slug}.png`);
  writeFileSync(html, d.html, "utf8");
  if (existsSync(png)) rmSync(png);
  edge(["--window-size=1440,900", "--virtual-time-budget=5000", "--run-all-compositor-stages-before-draw", `--screenshot=${png}`, url(html)]);
  if (!existsSync(png) || statSync(png).size < 10000) throw new Error(`Screenshot failed: ${png}`);
  console.log(`shot ${i + 1}/10 ${d.slug}`);
}

// ---------- document ----------
let n = 0;
const featureSections = Object.entries(features).map(([cat, list]) => `<section class="cat"><h3>${esc(cat)} <span>${list.length}</span></h3><div class="fgrid">${list.map(([t, d]) => `<div class="f"><b><i>${++n}</i>${esc(t)}</b><p>${esc(d)}</p></div>`).join("")}</div></section>`).join("");

const designPages = designs.map((d, i) => `<section class="page design"><div class="dnum">Design ${i + 1} of 10</div><h2>${esc(d.name)}</h2><p class="tagline">${esc(d.tag)}</p>
  <img src="${url(join(SHOTS, `${String(i + 1).padStart(2, "0")}-${d.slug}.png`))}" alt="${esc(d.name)} mockup">
  <p class="concept">${esc(d.concept)}</p>
  <div class="two"><div><h4>What moves around</h4><ul>${d.moves.map((m) => `<li>${esc(m)}</li>`).join("")}</ul></div><div><h4>Things you could change</h4><ul>${d.ideas.map((m) => `<li>${esc(m)}</li>`).join("")}</ul></div></div></section>`).join("");

const updatePages = updates.map((u) => `<section class="upd"><div class="uhead"><span class="ver">${esc(u.v)}</span><div><h3>${esc(u.name)}</h3><p>${esc(u.goal)}</p></div>${u.status ? `<span class="ustat">${esc(u.status)}</span>` : ""}</div>
  <div class="three"><div><h4>New features</h4><ul>${u.features.map((f) => `<li><i>#${numbered.get(f)}</i> ${esc(f)}</li>`).join("")}${(u.planned || []).map((f) => `<li><i>plan</i> ${esc(f)}</li>`).join("")}</ul></div>
  <div><h4>Ideas to explore</h4><ul>${u.ideas.map((f) => `<li>${esc(f)}</li>`).join("")}</ul></div>
  <div><h4>Fixes</h4><ul>${u.fixes.map((f) => `<li>${esc(f)}</li>`).join("")}</ul></div></div></section>`).join("");

const scheduled = new Set(updates.flatMap((u) => u.features));
const backlog = all.filter((f) => !scheduled.has(f[0]));

const html = `<!doctype html><html><head><meta charset="utf-8"><title>Omnex Vision Roadmap</title><style>
@page{size:Letter;margin:14mm 13mm}*{box-sizing:border-box}body{font-family:"Segoe UI",sans-serif;color:#1c2230;font-size:10.5pt;line-height:1.45;margin:0}
h1,h2,h3,h4{margin:0;line-height:1.2}.page{break-after:page}
.cover{height:245mm;display:flex;flex-direction:column;justify-content:center;background:linear-gradient(135deg,#0f1724,#2a1f4a 60%,#4b2c5e);color:#fff;padding:24mm;border-radius:6mm}
.cover .k{letter-spacing:6px;font-size:11pt;opacity:.7}.cover h1{font-size:44pt;font-weight:800;margin:6mm 0 4mm}.cover p{font-size:14pt;opacity:.85;max-width:140mm}
.stats{display:flex;gap:8mm;margin-top:14mm}.stats div{border:1px solid #ffffff40;border-radius:4mm;padding:5mm 7mm}.stats b{display:block;font-size:26pt}
.toc h2,.sech{font-size:22pt;margin-bottom:4mm;color:#2a1f4a}.toc ol{font-size:13pt;line-height:2}.lead{color:#555;margin-bottom:5mm}
.cat{break-inside:auto;margin-bottom:5mm}.cat h3{font-size:13pt;color:#4b2c5e;border-bottom:2px solid #e4dcf0;padding-bottom:1.5mm;margin:4mm 0 2.5mm}.cat h3 span{float:right;color:#999;font-size:10pt}
.fgrid{display:grid;grid-template-columns:1fr 1fr;gap:2mm 6mm}.f{break-inside:avoid}.f b{font-size:10.5pt}.f b i{font-style:normal;display:inline-block;min-width:8mm;color:#8a6fc4;font-size:9pt}.f p{margin:.5mm 0 0 8mm;color:#4a5160;font-size:9.5pt}
.design .dnum{color:#8a6fc4;font-weight:700;letter-spacing:2px;font-size:9pt;text-transform:uppercase}.design h2{font-size:24pt;margin:1mm 0}.tagline{color:#666;font-size:12pt;margin:0 0 4mm}
.design img{width:100%;border-radius:3mm;border:1px solid #ddd;box-shadow:0 2mm 5mm #0002}.concept{font-size:11pt;margin:5mm 0}
.two{display:grid;grid-template-columns:1fr 1fr;gap:8mm}.two h4,.three h4{font-size:10.5pt;color:#4b2c5e;margin-bottom:1mm}ul{margin:0;padding-left:5mm}li{margin-bottom:1mm}
.upd{break-inside:avoid;border:1px solid #e4dcf0;border-radius:4mm;padding:5mm;margin-bottom:5mm}.uhead{display:flex;gap:5mm;align-items:center;margin-bottom:3mm}
.ver{background:#2a1f4a;color:#fff;font-weight:800;font-size:15pt;border-radius:3mm;padding:2mm 4mm;min-width:20mm;text-align:center}.uhead h3{font-size:14pt}.uhead p{margin:.5mm 0 0;color:#555}
.ustat{margin-left:auto;background:#fff3c4;color:#7a5b00;font-weight:700;font-size:8.5pt;padding:1.5mm 3mm;border-radius:2mm;white-space:nowrap}
.three{display:grid;grid-template-columns:1.15fr 1fr 1fr;gap:5mm;font-size:9.5pt}.three li i{font-style:normal;color:#8a6fc4;font-size:8.5pt}
.note{background:#f6f3fb;border-left:4px solid #8a6fc4;padding:3mm 5mm;margin:4mm 0;font-size:10pt}
.backlog{columns:3;font-size:9.5pt}.backlog div{break-inside:avoid;margin-bottom:1mm}.backlog i{font-style:normal;color:#8a6fc4}
</style></head><body>
<section class="page"><div class="cover"><div class="k">OMNEX · VISION ROADMAP</div><h1>What comes next</h1><p>150 new features and ideas, 10 new design directions and a guide to future updates after 5.2.</p>
<div class="stats"><div><b>150</b>new features</div><div><b>10</b>design concepts</div><div><b>${updates.length}</b>future updates</div></div><p style="font-size:10pt;margin-top:16mm;opacity:.6">Prepared ${DATE} · current release 4.10.0 · 5.0 and 5.2 in progress</p></div></section>
<section class="page toc"><h2>Contents</h2><ol><li>How to read this document</li><li>150 new features and ideas (13 areas)</li><li>10 new design concepts, with mockups</li><li>Future updates guide (${updates[0].v} to ${updates[updates.length - 1].v})</li><li>Unscheduled ideas backlog</li></ol>
<div class="note"><b>How to read this.</b> Nothing here is committed to yet. It's a menu to choose from. The official plan stays in <code>docs/roadmap.json</code>; move items from here into it once you've picked them. Feature numbers (#1–#150) are used throughout the updates guide.</div>
<div class="note"><b>About the designs.</b> They're new concepts, not repeats of the 15 Design Looks or the 50 Layout Designs. Each one is built on a real-world metaphor (a transit map, a mixing desk, a departure board and so on) that rearranges where chat, navigation, tasks and usage live. The images are HTML mockups with sample data, not screenshots of the shipping app.</div>
<div class="note"><b>About fixes.</b> The fixes in each update come from <code>KNOWN_BUGS.md</code> and from gaps noted in earlier releases.</div></section>
<section class="page"><h2 class="sech">150 new features and ideas</h2><p class="lead">Grouped by area. Short names are working titles.</p>${featureSections}</section>
${designPages}
<section class="page"><h2 class="sech">Future updates guide</h2><p class="lead">A suggested order after the current work. Each update has new features (with their numbers from the list), ideas to explore and fixes. Version numbers are suggestions.</p>${updatePages}</section>
<section><h2 class="sech">Unscheduled ideas backlog</h2><p class="lead">${backlog.length} features not placed in an update yet. Good candidates for when you want something new.</p><div class="backlog">${backlog.map((f) => `<div><i>#${numbered.get(f[0])}</i> ${esc(f[0])}</div>`).join("")}</div></section>
</body></html>`;
const printHtml = join(here, "Omnex_Vision_Roadmap.print.html");
writeFileSync(printHtml, html, "utf8");
edge(["--no-pdf-header-footer", "--virtual-time-budget=8000", `--print-to-pdf=${OUT}`, url(printHtml)]);
console.log(`wrote ${OUT} (${Math.round(statSync(OUT).size / 1024)} KB) · ${backlog.length} backlog items`);
