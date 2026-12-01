// Builds docs/Omnex_Recommendations_Multi_AI_Dashboard.pdf from content.mjs.
// Run: node docs/omnex-recommendations/build.mjs   (needs Playwright installed globally and Microsoft Edge)
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as C from "./content.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const OUT = join(here, "..", "Omnex_Recommendations_Multi_AI_Dashboard.pdf");
const HTML = join(here, "report.html");
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const LV = { H: ["High", "hi"], M: ["Medium", "me"], L: ["Low", "lo"] };
const EF = { S: "Small", M: "Medium", L: "Large" };
const pill = (cls, text) => `<span class="pill ${cls}">${esc(text)}</span>`;
const badges = (impact, effort, phase) =>
  `${pill("imp-" + LV[impact][1], "Impact " + LV[impact][0])}${pill("eff", "Effort " + EF[effort])}${pill("ph-" + phase.toLowerCase(), phase)}`;

let n = 0; // running recommendation number
const recCard = ([title, what, why, impact, effort, phase]) =>
  `<div class="rec"><div class="rec-head"><span class="num">${++n}</span><b>${esc(title)}</b><span class="grow"></span>${badges(impact, effort, phase)}</div>
   <p>${esc(what)}</p>${why ? `<p class="why"><b>Why:</b> ${esc(why)}</p>` : ""}</div>`;
const auditCard = ([title, what, impact, effort, phase]) => recCard([title, what, "", impact, effort, phase]);

const toc = [
  ["s1", "1. Summary: the vision and the top 20"],
  ["s2", "2. Product audit: what to change, simplify or cut"],
  ["s3", "3. The dashboard: widgets and views"],
  ["s4", "4. What to track: the full tracking catalog"],
  ["s5", "5. Where each number comes from"],
  ["s6", "6. More AIs to connect"],
  ["s7", "7. Feature recommendations by area"],
  ["s8", "8. Design rules for a live dashboard"],
  ["s9", "9. Engineering: how to make it real time"],
  ["s10", "10. Growth and community"],
  ["s11", "11. The plan: three phases"],
  ["s12", "12. How to measure success, and the risks"],
  ["a", "Appendix: quick wins and metric dictionary"],
];

const metricCount = C.TRACKING.reduce((a, c) => a + c.rows.length, 0);
const featureCount = C.FEATURES.reduce((a, f) => a + f.recs.length, 0);

