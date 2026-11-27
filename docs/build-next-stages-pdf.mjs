// Builds docs/Omnex_Next_Stages_and_Connections_Guide.pdf.
// Deterministic, no network, no AI: Node renders HTML from docs/roadmap.json,
// src/lib/changelog.ts and KNOWN_BUGS.md, then Microsoft Edge (headless)
// prints it to PDF. Read-only on every project source file.
//
//   node docs/build-next-stages-pdf.mjs            -> writes the PDF
//   node docs/build-next-stages-pdf.mjs --html X   -> also copies the HTML to X (for screenshots)

import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const data = JSON.parse(readFileSync(join(here, "roadmap.json"), "utf8"));
const changelogSrc = readFileSync(join(root, "src", "lib", "changelog.ts"), "utf8");
const bugsSrc = readFileSync(join(root, "KNOWN_BUGS.md"), "utf8");
const out = join(here, "Omnex_Next_Stages_and_Connections_Guide.pdf");

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
// Inline markdown-ish: `code` and **bold**, after escaping.
const md = (s) => esc(s).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>");
const rel = (id) => {
  const r = data.releases.find((x) => x.id === id);
  if (!r) throw new Error(`roadmap.json has no release ${id}`);
  return r;
};
const fname = (id) => {
  const f = data.features[String(id)];
  if (!f) throw new Error(`roadmap.json has no feature ${id}`);
  return f[0];
};
const idLabel = (id) => (typeof id === "number" ? String(id) : `${id}*`);

// ---------- 1. current state, from changelog.ts + roadmap.json ----------
const notes = new Map();
for (const m of changelogSrc.matchAll(/version:\s*"([^"]+)",\s*date:\s*"([^"]+)",\s*title:\s*"([^"]+)"/g)) {
  notes.set(m[1].replace(/\.0$/, ""), { version: m[1], date: m[2], title: m[3] });
}
const delivered = {
  "4.0": "Tauri 2 + React shell with 8 pages, SQLite history, Credential Manager vault, signed in-app updates, split view, What's New, developer mode and a mock streaming AI.",
  "4.1": "Real chat with Claude, OpenAI, Gemini, OpenRouter, Mistral and DeepSeek (API keys) plus Ollama and LM Studio. Privacy firewall, offline switch, monthly budget, attachments, model switching and a context meter.",
  "4.2": "Projects with instructions and memory, full-text search, branching, ChatGPT/Claude history import, snapshots, export/restore and daily backups.",
  "4.3": "Knowledge base with keyword and local-embedding search, conversation summaries, global memory, per-memory permissions, offline projects and three new themes.",
  "4.4": "Automation queue with conversation lock, continuation, retry-after backoff, verification, dry run (default on), heartbeat health monitor, emergency stop and themed layouts.",
};
const built = data.releases.filter((r) => r.status === "built");
const todayRows = built
  .map((r) => {
    const n = notes.get(r.id);
    return `<tr><td><b>${esc(r.id)}</b></td><td><b>${esc(r.name)}</b><br><span class="muted">${n ? esc(n.title) + " · " + esc(n.date) : "not in changelog"}</span></td><td>${esc(delivered[r.id] ?? r.goal)}</td><td class="ids">${r.features.map(idLabel).join(", ")}</td></tr>`;
  })
  .join("");

const bugRows = bugsSrc
  .split(/\r?\n/)
  .filter((l) => l.startsWith("|") && !/^\|\s*-/.test(l) && !/^\|\s*Area\s*\|/.test(l))
  .map((l) => l.split("|").slice(1, -1).map((c) => c.trim()))
  .map(([a, i, p]) => `<tr><td>${md(a)}</td><td>${md(i)}</td><td>${md(p)}</td></tr>`)
  .join("");

// ---------- 2. next builds ----------
const bridgeRelease = {
  id: "4.4.1",
  name: "Subscription bridge",
  goal: "Chat through Claude Pro/Max and ChatGPT plans by driving the official Claude Code and Codex CLIs, with no API key.",
  exit: "Omnex detects both CLIs, shows signed-in status, streams and cancels a reply from each, never passes ANTHROPIC_API_KEY to the child, and runs with tools disabled and a read-only sandbox.",
  features: [],
  steps: [
    "Add two provider definitions (`claude-cli`, `codex-cli`) beside the HTTP adapters in `providers/mod.rs` [5].",
    "Detect each executable on PATH and run `claude auth status` / `codex login status` for the Connections page [7], [12].",
    "Spawn the CLI as a child process with a scrubbed environment. Remove `ANTHROPIC_API_KEY` so the subscription login is used [8].",
    "Write the conversation to stdin. Parse `stream-json` (Claude) or JSONL (Codex) line by line into the existing delta/finished events [9], [10].",
    "Pass `--tools \"\"` to Claude and `--sandbox read-only` to Codex. No command execution is possible in this release [9], [10].",
    "Map Stop to killing the child process tree. Map non-zero exit codes to a redacted error.",
    "Treat both as cloud providers, so the offline switch and privacy firewall apply (inference: consistent with the 4.1 gateway rules [3]).",
    "Record token usage from the final event where reported. Show “plan usage” instead of dollars.",
  ],
};
const steps = {
  "4.5": [
    "Extend the 4.4 task table with priority, dependency edges and a schedule rule. Reject dependency cycles at save time.",
    "Run schedules from a deterministic in-process timer that persists next-run times in SQLite. No LLM tokens are spent on scheduling.",
    "Add the tray icon, Windows notifications and global shortcuts through the Tauri plugins. Make emergency stop reachable from the tray with the main window closed.",
    "Build the visual queue (drag to reorder), templates, checkpoints, history and the session timeline on the existing audit events.",
    "Add approval gates as a task state that blocks until a person clicks Approve.",
    "Show the usage meter and reset countdown from reported provider limits where a provider returns them; show “unknown” otherwise.",
  ],
  "4.6": [
    "Read RAM and GPU/VRAM through Windows APIs and vendor libraries where present (assumption: NVIDIA via NVML; other vendors may expose less).",
    "Use the Ollama pull API with progress for downloads; reuse the 4.1 detection for LM Studio.",
    "Implement the compatibility checker and quantization advisor as a fixed rule table (parameters × quantization → memory). No model call is needed.",
    "Benchmark with a fixed prompt set and record tokens/second and first-token latency.",
    "Add load/unload, server start/stop and saved generation profiles.",
  ],
  "4.7": [
    "Roll the existing per-reply usage rows up by conversation, project, provider and day.",
    "Version the price table so old usage keeps the price in force when it ran. Fill prices for providers beyond Claude (a 4.1 limitation [4]).",
    "Add the subscription tracker as manual entries (plan, price, renewal day).",
    "Render the heatmap and dashboard; export CSV directly and PDF through the same Edge print path used for this document.",
    "Add an invoice reconciliation view that compares recorded spend to an amount the user types in.",
  ],
  "4.8": [
    "Generalize split view to fan one prompt out to N selected models, each with its own stream and cost line.",
    "Implement debate, consensus and review chains as fixed multi-step recipes over the gateway.",
    "Start the router as user-editable rules (task type → model) before any learned routing. Block cloud targets without consent.",
    "Add fallback and local-first preferences to the same rule table.",
    "Score models from explicit user ratings and verification results by task category.",
  ],
  "5.0": [
    "Add the file explorer restricted to user-approved project roots. Keep the 4.0 rule that the frontend never passes raw paths [3].",
    "Add the code editor and visual diff. Every write goes through a diff and an approval click.",
    "Run the terminal on Windows ConPTY. Each command needs per-command approval (features 82 and 20) and is logged.",
    "Integrate Git (checkpoints, diff, commit) and GitHub through the signed-in `gh` CLI, so Omnex stores no GitHub token.",
    "Index the codebase with the 4.3 FTS + local embedding pipeline. Add test running, failure analysis, app preview and the debugging center.",
    "Optional: allow the 4.4.1 bridge to run with tools enabled, but only inside this approval model.",
  ],
  "5.5": [
    "Define workflows as a stored directed acyclic graph. Validate acyclicity before run.",
    "Execute with a concurrency semaphore per provider and globally.",
    "Add a node editor UI and role presets for AI teams (programmer, designer, tester).",
  ],
  "5.8": [
    "Register the command palette and floating window as always-on-top Tauri windows behind a global shortcut.",
    "Capture a user-selected screen region only after an explicit click. Pass the image through the privacy firewall before any cloud vision model.",
    "Process clipboard content on demand only. Add voice through supported local or cloud speech engines, and dashboard widgets.",
  ],
  "6.0": [
    "Run extensions in a sandbox with a declared permission manifest (assumption: WebAssembly or a separate process; to be decided).",
    "Add the MCP client side (Omnex consumes external MCP servers) with per-tool approval.",
    "Ship the workflow marketplace with signed workflow packages and a review step before import.",
  ],
};
const deps = {
  "4.4.1": "4.1 gateway, 4.4 automation (bridge can serve queued tasks)",
  "4.5": "4.4 task state machine",
  "4.6": "4.1 local detection",
  "4.7": "4.1 usage rows and budget",
  "4.8": "4.1 adapters, 4.7 per-request cost",
  "5.0": "4.5 approval gates, 4.2 projects",
  "5.5": "4.8 multi-model, 4.5 queue",
  "5.8": "4.1 firewall, 4.5 shortcuts",
  "6.0": "5.0 approvals, 5.5 workflows",
};

