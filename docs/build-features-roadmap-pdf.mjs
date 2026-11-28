// Builds docs/Omnex_100_Features_and_Roadmap.pdf: 100 proposed new features (F1-F100)
// and the release plan after 4.6.1. Data: docs/features-100.json (features, releases,
// first 10) plus docs/roadmap.json (existing features and releases, read-only).
// Deterministic, no network, no AI: Node writes HTML, Microsoft Edge (headless) prints it.
//
//   node docs/build-features-roadmap-pdf.mjs            -> writes the PDF
//   node docs/build-features-roadmap-pdf.mjs --html X   -> also copies the HTML to X

import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "Omnex_100_Features_and_Roadmap.pdf");
const logoPath = join(here, "..", "src", "assets", "omnex-logo.png");
const logo = `data:image/png;base64,${readFileSync(logoPath).toString("base64")}`;
const data = JSON.parse(readFileSync(join(here, "features-100.json"), "utf8"));
const roadmap = JSON.parse(readFileSync(join(here, "roadmap.json"), "utf8"));

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// ---------- guard ----------
const errors = [];
const feats = data.features;
const byId = new Map();
for (const f of feats) {
  if (byId.has(f.id)) errors.push(`duplicate feature ${f.id}`);
  byId.set(f.id, f);
  for (const k of ["name", "cat", "desc", "value", "effort"]) if (!f[k]) errors.push(`${f.id} missing ${k}`);
  if (!["S", "M", "L", "XL"].includes(f.effort)) errors.push(`${f.id} bad effort ${f.effort}`);
}
for (let i = 1; i <= 100; i++) if (!byId.has(`F${i}`)) errors.push(`missing F${i}`);
if (feats.length !== 100) errors.push(`expected 100 features, found ${feats.length}`);

const releaseOf = new Map();
for (const r of data.releases) for (const id of r.fids) {
  if (!byId.has(id)) errors.push(`release ${r.id} lists unknown ${id}`);
  if (releaseOf.has(id)) errors.push(`${id} assigned to ${releaseOf.get(id).id} and ${r.id}`);
  releaseOf.set(id, r);
}
for (const f of feats) if (!releaseOf.has(f.id)) errors.push(`${f.id} not assigned to a release`);

const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const existingNames = new Map(Object.entries(roadmap.features).map(([id, [name]]) => [norm(name), id]));
const seenNames = new Map();
for (const f of feats) {
  const n = norm(f.name);
  if (existingNames.has(n)) errors.push(`${f.id} "${f.name}" duplicates roadmap feature ${existingNames.get(n)}`);
  if (seenNames.has(n)) errors.push(`${f.id} name duplicates ${seenNames.get(n)}`);
  seenNames.set(n, f.id);
}

// Existing planned releases must be kept with the same feature lists.
const planRel = new Map(data.releases.map((r) => [r.id, r]));
for (const r of roadmap.releases) {
  if (r.status === "built") continue;
  const p = planRel.get(r.id);
  if (!p) { errors.push(`planned release ${r.id} missing from new plan`); continue; }
  const a = JSON.stringify(r.features.map(String).sort()), b = JSON.stringify(p.existing.map(String).sort());
  if (a !== b) errors.push(`release ${r.id} existing features differ from roadmap.json`);
}
// Dependencies must exist and must not land in a later release.
for (const f of feats) for (const d of f.deps) {
  if (d.startsWith("F")) {
    if (!byId.has(d)) errors.push(`${f.id} depends on unknown ${d}`);
    else if (releaseOf.get(d).start > releaseOf.get(f.id).start) errors.push(`${f.id} (${releaseOf.get(f.id).id}) depends on later ${d} (${releaseOf.get(d).id})`);
  } else if (!roadmap.features[d]) errors.push(`${f.id} depends on unknown roadmap feature ${d}`);
}
if (data.first10.length !== 10) errors.push("first10 must have 10 entries");
for (const [id] of data.first10) if (!byId.has(id)) errors.push(`first10 unknown ${id}`);
if (errors.length) { console.error("Guard failed:\n  " + errors.join("\n  ")); process.exit(1); }
console.log("Guard passed: F1-F100 unique, each in exactly one release, no name clashes with roadmap.json.");

