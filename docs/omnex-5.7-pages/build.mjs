// Builds docs/Omnex_5.7_Every_Page.pdf: a screenshot of every page in the 5.7 "Live foundation" build
// (sample data, Aurora Glass), with what's new on each. Images: docs/omnex-5.7-pages/img/*.jpg.
// Run: node docs/omnex-5.7-pages/build.mjs
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const OUT = join(here, "..", "Omnex_5.7_Every_Page.pdf");
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");

// [image, page, menu place, what's new in 5.7 (empty = same as 5.6.11)]
const PAGES = [
  ["overview", "Overview", "Home", ["Your dashboard: ten live widgets (plan meters, live tokens, context, subscription value, limit forecast, reset calendar, agents now, waiting on you, queue, work done).", "Today / Week toggle and Customize (show, hide and reorder widgets). Click a number to see its history.", "Menu: the new Inbox with an unread count, quick tiles you choose with ✎, live plan usage at the bottom."]],
  ["chat", "AI Chat · new chat", "Chat", ["Chat list: ☑ Select to pick several chats (Shift-click for a range, Select all) and delete them together.", "Each chat keeps its AI's color (one color per AI everywhere)."]],
  ["chat-open", "AI Chat · a conversation", "Chat", ["Under each Claude or ChatGPT answer: what it would have cost at API prices (≈ API value).", "Side panel: live context, tokens and cache use for the account in use."]],
  ["inbox", "Inbox (new)", "Inbox", ["Replaces Messages. Waiting on you: task approvals and agents asking for permission.", "Agents now: every Claude Code and Codex session Omnex hears from, live.", "All notices with filters (Agents, Alerts, Usage, Runs) and Mark all read."]],
  ["usage", "Usage & Stats · plans", "Usage", ["Pace under every plan window (\"1.4%/h · runs out Tue 10:27 AM\").", "Freshness badge on every reading (Live from Anthropic · 6s ago); stale numbers fade."]],
  ["usage-1", "Usage & Stats · accounts, resets, value", "Usage", ["Accounts side by side with the same scales and a \"most room\" badge.", "Reset calendar for every account, with a bell to be told when one resets.", "Subscription value: what your plans did at API list prices, today and this month, per model."]],
  ["usage-2", "Usage & Stats · live, local AI, voice", "Usage", ["Live tokens and context per AI, now with cache hit rate.", "Local AI and GPU: load, VRAM, temperature, power, loaded models and tokens per second.", "Voice credits: ElevenLabs characters used, limit and reset."]],
  ["usage-3", "Usage & Stats · limits, alerts, export", "Usage", ["CSV download on the usage table.", "Smart alerts: pace, context 80% full, unusual usage, Monday summary, agents waiting or finished; quiet hours.", "Export the whole usage history as CSV or JSON."]],
  ["usage-4", "Usage & Stats · data health", "Usage", ["Data health: every source Omnex reads, its last answer and any problem in plain words.", "One-click Connect for Claude Code live telemetry and hooks, and Codex finished alerts."]],
  ["analytics", "Usage & Stats · spending and charts", "Usage", []],
  ["projects", "Projects", "Projects", []],
  ["documents", "Documents", "Documents", []],
  ["automation", "Automation · queue and autopilot", "Automation", ["Autopilot's plan box is a rectangle (5.6.11)."]],
  ["workflows", "Automation · workflows", "Automation", []],
  ["connections", "AI & Setup · connections", "AI & Setup", []],
  ["models", "AI & Setup · local models", "AI & Setup", []],
  ["installs", "Installs · apps", "Installs", []],
  ["aimodels", "Installs · AI models", "Installs", []],
  ["studio", "Developer", "Developer", []],
  ["accounts", "Accounts", "Accounts", ["Ctrl+Alt+A opens the account switcher from anywhere."]],
  ["settings", "Settings", "Settings", ["Search and categories you click to open (5.6.11). 5.7 adds a Developer category with the version switcher."]],
  ["whatsnew", "What's New", "What's New", ["The 5.7 notes are added when it's released."]],
  ["roadmap", "Roadmap", "What's New", ["Shows the new plan: 5.7 Live foundation through 6.0, then 6.1 and 6.2."]],
];

