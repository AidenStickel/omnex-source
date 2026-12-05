// The complete audit PDF: every finding with all its fields, grouped by area, plus coverage.
// Usage: PLAYWRIGHT_CORE=<path> node docs/audit-5.12/build-full.mjs
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const AREAS = { "shell-ui": "App shell, settings and pages", "chat-core": "AI Chat and providers", "usage-automation": "Usage, accounts and automation", code: "Code (agents, git, pull requests)", browser: "Browser extension (5.11)", "server-sync": "Server, sync and updates", mobile: "Phone app", core: "Core: storage, security, integrations", automated: "Automated checks" };
const ORDER = ["core", "browser", "usage-automation", "shell-ui", "chat-core", "code", "server-sync", "mobile", "automated"];
const SEV = ["critical", "high", "medium", "low"];
const verified = JSON.parse(fs.readFileSync(path.join(here, "verified.json"), "utf8"));
const areas = ORDER.map((a) => {
  const j = JSON.parse(fs.readFileSync(path.join(here, "findings", a + ".json"), "utf8"));
  j.findings.sort((x, y) => SEV.indexOf(x.severity) - SEV.indexOf(y.severity));
  return j;
});
const all = areas.flatMap((a) => a.findings);
const tot = Object.fromEntries(SEV.map((s) => [s, all.filter((x) => x.severity === s).length]));
const conf = { confirmed: 0, likely: 0, unverified: 0 };
for (const x of all) conf[verified[x.id] ? "confirmed" : x.confidence]++;
const eff = { S: 0, M: 0, L: 0 };
for (const x of all) eff[x.effort]++;
const kinds = {};
for (const x of all) kinds[x.kind] = (kinds[x.kind] || 0) + 1;
const esc = (s) => String(s ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
const css = `@page { size: Letter; margin: .5in .55in; } body { font-family: "Segoe UI", sans-serif; font-size: 9.3pt; color: #1b1b1f; line-height: 1.4; }
h1 { font-size: 26pt; margin: 0 0 6pt; } h2 { font-size: 16pt; border-bottom: 2px solid #8b5cf6; padding-bottom: 3pt; margin: 0 0 8pt; page-break-before: always; } h3 { font-size: 11pt; margin: 12pt 0 4pt; }
table { border-collapse: collapse; width: 100%; margin: 6pt 0; } td, th { border: 1px solid #ddd; padding: 3pt 6pt; text-align: center; } td:first-child, th:first-child { text-align: left; }
.big { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8pt; margin: 10pt 0; } .big div { border: 1px solid #e3e0f0; border-radius: 8px; padding: 8pt; } .big b { display: block; font-size: 20pt; }
.f { border: 1px solid #e6e6ea; border-left: 5px solid #bbb; border-radius: 6px; padding: 7pt 9pt; margin: 0 0 7pt; page-break-inside: avoid; }
.f.critical { border-left-color: #dc2626; } .f.high { border-left-color: #ea580c; } .f.medium { border-left-color: #ca8a04; } .f.low { border-left-color: #94a3b8; }
.f .h { font-weight: 700; font-size: 10pt; } .tags { margin: 3pt 0; } .tag { display: inline-block; padding: 0 5pt; border-radius: 4px; background: #f1f0f7; font-size: 8pt; margin-right: 3pt; }
.tag.s { color: #fff; } .critical .tag.s { background: #dc2626; } .high .tag.s { background: #ea580c; } .medium .tag.s { background: #ca8a04; } .low .tag.s { background: #64748b; }
.f dl { display: grid; grid-template-columns: 1in 1fr; gap: 2pt 8pt; margin: 4pt 0 0; } .f dt { color: #666; font-weight: 600; } .f dd { margin: 0; }
.mono { font-family: Consolas, monospace; font-size: 8pt; color: #444; word-break: break-all; } .small { color: #666; font-size: 8.5pt; } ul { margin: 2pt 0 6pt; padding-left: 16pt; }`;
const card = (x) => `<div class="f ${x.severity}"><div class="h">${esc(x.id)} · ${esc(x.title)}</div><div class="tags"><span class="tag s">${x.severity}</span><span class="tag">${esc(x.kind)}</span><span class="tag">${verified[x.id] ? "confirmed (lead-checked)" : esc(x.confidence)}</span><span class="tag">effort ${x.effort}</span></div><dl><dt>Feature</dt><dd>${esc(x.feature)}</dd><dt>What happens</dt><dd>${esc(x.scenario)}</dd><dt>Evidence</dt><dd>${esc(x.evidence)}</dd><dt>Fix</dt><dd>${esc(x.fix)}</dd>${verified[x.id] ? `<dt>Lead check</dt><dd>${esc(verified[x.id])}</dd>` : ""}<dt>Where</dt><dd class="mono">${esc((x.where || []).join("  ·  "))}</dd></dl></div>`;
let html = `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body>
<h1>Omnex 5.12 audit: the complete report</h1>
<p>Every problem and improvement found in Omnex 5.11.1 on 2026-12-05, by eight area reviews (each read the code for its area) and automated checks (npm audit, type check, clippy, command wiring). Each finding has what goes wrong, the evidence in the code, where it is, and the fix.</p>
<div class="big"><div><b>${all.length}</b>findings</div>${SEV.map((s) => `<div><b>${tot[s]}</b>${s}</div>`).join("")}</div>
<p><b>Confidence:</b> ${conf.confirmed} confirmed in the code · ${conf.likely} likely · ${conf.unverified} need a run. <b>Effort:</b> ${eff.S} small (under an hour) · ${eff.M} medium (a few hours) · ${eff.L} large (a day or more).</p>
<h3>By area</h3><table><tr><th>Area</th>${SEV.map((s) => `<th>${s}</th>`).join("")}<th>Total</th></tr>${areas.map((a) => `<tr><td>${esc(AREAS[a.area])}</td>${SEV.map((s) => `<td>${a.findings.filter((x) => x.severity === s).length}</td>`).join("")}<td><b>${a.findings.length}</b></td></tr>`).join("")}<tr><td><b>Total</b></td>${SEV.map((s) => `<td><b>${tot[s]}</b></td>`).join("")}<td><b>${all.length}</b></td></tr></table>
<h3>By kind</h3><p>${Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} <b>${n}</b>`).join(" · ")}</p>
<h3>Severity</h3><ul><li><b>critical</b>: data loss, a usable security hole, a crash on a main path, or a shipped feature that can't work.</li><li><b>high</b>: a feature that often fails or does the wrong thing.</li><li><b>medium</b>: an edge-case failure, a confusing flow, or a partly built feature.</li><li><b>low</b>: polish, cleanup, small inconsistencies.</li></ul>
<h3>Critical and high at a glance</h3><ul>${all.filter((x) => x.severity === "critical" || x.severity === "high").map((x) => `<li><b>${esc(x.id)}</b> ${esc(x.title)}</li>`).join("")}</ul>
<p class="small">A few findings overlap between areas (for example AUTO-01 and CORE-03 are the same missing settings_all command; MOB-14 and a Code finding both cover remote commandsSave).</p>`;
for (const a of areas) {
  html += `<h2>${esc(AREAS[a.area])} (${a.findings.length})</h2><p class="small">${SEV.map((s) => `${a.findings.filter((x) => x.severity === s).length} ${s}`).join(" · ")}</p>${a.findings.map(card).join("")}`;
  const c = a.coverage || {};
  html += `<h3>What this review covered</h3><p class="small"><b>Read fully:</b> ${esc((c.read_fully || []).join(", ")) || "none listed"}</p><p class="small"><b>Skimmed:</b> ${esc((c.skimmed || []).join(", ")) || "none"}</p><p class="small"><b>Not read:</b> ${esc((c.not_read || []).join(", ")) || "none"}</p>`;
}
html += `</body></html>`;
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const b = await chromium.launch({ channel: "msedge" });
const p = await b.newPage();
await p.setContent(html, { waitUntil: "load" });
const out = path.resolve(here, "..", "Omnex_5.12_Audit_Complete.pdf");
await p.pdf({ path: out, format: "Letter", printBackground: true, margin: { top: ".5in", bottom: ".6in", left: ".55in", right: ".55in" }, displayHeaderFooter: true, headerTemplate: "<span></span>", footerTemplate: '<div style="font-size:7pt;color:#888;width:100%;text-align:center;font-family:Segoe UI">Omnex 5.12 audit · page <span class="pageNumber"></span> of <span class="totalPages"></span></div>' });
await b.close();
console.log(out, (fs.statSync(out).size / 1048576).toFixed(1) + " MB");