// ---------- helpers ----------
const relName = (id) => (planRel.get(id) ? `${id} ${planRel.get(id).name}` : id);
const depLabel = (d) => (d.startsWith("F") ? d : `#${d}`);
const effClass = (e) => `eff eff-${e}`;
const START = new Date(Date.UTC(2026, 10, 30)); // Monday 30 Nov 2026 = week 0 (assumption)
const addWeeks = (w) => new Date(START.getTime() + w * 7 * 86400000);
const fmt = (d) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const totalWeeks = Math.max(...data.releases.map((r) => r.start + r.weeks));

// Categories in first-appearance order.
const cats = [];
for (const f of feats) if (!cats.includes(f.cat)) cats.push(f.cat);
const effortCount = { S: 0, M: 0, L: 0, XL: 0 };
for (const f of feats) effortCount[f.effort]++;

// ---------- feature cards ----------
const card = (f) => `<div class="card">
  <div class="chead"><span class="fid">${f.id}</span><h3>${esc(f.name)}</h3><span class="${effClass(f.effort)}">${f.effort}</span></div>
  <p>${esc(f.desc)}</p>
  <p class="val"><b>Value:</b> ${esc(f.value)}</p>
  <div class="meta"><span><b>Release:</b> ${esc(relName(releaseOf.get(f.id).id))}</span><span><b>Depends on:</b> ${f.deps.length ? f.deps.map(depLabel).join(", ") : "none"}</span></div>
  ${f.risk ? `<p class="note"><b>Risk/privacy:</b> ${esc(f.risk)}</p>` : ""}
</div>`;

const catSections = cats.map((c, i) => {
  const list = feats.filter((f) => f.cat === c);
  return `<section class="cat"><div class="cathead"><h2>${esc(c)}</h2><span>${list.length} feature${list.length > 1 ? "s" : ""}</span></div>
  <div class="grid">${list.map(card).join("")}</div></section>`;
}).join("");

const catTable = cats.map((c) => {
  const list = feats.filter((f) => f.cat === c);
  return `<tr><td>${esc(c)}</td><td class="c">${list.length}</td><td>${list.map((f) => f.id).join(", ")}</td></tr>`;
}).join("");

// ---------- roadmap table ----------
const relRows = data.releases.map((r) => {
  const ex = r.existing.length ? r.existing.map((x) => `#${x}`).join(", ") : "";
  const status = r.status === "new" ? '<span class="st st-new">new</span>' : '<span class="st st-plan">planned</span>';
  return `<tr>
    <td class="ver">${esc(r.id)}<br>${status}</td>
    <td><b>${esc(r.name)}</b><br><span class="sm">${esc(r.goal)}</span></td>
    <td class="sm">${esc(r.exit)}</td>
    <td class="sm">${ex ? `<b>Existing:</b> ${ex}<br>` : ""}${r.fids.length ? `<b>New:</b> ${r.fids.join(", ")}` : "<i>tasks only</i>"}<br><span class="cnt">${r.existing.length + r.fids.length} total</span></td>
    <td class="sm c">~${r.weeks} wk<br>${fmt(addWeeks(r.start)).replace(/, \d{4}/, "")}</td>
    <td class="sm">${esc(r.deps)}</td>
  </tr>`;
}).join("");