const pipeline = `
<svg class="diagram" viewBox="0 0 900 300" xmlns="http://www.w3.org/2000/svg" font-family="Segoe UI, sans-serif">
  <defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#7c6bd6"/></marker></defs>
  ${[["Claude Code", "telemetry · hooks · logs"], ["Codex", "logs · notify · telemetry"], ["Gemini CLI", "telemetry"], ["APIs and gateways", "responses · usage reports"], ["Local AI and GPU", "Ollama · NVML"]]
    .map(([a, b], i) => `<g transform="translate(10,${12 + i * 56})"><rect width="200" height="46" rx="10" fill="#f4f2fc" stroke="#c9c0f2"/><text x="14" y="20" font-size="13" font-weight="700" fill="#2a1d5c">${a}</text><text x="14" y="36" font-size="10.5" fill="#5b5675">${b}</text></g><path d="M212,${35 + i * 56} C 260,${35 + i * 56} 260,150 300,150" fill="none" stroke="#7c6bd6" stroke-width="1.6" marker-end="url(#ar)"/>`)
    .join("")}
  <g transform="translate(305,95)"><rect width="190" height="110" rx="14" fill="url(#g1)"/><text x="95" y="40" text-anchor="middle" font-size="15" font-weight="800" fill="#fff">Omnex event bus</text><text x="95" y="62" text-anchor="middle" font-size="11" fill="#e2dcff">normalize: AI · account · device</text><text x="95" y="78" text-anchor="middle" font-size="11" fill="#e2dcff">session · metric · value · time</text><text x="95" y="94" text-anchor="middle" font-size="11" fill="#99f6e4">source + freshness</text></g>
  <defs><linearGradient id="g1" x1="0" x2="1"><stop offset="0" stop-color="#3b2a7a"/><stop offset="1" stop-color="#0f766e"/></linearGradient></defs>
  <path d="M497,150 L560,150" stroke="#7c6bd6" stroke-width="1.6" marker-end="url(#ar)"/>
  <g transform="translate(565,105)"><rect width="150" height="90" rx="12" fill="#ecfdf5" stroke="#99e2c8"/><text x="75" y="38" text-anchor="middle" font-size="13" font-weight="700" fill="#065f46">Time-series store</text><text x="75" y="56" text-anchor="middle" font-size="10.5" fill="#3f6b5e">1 s · 1 min · 1 h roll-ups</text><text x="75" y="72" text-anchor="middle" font-size="10.5" fill="#3f6b5e">SQLite, synced</text></g>
  ${[["Dashboard widgets", 20], ["Alerts and Inbox", 80], ["Phone and wallboard", 140], ["Reports and export", 200], ["Routing and rotation", 260]]
    .map(([t, y]) => `<path d="M717,150 C 745,150 745,${y + 18} 770,${y + 18}" fill="none" stroke="#7c6bd6" stroke-width="1.4" marker-end="url(#ar)"/><g transform="translate(772,${y})"><rect width="122" height="36" rx="9" fill="#fff" stroke="#c9c0f2"/><text x="61" y="22" text-anchor="middle" font-size="11" font-weight="600" fill="#2a1d5c">${t}</text></g>`)
    .join("")}
</svg>`;

const wire = `
<div class="wire">
  <div class="wbar"><b>Home</b><span>Today ▾</span><span>Edit layout</span><span>Wallboard</span></div>
  <div class="wgrid">
    <div class="w w2 c1"><b>Plan meters</b><i style="width:64%"></i><i style="width:38%"></i><i class="warn" style="width:86%"></i><small>Claude Personal · Work · ChatGPT</small></div>
    <div class="w c2"><b>Live tokens</b><span class="big">4.2k/min</span><small>● streaming · 182k today</small></div>
    <div class="w c3"><b>Waiting on you</b><span class="big">3</span><small>2 approvals · 1 question</small></div>
    <div class="w c4"><b>Limit forecast</b><span class="big">Thu 3 PM</span><small>Claude weekly at this pace</small></div>
    <div class="w w2 c5"><b>Agents now</b><small>● api-refactor · Claude · editing 3 files · 41% context</small><small>● docs-site · Codex · waiting for permission</small><small>○ tests · Claude · finished 4 min ago</small></div>
    <div class="w c6"><b>Subscription value</b><span class="big">$1,430</span><small>of API work this month</small></div>
    <div class="w c7"><b>Local GPU</b><span class="big">71%</span><small>qwen3:8b · 48 tok/s</small></div>
    <div class="w w2 c8"><b>Usage this week</b><div class="bars">${[30, 52, 41, 66, 48, 80, 58].map((h) => `<i style="height:${h}%"></i>`).join("")}</div></div>
    <div class="w c9"><b>Provider status</b><small>Anthropic ● OK</small><small>OpenAI ● OK</small><small>Google ● degraded</small></div>
    <div class="w c10"><b>Reset calendar</b><small>ChatGPT 5-h · 1 h 10 m</small><small>Claude weekly · Thu</small></div>
    <div class="w c11"><b>Context</b><span class="big">41%</span><small>api-refactor · 82k of 200k</small></div>
    <div class="w w2 c12"><b>Cost this month</b><span class="big">$18.40</span><small>API keys · budget $50 · on track</small></div>
  </div>
</div>`;

