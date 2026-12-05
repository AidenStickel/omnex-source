// Combines docs/audit-5.12/findings/*.json into AUDIT.md and Omnex_5.12_Audit.pdf.
// Usage: PLAYWRIGHT_CORE=<path> node docs/audit-5.12/build-report.mjs
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const AREAS = { "chat-core": "AI Chat and providers", "usage-automation": "Usage, accounts and automation", code: "Code (agents, git, pull requests)", browser: "Browser extension (5.11)", "server-sync": "Server, sync and updates", "shell-ui": "App shell, settings and pages", mobile: "Phone app", core: "Core: storage, security, integrations", automated: "Automated checks" };
const SEV = ["critical", "high", "medium", "low"];
const verified = JSON.parse(fs.readFileSync(path.join(here, "verified.json"), "utf8"));
const files = fs.readdirSync(path.join(here, "findings")).filter((f) => f.endsWith(".json"));
const all = [];
const perArea = {};
for (const f of files) {
  const j = JSON.parse(fs.readFileSync(path.join(here, "findings", f), "utf8"));
  perArea[j.area] = { coverage: j.coverage, count: j.findings.length, sev: Object.fromEntries(SEV.map((s) => [s, 0])) };
  for (const x of j.findings) {
    x.area = j.area;
    if (verified[x.id]) { x.leadCheck = verified[x.id]; if (x.confidence !== "confirmed" && /confirmed/.test(verified[x.id])) x.confidence = "confirmed"; }
    if (verified[x.id]?.startsWith("raised to ")) x.severity = verified[x.id].split(" ")[2];
    perArea[j.area].sev[x.severity]++;
    all.push(x);
  }
}
const rank = (x) => SEV.indexOf(x.severity) * 10 + ["confirmed", "likely", "unverified"].indexOf(x.confidence);
all.sort((a, b) => rank(a) - rank(b));
const tot = Object.fromEntries(SEV.map((s) => [s, all.filter((x) => x.severity === s).length]));
const kinds = {};
for (const x of all) kinds[x.kind] = (kinds[x.kind] || 0) + 1;
const effort = { S: 0, M: 0, L: 0 };
for (const x of all) effort[x.effort] = (effort[x.effort] || 0) + 1;
const conf = { confirmed: 0, likely: 0, unverified: 0 };
for (const x of all) conf[x.confidence] = (conf[x.confidence] || 0) + 1;
const esc = (s) => String(s ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);

let md = `# Omnex 5.12 audit: everything that needs fixing or improving\n\nAudit of Omnex 5.11.1 (2026-12-05): eight code reviews (one per area) plus automated checks. **${all.length} findings**: ${SEV.map((s) => `${tot[s]} ${s}`).join(", ")}.\n\nConfidence: ${conf.confirmed} confirmed in the code, ${conf.likely} likely, ${conf.unverified} need a run. Effort: ${effort.S} small, ${effort.M} medium, ${effort.L} large.\n\n## By area\n\n| Area | Critical | High | Medium | Low | Total |\n|---|---|---|---|---|---|\n`;
for (const [a, v] of Object.entries(perArea)) md += `| ${AREAS[a] || a} | ${SEV.map((s) => v.sev[s]).join(" | ")} | ${v.count} |\n`;
md += `| **Total** | ${SEV.map((s) => `**${tot[s]}**`).join(" | ")} | **${all.length}** |\n\n## By kind\n\n${Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(" · ")}\n\n`;
md += `## Critical and high\n\n`;
for (const x of all.filter((x) => x.severity === "critical" || x.severity === "high")) md += `- **${x.id}** (${x.severity}, ${x.confidence}${x.leadCheck ? ", checked by the lead" : ""}) ${x.title} _${x.feature}_\n`;
md += `\n## All findings\n\n`;
for (const x of all) md += `### ${x.id} · ${x.severity} · ${x.kind} · ${x.confidence} · effort ${x.effort}\n**${x.title}**\n\n- Feature: ${x.feature}\n- Where: ${(x.where || []).join(", ")}\n- What happens: ${x.scenario}\n- Evidence: ${x.evidence}\n- Fix: ${x.fix}\n${x.leadCheck ? `- Lead check: ${x.leadCheck}\n` : ""}\n`;
md += `## Not covered\n\n`;
for (const [a, v] of Object.entries(perArea)) if (v.coverage?.not_read?.length) md += `- ${AREAS[a] || a}: ${v.coverage.not_read.join(", ")}\n`;
fs.writeFileSync(path.join(here, "AUDIT.md"), md);

