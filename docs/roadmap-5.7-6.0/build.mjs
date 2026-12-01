// 1) Checks that every item in the recommendations PDF is assigned to a 5.7–6.0 feature.
// 2) Writes the 5.7–6.2 releases and the new features into docs/roadmap.json (official plan).
// 3) Prints docs/Omnex_Roadmap_5.7_to_6.0.pdf with headless Edge.
// Run: node docs/roadmap-5.7-6.0/build.mjs   (then: node docs/build-roadmap-pdf.mjs)
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as R from "../omnex-recommendations/content.mjs";
import { UPDATES, LATER, SHIPPED_IN_56, COVER } from "./plan.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const ROADMAP = join(here, "..", "roadmap.json");
const OUT = join(here, "..", "Omnex_Roadmap_5.7_to_6.0.pdf");
const HTML = join(here, "roadmap.html");
const data = JSON.parse(readFileSync(ROADMAP, "utf8"));
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// ---------- features by key ----------
// N68–N75 came from this same report (Phase 1, added earlier) so they are not "already planned".
const PHASE1 = ["N68", "N69", "N70", "N71", "N72", "N73", "N74", "N75"];
const byKey = new Map();
for (const u of UPDATES) for (const f of u.features) {
  const [key, id, title, desc, size, origin] = f;
  if (byKey.has(key)) throw new Error(`duplicate key ${key}`);
  const existing = data.features[id];
  if (!title && !existing) throw new Error(`${key}: ${id} is not in roadmap.json`);
  byKey.set(key, { key, id: String(id), title: title ?? existing[0], desc: desc ?? existing[1], size: size ?? "M", update: u.id, carried: !title && !PHASE1.includes(String(id)), owner: origin === "owner", covers: [] });
}

// ---------- coverage ----------
const problems = [];
const assign = (list, label, keys) => {
  for (const k of [keys].flat()) {
    const f = byKey.get(k);
    if (!f) problems.push(`${list} "${label}" → unknown feature ${k}`);
    else f.covers.push(`${list}: ${label}`);
  }
};
const check = (list, titles, map) => {
  for (const t of titles) { if (!(t in map)) problems.push(`${list} "${t}" is not assigned`); else assign(list, t, map[t]); }
  for (const t of Object.keys(map)) if (!titles.includes(t)) problems.push(`${list} "${t}" is mapped but not in the recommendations`);
};
check("Top 20", R.TOP20.map((x) => x[0]), COVER.TOP20);
check("Audit", R.AUDIT.flatMap((a) => a.items.map((x) => x[0])), COVER.AUDIT);
R.WIDGETS.forEach(([t], i) => assign("Widget", t, i < COVER.WIDGETS_FIRST ? "widgets1" : "widgets2"));
check("Tracking", R.TRACKING.map((c) => c.cat), COVER.TRACKING);
check("Sources", R.SOURCES.map((s) => s.ai), COVER.SOURCES);
check("More AIs", R.PROVIDERS.map((x) => x[0]), COVER.PROVIDERS);
check("Feature", R.FEATURES.flatMap((f) => f.recs.map((x) => x[0])), COVER.FEATURES);
check("Design", R.DESIGN.map((x) => x[0]), COVER.DESIGN);
check("Engineering", R.ENGINEERING.map((x) => x[0]), COVER.ENGINEERING);
check("Growth", R.GROWTH.map((x) => x[0]), COVER.GROWTH);
check("Quick win", R.QUICK_WINS, COVER.QUICK_WINS);
for (const f of byKey.values()) if (!f.carried && !f.owner && !f.covers.length) problems.push(`new feature ${f.id} ${f.title} covers nothing from the recommendations`);
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
const totalItems = [...byKey.values()].reduce((a, f) => a + f.covers.length, 0);
const itemCount = R.TOP20.length + R.AUDIT.reduce((a, x) => a + x.items.length, 0) + R.WIDGETS.length + R.TRACKING.reduce((a, c) => a + c.rows.length, 0)
  + R.SOURCES.reduce((a, s) => a + s.rows.length, 0) + R.PROVIDERS.length + R.FEATURES.reduce((a, f) => a + f.recs.length, 0) + R.DESIGN.length + R.ENGINEERING.length + R.GROWTH.length + R.QUICK_WINS.length;