const html = `<!doctype html><html><head><meta charset="utf-8"><title>Omnex 5.7 · every page</title><style>
@page { size: 11in 8.5in; margin: 0.35in 0.45in 0.45in;
  @bottom-right { content: counter(page) " / " counter(pages); font: 8px "Segoe UI", sans-serif; color: #8a84a8; } }
@page :first { @bottom-right { content: none; } }
* { box-sizing: border-box; } body { font-family: "Segoe UI Variable Text", "Segoe UI", sans-serif; color: #1d1a2e; margin: 0; font-size: 10pt; }
.cover { height: 7.6in; border-radius: 22px; padding: 44px; color: #fff; display: flex; flex-direction: column; justify-content: space-between;
  background: radial-gradient(70% 60% at 12% 8%, #5b3fd6 0%, transparent 60%), radial-gradient(60% 60% at 92% 30%, #0f766e 0%, transparent 60%), radial-gradient(70% 60% at 60% 100%, #9d2f6e 0%, transparent 60%), #120f25; }
.cover h1 { font-size: 34pt; margin: 10px 0 0; } .cover p { font-size: 13pt; color: #e6e1ff; max-width: 7in; }
.kick { letter-spacing: .3em; font-size: 10pt; color: #b8adf5; font-weight: 700; }
.toc { columns: 3; font-size: 10pt; color: #ddd6fe; } .toc div { break-inside: avoid; padding: 2px 0; }
.pg { page-break-before: always; display: flex; flex-direction: column; gap: 8px; height: 7.6in; }
.head { display: flex; align-items: baseline; gap: 10px; } .head h2 { margin: 0; font-size: 16pt; color: #231a4a; } .head span { color: #7a73a0; font-size: 10pt; }
.pg img { width: 100%; max-height: 5.7in; object-fit: contain; object-position: left top; border-radius: 10px; border: 1px solid #e6e3f2; }
.new { display: flex; flex-wrap: wrap; gap: 4px 18px; } .new div { font-size: 9.6pt; color: #3a3456; } .new b { color: #7c3aed; }
.same { color: #8a84a8; font-size: 9.6pt; }
</style></head><body>
<div class="cover"><div><div class="kick">OMNEX 5.7 · LIVE FOUNDATION</div><h1>Every page in the next update</h1>
<p>Screenshots of the 5.7 build as it stands now, with sample data (no real accounts or messages), in the Aurora Glass look. Each page says what's new in 5.7.</p></div>
<div class="toc">${PAGES.map(([, t], i) => `<div>${i + 1}. ${esc(t)}</div>`).join("")}</div>
<p style="font-size:9.5pt;color:#c4b8f5">Still being built for 5.7: the version switcher (Settings → Developer) and the ElevenLabs Voice Studio. They'll be added to this book when they're done.</p></div>
${PAGES.map(([img, title, place, news]) => `<div class="pg"><div class="head"><h2>${esc(title)}</h2><span>menu: ${esc(place)}</span></div>
<img src="${pathToFileURL(join(here, "img", img + ".jpg")).href}">
${news.length ? `<div class="new">${news.map((n) => `<div><b>New ·</b> ${esc(n)}</div>`).join("")}</div>` : `<div class="same">Same as 5.6.11, with the new menu (Inbox, quick tiles) and colors.</div>`}</div>`).join("")}
</body></html>`;
const file = join(here, "pages.html");
writeFileSync(file, html, "utf8");
const edge = ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Microsoft/Edge/Application/msedge.exe"].find(existsSync);
await promisify(execFile)(edge, ["--headless", "--disable-gpu", "--no-pdf-header-footer", `--user-data-dir=${join(mkdtempSync(join(tmpdir(), "omnex-pg-")), "p")}`, "--virtual-time-budget=10000", `--print-to-pdf=${OUT}`, pathToFileURL(file).href], { windowsHide: true });
console.log("wrote", OUT);
