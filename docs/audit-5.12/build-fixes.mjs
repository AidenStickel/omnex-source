// The 5.12 "Massive Hotfix Update" report: everything fixed, added and changed, with every finding's fix.
// Reads findings/*.json (what was wrong) and fixes/*.json (what each fixer did).
// Usage: PLAYWRIGHT_CORE=<path to playwright-core> node docs/audit-5.12/build-fixes.mjs
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";
const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

const AREAS = { core: "Core: storage, security, integrations", browser: "Browser extension", "usage-automation": "Usage, accounts and automation", "shell-ui": "App shell, settings and pages", "chat-core": "AI Chat and providers", code: "Code (agents, git, pull requests)", "server-sync": "Server, sync and updates", mobile: "Phone app" };
const ORDER = Object.keys(AREAS);
const SEV = ["critical", "high", "medium", "low"];
const STATUS = ["fixed", "partial", "needs-owner", "deferred", "not-a-bug"];

// What was wrong: every finding, keyed by id.
const finding = {};
for (const f of fs.readdirSync(path.join(here, "findings"))) for (const x of JSON.parse(fs.readFileSync(path.join(here, "findings", f), "utf8")).findings) finding[x.id] = x;
// What was done. A finding handed to another area (UI-05, MOB-14) keeps the record of the area that fixed it.
const fix = {};
const byArea = {};
for (const a of ORDER) {
  const j = JSON.parse(fs.readFileSync(path.join(here, "fixes", a + ".json"), "utf8"));
  for (const x of j.fixes) {
    const prev = fix[x.id];
    if (!prev || prev.status === "deferred") fix[x.id] = { ...x, area: a };
  }
}
for (const [id, x] of Object.entries(fix)) (byArea[x.area] ||= []).push(id);
const ids = Object.keys(finding);
const missing = ids.filter((id) => !fix[id]);
if (missing.length) throw new Error("findings with no fix record: " + missing.join(", "));
const all = ids.map((id) => ({ ...finding[id], ...fix[id], sev: finding[id].severity }));
const count = (xs, k, v) => xs.filter((x) => x[k] === v).length;