// ---------- roadmap.json ----------
for (const f of byKey.values()) if (!f.carried && !PHASE1.includes(f.id)) data.features[f.id] = [f.title, f.desc];
const rel = (id) => data.releases.find((r) => r.id === id);
const r56 = rel("5.6");
for (const id of SHIPPED_IN_56) if (!r56.features.includes(id)) r56.features.push(id);
const keep = data.releases.filter((r) => !["5.7", "5.8", "5.9", "6.0", "6.1", "6.2"].includes(r.id));
const plan = [
  ...UPDATES.map((u) => ({ id: u.id, name: u.name, goal: u.goal, exit: u.exit, features: u.features.map(([, id]) => (/^\d+$/.test(String(id)) ? Number(id) : id)) })),
  ...LATER.map((l) => ({ id: l.id, name: l.name, goal: l.goal, exit: l.exit, features: l.features })),
];
data.releases = [...keep, ...plan];
// Every feature must be in exactly one release (same rule as build-roadmap-pdf.mjs).
const owner = new Map();
for (const r of data.releases) for (const k of r.features.map(String)) { if (owner.has(k)) throw new Error(`${k} in ${owner.get(k)} and ${r.id}`); owner.set(k, r.id); }
const fmt = (v) => (Array.isArray(v) ? `[${v.map(fmt).join(", ")}]` : v && typeof v === "object" ? `{${Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}: ${fmt(x)}`).join(", ")}}` : JSON.stringify(v));
const json = ["{", `  "version": ${JSON.stringify(data.version)},`, '  "releases": [',
  data.releases.map((r) => `    ${fmt(r)}`).join(",\n"), "  ],", '  "features": {',
  Object.entries(data.features).map(([k, v]) => `    ${JSON.stringify(k)}: ${fmt(v)}`).join(",\n"), "  }", "}", ""].join("\n");
JSON.parse(json);
writeFileSync(ROADMAP, json, "utf8");

// ---------- PDF ----------
const SZ = { S: "Small", M: "Medium", L: "Large" };
const feats = (u) => u.features.map(([key]) => byKey.get(key));
const updateSection = (u) => {
  const fs = feats(u);
  const counts = { S: 0, M: 0, L: 0 }; fs.forEach((f) => counts[f.size]++);
  return `<div class="section upd" style="--c:${u.color}">
  <div class="uh"><div class="ver">${esc(u.id)}</div><div><div class="kick">UPDATE ${UPDATES.indexOf(u) + 1} OF 4</div><h2>${esc(u.name)}</h2></div></div>
  <p class="goal">${esc(u.goal)}</p>
  <div class="facts"><span><b>${fs.length}</b> features</span><span><b>${fs.reduce((a, f) => a + f.covers.length, 0)}</b> recommendation items</span><span>${counts.L} large · ${counts.M} medium · ${counts.S} small</span></div>
  ${fs.map((f) => `<div class="feat"><div class="fh"><code>${esc(f.id)}</code><b>${esc(f.title)}</b><span class="grow"></span>${f.carried ? '<span class="pill carried">Already planned</span>' : ""}${f.owner ? '<span class="pill owner">Your request</span>' : ""}<span class="pill sz-${f.size}">${SZ[f.size]}</span></div>
    <p>${esc(f.desc)}</p>${f.covers.length ? `<p class="from"><b>From the recommendations:</b> ${f.covers.map(esc).join(" · ")}</p>` : ""}</div>`).join("")}
  <div class="exit"><b>Done when:</b> ${esc(u.exit)}</div>
