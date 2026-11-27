// Builds docs/Omnex_Build_Roadmap.pdf from docs/roadmap.json.
// Deterministic, no network, no AI: Node renders HTML, Microsoft Edge (headless)
// prints it to PDF. Fails if any catalog feature is unassigned or duplicated.
//
//   node docs/build-roadmap-pdf.mjs

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const data = JSON.parse(readFileSync(join(here, "roadmap.json"), "utf8"));
const out = join(here, "Omnex_Build_Roadmap.pdf");

// ---------- coverage check ----------
const owner = new Map();
for (const r of data.releases) {
  for (const f of r.features) {
    const k = String(f);
    if (owner.has(k)) throw new Error(`Feature ${k} is in both ${owner.get(k)} and ${r.id}`);
    owner.set(k, r.id);
  }
}
const missing = Object.keys(data.features).filter((k) => !owner.has(k));
if (missing.length) throw new Error(`Unassigned features: ${missing.join(", ")}`);
const catalogCount = Object.keys(data.features).filter((k) => /^\d+$/.test(k)).length;
const newCount = Object.keys(data.features).length - catalogCount;

// ---------- html ----------
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const name = (id) => data.features[String(id)][0];
const desc = (id) => data.features[String(id)][1];
const idLabel = (id) => (typeof id === "number" ? String(id) : `${id}*`);

const summaryRows = data.releases
  .map(
    (r) => `<tr><td><b>${esc(r.id)}</b></td><td>${esc(r.name)}${r.status === "built" ? ' <span class="pill">BUILT</span>' : ""}</td><td class="num">${r.features.length}</td><td>${esc(r.goal)}</td></tr>`,
  )
  .join("");

const releasePages = data.releases
  .map((r) => {
    const rows = r.features
      .map((f) => `<tr><td class="num">${idLabel(f)}</td><td><b>${esc(name(f))}</b></td><td>${esc(desc(f))}</td></tr>`)
      .join("");
    const tasks = (r.tasks ?? []).map((t) => `<li>${esc(t)}</li>`).join("");
    return `
  <section class="page">
    <div class="label">RELEASE ${esc(r.id)}${r.status === "built" ? " · BUILT 2026-11-27" : ""}</div>
    <h1>${esc(r.name)}</h1>
    <p class="goal">${esc(r.goal)}</p>
    ${rows ? `<table><thead><tr><th>ID</th><th>Feature</th><th>Description</th></tr></thead><tbody>${rows}</tbody></table>` : ""}
    ${tasks ? `<h3>Engineering tasks</h3><ul>${tasks}</ul>` : ""}
    <h3>Done when</h3>
    <p>${esc(r.exit)}</p>
  </section>`;
  })
  .join("");

const index = Object.keys(data.features)
  .sort((a, b) => (/^\d+$/.test(a) && /^\d+$/.test(b) ? a - b : /^\d+$/.test(a) ? -1 : /^\d+$/.test(b) ? 1 : a.localeCompare(b)))
  .map((k) => `<tr><td class="num">${/^\d+$/.test(k) ? k : k + "*"}</td><td>${esc(name(k))}</td><td class="num">${owner.get(k)}</td></tr>`);
const half = Math.ceil(index.length / 2);
const indexTable = (rows) =>
  `<table class="compact"><thead><tr><th>ID</th><th>Feature</th><th>Release</th></tr></thead><tbody>${rows.join("")}</tbody></table>`;