const releaseBlock = (r, stepList, isNew) => {
  const rows = r.features.map((f) => `<span class="feat"><b>${idLabel(f)}</b> ${esc(fname(f))}</span>`).join("");
  return `
  <div class="rel">
    <div class="relhead"><span class="relid">${esc(r.id)}</span> ${esc(r.name)} ${isNew ? '<span class="pill">IN PROGRESS</span>' : '<span class="pill ghost">PLANNED</span>'}</div>
    <p><b>Goal.</b> ${esc(r.goal)}</p>
    <p class="small"><b>Depends on:</b> ${esc(deps[r.id] ?? "earlier releases")}</p>
    ${rows ? `<p class="small"><b>Features (${r.features.length}), by ID and name:</b></p><div class="feats">${rows}</div>` : '<p class="small muted">New release. It has no handbook feature IDs; it extends feature 41 (Unified AI Chat).</p>'}
    <p><b>Proposed engineering steps</b> <span class="tag">proposal</span></p>
    <ol class="tight">${stepList.map((s) => `<li>${md(s)}</li>`).join("")}</ol>
    <p class="done"><b>Done when:</b> ${esc(r.exit)}</p>
  </div>`;
};
const nextIds = ["4.5", "4.6", "4.7", "4.8", "5.0", "5.5", "5.8", "6.0"];
const nextBlocks = [releaseBlock(bridgeRelease, bridgeRelease.steps, true), ...nextIds.map((id) => releaseBlock(rel(id), steps[id], false))].join("");

// ---------- 3. new ideas (none of these are in roadmap.json) ----------
const ideas = [
  ["Connections", [
    ["I1", "BAA-eligible enterprise endpoints", "Route cloud chat to Azure OpenAI, Amazon Bedrock or Google Vertex AI accounts the organization already covers under a BAA.", "M", "4.7"],
    ["I2", "Gemini CLI bridge", "Add a third subscription bridge on the 4.4.1 pattern (assumption: its headless JSON mode must be verified first).", "M", "4.5"],
    ["I3", "Custom OpenAI-compatible endpoint", "Connect vLLM, llama.cpp server, Jan or a company gateway by URL without new code.", "S", "4.5"],
    ["I4", "Connection health and key rotation", "Show last success, error rate and key age per connection, and remind the user to rotate old keys.", "S", "4.5"],
  ]],
  ["Productivity", [
    ["I5", "Pins and bookmarks", "Pin key messages and jump to them from a per-project list.", "S", "4.5"],
    ["I6", "Conversation export", "Export a chat to Markdown, PDF or DOCX for notes and handoffs.", "S", "4.5"],
    ["I7", "Rich rendering", "Render tables, Mermaid diagrams and math in replies.", "S", "4.5"],
    ["I8", "Structured extraction", "Turn a reply into a CSV or JSON table with schema validation.", "M", "4.8"],
  ]],
  ["Privacy and security (PHI-safe)", [
    ["I9", "Safe Harbor de-identification", "Replace the 18 HIPAA Safe Harbor identifiers with placeholders before a cloud send, and restore them locally in the reply [17].", "L", "4.5"],
    ["I10", "BAA registry", "Mark which connections have a signed BAA; the firewall blocks detected PHI to all others.", "M", "4.5"],
    ["I11", "Tamper-evident disclosure log", "Hash-chain every cloud disclosure (who, what model, what data class) to support audit controls [18].", "M", "4.7"],
    ["I12", "Encrypted database with Windows Hello", "Encrypt the SQLite file at rest and unlock with Windows Hello [18].", "L", "4.6"],
    ["I13", "Auto-lock", "Lock the app after an idle period and hide content in the taskbar preview [18].", "S", "4.5"],
  ]],
  ["Local AI", [
    ["I14", "PDF, DOCX and OCR ingestion", "Extract text from PDFs, Word files and scans locally for chat and the knowledge base (closes a 4.1 limitation [4]).", "M", "4.6"],
    ["I15", "Local PHI detector", "Add a small local named-entity model behind the deterministic regex firewall to catch names and addresses.", "M", "4.6"],
    ["I16", "Built-in local runtime", "Bundle a llama.cpp sidecar so local AI works without installing Ollama or LM Studio.", "L", "5.8"],
  ]],
  ["Collaboration", [
    ["I17", "Encrypted project packs", "Share a project with a colleague as a password-encrypted, signed .omnex file.", "M", "5.5"],
    ["I18", "Solid pod sync", "Store projects and memory in the user's own Solid pod, so the user keeps data sovereignty [19].", "L", "6.0"],
    ["I19", "Read-only share export", "Publish one redacted conversation as a static HTML page.", "S", "4.7"],
  ]],
  ["Polish", [
    ["I20", "First-run connection wizard", "Walk new users through the decision chart in section 5 to their first message.", "S", "4.4.1"],
    ["I21", "Accessibility pass", "Meet WCAG 2.2 AA: keyboard-only use, screen-reader labels and contrast in every theme [20].", "M", "4.5"],
    ["I22", "Release hardening", "Add an Authenticode certificate and a password on the updater key (two open items in [4]).", "S", "4.5"],
  ]],
];
const ideaCount = ideas.reduce((n, [, l]) => n + l.length, 0);
const ideaTables = ideas
  .map(
    ([theme, list]) => `<h3>${esc(theme)}</h3>
  <table class="compact ideas"><thead><tr><th>ID</th><th>Idea</th><th>Value</th><th>Effort</th><th>Release</th></tr></thead><tbody>${list
    .map(([id, n, v, e, r]) => `<tr><td class="num">${id}</td><td><b>${esc(n)}</b></td><td>${md(v).replace(/\[(\d+)\]/g, "[$1]")}</td><td class="c"><span class="eff e${e}">${e}</span></td><td class="c">${r}</td></tr>`)
    .join("")}</tbody></table>`,
  )
  .join("");