</div>`;
};
const coverRows = [...byKey.values()].flatMap((f) => f.covers.map((c) => [c, f])).sort((a, b) => a[0].localeCompare(b[0]));

const html = `<!doctype html><html><head><meta charset="utf-8"><title>Omnex roadmap 5.7 to 6.0</title><style>
@page { size: Letter; margin: 0.6in 0.65in 0.7in;
  @bottom-left { content: "Omnex · Roadmap 5.7 to 6.0"; font: 8px "Segoe UI", sans-serif; color: #8a84a8; }
  @bottom-right { content: counter(page) " / " counter(pages); font: 8px "Segoe UI", sans-serif; color: #8a84a8; } }
@page :first { @bottom-left { content: none; } @bottom-right { content: none; } }
* { box-sizing: border-box; }
body { font-family: "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif; color: #1d1a2e; font-size: 10pt; line-height: 1.45; margin: 0; }
h1 { font-size: 30pt; margin: 0; letter-spacing: -.02em; line-height: 1.08; }
h2 { font-size: 20pt; margin: 0; color: #231a4a; }
h3 { font-size: 12pt; margin: 16px 0 6px; color: #3b2a7a; }
p { margin: 3px 0 6px; }
.section { page-break-before: always; }
.cover { height: 9.5in; display: flex; flex-direction: column; justify-content: space-between; color: #fff; border-radius: 22px; padding: 44px 42px;
  background: radial-gradient(70% 60% at 12% 8%, #5b3fd6 0%, transparent 60%), radial-gradient(60% 60% at 92% 30%, #0f766e 0%, transparent 60%), radial-gradient(70% 60% at 60% 100%, #9d2f6e 0%, transparent 60%), #120f25; }
.kicker { letter-spacing: .3em; font-size: 10pt; color: #b8adf5; font-weight: 700; }
.cover .sub { font-size: 13pt; color: #e6e1ff; max-width: 5.8in; margin-top: 14px; }
.track { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; }
.track div { border-radius: 14px; padding: 12px; background: rgba(255,255,255,.08); border: 1px solid rgba(255,255,255,.16); border-top: 4px solid var(--c); }
.track b { display: block; font-size: 20pt; color: #fff; } .track span { font-size: 9.5pt; color: #ddd6fe; display: block; } .track small { color: #c4b8f5; font-size: 8.5pt; }
.cover .foot { font-size: 9pt; color: #c4b8f5; }
.over { width: 100%; border-collapse: collapse; margin: 8px 0 12px; font-size: 9.4pt; }
.over th, .over td { text-align: left; vertical-align: top; padding: 7px 8px; border-bottom: 1px solid #ebe8f5; }
.over th { background: #f4f2fc; color: #2f2168; }
.dot { display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin-right: 6px; vertical-align: 0; }
.upd .uh { display: flex; align-items: center; gap: 16px; border-bottom: 3px solid var(--c); padding-bottom: 10px; margin-bottom: 10px; }
.ver { width: 74px; height: 74px; border-radius: 18px; background: var(--c); color: #fff; font-size: 20pt; font-weight: 800; display: grid; place-items: center; flex: none; }
.kick { letter-spacing: .2em; font-size: 8.5pt; color: #7a73a0; font-weight: 700; }
.goal { font-size: 11.5pt; color: #3a3456; }
.facts { display: flex; gap: 16px; font-size: 9.5pt; color: #5b5675; margin: 4px 0 10px; } .facts b { color: #231a4a; font-size: 12pt; }
.feat { border: 1px solid #e6e3f2; border-left: 4px solid var(--c); border-radius: 10px; padding: 8px 12px 5px; margin: 7px 0; page-break-inside: avoid; }
.fh { display: flex; align-items: center; gap: 8px; } .fh b { font-size: 10.8pt; color: #231a4a; }
.fh code { font: 700 8.5pt "Cascadia Mono", Consolas, monospace; color: #6b5fb0; background: #f1effa; padding: 1px 6px; border-radius: 5px; }
.grow { flex: 1; }
.pill { font-size: 7.6pt; font-weight: 700; padding: 2px 8px; border-radius: 99px; white-space: nowrap; }
.sz-S { background: #dcfce7; color: #166534; } .sz-M { background: #fef9c3; color: #854d0e; } .sz-L { background: #fee2e2; color: #991b1b; }
.carried { background: #e0f2fe; color: #075985; } .owner { background: #fce7f3; color: #9d174d; }
.from { font-size: 8.6pt; color: #6b6588; }
.exit { background: #ecfdf5; border-radius: 10px; padding: 8px 12px; margin-top: 10px; font-size: 9.6pt; page-break-inside: avoid; }
.note { background: #f8f7fe; border-left: 4px solid #8b6cf6; padding: 8px 12px; border-radius: 6px; margin: 8px 0; }
.cov { width: 100%; border-collapse: collapse; font-size: 8.2pt; } .cov td, .cov th { padding: 3px 6px; border-bottom: 1px solid #eeebf7; text-align: left; vertical-align: top; }
.cov th { background: #f4f2fc; color: #2f2168; } .cov tr { page-break-inside: avoid; }
.later { border: 1px dashed #cfc8ee; border-radius: 12px; padding: 10px 14px; margin: 8px 0; page-break-inside: avoid; }
</style></head><body>
<div class="cover">
  <div>
    <svg width="70" height="70" viewBox="0 0 100 100"><defs><linearGradient id="cr" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a78bfa"/><stop offset=".5" stop-color="#f472b6"/><stop offset="1" stop-color="#2dd4bf"/></linearGradient></defs><path d="M50,8 L86.37,29 L86.37,71 L50,92 L13.63,71 L13.63,29 Z" fill="rgba(255,255,255,.12)" stroke="url(#cr)" stroke-width="11" stroke-linejoin="round"/></svg>
    <div class="kicker" style="margin-top:20px">OMNEX · ROADMAP</div>
    <h1 style="margin-top:10px">From 5.7 to 6.0: the multi-AI dashboard</h1>
    <div class="sub">Every recommendation from the multi-AI dashboard report, split into four updates after 5.6.11. Each update has a theme, the features it ships, the recommendation items it covers, and what "done" means.</div>
  </div>
  <div class="track">${UPDATES.map((u) => `<div style="--c:${u.color}"><small>${esc(u.id)}</small><b>${feats(u).length}</b><span>${esc(u.name)}</span></div>`).join("")}</div>
  <div class="foot">${itemCount} recommendation items, every one assigned (checked automatically when this PDF is built). Official plan: docs/roadmap.json. Source report: Omnex_Recommendations_Multi_AI_Dashboard.pdf.</div>
</div>

<div class="section">
  <h2 style="margin-bottom:8px">The four updates at a glance</h2>
  <table class="over"><tr><th style="width:12%">Update</th><th style="width:22%">Theme</th><th>Goal</th><th style="width:10%">Features</th></tr>
  ${UPDATES.map((u) => `<tr><td><span class="dot" style="background:${u.color}"></span><b>${esc(u.id)}</b></td><td>${esc(u.name)}</td><td>${esc(u.goal)}</td><td>${feats(u).length}</td></tr>`).join("")}</table>
  <h3>Why this order</h3>
  <ul>
    <li><b>5.7 builds the engine.</b> Telemetry, the event bus and the history store come first because almost everything else reads from them.</li>
    <li><b>5.8 widens it.</b> With the engine in place, each new AI is mostly a connector, and rotation and fallbacks can use live headroom.</li>
    <li><b>5.9 adds control.</b> Agent status, approvals and work tracking need the hooks from 5.7 and the Inbox; the phone gets the same controls.</li>
    <li><b>6.0 opens it up.</b> Routing and personal benchmarks need months of history; plugins, the local API and Linux come once the core is stable.</li>
  </ul>
  <h3>What happens to the plans already in the roadmap</h3>
  <div class="note">Items already planned that overlap with the recommendations join these updates (marked <i>Already planned</i>): select and delete many chats (5.7), Ctrl K and chat sync (5.8), Memory and About you (5.9), and extensions, MCP integration and the workflow marketplace (6.0). The other earlier plans keep a place right after 6.0:</div>
  ${LATER.map((l) => `<div class="later"><b>${esc(l.id)} · ${esc(l.name)}</b> (${l.features.length} features). ${esc(l.goal)}</div>`).join("")}
  <p class="small" style="font-size:8.8pt;color:#5b5675">Live plan usage (N51) and the AI Chat toolbar (N67) already shipped in 5.6.x and are now listed there.</p>
  <div class="note" style="border-left-color:#f59e0b;background:#fff7ed"><b>One thing to decide later:</b> the earlier chat-sync plan (N66) includes an optional browser-based sync from claude.ai and chatgpt.com. The recommendations advise the official data exports instead, because scraping those sites can break their terms. 5.8 builds the export import first.</div>
</div>

${UPDATES.map(updateSection).join("\n")}

<div class="section">
  <h2 style="margin-bottom:6px">Coverage: every recommendation and where it lands</h2>
  <p>All ${itemCount} items from the recommendations report (top 20, audit, widgets, tracking areas and their ${R.TRACKING.reduce((a, c) => a + c.rows.length, 0)} metrics, data sources, AIs to connect, features, design rules, engineering, growth and quick wins), sorted by section. Tracking areas and data sources are listed by group; each group's metrics and sources ship with that feature.</p>
  <table class="cov"><tr><th>Recommendation item</th><th style="width:30%">Feature</th><th style="width:8%">Update</th></tr>
  ${coverRows.map(([c, f]) => `<tr><td>${esc(c)}</td><td>${esc(f.id)} ${esc(f.title)}</td><td>${esc(f.update)}</td></tr>`).join("")}</table>
</div>
</body></html>`;
writeFileSync(HTML, html, "utf8");
const edge = ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Microsoft/Edge/Application/msedge.exe"].find(existsSync);
const work = mkdtempSync(join(tmpdir(), "omnex-rm-"));
await promisify(execFile)(edge, ["--headless", "--disable-gpu", "--no-pdf-header-footer", `--user-data-dir=${join(work, "pdf")}`, "--virtual-time-budget=8000", `--print-to-pdf=${OUT}`, pathToFileURL(HTML).href], { windowsHide: true });
console.log(`coverage ok: ${itemCount} items, ${totalItems} assignments, ${byKey.size} features`);
console.log("wrote", OUT);