const html = `<!doctype html><html><head><meta charset="utf-8"><title>Omnex Build Roadmap</title><style>
@page { size: Letter; margin: 0.7in 0.75in 0.8in; }
body { font-family: "Segoe UI", Arial, sans-serif; color: #1a1530; font-size: 10.5pt; line-height: 1.45; }
.page { page-break-after: always; }
.page:last-child { page-break-after: auto; }
.label { color: #7a2be0; font-weight: 700; font-size: 9pt; letter-spacing: .08em; margin-bottom: 6px; }
h1 { font-size: 26pt; margin: 0 0 8px; color: #15112a; }
h2 { color: #7a2be0; font-size: 14pt; margin: 18px 0 6px; }
h3 { color: #7a2be0; font-size: 12pt; margin: 16px 0 6px; }
.goal { font-size: 12pt; color: #3d3560; }
table { width: 100%; border-collapse: collapse; margin: 10px 0; }
th { background: #16122b; color: #fff; text-align: left; padding: 7px 9px; font-size: 9.5pt; border-bottom: 2px solid #7a2be0; }
td { padding: 6px 9px; vertical-align: top; border-bottom: 1px solid #ece8f6; }
tbody tr:nth-child(even) td { background: #f3f0fb; }
.num { width: 44px; white-space: nowrap; }
.compact td, .compact th { padding: 2.5px 6px; font-size: 8.5pt; }
.cols { display: flex; gap: 18px; } .cols > div { flex: 1; }
.pill { background: #7a2be0; color: #fff; border-radius: 9px; padding: 1px 7px; font-size: 8pt; font-weight: 700; }
.cover h1 { font-size: 44pt; letter-spacing: .04em; margin-top: 30px; }
.cover .tag { font-size: 15pt; color: #3d3560; }
.stats { display: flex; margin: 26px 0; } .stats div { flex: 1; background: #16122b; color: #fff; padding: 12px; font-weight: 700; border-right: 1px solid #3b3166; }
.stats span { display: block; font-weight: 400; color: #c9bff0; font-size: 9pt; }
.box { background: #f3f0fb; border-left: 4px solid #7a2be0; padding: 10px 14px; margin: 12px 0; }
code { font-family: Consolas, monospace; font-size: 9pt; background: #f3f0fb; padding: 1px 4px; }
.foot { color: #6a6285; font-size: 9pt; }
</style></head><body>

<section class="page cover">
  <div class="label">BUILD ROADMAP · ${esc(data.version)}</div>
  <h1>OMNEX</h1>
  <div class="tag">Every AI. One destination. Release plan covering every feature from the Master Development Handbook.</div>
  <div class="stats">
    <div>${catalogCount}<span>handbook features</span></div>
    <div>${newCount}<span>new features (marked *)</span></div>
    <div>${data.releases.length}<span>releases, 3.1 → 6.0</span></div>
    <div>4.0–4.4<span>built and released</span></div>
  </div>
  <h2>Purpose</h2>
  <p>This document assigns all ${catalogCount} handbook features and ${newCount} new requests to builds in a fixed order.</p>
  <h2>Executive summary</h2>
  <p>Releases 4.0 through 4.4 are built and published: the desktop foundation, unified chat with real providers, workspaces, memory and knowledge, and the automation core. Real AI providers arrive in 4.1. Automation returns in 4.4 after storage, memory and safety controls exist. The developer studio follows in 5.0, and the extension ecosystem closes the plan at 6.0.</p>
  <div class="box">Every feature appears in exactly one release. The generator script stops with an error if any feature is missing or duplicated. The Omnex app reads the same <code>docs/roadmap.json</code>, so the "Coming in release" cards inside the app always match this PDF.</div>
  <h2>Release overview</h2>
  <table><thead><tr><th>Release</th><th>Name</th><th>Features</th><th>Goal</th></tr></thead><tbody>${summaryRows}</tbody></table>
</section>

<section class="page">
  <div class="label">SEQUENCING</div>
  <h1>Why this order</h1>
  <ul>
    <li><b>Foundation first (4.0).</b> Storage, the credential vault, diagnostics and updates come before any network call. This follows the handbook rule that security foundations are required from day one [1, §18].</li>
    <li><b>Real chat next (4.1).</b> The privacy firewall, offline switch and spending limits ship in the same release as the first cloud adapter, so cloud calls never run without them.</li>
    <li><b>Workspaces and memory (4.2–4.3)</b> come before automation. Auto-resume needs persistent tasks, checkpoints and context transfer to resume the correct task safely [1, §24].</li>
    <li><b>Automation (4.4–4.5)</b> rebuilds the legacy Claude Auto-Resume on the gateway. The critical defects in [1, §03] become acceptance tests.</li>
    <li><b>Local AI, cost and multi-AI (4.6–4.8)</b> depend on working adapters and usage events from earlier releases.</li>
    <li><b>Developer studio, orchestration, desktop assistant and ecosystem (5.0–6.0)</b> add the riskiest capabilities last: file writes, terminal, screen capture and third-party code.</li>
  </ul>
  <h2>Release process for every build</h2>
  <ol>
    <li>Add a What's New entry in <code>src/lib/changelog.ts</code>. Bump the version in <code>package.json</code>, <code>src-tauri/tauri.conf.json</code> and <code>src-tauri/Cargo.toml</code>.</li>
    <li>Run <code>npm run build</code>, <code>cargo test</code> and <code>cargo clippy</code>, then the manual Windows checklist [1, §26].</li>
    <li>Run <code>scripts/release.ps1</code>. It builds the signed NSIS installer, writes <code>latest.json</code> and publishes a GitHub Release with the GitHub CLI.</li>
    <li>Installed copies find the release within 24 hours, or right away through Settings → Check for updates. Each download is verified against the signing key before it installs.</li>
  </ol>
  <h2>Assumptions</h2>
  <ul>
    <li>The GitHub releases repository is <code>AidenStickel/Omnex</code>, following the NestEgg naming pattern. It does not exist yet.</li>
    <li>Release numbers 4.6–4.8 and 5.8 are new. The handbook's sequence was split so that each release stays testable.</li>
    <li>"Split-Screen Conversations" (44) means the same prompt compared across models in 4.8. Release 4.0 adds a general split view (N2) that 44 will build on.</li>
  </ul>
</section>

${releasePages}

<section class="page">
  <div class="label">COVERAGE</div>
  <h1>Feature index</h1>
  <p>All ${Object.keys(data.features).length} features and the release that delivers each. * = new feature added after the handbook.</p>
  <div class="cols"><div>${indexTable(index.slice(0, half))}</div><div>${indexTable(index.slice(half))}</div></div>
  <h2>References</h2>
  <p class="foot">[1] Omnex Master Development Handbook, Nov. 2026, §§03, 16–26.<br>
  [2] Tauri Contributors, "Updater," Tauri v2 Documentation. [Online]. Available: https://v2.tauri.app/plugin/updater/<br>
  [3] IEEE Standards Association, IEEE SA - IEEE Style Manual, IEEE, 2021.</p>
</section>
</body></html>`;

const work = mkdtempSync(join(tmpdir(), "omnex-roadmap-"));
const htmlPath = join(work, "roadmap.html");
writeFileSync(htmlPath, html, "utf8");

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
console.log(`Wrote ${out} (${catalogCount} handbook + ${newCount} new features, ${data.releases.length} releases)`);