const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(C.META.title)}</title><style>
@page { size: Letter; margin: 0.65in 0.7in 0.75in;
  @bottom-left { content: "Omnex · Recommendations for the multi-AI dashboard"; font: 8px "Segoe UI", sans-serif; color: #8a84a8; }
  @bottom-right { content: counter(page) " / " counter(pages); font: 8px "Segoe UI", sans-serif; color: #8a84a8; } }
@page :first { @bottom-left { content: none; } @bottom-right { content: none; } }
* { box-sizing: border-box; }
body { font-family: "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif; color: #1d1a2e; font-size: 10.2pt; line-height: 1.5; margin: 0; }
h1 { font-size: 28pt; margin: 0 0 6px; letter-spacing: -.02em; line-height: 1.1; }
h2 { font-size: 17pt; margin: 0 0 10px; padding: 10px 0 6px; border-bottom: 3px solid #ece8ff; color: #2f2168; page-break-after: avoid; }
h3 { font-size: 12pt; margin: 18px 0 6px; color: #3b2a7a; page-break-after: avoid; }
p { margin: 4px 0 8px; }
.section { page-break-before: always; }
.cover { height: 9.4in; display: flex; flex-direction: column; justify-content: space-between; background: radial-gradient(70% 60% at 15% 10%, #5b3fd6 0%, transparent 60%), radial-gradient(60% 60% at 90% 30%, #0f766e 0%, transparent 60%), radial-gradient(70% 60% at 60% 100%, #9d2f6e 0%, transparent 60%), #120f25; color: #fff; border-radius: 22px; padding: 46px 44px; }
.cover .kicker { letter-spacing: .3em; font-size: 10pt; color: #b8adf5; font-weight: 700; }
.cover .sub { font-size: 13.5pt; color: #e6e1ff; max-width: 5.6in; margin-top: 14px; line-height: 1.45; }
.cover .stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; }
.cover .stat { background: rgba(255,255,255,.08); border: 1px solid rgba(255,255,255,.16); border-radius: 14px; padding: 12px 14px; }
.cover .stat b { font-size: 22pt; display: block; color: #99f6e4; }
.cover .stat span { font-size: 9.5pt; color: #ddd6fe; }
.cover .foot { font-size: 9pt; color: #c4b8f5; }
.ring { width: 74px; height: 74px; }
.toc a { display: flex; gap: 8px; padding: 7px 0; border-bottom: 1px dotted #d8d2f0; color: #1d1a2e; text-decoration: none; font-size: 11pt; }
.lead { font-size: 11.5pt; color: #3a3456; }
.vision { background: linear-gradient(120deg, #2a1d5c, #3b2a7a 55%, #0f766e); color: #fff; border-radius: 16px; padding: 18px 22px; font-size: 12.5pt; line-height: 1.45; margin: 6px 0 14px; }
.grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.box { border: 1px solid #e6e3f2; border-radius: 12px; padding: 10px 12px; page-break-inside: avoid; background: #fff; }
.box b { color: #2f2168; }
.box.gap { border-left: 4px solid #f59e0b; }
.box.ok { border-left: 4px solid #10b981; }
table { width: 100%; border-collapse: collapse; margin: 6px 0 12px; font-size: 9.1pt; }
tr { page-break-inside: avoid; }
th, td { text-align: left; vertical-align: top; padding: 6px 7px; border-bottom: 1px solid #ebe8f5; }
th { background: #f4f2fc; color: #2f2168; font-weight: 700; }
td:first-child { font-weight: 600; color: #231a4a; }
.rec { border: 1px solid #e6e3f2; border-radius: 12px; padding: 9px 12px 6px; margin: 7px 0; page-break-inside: avoid; }
.rec-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.rec-head b { font-size: 10.8pt; color: #231a4a; }
.rec p { margin: 4px 0; }
.rec .why { color: #4b4566; font-size: 9.4pt; }
.num { width: 22px; height: 22px; border-radius: 50%; background: linear-gradient(135deg, #8b6cf6, #2dd4bf); color: #fff; font-weight: 800; font-size: 8.5pt; display: grid; place-items: center; flex: none; }
.grow { flex: 1; }
.pill { font-size: 7.6pt; font-weight: 700; padding: 2px 7px; border-radius: 99px; white-space: nowrap; }
.imp-hi { background: #dcfce7; color: #166534; } .imp-me { background: #fef9c3; color: #854d0e; } .imp-lo { background: #e0e7ff; color: #3730a3; }
.eff { background: #f3e8ff; color: #6b21a8; }
.ph-now { background: #ffe4e6; color: #9f1239; } .ph-next { background: #e0f2fe; color: #075985; } .ph-later { background: #f1f5f9; color: #475569; }
.top20 td:nth-child(1) { width: 26px; } .top20 td:nth-child(2) { width: 30%; }
.cat-intro { color: #4b4566; margin: 0 0 4px; }
.note { background: #f8f7fe; border-left: 4px solid #8b6cf6; padding: 8px 12px; border-radius: 6px; margin: 8px 0; page-break-inside: avoid; }
.warn { background: #fff7ed; border-left-color: #f59e0b; }
.diagram { width: 100%; height: auto; margin: 8px 0 6px; }
.wire { border: 1px solid #d9d3f3; border-radius: 14px; padding: 10px; background: #15122a; color: #e8e4ff; page-break-inside: avoid; margin: 10px 0; }
.wbar { display: flex; gap: 14px; font-size: 9pt; color: #b8adf5; margin: 2px 4px 8px; } .wbar b { color: #fff; margin-right: auto; }
.wgrid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
.w { background: #211c3d; border: 1px solid #332b5c; border-radius: 10px; padding: 8px 10px; min-height: 74px; display: flex; flex-direction: column; gap: 4px; font-size: 8.5pt; }
.w2 { grid-column: span 2; }
.w b { font-size: 8.8pt; color: #fff; } .w small { color: #b9b2dc; font-size: 7.8pt; } .w .big { font-size: 15pt; font-weight: 800; color: #99f6e4; }
.w i { display: block; height: 6px; border-radius: 9px; background: linear-gradient(90deg, #a78bfa, #2dd4bf); } .w i.warn { background: linear-gradient(90deg, #fbbf24, #f59e0b); }
.bars { display: flex; align-items: flex-end; gap: 6px; height: 46px; } .bars i { flex: 1; height: auto; border-radius: 4px 4px 0 0; }
.widgets { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 7px; }
.widgets div { border: 1px solid #e6e3f2; border-radius: 10px; padding: 7px 9px; font-size: 8.8pt; page-break-inside: avoid; } .widgets b { display: block; color: #2f2168; font-size: 9.4pt; }
.phase { border: 1px solid #e6e3f2; border-radius: 14px; padding: 12px 16px; margin: 10px 0; page-break-inside: avoid; }
.phase h3 { margin: 0 0 2px; } .phase .t { color: #5b5675; font-size: 9.5pt; } .phase .exit { background: #ecfdf5; border-radius: 8px; padding: 6px 10px; margin-top: 6px; font-size: 9.4pt; }
ul { margin: 4px 0 8px 18px; padding: 0; } li { margin: 2px 0; }
.qw { columns: 2; column-gap: 24px; } .qw li { break-inside: avoid; list-style: "☐  "; }
.small { font-size: 8.8pt; color: #5b5675; }
.keep { page-break-inside: avoid; break-inside: avoid; }
.tight td, .tight th { padding: 3px 7px; font-size: 8.6pt; }
.qw li { margin: 1px 0; }
</style></head><body>

<div class="cover">
  <div>
    <svg class="ring" viewBox="0 0 100 100"><defs><linearGradient id="cr" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a78bfa"/><stop offset=".5" stop-color="#f472b6"/><stop offset="1" stop-color="#2dd4bf"/></linearGradient></defs><path d="M50,8 L86.37,29 L86.37,71 L50,92 L13.63,71 L13.63,29 Z" fill="rgba(255,255,255,.12)" stroke="url(#cr)" stroke-width="11" stroke-linejoin="round"/></svg>
    <div class="kicker" style="margin-top:22px">OMNEX · RECOMMENDATIONS</div>
    <h1 style="margin-top:10px">${esc(C.META.title)}</h1>
    <div class="sub">${esc(C.META.sub)}</div>
  </div>
  <div class="stats">
    <div class="stat"><b>${C.TOP20.length}</b><span>top priorities, ranked</span></div>
    <div class="stat"><b>${metricCount}</b><span>things to track, with sources</span></div>
    <div class="stat"><b>${featureCount + C.AUDIT.reduce((a, x) => a + x.items.length, 0)}</b><span>feature and product changes</span></div>
    <div class="stat"><b>3</b><span>phases to get there</span></div>
  </div>
  <div class="foot">${esc(C.META.baseline)} Recommendations only; the official plan stays in docs/roadmap.json. Companion idea lists: Omnex_200_New_Ideas.pdf and Omnex_Roadmap_Next_Chapter.pdf.</div>
</div>

<div class="section">
  <h2>Contents</h2>
  <div class="toc">${toc.map(([id, t]) => `<a href="#${id}"><span>${esc(t)}</span></a>`).join("")}</div>
  <h3>How to read the labels</h3>
  <p>${pill("imp-hi", "Impact High")} ${pill("imp-me", "Impact Medium")} ${pill("imp-lo", "Impact Low")} how much it moves Omnex toward the dashboard you want.
  ${pill("eff", "Effort Small")} days, ${pill("eff", "Effort Medium")} about one release, ${pill("eff", "Effort Large")} several releases.
  ${pill("ph-now", "Now")} next update or two, ${pill("ph-next", "Next")} after the foundation, ${pill("ph-later", "Later")} platform work.</p>
  <div class="note">Numbers in this report (for example "$1,430 of API work") are illustrative examples of what Omnex would show, not measurements.</div>
</div>

<div class="section" id="s1">
  <h2>1. Summary: the vision and the top 20</h2>
  <div class="vision">${esc(C.VISION.line)}</div>
  <div class="grid2">${C.VISION.pillars.map(([t, d]) => `<div class="box"><b>${esc(t)}</b><p>${esc(d)}</p></div>`).join("")}</div>
  <h3>What Omnex already does well</h3>
  <div class="grid2">${C.STRENGTHS.map((s) => `<div class="box ok">${esc(s)}</div>`).join("")}</div>
  <h3>The five biggest gaps</h3>
  ${C.GAPS.map(([t, d]) => `<div class="box gap" style="margin:6px 0"><b>${esc(t)}.</b> ${esc(d)}</div>`).join("")}
  <h3>The top 20, in order</h3>
  <table class="top20"><tr><th>#</th><th>Recommendation</th><th>What and why</th><th>Labels</th></tr>
  ${C.TOP20.map(([t, d, i, e, p], k) => `<tr><td>${k + 1}</td><td>${esc(t)}</td><td>${esc(d)}</td><td>${pill("imp-" + LV[i][1], LV[i][0])}<br>${pill("eff", EF[e])}<br>${pill("ph-" + p.toLowerCase(), p)}</td></tr>`).join("")}
  </table>
</div>

<div class="section" id="s2">
  <h2>2. Product audit: what to change, simplify or cut</h2>
  <p class="lead">Omnex grew fast, release by release. Before adding the next big layer, a few structural changes make everything after them easier.</p>
  ${C.AUDIT.map((a) => `<h3>${esc(a.area)}</h3>${a.items.map(auditCard).join("")}`).join("")}
</div>

<div class="section" id="s3">
  <h2>3. The dashboard: widgets and views</h2>
  <p class="lead">Turn the Overview into a home screen you arrange yourself. Widgets snap into a grid, can be resized, and every number in them opens its history. A sketch:</p>
  ${wire}
  <h3>Widget catalog (${C.WIDGETS.length})</h3>
  <div class="widgets">${C.WIDGETS.map(([t, d]) => `<div><b>${esc(t)}</b>${esc(d)}</div>`).join("")}</div>
  <h3>Views</h3>
  <ul>
    <li><b>Today</b> (default): what is running, what needs you, how much is left.</li>
    <li><b>Week</b>: pace, trends, value and limits hit.</li>
    <li><b>Wallboard</b>: full screen for a second monitor or tablet, read-only, no message content.</li>
    <li><b>Tray popover</b>: three meters, agents and the Inbox in a small window from the tray or menu bar.</li>
    <li><b>Phone</b>: the same widgets on the phone and as home-screen widgets.</li>
  </ul>
  <div class="note">Saved layouts (for example "Coding day" and "Writing day") and a per-widget time range make the same dashboard useful for different kinds of work.</div>
</div>

<div class="section" id="s4">
  <h2>4. What to track: the full tracking catalog</h2>
  <p class="lead">${metricCount} things worth tracking, grouped into ten areas. For each one: why it matters, where the number comes from, and how fresh it can be. Start with plan windows, tokens and context, cost and value, and agents; the rest builds on the same pipeline.</p>
  ${C.TRACKING.map((c) => `<div class="keep"><h3>${esc(c.cat)}</h3><p class="cat-intro">${esc(c.intro)}</p><table><tr><th style="width:27%">Track</th><th style="width:26%">Why</th><th>Source</th><th style="width:12%">Freshness</th></tr>${c.rows.map((r) => `<tr>${r.map((x) => `<td>${esc(x)}</td>`).join("")}</tr>`).join("")}</table></div>`).join("")}
</div>

<div class="section" id="s5">
  <h2>5. Where each number comes from</h2>
  <p class="lead">The accuracy rule: prefer official push streams (telemetry, hooks, notify), then local logs, then polled endpoints, and estimate only when nothing else exists. Label every number with its source.</p>
  ${pipeline}
  <p class="small" style="text-align:center">Every source feeds one event bus; the time-series store feeds every view.</p>
  ${C.SOURCES.map((s) => `<div class="${s.rows.length <= 4 ? "keep" : ""}"><h3>${esc(s.ai)}</h3><table><tr><th style="width:20%">Source</th><th style="width:30%">What it gives</th><th style="width:27%">How Omnex connects</th><th>Notes</th></tr>${s.rows.map((r) => `<tr>${r.map((x) => `<td>${esc(x)}</td>`).join("")}</tr>`).join("")}</table></div>`).join("")}
  <div class="note warn">Field names and endpoints change between versions. Check each tool's current documentation when building a connector, and keep sample data as test fixtures so a change shows up as a failing test, not as wrong numbers.</div>
</div>

<div class="section" id="s6">
  <h2>6. More AIs to connect</h2>
  <p class="lead">Claude and ChatGPT are deep today. These widen Omnex into a true multi-AI dashboard, roughly in order of value.</p>
  <table><tr><th style="width:26%">AI or tool</th><th style="width:22%">How</th><th>What Omnex gets</th><th style="width:9%">When</th></tr>
  ${C.PROVIDERS.map(([a, b, c, d]) => `<tr><td>${esc(a)}</td><td>${esc(b)}</td><td>${esc(c)}</td><td>${pill("ph-" + d.toLowerCase(), d)}</td></tr>`).join("")}</table>
  <div class="note">Tip: most API providers speak the OpenAI-compatible format, so one generic connector (base URL, key, price table) covers many of them at once.</div>
</div>

<div class="section" id="s7">
  <h2>7. Feature recommendations by area</h2>
  <p class="lead">${featureCount} features in ${C.FEATURES.length} areas, each with impact, effort and phase. Many build on the tracking pipeline from sections 4 and 5.</p>
  ${C.FEATURES.map((f) => `<h3>${esc(f.area)}</h3>${f.recs.map(recCard).join("")}`).join("")}
</div>

<div class="section" id="s8">
  <h2>8. Design rules for a live dashboard</h2>
  ${C.DESIGN.map(([t, d], i) => `<div class="rec"><div class="rec-head"><span class="num">${i + 1}</span><b>${esc(t)}</b></div><p>${esc(d)}</p></div>`).join("")}
</div>

<div class="section" id="s9">
  <h2>9. Engineering: how to make it real time</h2>
  <p class="lead">Every-second updates stay cheap and accurate when data is pushed, normalized once and stored once.</p>
  ${C.ENGINEERING.map(([t, d]) => `<div class="box" style="margin:7px 0"><b>${esc(t)}.</b> ${esc(d)}</div>`).join("")}
  <div class="note">Testing stays light, as you prefer: parser fixtures, Rust unit tests, mocked-screenshot regressions and a short real-app smoke test before each release. No full end-to-end suite is needed.</div>
</div>

<div class="section" id="s10">
  <h2>10. Growth and community</h2>
  ${C.GROWTH.map(([t, d]) => `<div class="box" style="margin:7px 0"><b>${esc(t)}.</b> ${esc(d)}</div>`).join("")}
</div>

<div class="section" id="s11">
  <h2>11. The plan: three phases</h2>
  <p class="lead">A suggested order. Each phase ends with something you can feel, and each builds on the one before.</p>
  ${C.PHASES.map((p) => `<div class="phase"><h3>${esc(p.name)}</h3><div class="t">${esc(p.time)}</div><ul>${p.items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul><div class="exit"><b>Done when:</b> ${esc(p.exit)}</div></div>`).join("")}
  <div class="note">When you pick items, add them to docs/roadmap.json so the in-app roadmap and the build roadmap PDF stay in sync.</div>
</div>

<div class="section" id="s12">
  <h2>12. How to measure success, and the risks</h2>
  <h3>Success measures for Omnex itself</h3>
  <table><tr><th style="width:24%">Measure</th><th>Target</th></tr>${C.SUCCESS.map(([a, b]) => `<tr><td>${esc(a)}</td><td>${esc(b)}</td></tr>`).join("")}</table>
  <h3>Risks and how to handle them</h3>
  <table><tr><th style="width:24%">Risk</th><th>How to handle it</th></tr>${C.RISKS.map(([a, b]) => `<tr><td>${esc(a)}</td><td>${esc(b)}</td></tr>`).join("")}</table>
</div>

<div class="section" id="a">
  <h2>Appendix: quick wins and metric dictionary</h2>
  <h3>${C.QUICK_WINS.length} quick wins (each a few days or less)</h3>
  <ul class="qw">${C.QUICK_WINS.map((q) => `<li>${esc(q)}</li>`).join("")}</ul>
  <h3>Metric dictionary</h3>
  <table class="tight"><tr><th style="width:24%">Metric</th><th>Definition</th><th style="width:12%">Unit</th></tr>${C.DICTIONARY.map(([a, b, c]) => `<tr><td>${esc(a)}</td><td>${esc(b)}</td><td>${esc(c)}</td></tr>`).join("")}</table>
</div>
</body></html>`;

writeFileSync(HTML, html, "utf8");
// Headless Edge prints the PDF; page numbers come from CSS @page margin boxes.
const edge = ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Microsoft/Edge/Application/msedge.exe"].find(existsSync);
const work = mkdtempSync(join(tmpdir(), "omnex-rec-"));
await promisify(execFile)(edge, ["--headless", "--disable-gpu", "--no-pdf-header-footer", `--user-data-dir=${join(work, "pdf")}`, "--virtual-time-budget=8000", `--print-to-pdf=${OUT}`, pathToFileURL(HTML).href], { windowsHide: true });
console.log("wrote", OUT);