const esc = (s) => String(s ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
const li = (xs) => `<ul>${xs.map((x) => `<li>${x}</li>`).join("")}</ul>`;

// Hand-written summaries, from the eight fixers' reports and the lead's merge and live test.
const ADDED = [
  ["Restore and restart", "Settings → Backups can now restore a backup from inside Omnex. Your current data is saved as a backup first. Backups are kept by kind, checked every hour, and each computer keeps its own backup time."],
  ["Private details for browser tasks", "Browser → Setup has a Private details setting, default Redact. Emails, phone numbers and similar details become placeholders like [EMAIL1] before the AI sees them, and Omnex puts the real values back. Allow sends them unchanged."],
  ["Site approvals for Code sessions", "A Code session can act freely only on its own tabs, the Omnex tab group and localhost. On any other site it asks you first. A yes covers that site for 30 minutes."],
  ["One Omnex at a time", "Opening Omnex again focuses the running copy. Test copies started with OMNEX_DATA_DIR still run beside it."],
  ["Startup error box", "If Omnex can't start, it shows the reason in a message box instead of closing silently."],
  ["Signed portable copies", "From 5.12 on, portable copies in the version switcher are signed when published, and Omnex checks the signature before saving one."],
  ["Live link fallback on the phone", "The phone notices a dropped live link and falls back to the sync server only when a message never reached the PC."],
  ["Larger phone uploads", "The PC accepts phone uploads up to 40 MB (was 2 MB). Large photos are scaled down first."],
  ["Notification kinds", "11 kinds of notices that were silently dropped now show (browser, scheduled, report, budget, files and more). A test fails if a new kind is missing."],
  ["Emergency stop everywhere", "Emergency stop also stops browser tasks and syncs to your other computers, so they stay stopped until you turn Automation back on."],
  ["Click to run", "Code from answers that used web research or new attachments waits for a Run click. Artifact pages can't use WebRTC."],
  ["Live session warning", "Sending to a Code session that's still live in the CLI asks first: send here anyway, open a side chat, or cancel."],
  ["Discard closes the pull request", "Discarding a worktree session on the desktop also closes its open pull request and deletes the branch. The confirm dialog says so."],
  ["Unpair all browsers", "The Browser page can unpair every browser at once. Pairings expire after 90 days, and wrong pairing codes lock out."],
  ["Refresh keeps your work", "Refresh (button, F5, Ctrl+R) reloads data pages only. AI Chat, Code, Studio, the PDF reader, Documents and Notes keep their work."],
  ["Resync", "Server and sync can re-pull every row once after a schema upgrade or a downgrade, and on request."],
];
const CHANGED = [
  "Release builds unwind panics instead of aborting, so one bad PDF or crash in a helper no longer closes the whole app (CORE-01).",
  "Links and Open in browser buttons work again: the app had no opener permission (CORE-02).",
  "Documents save to the right document: the id, title and text are captured when a save is scheduled, and a deleted document can't come back (UI-01).",
  "A redaction choice can never turn into send as is: Retry has no Redact button and the backend refuses it (CHAT-02).",
  "Merging a worktree refuses when the main folder is on a different branch than the session's base (CODE-03).",
  "Sync updates run in one transaction, and a stuck sync is repaired when the app opens (SRV-01).",
  "Test copies get their own device id, start offline for versions before 5.9, and 5.12+ test copies can't sign in to the real sync server (SRV-02).",
  "Scheduled prompts and exports run only on the computer that added them (USE-02).",
  "The Fully automatic option is removed from Settings and Workflows (USE-33).",
  "Finished runs of repeating tasks older than 30 days are deleted about once an hour; the delete syncs (USE-29).",
  "Docker auto-start is on by default only on the server PC.",
  "Start fresh also removes saved API keys unless you untick the box.",
  "Use in Claude Code / Codex no longer rewrites CLAUDE.md and AGENTS.md; Instructions → Save writes them (CODE-08).",
  "Codex Accept edits asks before commands; mode switches also change the sandbox (CODE-05, CODE-35).",
  "Phone approval notifications are hidden on the lock screen; Allow opens the app and asks first (MOB-04).",
  "The / menu takes Enter only after arrow selection or an exact word like /fix; sites with their own / commands (Slack, GitHub, Notion) use //.",
  "Browsing-memory entries stay off for chats until you turn each on. Browser tasks waiting for an answer stop after 4 hours.",
  "The AI chat browser uses a private profile, so it can't see the Slack and ChatGPT panels' cookies (CORE-24).",
  "The audit log no longer syncs and keeps 90 days. Project archives are version 2 (older Omnex refuses them).",
  "Analyzing an attached file with Code & files on needs one Run click. Shared links opened before 5.12 may import once more.",
  "pdf.js 6 and jspdf 4: the critical jspdf advisory is gone; npm audit dropped from 11 issues to 6 moderate (AUTO-03).",
  "13 unused backend commands were removed (AUTO-04). Settings JSON keeps its key order (USE-34).",
];
const DECISIONS = [
  ["Fully automatic removed (USE-33)", "The audit found it unsafe. Keep it removed, or ask to bring it back."],
  ["30-day cleanup (USE-29)", "Old finished runs of repeating tasks are permanently deleted. Keep, or ask for a longer window."],
  ["SmartScreen in built-in windows (CORE-24)", "Child web views share one setting, so SmartScreen stays off for all of them."],
  ["WebView2 WebRTC flag (CHAT-27)", "One flag would close the last WebRTC gap in artifact pages, but it changes every Omnex window."],
  ["Shrinking JPEG/WebP/GIF (CHAT-29)", "Needs the image crate's jpeg feature (a new download). Today big ones are blocked with a message."],
  ["Windows crash cleanup (CODE-37)", "Ending agents and dev servers after a crash on Windows needs the windows-sys crate."],
  ["Connector tokens (CORE-19)", "Claude Code and Codex keep connector tokens in plain text in their own config; Omnex now says so."],
];
const NOT_LIVE = [
  "Your phone: token rotation sign-out (MOB-18), lock-screen approvals, the new Kotlin photo scaling (compiled in the APK build).",
  "Real Codex: Accept edits, mode switching, sandbox changes.",
  "Real Chrome with the extension: side panel, / menu on Slack, Code-session approvals, pairing lockout, extension reload after a build change.",
  "GitHub: Discard closing a pull request.",
  "Your server: backup.sh / restore.sh, ntfy-setup, Docker auto-start on the server PC. No Docker or Tailscale action was run.",
  "The first signed publish (publish-staged.ps1 / publish-mac.ps1 now sign portable copies).",
  "A real AI reply: Retry (the AI Chat fixer believes it always failed before 5.12), redaction, research stop.",
];
const LIVE = [
  ["settings_get_all answers (AUTO-01)", "pass"], ["Deleted document stays deleted when a late save arrives (UI-01)", "pass"], ["Notifications and backups lists load", "pass"],
  ["All 33 pages open without an error screen", "pass"], ["Roadmap shows 5.12 Massive Hotfix Update", "pass"], ["Ctrl+R runs Refresh, the window doesn't reload (UI-30)", "pass"],
  ["F5 keeps the page and its state (UI-03)", "pass"], ["Settings, Browser, Server pages render", "pass"], ["PDF reader opens with pdf.js 6", "pass"],
];
const CHECKS = [["cargo test", "528 passed, 0 failed, 10 ignored"], ["cargo clippy --all-targets", "0 warnings"], ["npm run build (tsc + vite)", "passes"], ["UI tests (node --test tests/ui)", "10 of 10"], ["flutter analyze", "no issues"], ["flutter test", "63 passed"], ["Extension (node --check)", "all files pass"], ["Live test on a test copy", "12 of 12; its one console warning (a missing React key on the Analytics heatmap) is fixed"]];

const stat = Object.fromEntries(STATUS.map((s) => [s, count(all, "status", s)]));
const sevTot = Object.fromEntries(SEV.map((s) => [s, count(all, "sev", s)]));
const css = `@page { size: Letter; margin: .5in .55in; } body { font-family: "Segoe UI", sans-serif; font-size: 9.3pt; color: #1b1b1f; line-height: 1.42; }
h1 { font-size: 28pt; margin: 0 0 4pt; } .sub { font-size: 13pt; color: #555; margin: 0 0 14pt; }
h2 { font-size: 16pt; border-bottom: 2px solid #8b5cf6; padding-bottom: 3pt; margin: 0 0 8pt; page-break-before: always; } h3 { font-size: 11.5pt; margin: 12pt 0 4pt; }
table { border-collapse: collapse; width: 100%; margin: 6pt 0; } td, th { border: 1px solid #ddd; padding: 3pt 6pt; text-align: left; vertical-align: top; } th { background: #f6f5fb; }
td.n, th.n { text-align: center; }
.big { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8pt; margin: 10pt 0; } .big div { border: 1px solid #e3e0f0; border-radius: 8px; padding: 8pt; } .big b { display: block; font-size: 20pt; }
.f { border: 1px solid #e6e6ea; border-left: 5px solid #bbb; border-radius: 6px; padding: 6pt 9pt; margin: 0 0 6pt; page-break-inside: avoid; }
.f.critical { border-left-color: #dc2626; } .f.high { border-left-color: #ea580c; } .f.medium { border-left-color: #ca8a04; } .f.low { border-left-color: #94a3b8; }
.f .h { font-weight: 700; font-size: 9.8pt; } .tag { display: inline-block; padding: 0 5pt; border-radius: 4px; background: #f1f0f7; font-size: 7.8pt; margin-left: 4pt; font-weight: 600; }
.st-fixed { background: #dcfce7; color: #166534; } .st-partial { background: #fef3c7; color: #92400e; } .st-needs-owner { background: #dbeafe; color: #1e40af; } .st-deferred { background: #e5e7eb; color: #374151; }
.f dl { display: grid; grid-template-columns: .95in 1fr; gap: 2pt 8pt; margin: 4pt 0 0; } .f dt { color: #666; font-weight: 600; } .f dd { margin: 0; }
.mono { font-family: Consolas, monospace; font-size: 7.8pt; color: #444; word-break: break-all; } .small { color: #666; font-size: 8.5pt; } ul { margin: 2pt 0 6pt; padding-left: 16pt; } li { margin: 1.5pt 0; }
.box { border: 1px solid #e3e0f0; background: #faf9ff; border-radius: 8px; padding: 8pt 10pt; margin: 8pt 0; }`;
const tag = (s) => `<span class="tag st-${s}">${s}</span>`;
const card = (x) => `<div class="f ${x.sev}"><div class="h">${esc(x.id)} · ${esc(x.title)}${tag(x.status)}<span class="tag">${x.sev}</span></div><dl>
<dt>What was wrong</dt><dd>${esc(x.scenario)}</dd><dt>What changed</dt><dd>${esc(x.note)}</dd>
<dt>Files</dt><dd class="mono">${esc((x.files || []).join("  ·  ")) || "none"}</dd><dt>Test</dt><dd class="mono">${esc(x.test || "none")}</dd></dl></div>`;

let html = `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body>
<h1>Omnex 5.12: Massive Hotfix Update</h1>
<p class="sub">Everything fixed, added and changed · built 2026-12-05 · not published yet</p>
<div class="box"><b>Purpose:</b> Show everything the 5.12 Massive Hotfix Update fixes, adds and changes, and how it was checked.<br>
<b>EX:</b> 5.12 deals with all ${ids.length} problems the 5.12 audit found in Omnex 5.11.1: ${stat.fixed} fixed, ${stat.partial} partly fixed, ${stat["needs-owner"]} waiting on your phone and ${stat.deferred} deferred. Every automated check passes and a live test on a test copy passed 12 of 12. Publishing still waits for your OK.</div>
<div class="big"><div><b>${ids.length}</b>findings</div><div><b>${stat.fixed}</b>fixed</div><div><b>${stat.partial}</b>partial</div><div><b>${stat["needs-owner"]}</b>needs your phone</div><div><b>${stat.deferred}</b>deferred</div></div>
<p><b>Size of the change:</b> 222 files, about 10,981 lines added and 3,572 removed, in 44 commits from eight area fixers, merged by the lead (6 merge conflicts resolved by hand, 2 cross-branch errors fixed).</p>
<h3>By area</h3><table><tr><th>Area</th>${STATUS.slice(0, 4).map((s) => `<th class="n">${s}</th>`).join("")}<th class="n">Total</th></tr>
${ORDER.map((a) => { const xs = all.filter((x) => x.area === a); return `<tr><td>${esc(AREAS[a])}</td>${STATUS.slice(0, 4).map((s) => `<td class="n">${count(xs, "status", s)}</td>`).join("")}<td class="n"><b>${xs.length}</b></td></tr>`; }).join("")}
<tr><td><b>Total</b></td>${STATUS.slice(0, 4).map((s) => `<td class="n"><b>${stat[s]}</b></td>`).join("")}<td class="n"><b>${ids.length}</b></td></tr></table>
<h3>By severity</h3><table><tr><th>Severity</th>${STATUS.slice(0, 4).map((s) => `<th class="n">${s}</th>`).join("")}<th class="n">Total</th></tr>
${SEV.map((v) => { const xs = all.filter((x) => x.sev === v); return `<tr><td>${v}</td>${STATUS.slice(0, 4).map((s) => `<td class="n">${count(xs, "status", s)}</td>`).join("")}<td class="n"><b>${sevTot[v]}</b></td></tr>`; }).join("")}</table>
<p class="small">UI-05 was fixed by the AI Chat area and MOB-14 by the Code area; each is counted once, where it was fixed.</p>

<h2>Critical and high: what was fixed</h2><p class="small">All ${sevTot.critical} critical and ${sevTot.high} high findings, with the fixer's one-line note.</p>
<table><tr><th style="width:.8in">Finding</th><th>Problem</th><th>Status</th><th>What changed</th></tr>
${all.filter((x) => x.sev === "critical" || x.sev === "high").sort((a, b) => SEV.indexOf(a.sev) - SEV.indexOf(b.sev)).map((x) => `<tr><td><b>${esc(x.id)}</b><br><span class="small">${x.sev}</span></td><td>${esc(x.title)}</td><td>${tag(x.status)}</td><td>${esc(x.note)}</td></tr>`).join("")}</table>

<h2>What's new</h2><table><tr><th style="width:1.7in">Addition</th><th>What it does</th></tr>${ADDED.map(([a, b]) => `<tr><td><b>${esc(a)}</b></td><td>${esc(b)}</td></tr>`).join("")}</table>
<h2>What works differently</h2>${li(CHANGED.map(esc))}
<h3>Decisions for you</h3><p class="small">The fixers stopped short on these because they change something app-wide, add a dependency or remove an option.</p>
<table><tr><th style="width:2in">Item</th><th>Where it stands</th></tr>${DECISIONS.map(([a, b]) => `<tr><td><b>${esc(a)}</b></td><td>${esc(b)}</td></tr>`).join("")}</table>

<h2>Partly fixed, waiting on you, or deferred</h2>
<table><tr><th style="width:.8in">Finding</th><th>Status</th><th>What's left</th></tr>${all.filter((x) => x.status !== "fixed").map((x) => `<tr><td><b>${esc(x.id)}</b></td><td>${tag(x.status)}</td><td>${esc(x.note)}</td></tr>`).join("")}</table>

<h2>How 5.12 was checked</h2>
<h3>Automated checks on the merged code</h3><table><tr><th>Check</th><th>Result</th></tr>${CHECKS.map(([a, b]) => `<tr><td>${esc(a)}</td><td>${esc(b)}</td></tr>`).join("")}</table>
<h3>Live test on a test copy</h3><p class="small">The merged build ran with its own empty data folder (OMNEX_DATA_DIR), offline, on port 1430, driven over the debug port. Your real Omnex, data and sync server were not touched.</p>
<table><tr><th>Check</th><th>Result</th></tr>${LIVE.map(([a, b]) => `<tr><td>${esc(a)}</td><td>${b}</td></tr>`).join("")}</table>
<h3>Not verified here (needs you or a real device)</h3>${li(NOT_LIVE.map(esc))}
<h3>How the work was done</h3>${li([
  "The 5.12 audit read the code of every area and found 317 problems (4 critical, 45 high, 146 medium, 122 low).",
  "Eight fixers, one per area, each worked in its own git worktree under shared rules (docs/audit-5.12/FIX-SPEC.md), re-read each cited line, fixed it, added tests for critical and high fixes, and recorded every finding.",
  "The lead merged the eight branches into fix/5.12, resolved 6 conflicts by keeping both sides, fixed 2 errors that only appeared once branches met, re-ran every check, and live-tested the result.",
].map(esc))}`;

for (const a of ORDER) {
  const xs = all.filter((x) => x.area === a).sort((p, q) => SEV.indexOf(p.sev) - SEV.indexOf(q.sev) || p.id.localeCompare(q.id, "en", { numeric: true }));
  html += `<h2>${esc(AREAS[a])} (${xs.length})</h2><p class="small">${STATUS.slice(0, 4).map((s) => `${count(xs, "status", s)} ${s}`).join(" · ")} · ${SEV.map((s) => `${count(xs, "sev", s)} ${s}`).join(" · ")}</p>${xs.map(card).join("")}`;
}
html += `</body></html>`;

const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const b = await chromium.launch({ channel: "msedge" });
const p = await b.newPage();
await p.setContent(html, { waitUntil: "load" });
const out = path.resolve(here, "..", "Omnex_5.12_Massive_Hotfix_Update.pdf");
await p.pdf({ path: out, format: "Letter", printBackground: true, margin: { top: ".5in", bottom: ".6in", left: ".55in", right: ".55in" }, displayHeaderFooter: true, headerTemplate: "<span></span>", footerTemplate: '<div style="font-size:7pt;color:#888;width:100%;text-align:center;font-family:Segoe UI">Omnex 5.12 Massive Hotfix Update · page <span class="pageNumber"></span> of <span class="totalPages"></span></div>' });
await b.close();
console.log(out, (fs.statSync(out).size / 1048576).toFixed(1) + " MB", JSON.stringify(stat));