// ---------- Gantt ----------
const months = [];
for (let d = new Date(Date.UTC(START.getUTCFullYear(), START.getUTCMonth(), 1)); d < addWeeks(totalWeeks); d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))) {
  const s = Math.max(0, (d - START) / (7 * 86400000));
  const nx = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
  const e = Math.min(totalWeeks, (nx - START) / (7 * 86400000));
  if (e > s) months.push({ label: d.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }) + (months.length === 0 || d.getUTCMonth() === 0 ? ` ’${String(d.getUTCFullYear()).slice(2)}` : ""), s, e });
}
const pct = (w) => ((w / totalWeeks) * 100).toFixed(3);
const ganttHead = months.map((m, i) => `<div class="mcol${i % 2 ? " alt" : ""}" style="left:${pct(m.s)}%;width:${pct(m.e - m.s)}%"><span>${m.e - m.s >= 2.5 ? m.label : ""}</span></div>`).join("");
const ganttGrid = months.map((m, i) => `<div class="gcol${i % 2 ? " alt" : ""}" style="left:${pct(m.s)}%;width:${pct(m.e - m.s)}%"></div>`).join("");
const ganttRows = data.releases.map((r) => {
  const kind = r.track === "parallel" ? "par" : r.status === "new" ? "new" : "plan";
  const n = r.existing.length + r.fids.length;
  return `<div class="grow"><div class="glabel"><b>${esc(r.id)}</b> ${esc(r.name)}</div>
    <div class="gtrack">${ganttGrid}<div class="bar bar-${kind}${r.weeks <= 4 ? " narrow" : ""}" style="left:${pct(r.start)}%;width:${pct(r.weeks)}%"><span>${r.weeks}w${n ? ` · ${n}` : ""}</span></div></div></div>`;
}).join("");

// ---------- first 10 ----------
const first10 = data.first10.map(([id, name, why], i) => {
  const f = byId.get(id);
  return `<li><span class="rk">${i + 1}</span><div><b>${id} ${esc(name)}</b> <span class="${effClass(f.effort)}">${f.effort}</span> <span class="sm">→ ${esc(relName(releaseOf.get(id).id))}</span><br><span class="sm">${esc(why)}</span></div></li>`;
}).join("");