// ---------- 4. gantt (relative units, estimates only) ----------
const gantt = [
  ["4.4.1", "Subscription bridge", 0, 1, "I20"],
  ["4.5", "Tasks and desktop controls", 1, 3, "I2–I7, I9, I10, I13, I21, I22"],
  ["4.6", "Local AI center", 4, 2, "I12, I14, I15"],
  ["4.7", "Usage and cost", 4, 2, "I1, I11, I19"],
  ["4.9", "MCP server, read-only †", 6, 1, "107 (server half)"],
  ["4.8", "Multi-AI", 6, 3, "I8"],
  ["5.0", "Developer studio", 9, 4, ""],
  ["5.5", "Orchestration", 13, 2, "I17"],
  ["5.8", "Desktop assistant", 13, 3, "I16"],
  ["6.0", "Ecosystem", 16, 3, "I18, 107 (client half)"],
];
const units = 19;
const ganttRows = gantt
  .map(
    ([id, n, s, w, add]) => `<div class="grow"><div class="glabel"><b>${id}</b> ${esc(n)}</div><div class="gtrack">${Array.from({ length: units }, (_, i) => `<span class="gtick" style="left:${(i / units) * 100}%"></span>`).join("")}<div class="gbar${id === "4.4.1" ? " now" : id === "4.9" ? " moved" : ""}" style="left:${(s / units) * 100}%;width:${(w / units) * 100}%">${w}</div></div><div class="gadd">${esc(add)}</div></div>`,
  )
  .join("");

// ---------- html ----------
const flow = (...boxes) => `<div class="flow">${boxes.map((b, i) => `${i ? '<span class="arrow">⇄</span>' : ""}<div class="fbox">${b}</div>`).join("")}</div>`;