const css = `@page { size: Letter; margin: .5in .55in; } body { font-family: "Segoe UI", sans-serif; font-size: 9.5pt; color: #1b1b1f; line-height: 1.4; }
h1 { font-size: 24pt; margin: 0 0 6pt; } h2 { font-size: 15pt; border-bottom: 2px solid #8b5cf6; padding-bottom: 3pt; margin: 18pt 0 8pt; }
table { border-collapse: collapse; width: 100%; } td, th { border: 1px solid #ddd; padding: 4pt 6pt; text-align: center; } td:first-child, th:first-child { text-align: left; }
.big { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8pt; margin: 10pt 0; } .big div { border: 1px solid #e3e0f0; border-radius: 8px; padding: 8pt; } .big b { display: block; font-size: 20pt; }
.f { border: 1px solid #e6e6ea; border-left: 4px solid #bbb; border-radius: 6px; padding: 6pt 8pt; margin: 0 0 6pt; page-break-inside: avoid; }
.f.critical { border-left-color: #dc2626; } .f.high { border-left-color: #ea580c; } .f.medium { border-left-color: #ca8a04; } .f.low { border-left-color: #94a3b8; }
.f .h { font-weight: 700; } .f .m { color: #666; font-size: 8.5pt; } .f p { margin: 2pt 0; } .tag { display: inline-block; padding: 0 5pt; border-radius: 4px; background: #f1f0f7; font-size: 8pt; margin-right: 3pt; }`;
const card = (x) => `<div class="f ${x.severity}"><div class="h">${esc(x.id)} · ${esc(x.title)}</div><div class="m"><span class="tag">${x.severity}</span><span class="tag">${esc(x.kind)}</span><span class="tag">${esc(x.confidence)}${x.leadCheck ? " · lead-checked" : ""}</span><span class="tag">effort ${x.effort}</span> ${esc(x.feature)}</div><p><b>What happens:</b> ${esc(x.scenario)}</p><p><b>Fix:</b> ${esc(x.fix)}</p><div class="m">${esc((x.where || []).join(", "))}</div></div>`;
let html = `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body><h1>Omnex 5.12 audit</h1><p>Everything that needs fixing or improving in Omnex 5.11.1, found by eight area reviews and automated checks on 2026-12-05.</p>
<div class="big"><div><b>${all.length}</b>findings</div>${SEV.map((s) => `<div><b>${tot[s]}</b>${s}</div>`).join("")}</div>
<p>${conf.confirmed} confirmed in the code · ${conf.likely} likely · ${conf.unverified} need a run. Effort: ${effort.S} small (under an hour), ${effort.M} medium (a few hours), ${effort.L} large (a day or more).</p>
<h2>By area</h2><table><tr><th>Area</th>${SEV.map((s) => `<th>${s}</th>`).join("")}<th>Total</th></tr>${Object.entries(perArea).map(([a, v]) => `<tr><td>${esc(AREAS[a] || a)}</td>${SEV.map((s) => `<td>${v.sev[s]}</td>`).join("")}<td><b>${v.count}</b></td></tr>`).join("")}<tr><td><b>Total</b></td>${SEV.map((s) => `<td><b>${tot[s]}</b></td>`).join("")}<td><b>${all.length}</b></td></tr></table>
<p><b>By kind:</b> ${Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(" · ")}</p>`;
for (const s of SEV) { const list = all.filter((x) => x.severity === s); if (list.length) html += `<h2>${s[0].toUpperCase() + s.slice(1)} (${list.length})</h2>${list.map(card).join("")}`; }
html += `</body></html>`;
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const b = await chromium.launch({ channel: "msedge" });
const p = await b.newPage();
await p.setContent(html, { waitUntil: "load" });
const out = path.resolve(here, "..", "Omnex_5.12_Audit.pdf");
await p.pdf({ path: out, format: "Letter", printBackground: true, margin: { top: ".5in", bottom: ".5in", left: ".55in", right: ".55in" } });
await b.close();
console.log(JSON.stringify({ total: all.length, ...tot, conf, effort }), "→", out);