const relCountRows = data.releases.map((r) => `<tr><td>${esc(r.id)}</td><td>${esc(r.name)}</td><td class="c">${r.existing.length}</td><td class="c">${r.fids.length}</td><td class="c">${fmt(addWeeks(r.start))}</td><td class="c">${fmt(addWeeks(r.start + r.weeks))}</td></tr>`).join("");

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Omnex 100 Features and Roadmap</title>
<style>
@page { size: Letter; margin: 0.55in 0.55in 0.6in; }
* { box-sizing: border-box; }
body { font-family: "Segoe UI", Arial, sans-serif; color: #1a1530; font-size: 9.6pt; line-height: 1.38; margin: 0; }
.page { break-after: page; }
.brk { break-before: page; }
.cover { height: 9.6in; display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center;
  background: radial-gradient(circle at 50% 38%, #f1e8ff 0, #ffffff 62%); border-radius: 18px; }
.cover img { width: 2.5in; }
.cover h1 { font-size: 28pt; margin: 18px 0 4px; letter-spacing: -0.5px; }
.cover .sub { font-size: 13pt; color: #5b5378; margin: 0; }
.cover .tagline { margin-top: 24px; font-size: 11pt; color: #8b3df0; font-weight: 600; letter-spacing: 1.5px; text-transform: uppercase; }
.cover .meta { margin-top: 36px; font-size: 9pt; color: #7a7396; }
.label { font-size: 8pt; font-weight: 700; letter-spacing: 1.6px; color: #8b3df0; text-transform: uppercase; }
h1 { font-size: 19pt; margin: 2px 0 6px; }
h2 { font-size: 14pt; margin: 0; color: #15112a; }
h3 { font-size: 10pt; margin: 0; flex: 1; }
.purpose { color: #5b5378; margin: 0 0 10px; font-style: italic; }
.pex { border: 1px solid #e3dcf3; border-left: 5px solid #8b3df0; border-radius: 8px; padding: 10px 14px; background: #faf7ff; margin: 6px 0 14px; }
.pex p { margin: 4px 0; }
.cat { margin-top: 12px; }
.cathead { display: flex; align-items: baseline; gap: 10px; border-bottom: 2px solid #8b3df0; padding-bottom: 3px; margin-bottom: 8px; }
.cathead span { color: #7a7396; font-size: 8.5pt; }
.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.card { border: 1px solid #e3dcf3; border-top: 3px solid #8b3df0; border-radius: 7px; padding: 7px 9px; break-inside: avoid; font-size: 8.6pt; }
.card p { margin: 3px 0 0; }
.chead { display: flex; align-items: center; gap: 7px; }
.fid { flex: 0 0 auto; min-width: 34px; text-align: center; border-radius: 6px; background: #8b3df0; color: #fff; font-weight: 800; font-size: 8.5pt; padding: 2px 4px; }
.eff { font-size: 7.5pt; font-weight: 700; padding: 1px 7px; border-radius: 9px; white-space: nowrap; }
.eff-S { background: #e3f7ec; color: #1d7a4a; } .eff-M { background: #fff3dc; color: #9a6200; } .eff-L { background: #fde6e6; color: #a8322f; } .eff-XL { background: #3b1d5e; color: #fff; }
.val { color: #2d2648; }
.meta { display: flex; flex-wrap: wrap; gap: 3px 12px; margin-top: 4px; font-size: 8pt; color: #4a4366; }
.note { font-size: 8pt; color: #4a4366; background: #f6f2fd; padding: 3px 6px; border-radius: 4px; }
table { width: 100%; border-collapse: collapse; font-size: 9pt; }
th, td { border-bottom: 1px solid #e8e2f5; padding: 4px 5px; text-align: left; vertical-align: top; }
th { background: #f3eefc; font-size: 7.8pt; text-transform: uppercase; letter-spacing: 0.5px; color: #4a4366; }
td.c, th.c { text-align: center; }
.rt td { font-size: 8.3pt; }
.compact td { padding: 2px 5px; font-size: 8.4pt; }
.rt tr { break-inside: avoid; }
.ver { font-weight: 800; font-size: 10pt; white-space: nowrap; }
.sm { font-size: 8.2pt; color: #3a3356; }
.cnt { font-weight: 700; color: #8b3df0; }
.st { font-size: 7pt; font-weight: 700; padding: 0 5px; border-radius: 3px; text-transform: uppercase; }
.st-new { background: #8b3df0; color: #fff; } .st-plan { background: #d8f3f0; color: #0f6b63; }
.gantt { margin-top: 8px; border: 1px solid #e3dcf3; border-radius: 8px; padding: 8px; }
.ghead, .grow { display: flex; align-items: center; }
.ghead { height: 22px; }
.glabel { flex: 0 0 2.05in; font-size: 8pt; padding-right: 6px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.gtrack, .gmonths { position: relative; flex: 1; height: 22px; }
.grow { border-top: 1px solid #f0ebf8; }
.mcol { position: absolute; top: 0; bottom: 0; font-size: 7pt; color: #4a4366; text-align: center; border-left: 1px solid #ddd3ef; }
.mcol span { display: block; padding-top: 5px; }
.gcol { position: absolute; top: 0; bottom: 0; border-left: 1px solid #efe9f8; }
.alt { background: #faf8fe; }
.bar { position: absolute; top: 4px; height: 14px; border-radius: 4px; color: #fff; font-size: 6.8pt; font-weight: 700; display: flex; align-items: center; justify-content: center; overflow: hidden; white-space: nowrap; }
.bar.narrow { overflow: visible; justify-content: flex-start; } .bar.narrow span { position: absolute; left: calc(100% + 4px); color: #3a3356; }
.bar-new { background: #8b3df0; } .bar-plan { background: #1a9c8f; } .bar-par { background: #9a93ad; }
.legend { display: flex; gap: 16px; font-size: 8pt; margin-top: 6px; color: #4a4366; }
.legend i { display: inline-block; width: 18px; height: 9px; border-radius: 3px; margin-right: 5px; vertical-align: middle; }
.callout { background: #15112a; color: #ece9f6; border-radius: 10px; padding: 10px 14px; margin: 10px 0; font-size: 9pt; }
.callout b { color: #c39dfb; }
.ten { padding: 0; list-style: none; margin: 6px 0; }
.ten li { display: flex; gap: 10px; padding: 6px 0; border-bottom: 1px solid #e8e2f5; break-inside: avoid; }
.ten .rk { flex: 0 0 26px; height: 26px; border-radius: 50%; background: #8b3df0; color: #fff; font-weight: 800; display: flex; align-items: center; justify-content: center; }
ul.tight { margin: 4px 0; padding-left: 18px; } ul.tight li { margin: 2px 0; }
.refs { font-size: 8.6pt; } .refs p { margin: 3px 0 3px 26px; text-indent: -26px; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
</style></head><body>

<section class="page"><div class="cover">
  <img src="${logo}" alt="Omnex logo">
  <h1>100 New Features &amp; the Road Ahead</h1>
  <p class="sub">Proposed features F1–F100 and the release plan after 4.6.1</p>
  <div class="tagline">Every AI. One destination.</div>
  <div class="meta">Omnex product plan · November 2026 · Draft for owner review</div>
</div></section>

<section class="page">
  <div class="label">Introduction</div>
  <h1>What this document is</h1>
  <div class="pex">
    <p><b>Purpose:</b> Propose 100 new Omnex features and a release sequence that merges them with the planned roadmap.</p>
    <p><b>EX:</b> The plan adds 100 features (F1–F100) across ${cats.length} categories and assigns each to exactly one release. Six new releases (4.6.2–4.6.7) close known sync, signing and server gaps first. Five planned releases gain new features, and three new releases (5.1, 5.3, 5.4) plus 6.2 cover knowledge, integrations, collaboration and Solid pod sovereignty. Start with the ten items on the "Recommended first 10" page.</p>
  </div>
  <p class="purpose">Purpose of this page: explain scope, sources and how to read each card.</p>
  <p>Omnex 4.6.1 is built [1], [6]. The existing roadmap holds 127 features (110 handbook features numbered 1–110 and N1–N17) [1]. None of the 100 features below repeats one of them; the build script fails if a name matches. Card references such as <b>#65</b> point to existing roadmap features; <b>F</b> numbers point to this document.</p>
  <div class="two">
  <div><h2>Effort sizes (estimates)</h2>
  <table><thead><tr><th>Size</th><th>Meaning</th><th class="c">Count</th></tr></thead><tbody>
    <tr><td><span class="eff eff-S">S</span></td><td>2 days or less</td><td class="c">${effortCount.S}</td></tr>
    <tr><td><span class="eff eff-M">M</span></td><td>1 week or less</td><td class="c">${effortCount.M}</td></tr>
    <tr><td><span class="eff eff-L">L</span></td><td>3 weeks or less</td><td class="c">${effortCount.L}</td></tr>
    <tr><td><span class="eff eff-XL">XL</span></td><td>More than 3 weeks</td><td class="c">${effortCount.XL}</td></tr>
  </tbody></table>
  <p class="sm">All sizes are estimates for one developer working with AI assistance.</p></div>
  <div><h2>Each card shows</h2>
  <ul class="tight"><li>ID, name and effort size</li><li>What it does (1–2 sentences)</li><li>Value to the user</li><li>Target release in the new roadmap</li><li>Dependencies (existing #IDs or F IDs)</li><li>Risk or privacy note, where relevant</li></ul></div>
  </div>
  <h2 style="margin-top:12px">Features by category</h2>
  <table class="compact"><thead><tr><th>Category</th><th class="c">Count</th><th>Features</th></tr></thead><tbody>${catTable}</tbody></table>
</section>

<div class="brk"></div><div class="label" style="margin-top:0">Part 1</div>
<h1 style="margin-bottom:2px">100 new features</h1>
<p class="purpose">Purpose of this part: describe each proposed feature with value, effort, dependencies and risks.</p>
${catSections}

<section class="brk">
  <div class="label">Part 2</div>
  <h1>Roadmap: next stages after 4.6.1</h1>
  <p class="purpose">Purpose of this part: sequence every planned and new feature into testable releases.</p>
  <p>Planned releases from roadmap.json keep their goals and existing features [1]. New releases are marked <span class="st st-new">new</span>. Exit criteria are written as tests. Durations are estimates. Release 3.1 (Legacy recovery) runs in parallel and is read-only on the legacy install.</p>
  <table class="rt"><thead><tr><th>Version</th><th>Name and goal</th><th>Exit criteria</th><th>Features</th><th class="c">Est. time / start</th><th>Depends on</th></tr></thead><tbody>${relRows}</tbody></table>
</section>

<section class="brk">
  <div class="label">Part 2</div>
  <h1>Timeline</h1>
  <p class="purpose">Purpose of this page: show release order and estimated duration at a glance.</p>
  <p>Week 0 is Monday, Nov. 30, 2026. Bars show estimated weeks and the total feature count (existing + new). The full sequence takes about ${totalWeeks} weeks (estimate), ending around ${fmt(addWeeks(totalWeeks))}.</p>
  <div class="gantt">
    <div class="ghead"><div class="glabel"></div><div class="gmonths">${ganttHead}</div></div>
    ${ganttRows}
  </div>
  <div class="legend"><span><i style="background:#8b3df0"></i>New release</span><span><i style="background:#1a9c8f"></i>Planned release (roadmap.json)</span><span><i style="background:#9a93ad"></i>Parallel track</span></div>
  <h2 style="margin-top:14px">Dependency note</h2>
  <ul class="tight">
    <li><b>4.6.2 → 4.6.4 → 4.6.5:</b> account fixes come before the public server address (F13), which comes before full encryption (F19). A public address without F19 exposes non-key data to the tunnel provider.</li>
    <li><b>4.6.3</b> runs alongside 4.6.2 because certificate purchase and identity checks take calendar time, not developer time.</li>
    <li><b>4.8 → 4.9:</b> the Smart AI Router (#51) and Cost Optimization (#54) need the price catalog (F50).</li>
    <li><b>5.0 → 5.5:</b> Event Triggers (F90) use the Local Automation API (F61); the sandbox (F91) uses Visual Code Diff (#88).</li>
    <li><b>5.2</b> needs the public address (F13) and the device manager (F20) for remote pairing and revocation.</li>
    <li><b>5.4</b> must settle how shared projects wrap keys before it ships, because F19 encrypts per user.</li>
    <li><b>6.2</b> builds on the Solid groundwork in 4.6.5 (F24, F25) and on F19 for encrypted pod storage.</li>
  </ul>
  <div style="break-inside: avoid"><h2 style="margin-top:12px">Releases and feature counts</h2>
  <table><thead><tr><th>Version</th><th>Name</th><th class="c">Existing</th><th class="c">New (F)</th><th class="c">Est. start</th><th class="c">Est. end</th></tr></thead><tbody>${relCountRows}
    <tr><td></td><td><b>Total</b></td><td class="c"><b>${data.releases.reduce((a, r) => a + r.existing.length, 0)}</b></td><td class="c"><b>${data.releases.reduce((a, r) => a + r.fids.length, 0)}</b></td><td></td><td></td></tr></tbody></table></div>
</section>

<section class="brk">
  <div class="label">Part 3</div>
  <h1>Recommended first 10</h1>
  <p class="purpose">Purpose of this page: name the ten features to build next and why.</p>
  <div class="callout">Selection rule: fix known gaps in shipped code first (KNOWN_BUGS.md [2]), then make multi-PC sync actually work beyond one computer, then remove the warnings that block public distribution. All ten are size S or M.</div>
  <ol class="ten">${first10}</ol>
  <p class="sm">Together these turn 4.6.1 from "sync works on this PC" into "sync works across PCs, safely, from a trusted installer" [2], [3], [5].</p>
</section>

<section class="brk">
  <div class="label">Part 4</div>
  <h1>Assumptions and inferences</h1>
  <p class="purpose">Purpose of this section: state what is estimated or inferred rather than taken from project files.</p>
  <ul class="tight">
    <li><b>Estimates:</b> all effort sizes, durations, start and end dates are estimates. They assume one developer working with AI assistance and no interruption between releases.</li>
    <li><b>Start date:</b> week 0 is assumed to be Monday, Nov. 30, 2026.</li>
    <li><b>Sequence:</b> releases run one after another except 3.1 and 4.6.3. Parallel work would shorten the plan.</li>
    <li><b>Novelty:</b> "new" means no matching name or clear equivalent in roadmap.json [1] or the built list. Some features extend existing ones (for example F37 extends #27 Custom Themes); dependencies name the base feature.</li>
    <li><b>Known follow-ups:</b> F1–F5, F8–F10, F13, F14, F18, F19, F26, F45, F46 and F50 come from the owner's brief, KNOWN_BUGS.md [2], the development log [3], and the self-host and setup guides [5], [6]. F7 comes from the earlier login-ideas document [9].</li>
    <li><b>Third parties (inferred, not verified in this session):</b> Cloudflare Tunnel, Apple notarization, Authenticode certificates, Google, Microsoft Graph, Notion and Discord APIs, and Solid-OIDC behave as their public documentation describes. Costs for certificates and Apple membership are not estimated here.</li>
    <li><b>Solid:</b> pod features assume a standards-compliant pod server (Solid Protocol, Solid-OIDC). Access control support (WAC vs. ACP) varies by server.</li>
    <li><b>Integrations</b> use official APIs only. No feature automates consumer accounts.</li>
    <li><b>Version numbers</b> 5.1, 5.3, 5.4 and 6.2 are new slots between existing planned releases; the planned releases keep their numbers.</li>
    <li><b>Not changed:</b> roadmap.json and the app's roadmap UI are unchanged. Adopting this plan means copying chosen features into roadmap.json and running <code>node docs/build-roadmap-pdf.mjs</code> [1].</li>
  </ul>
  <h2 style="margin-top:14px">References</h2>
  <div class="refs">
    <p>[1] Omnex project, “roadmap.json,” docs/roadmap.json, Nov. 2026.</p>
    <p>[2] Omnex project, “Known bugs and limitations,” KNOWN_BUGS.md, Nov. 2026.</p>
    <p>[3] Omnex project, “Development log,” DEVELOPMENT_LOG.md, Nov. 2026.</p>
    <p>[4] Omnex project, “Omnex 4.5.0 — Command center release spec,” docs/release-4.5-spec.md, Nov. 2026.</p>
    <p>[5] Omnex project, “Omnex self-hosted sync server,” selfhost/README.md, Nov. 2026.</p>
    <p>[6] Omnex project, “Omnex accounts and cloud sync: setup,” docs/cloud/SETUP.md, Nov. 2026.</p>
    <p>[7] Omnex project, “What's New changelog,” src/lib/changelog.ts, Nov. 2026.</p>
    <p>[8] W3C Solid Community Group, “Solid Protocol,” Version 0.10.0, 2022 (cited from prior knowledge; not accessed while writing).</p>
    <p>[9] Omnex project, “Sign In &amp; Sign Up Page: 20 ideas,” docs/build-login-ideas-pdf.mjs, Nov. 2026.</p>
    <p>[10] IEEE Standards Association, <i>IEEE Editorial Style Manual</i>, IEEE, 2021.</p>
  </div>
</section>
</body></html>`;

const work = mkdtempSync(join(tmpdir(), "omnex-features-"));
const htmlPath = join(work, "features.html");
writeFileSync(htmlPath, html, "utf8");
const htmlArg = process.argv.indexOf("--html");
if (htmlArg > 0 && process.argv[htmlArg + 1]) copyFileSync(htmlPath, process.argv[htmlArg + 1]);

const edge = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
].find(existsSync);
if (!edge) throw new Error("Microsoft Edge not found");

execFileSync(edge, [
  "--headless",
  "--disable-gpu",
  "--no-pdf-header-footer",
  `--user-data-dir=${join(work, "profile")}`,
  `--print-to-pdf=${out}`,
  pathToFileURL(htmlPath).href,
]);
console.log(`Wrote ${out}`);