const html = `<!doctype html><html><head><meta charset="utf-8"><title>Omnex Next Stages and Connections Guide</title><style>
@page { size: Letter; margin: 0.7in 0.75in 0.8in; }
* { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { font-family: "Segoe UI", Arial, sans-serif; color: #1a1530; font-size: 10.5pt; line-height: 1.45; margin: 0; }
.page { page-break-after: always; }
.page:last-child { page-break-after: auto; }
.label { color: #7a2be0; font-weight: 700; font-size: 9pt; letter-spacing: .08em; margin-bottom: 6px; }
h1 { font-size: 24pt; margin: 0 0 8px; color: #15112a; }
h2 { color: #7a2be0; font-size: 14pt; margin: 18px 0 6px; page-break-after: avoid; }
h3 { color: #7a2be0; font-size: 12pt; margin: 14px 0 6px; page-break-after: avoid; }
p { margin: 6px 0; }
table { width: 100%; border-collapse: collapse; margin: 8px 0; }
tr { page-break-inside: avoid; }
th { background: #16122b; color: #fff; text-align: left; padding: 6px 8px; font-size: 9.5pt; border-bottom: 2px solid #7a2be0; }
td { padding: 5px 8px; vertical-align: top; border-bottom: 1px solid #ece8f6; }
tbody tr:nth-child(even) td { background: #f3f0fb; }
.num { width: 34px; white-space: nowrap; }
.ids { font-size: 8.5pt; color: #3d3560; width: 120px; }
.c { text-align: center; white-space: nowrap; }
.compact td, .compact th { padding: 3px 6px; font-size: 8.8pt; }
.muted { color: #6a6285; }
.small { font-size: 9pt; }
.pill { background: #7a2be0; color: #fff; border-radius: 9px; padding: 1px 7px; font-size: 7.5pt; font-weight: 700; vertical-align: middle; }
.pill.ghost { background: #fff; color: #7a2be0; border: 1px solid #7a2be0; }
.tag { background: #fff4d6; color: #7a5600; border: 1px solid #e8c766; border-radius: 3px; padding: 0 5px; font-size: 7.5pt; font-weight: 700; text-transform: uppercase; }
.cover h1 { font-size: 40pt; letter-spacing: .04em; margin-top: 24px; }
.cover .tag2 { font-size: 15pt; color: #3d3560; }
.stats { display: flex; margin: 22px 0; } .stats div { flex: 1; background: #16122b; color: #fff; padding: 12px; font-weight: 700; border-right: 1px solid #3b3166; font-size: 15pt; }
.stats span { display: block; font-weight: 400; color: #c9bff0; font-size: 8.5pt; }
.box { background: #f3f0fb; border-left: 4px solid #7a2be0; padding: 8px 12px; margin: 10px 0; page-break-inside: avoid; }
.warn { background: #fff4f2; border-left: 4px solid #c0392b; padding: 8px 12px; margin: 10px 0; page-break-inside: avoid; }
.assume { background: #fffaea; border-left: 4px solid #d9a400; padding: 8px 12px; margin: 10px 0; page-break-inside: avoid; }
code { font-family: Consolas, monospace; font-size: 8.8pt; background: #f3f0fb; padding: 1px 4px; border-radius: 2px; }
pre { font-family: Consolas, monospace; font-size: 8.6pt; background: #16122b; color: #e9e4ff; padding: 8px 10px; border-radius: 4px; white-space: pre-wrap; margin: 6px 0; page-break-inside: avoid; }
.foot { color: #3d3560; font-size: 9pt; }
.rel { border-top: 3px solid #7a2be0; padding: 6px 2px 4px; margin: 0 0 12px; }
.relhead { page-break-after: avoid; }
.feats { display: flex; flex-wrap: wrap; gap: 3px 6px; margin: 2px 0 6px; } .feat { font-size: 8.6pt; background: #f3f0fb; border-radius: 3px; padding: 1px 6px; } .feat b { color: #7a2be0; }
.relhead { font-size: 14pt; font-weight: 700; color: #15112a; margin-bottom: 4px; }
.relid { background: #16122b; color: #fff; padding: 1px 8px; border-radius: 4px; margin-right: 6px; }
.done { background: #f3f0fb; padding: 5px 8px; border-radius: 4px; font-size: 9.5pt; }
ol.tight, ul.tight { margin: 4px 0 6px; padding-left: 22px; } ol.tight li, ul.tight li { margin: 1px 0; font-size: 9.6pt; }
.eff { display: inline-block; width: 18px; text-align: center; border-radius: 3px; font-weight: 700; color: #fff; font-size: 8pt; }
.eS { background: #2e9e6a; } .eM { background: #d08a00; } .eL { background: #c0392b; }
.ideas td:nth-child(2) { width: 150px; }
.grow { display: flex; align-items: center; margin: 5px 0; page-break-inside: avoid; }
.glabel { width: 190px; font-size: 9pt; }
.gtrack { position: relative; flex: 1; height: 22px; background: #f6f4fc; border-radius: 3px; }
.gtick { position: absolute; top: 0; bottom: 0; border-left: 1px dashed #ddd5f3; }
.gbar { position: absolute; top: 3px; bottom: 3px; background: #7a2be0; color: #fff; font-size: 8pt; font-weight: 700; text-align: center; line-height: 16px; border-radius: 3px; }
.gbar.now { background: #16122b; } .gbar.moved { background: #d08a00; }
.gadd { width: 140px; font-size: 8pt; color: #3d3560; padding-left: 8px; }
.route { display: flex; gap: 0; margin: 4px 0 10px; }
.flow { display: flex; align-items: center; flex-wrap: wrap; margin: 8px 0; page-break-inside: avoid; }
.fbox { border: 1.5px solid #7a2be0; border-radius: 5px; padding: 5px 9px; font-size: 8.8pt; background: #fff; max-width: 180px; text-align: center; }
.arrow { color: #7a2be0; font-size: 15pt; padding: 0 6px; }
.two { display: flex; gap: 14px; } .two > div { flex: 1; }
.pc td:first-child { width: 50%; }
.dec { display: flex; flex-direction: column; align-items: stretch; gap: 0; margin: 8px 0; }
.drow { display: flex; align-items: center; }
.q { flex: 0 0 300px; border: 2px solid #16122b; border-radius: 6px; padding: 7px 10px; font-weight: 600; font-size: 9.6pt; background: #fff; }
.yes { color: #2e9e6a; font-weight: 700; padding: 0 8px; font-size: 9pt; white-space: nowrap; }
.ans { flex: 1; background: #7a2be0; color: #fff; border-radius: 6px; padding: 7px 10px; font-weight: 700; font-size: 9.6pt; }
.no { margin-left: 130px; color: #c0392b; font-weight: 700; font-size: 9pt; padding: 3px 0; }
.check { list-style: none; padding-left: 0; margin: 4px 0; } .check li { font-size: 9.4pt; margin: 2px 0; } .check li::before { content: "☐ "; color: #7a2be0; font-weight: 700; }
.cards { display: flex; gap: 10px; flex-wrap: wrap; } .card { flex: 1 1 45%; border: 1px solid #ddd5f3; border-top: 4px solid #7a2be0; border-radius: 5px; padding: 6px 10px; page-break-inside: avoid; }
.card h4 { margin: 2px 0 4px; font-size: 11pt; color: #15112a; }
.toc td:first-child { width: 30px; }
</style></head><body>

<section class="page cover">
  <div class="label">OMNEX · NEXT STAGES AND CONNECTIONS GUIDE · ${esc(data.version)}</div>
  <h1>OMNEX</h1>
  <div class="tag2">Every AI. One destination. What comes after 4.4, and how to connect Claude, ChatGPT and other AI.</div>
  <div class="stats">
    <div>4.0–4.4<span>built and published</span></div>
    <div>4.4.1<span>subscription bridge, in progress</span></div>
    <div>8<span>planned releases, 4.5 → 6.0</span></div>
    <div>${ideaCount}<span>new feature ideas</span></div>
    <div>4<span>connection routes (A–D)</span></div>
  </div>
  <h2>Purpose</h2>
  <p>This document sets out the next Omnex builds and explains, step by step, how users connect cloud and local AI through Omnex.</p>
  <h2>Executive summary</h2>
  <p>Releases 4.0–4.4 deliver chat, workspaces, memory and safe automation [2], [3]. Release 4.4.1 adds a subscription bridge that uses the official Claude Code and Codex CLIs, so Claude Pro/Max and ChatGPT plans work without an API key [6]–[12]. This guide proposes ${ideaCount} new features, with PHI-safe privacy work first, and recommends moving a read-only Omnex MCP server forward to 4.9.</p>
  <h2>Contents</h2>
  <table class="toc compact"><tbody>
    <tr><td>1</td><td>Where Omnex is today</td></tr>
    <tr><td>2</td><td>Next builds and stages (4.4.1 → 6.0), sequencing and dependencies</td></tr>
    <tr><td>3</td><td>Additional ideas and features (${ideaCount})</td></tr>
    <tr><td>4</td><td>Updated roadmap (relative timeline)</td></tr>
    <tr><td>5</td><td>Connecting Claude, ChatGPT and other AI: routes A–D, limits, and the easiest-setup checklist</td></tr>
    <tr><td>6</td><td>Assumptions and inferences</td></tr>
    <tr><td>7</td><td>References</td></tr>
  </tbody></table>
  <div class="box"><b>How to read this document.</b> Facts about Omnex come from the project files [2]–[5]. Facts about vendor tools carry a bracketed citation. Items marked <span class="tag">proposal</span>, <span class="tag">inference</span> or <span class="tag">assumption</span> are the author's judgment and need confirmation. No dates appear anywhere; sizes are relative estimates.</div>
</section>

<section class="page">
  <div class="label">SECTION 1</div>
  <h1>Where Omnex is today</h1>
  <p>Omnex is a Tauri 2 + React + Rust desktop app for Windows [2]. Five releases are built and published [2], [3]. The table below is generated from <code>docs/roadmap.json</code> and <code>src/lib/changelog.ts</code>.</p>
  <table><thead><tr><th>Release</th><th>Name and changelog title</th><th>What it delivered</th><th>Feature IDs</th></tr></thead><tbody>${todayRows}</tbody></table>
  <h2>Current provider adapters</h2>
  <p>The provider list in <code>providers/mod.rs</code> has three local entries and six cloud entries [5]. Local: Mock AI, Ollama (<code>localhost:11434</code>) and LM Studio (<code>localhost:1234</code>). Cloud: Claude (Anthropic API), ChatGPT (OpenAI API), Gemini, OpenRouter, Mistral and DeepSeek. Every cloud adapter needs an API key [5].</p>
  <h2>Known limitations</h2>
  <p>Copied from <code>KNOWN_BUGS.md</code> at build time [4].</p>
  <table class="compact"><thead><tr><th>Area</th><th>Issue</th><th>Plan</th></tr></thead><tbody>${bugRows}</tbody></table>
</section>

<section class="page">
  <div class="label">SECTION 2</div>
  <h1>Next builds and stages</h1>
  <p>Each block lists the goal, the feature IDs from <code>roadmap.json</code>, the proposed engineering steps and the exit test ("done when") [2]. Engineering steps are proposals by this document's author. Feature names and exit tests come from the roadmap.</p>
  <h2>Recommended sequencing</h2>
  <table class="compact"><thead><tr><th>Order</th><th>Release</th><th>Why here</th></tr></thead><tbody>
    <tr><td>1</td><td>4.4.1 Subscription bridge</td><td>It removes the biggest setup barrier: users with a plan but no API key. It reuses the 4.1 gateway.</td></tr>
    <tr><td>2</td><td>4.5 Tasks and desktop controls</td><td>The 4.4 queue runs one task at a time [4]. Priorities, schedules and approval gates unblock later releases.</td></tr>
    <tr><td>3a</td><td>4.6 Local AI center</td><td>It is independent of 4.7. It can run in parallel with a second developer <span class="tag">inference</span>.</td></tr>
    <tr><td>3b</td><td>4.7 Usage and cost</td><td>Per-request cost is required for the 4.8 exit test [2].</td></tr>
    <tr><td>4</td><td>4.9 MCP server, read-only (new)</td><td>It lets Claude desktop and ChatGPT read Omnex projects early. It needs 4.3 memory permissions and the 4.7 disclosure log <span class="tag">proposal</span>.</td></tr>
    <tr><td>5</td><td>4.8 Multi-AI</td><td>It needs adapters, cost and consent rules.</td></tr>
    <tr><td>6</td><td>5.0 Developer studio</td><td>File writes and a terminal need the 4.5 approval gates.</td></tr>
    <tr><td>7</td><td>5.5 and 5.8</td><td>Orchestration and the desktop assistant are independent of each other.</td></tr>
    <tr><td>8</td><td>6.0 Ecosystem</td><td>Third-party code runs last, on top of approvals and workflows.</td></tr>
  </tbody></table>
  ${nextBlocks}
</section>

<section class="page">
  <div class="label">SECTION 3</div>
  <h1>Additional ideas and features</h1>
  <p>None of these ${ideaCount} ideas appear in <code>roadmap.json</code> [2]. All are proposals. Effort is a relative estimate: <span class="eff eS">S</span> small, <span class="eff eM">M</span> medium, <span class="eff eL">L</span> large. Everbetter is a healthcare company with a HIPAA focus, so the privacy group is weighted toward PHI safety.</p>
  ${ideaTables}
  <div class="assume"><b>Notes.</b> I9 follows the HHS Safe Harbor method [17]; de-identification alone does not make a cloud vendor HIPAA-compliant. I11–I13 map to HIPAA technical safeguards for audit controls, encryption and automatic logoff [18] <span class="tag">inference</span>. I18 supports Everbetter's data-sovereignty position through the Solid protocol [19].</div>
</section>

<section class="page">
  <div class="label">SECTION 4</div>
  <h1>Updated roadmap</h1>
  <p>This chart shows release order and relative size only. One column is one relative size unit. Units are estimates, not weeks or dates. Bars in the same columns can run in parallel. The right column shows where the new ideas (section 3) fit.</p>
  <div class="grow"><div class="glabel muted small">Release</div><div class="gtrack" style="background:none;height:14px"></div><div class="gadd muted">New ideas added</div></div>
  ${ganttRows}
  <p class="small"><span class="eff" style="background:#16122b;width:auto;padding:0 5px">dark</span> in progress · <span class="eff" style="background:#7a2be0;width:auto;padding:0 5px">purple</span> in roadmap.json · <span class="eff" style="background:#d08a00;width:auto;padding:0 5px">amber</span> proposed change. † 4.9 is a new release number proposed here.</p>
  <h2>Proposed roadmap changes</h2>
  <table class="compact"><thead><tr><th>Change</th><th>Reason</th></tr></thead><tbody>
    <tr><td>Insert 4.4.1 Subscription bridge.</td><td>It is being built now.</td></tr>
    <tr><td>Split feature 107 (MCP). Ship the read-only server half as 4.9. Keep the client half in 6.0.</td><td>Route D becomes usable sooner. The server exposes data under existing memory permissions and needs no third-party code.</td></tr>
    <tr><td>Put the privacy ideas I9, I10 and I13 into 4.5.</td><td>PHI controls should precede wider automation and multi-model fan-out.</td></tr>
    <tr><td>Run 4.6 and 4.7 in parallel.</td><td>They share no features and touch different modules <span class="tag">inference</span>.</td></tr>
    <tr><td>Add the new ideas to <code>roadmap.json</code> only after approval.</td><td>The roadmap PDF generator fails on unassigned features, so each accepted idea needs a release [2].</td></tr>
  </tbody></table>
  <div class="box">Total relative size from 4.4.1 to 6.0 is ${units} units on the critical path, with parallel work. This is an estimate for comparison between releases. It is not a schedule.</div>
</section>

<section class="page">
  <div class="label">SECTION 5</div>
  <h1>Connecting Claude, ChatGPT and other AI</h1>
  <p>Omnex offers four connection routes. Routes A and C are built. Route B is being built as 4.4.1. Route D is planned.</p>
  <table class="compact"><thead><tr><th>Route</th><th>What you sign in to</th><th>Cost model</th><th>Status</th></tr></thead><tbody>
    <tr><td><b>A. API keys</b></td><td>The provider's developer console (to create a key)</td><td>Pay per use, billed separately from chat plans</td><td>Built (4.1)</td></tr>
    <tr><td><b>B. Subscription bridge</b></td><td>Claude Code and/or Codex CLI, with your Claude or ChatGPT plan</td><td>Plan usage limits; no per-request dollar cost</td><td>Building (4.4.1)</td></tr>
    <tr><td><b>C. Local apps</b></td><td>Nothing</td><td>Free after download; uses your PC's hardware</td><td>Built (4.1)</td></tr>
    <tr><td><b>D. MCP (other direction)</b></td><td>The MCP client (for example Claude desktop)</td><td>Whatever the client's plan costs</td><td>Planned (107)</td></tr>
  </tbody></table>

  <h2>Route A: API keys</h2>
  <p><b>How it works.</b> Omnex calls the provider's HTTPS API directly with your key and streams the reply back [3], [5]. The key is stored in Windows Credential Manager under <code>Omnex / provider:&lt;id&gt;</code>; the database keeps only a reference [3].</p>
  ${flow("Omnex chat", "Gateway: offline switch, firewall, budget", "HTTPS + API key", "Provider API; tokens stream back")}
  <p><b>Setup steps</b></p>
  <ol class="tight">
    <li>Create a developer account at <code>platform.claude.com</code> (Claude) or <code>platform.openai.com</code> (ChatGPT/OpenAI) [21].</li>
    <li>Add a payment method or credits in that console. API billing is separate from Claude Pro or ChatGPT Plus [21].</li>
    <li>Create an API key and copy it.</li>
    <li>In Omnex, open <b>Connections</b>, pick the provider and paste the key. Click <b>Test</b>.</li>
    <li>Open <b>Chat</b>, choose the model and send a message.</li>
    <li>Set a monthly budget in <b>Settings</b>. The default is $5 [3].</li>
  </ol>
  <p><b>Supported now:</b> Claude, ChatGPT/OpenAI, Gemini, OpenRouter, Mistral and DeepSeek [5]. Only Claude prices are built in; other providers need a price in Settings to count toward the budget [4].</p>
  <table class="compact pc"><thead><tr><th>Pros</th><th>Cons</th></tr></thead><tbody>
    <tr><td>Official, documented and stable. Exact token counts and cost per reply. Works for every listed provider.</td><td>Separate bill from any chat plan. Requires a developer account. Not tested with a live key on this PC yet [4].</td></tr>
  </tbody></table>

  <h2>Route B: Subscription bridge via the official CLIs (4.4.1)</h2>
  <p><b>How it works.</b> Omnex runs the official <b>Claude Code</b> CLI or <b>OpenAI Codex</b> CLI as a hidden background process [21]. You sign in once inside that tool with your plan. Omnex never sees your credentials. Omnex writes the conversation to the CLI's stdin. It reads the reply as a stream of JSON events and shows the text as it arrives [9], [10].</p>
  ${flow("Omnex chat (stdin out, JSON events in)", "Child process: <code>claude -p</code> or <code>codex exec</code>", "CLI holds the vendor sign-in", "Anthropic / OpenAI service")}
  <div class="two">
  <div>
  <h3>Claude Code</h3>
  <p class="small"><b>Install</b> (any one) [6]:</p>
  <pre>irm https://claude.ai/install.ps1 | iex
winget install Anthropic.ClaudeCode
npm install -g @anthropic-ai/claude-code   # Node 22+</pre>
  <p class="small"><b>Sign in</b> with a Pro, Max, Team or Enterprise plan; the free plan does not include Claude Code [7], [8]:</p>
  <pre>claude auth login     # opens the browser
claude auth status    # exit code 0 = signed in</pre>
  <p class="small"><b>What Omnex runs</b> [9]:</p>
  <pre>claude -p --output-format stream-json --verbose
  --include-partial-messages --tools ""
  --append-system-prompt "&lt;Omnex instructions&gt;"</pre>
  <p class="small">Text arrives as <code>stream_event</code> → <code>content_block_delta</code> → <code>text_delta</code> [9]. <code>--tools ""</code> turns off built-in tools [9].</p>
  </div>
  <div>
  <h3>OpenAI Codex</h3>
  <p class="small"><b>Install</b> <span class="tag">assumption</span> (the official Windows install tab was not confirmed):</p>
  <pre>npm install -g @openai/codex</pre>
  <p class="small"><b>Sign in</b> with your ChatGPT plan [11], [12]:</p>
  <pre>codex login           # sign in with ChatGPT
codex login status</pre>
  <p class="small"><b>What Omnex runs</b> [10]:</p>
  <pre>codex exec --json --sandbox read-only
  --skip-git-repo-check</pre>
  <p class="small">Output is JSONL: <code>thread.started</code>, <code>item.*</code> events carrying agent messages, and <code>turn.completed</code> with usage [10]. Parts of this event format are not fully documented. Omnex's parser is <b>verified against the installed version at build time</b>.</p>
  </div>
  </div>
  <div class="box"><b>Key safety detail.</b> In <code>-p</code> mode an <code>ANTHROPIC_API_KEY</code> environment variable overrides the subscription login [8]. Omnex removes that variable from the child process, so the plan is used and no API charges occur by surprise.</div>
  <p><b>Setup steps for a non-expert</b></p>
  <ol class="tight">
    <li>Install Claude Code and/or Codex using one command above (PowerShell).</li>
    <li>Run <code>claude auth login</code> or <code>codex login</code>. Finish the sign-in in your browser.</li>
    <li>Restart Omnex. Open <b>Connections</b>. The bridge card shows “Installed” and “Signed in”.</li>
    <li>Pick “Claude (subscription)” or “ChatGPT (subscription)” as the model in Chat, and send.</li>
  </ol>
  <p><b>Commands and tools.</b> The 4.4.1 bridge runs with tools disabled (Claude) and a read-only sandbox (Codex). It cannot run commands or edit files. Command execution could be enabled later inside the 5.0 developer studio. There, each command would need approval through the Integrated Terminal (82) and Task Approval Gates (20) [2] <span class="tag">proposal</span>.</p>
  <p><b>Costs and limits.</b> Your plan's usage limits apply. There is no per-request dollar cost. Omnex shows plan usage where the CLI reports it, and otherwise shows tokens only.</p>
  <table class="compact pc"><thead><tr><th>Pros</th><th>Cons</th></tr></thead><tbody>
    <tr><td>Uses a plan you already pay for. No API key. Credentials stay in the vendor's tool. Official, installed software.</td><td>Plan limits can run out mid-work. Slower start per message (process launch). Event formats can change between CLI versions. Terms for third-party use are unclear (below).</td></tr>
  </tbody></table>
  <div class="warn"><b>Terms caveat.</b> Neither vendor's documentation reviewed for this guide addresses third-party apps driving these CLIs under a subscription [6]–[12]. Users should review the current terms of their plan. This route is for personal use on the user's own PC. <b>For any healthcare or PHI use, review the vendor's HIPAA and BAA terms first.</b> Do not send PHI over a consumer plan unless those terms clearly cover it.</div>

  <h2>Route C: Local apps (Ollama, LM Studio)</h2>
  <p><b>How it works.</b> The local app runs a model on your PC and serves an HTTP API on <code>localhost</code>. Omnex detects it automatically [3], [5]. Nothing leaves the PC, and the offline switch keeps these models working [3]. Ollama model names ending in <code>:cloud</code> or <code>-cloud</code> are treated as cloud models [5].</p>
  ${flow("Omnex chat", "http://localhost:11434 (Ollama) or :1234 (LM Studio)", "Model on your CPU/GPU", "Streamed tokens back")}
  <div class="two"><div>
  <h3>Ollama</h3>
  <ol class="tight"><li>Download and install Ollama for Windows from ollama.com [14].</li><li>Open PowerShell and pull a model, for example:<pre>ollama pull llama3.2
ollama pull nomic-embed-text   # for meaning search [4]</pre></li><li>Open Omnex → <b>Connections</b>. Ollama shows as running, with its models.</li><li>Pick the model in Chat.</li></ol>
  </div><div>
  <h3>LM Studio</h3>
  <ol class="tight"><li>Install LM Studio from lmstudio.ai [15].</li><li>Search for and download a model in its Discover tab.</li><li>Load the model and start the local server (default port 1234) [5], [15].</li><li>Open Omnex → <b>Connections</b>; LM Studio is detected. Pick the model in Chat.</li></ol>
  </div></div>
  <table class="compact pc"><thead><tr><th>Pros</th><th>Cons</th></tr></thead><tbody>
    <tr><td>Free per message. Private and offline. Best choice for PHI on a properly secured PC <span class="tag">inference</span>.</td><td>Needs RAM/VRAM; smaller models are less capable. Downloads are several GB. Hardware tools arrive in 4.6.</td></tr>
  </tbody></table>

  <h2>Route D: MCP, the other direction (planned)</h2>
  <p><b>How it works.</b> Omnex would run as a Model Context Protocol (MCP) server [13]. It would expose projects, memory and the knowledge base as MCP resources and tools. The Claude desktop app, ChatGPT (where MCP connectors are supported) and other MCP clients would then connect to Omnex. The user chats in that client, and the client reads Omnex data under Omnex's memory permissions <span class="tag">proposal</span>.</p>
  ${flow("Claude desktop / ChatGPT / other MCP client", "MCP request", "Omnex MCP server (read-only)", "Projects, memory, knowledge (permission-filtered)")}
  <p><b>Planned setup (draft).</b> 1) Turn on “MCP server” in Omnex Settings. 2) Copy the connection snippet Omnex shows. 3) Paste it into the client's MCP or connector settings. 4) Approve which projects the client may read. This is feature 107, planned for 6.0 [2]. This guide proposes shipping the read-only server half as 4.9.</p>
  <table class="compact pc"><thead><tr><th>Pros</th><th>Cons</th></tr></thead><tbody>
    <tr><td>Uses the client's own sign-in and plan. Omnex becomes the memory hub for every AI. Standard protocol.</td><td>Not built yet. Data leaves Omnex to whichever AI the client uses, so permissions and the disclosure log (I11) must come first.</td></tr>
  </tbody></table>
</section>

<section class="page">
  <div class="label">SECTION 5 (CONTINUED)</div>
  <h1>What is not possible or safe</h1>
  <table><thead><tr><th>Approach</th><th>Why Omnex will not do it</th></tr></thead><tbody>
    <tr><td><b>Scraping consumer chat websites</b> (chatgpt.com, claude.ai) or reusing their cookies or passwords</td><td>The handbook forbids collecting consumer passwords or cookies [1]. Session cookies grant full account access. Website changes break scrapers without warning <span class="tag">inference</span>.</td></tr>
    <tr><td><b>Typing into desktop apps by UI automation</b></td><td>The legacy Claude Auto-Resume used this approach. It caused wrong-window and duplicate sends [1]. Omnex 4.4 rebuilt automation on official APIs for that reason [3].</td></tr>
    <tr><td><b>“Sign in with ChatGPT” for third-party apps</b> [16]</td><td>This is a lead to evaluate only. It is unverified for Omnex. This guide makes no claim that it works for this use.</td></tr>
  </tbody></table>

  <h1 style="margin-top:22px">Easiest setup checklist</h1>
  <h2>Which route should I use?</h2>
  <div class="dec">
    <div class="drow"><div class="q">Handling PHI or patient data?</div><span class="yes">YES →</span><div class="ans">C (local). Use A only with a provider under a signed BAA.</div></div>
    <div class="no">NO ↓</div>
    <div class="drow"><div class="q">Have an API key, or willing to pay per use?</div><span class="yes">YES →</span><div class="ans">Route A: API keys</div></div>
    <div class="no">NO ↓</div>
    <div class="drow"><div class="q">Have Claude Pro/Max or a ChatGPT plan?</div><span class="yes">YES →</span><div class="ans">Route B: subscription bridge</div></div>
    <div class="no">NO ↓</div>
    <div class="drow"><div class="q">Want offline, private or free?</div><span class="yes">YES →</span><div class="ans">Route C: Ollama or LM Studio</div></div>
    <div class="no">Also ↓</div>
    <div class="drow"><div class="q">Want Claude desktop or ChatGPT to read Omnex projects?</div><span class="yes">YES →</span><div class="ans">Route D: MCP (planned)</div></div>
  </div>
  <p class="small muted">The PHI branch is a recommendation of this guide <span class="tag">inference</span>; it is not legal advice.</p>

  <h2>From install to first message</h2>
  <div class="cards">
    <div class="card"><h4>A · API key</h4><ul class="check">
      <li>Create a developer account and add credit</li><li>Create an API key</li><li>Omnex → Connections → paste key → Test</li><li>Settings → set monthly budget</li><li>Chat → pick model → send</li></ul></div>
    <div class="card"><h4>B · Subscription</h4><ul class="check">
      <li>Install Claude Code and/or Codex</li><li><code>claude auth login</code> / <code>codex login</code></li><li>Check <code>claude auth status</code> / <code>codex login status</code></li><li>Restart Omnex → Connections shows “Signed in”</li><li>Chat → pick “(subscription)” model → send</li></ul></div>
    <div class="card"><h4>C · Local</h4><ul class="check">
      <li>Install Ollama or LM Studio</li><li>Pull or download a model</li><li>LM Studio only: start the local server</li><li>Omnex → Connections shows it running</li><li>Chat → pick local model → send</li></ul></div>
    <div class="card"><h4>D · MCP (when built)</h4><ul class="check">
      <li>Omnex Settings → enable MCP server</li><li>Copy the connection snippet</li><li>Add it in the client's connector settings</li><li>Approve which projects it may read</li><li>Ask the client about your project</li></ul></div>
  </div>
</section>

<section class="page">
  <div class="label">SECTION 6</div>
  <h1>Assumptions and inferences</h1>
  <table class="compact"><thead><tr><th>#</th><th>Statement</th><th>Type</th></tr></thead><tbody>
    <tr><td>1</td><td>The Codex install command <code>npm install -g @openai/codex</code> is correct on Windows. The official Windows install tab was not confirmed.</td><td>Assumption</td></tr>
    <tr><td>2</td><td>The Codex JSONL event names match the installed CLI version. Omnex verifies them at build time.</td><td>Assumption</td></tr>
    <tr><td>3</td><td>The bridge providers count as cloud, so the offline switch and privacy firewall apply.</td><td>Inference from the 4.1 gateway design [3]</td></tr>
    <tr><td>4</td><td>4.6 and 4.7 can run in parallel.</td><td>Inference (no shared features in [2])</td></tr>
    <tr><td>5</td><td>A read-only MCP server is low enough risk to ship before 6.0.</td><td>Proposal</td></tr>
    <tr><td>6</td><td>Relative size units in section 4 reflect engineering effort. They are estimates and not dates.</td><td>Estimate</td></tr>
    <tr><td>7</td><td>Gemini CLI offers a headless JSON mode suitable for idea I2.</td><td>Assumption; not verified</td></tr>
    <tr><td>8</td><td>Vendor terms permit personal use of the bridge. Neither vendor's reviewed docs address it.</td><td>Open question</td></tr>
    <tr><td>9</td><td>Local models are the safest route for PHI on a secured PC.</td><td>Inference</td></tr>
    <tr><td>10</td><td>Engineering steps in section 2 are the author's proposals. Only goals, features and exit tests come from <code>roadmap.json</code>.</td><td>Proposal</td></tr>
    <tr><td>11</td><td>References [13]–[15] and [17]–[20] are cited as general references. They were not re-fetched while writing this guide.</td><td>Disclosure</td></tr>
  </tbody></table>

  <div class="label" style="margin-top:22px">SECTION 7</div>
  <h1>References</h1>
  <p class="foot">
  [1] Omnex Master Development Handbook, internal document, Nov. 2026.<br>
  [2] Omnex project, “docs/roadmap.json,” version ${esc(data.version)}.<br>
  [3] Omnex project, “src/lib/changelog.ts,” releases 4.0.0–4.4.0; and “ARCHITECTURE.md,” 2026.<br>
  [4] Omnex project, “KNOWN_BUGS.md,” 2026.<br>
  [5] Omnex project, “src-tauri/src/providers/mod.rs,” provider definitions, release 4.1.<br>
  [6] Anthropic, “Advanced setup,” Claude Code Docs. [Online]. Available: https://code.claude.com/docs/en/setup<br>
  [7] Anthropic, “CLI reference,” Claude Code Docs. [Online]. Available: https://code.claude.com/docs/en/cli-reference<br>
  [8] Anthropic, “Authentication,” Claude Code Docs. [Online]. Available: https://code.claude.com/docs/en/authentication<br>
  [9] Anthropic, “Run Claude Code programmatically,” Claude Code Docs. [Online]. Available: https://code.claude.com/docs/en/headless<br>
  [10] OpenAI, “Non-interactive mode,” Codex Docs. [Online]. Available: https://learn.chatgpt.com/docs/non-interactive-mode<br>
  [11] OpenAI, “Developer commands,” Codex Docs. [Online]. Available: https://learn.chatgpt.com/codex/developer-commands<br>
  [12] OpenAI, “Authentication,” Codex Docs. [Online]. Available: https://learn.chatgpt.com/codex/auth<br>
  [13] Model Context Protocol, “Specification.” [Online]. Available: https://modelcontextprotocol.io/specification<br>
  [14] Ollama, “Download Ollama.” [Online]. Available: https://ollama.com/download<br>
  [15] LM Studio, “LM Studio Docs.” [Online]. Available: https://lmstudio.ai/docs<br>
  [16] OpenAI, “Sign in with ChatGPT.” [Online]. Available: https://learn.chatgpt.com/siwc<br>
  [17] U.S. Dept. of Health and Human Services, “Guidance regarding methods for de-identification of protected health information in accordance with the HIPAA Privacy Rule,” Nov. 2012.<br>
  [18] Technical safeguards, 45 C.F.R. § 164.312.<br>
  [19] Solid Community Group, “Solid Protocol,” W3C. [Online]. Available: https://solidproject.org/TR/protocol<br>
  [20] W3C, “Web Content Accessibility Guidelines (WCAG) 2.2,” W3C Recommendation, Oct. 2023.<br>
  [21] Omnex 4.4.1 subscription bridge design brief, internal, Nov. 2026.<br>
  [22] IEEE Standards Association, <i>IEEE SA - IEEE Style Manual</i>, IEEE, 2021.</p>
  <p class="foot muted">Generated by <code>docs/build-next-stages-pdf.mjs</code> from roadmap.json ${esc(data.version)}. Rerun with <code>node docs/build-next-stages-pdf.mjs</code>.</p>
</section>
</body></html>`;

const work = mkdtempSync(join(tmpdir(), "omnex-next-"));
const htmlPath = join(work, "next.html");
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
console.log(`Wrote ${out} (${ideaCount} ideas, ${nextIds.length + 1} upcoming releases)`);
