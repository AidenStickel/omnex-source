// Builds docs/Omnex_4.5_What_to_Expect.pdf, a plain-language guide for the app owner.
// Deterministic, no network, no AI: Node renders HTML (content is written below and
// grounded in docs/release-4.5-spec.md), then Microsoft Edge (headless) prints it to PDF.
// Read-only on every project source file.
//
//   node docs/build-4.5-expect-pdf.mjs            -> writes the PDF
//   node docs/build-4.5-expect-pdf.mjs --html X   -> also copies the HTML to X (for screenshots)

import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const specPath = join(here, "release-4.5-spec.md");
const spec = readFileSync(specPath, "utf8");
const out = join(here, "Omnex_4.5_What_to_Expect.pdf");

// Guard: fail loudly if the spec no longer contains the IDs this guide describes.
const requiredIds = ["11", "12", "13", "14", "15", "17", "18", "19", "20", "21", "22", "23", "24", "25", "26", "29", "30", "N8", "N9", "N10", "N11", "N12", "N13", "N14", "N15"];
const missing = requiredIds.filter((id) => !new RegExp(`^\\|\\s*${id}\\s*\\|`, "m").test(spec));
if (missing.length) throw new Error(`release-4.5-spec.md is missing feature IDs: ${missing.join(", ")}`);

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const md = (s) => esc(s).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>");
const PLANNED = '<span class="tag">planned</span>';
const EST = '<span class="tag">estimate</span>';
const UNVER = '<span class="tag">not yet verified</span>';
const ASSUME = '<span class="tag">assumption</span>';

// Pull the "Honest limits" column for N-ideas straight from the spec table.
const honest = {};
for (const line of spec.split(/\r?\n/)) {
  const m = line.match(/^\|\s*(N\d+)\s*\|/);
  if (!m) continue;
  const cells = line.split("|").slice(1, -1).map((c) => c.trim());
  if (cells.length >= 4) honest[m[1]] = cells[3];
}

// ---------- at a glance ----------
const glance = [
  ["Automation queue", [
    ["A visual list of queued prompts you can drag to reorder and edit in place", "Automation page", "11"],
    ["Priority chips: low, normal, high, urgent", "Automation page", "12"],
    ["“Run after” links between tasks", "Automation page, task form", "13"],
    ["Run a task at a set date and time", "Automation page, task form", "14"],
    ["Repeat a task hourly, daily, weekly or on weekdays", "Automation page, task form", "15"],
    ["Saved prompts with fill-in blanks like {{client}}", "Chat composer and task form", "17"],
    ["Save a finished run as a progress note in project memory", "Automation page, task detail", "18"],
    ["Task history with filters by state and project", "Automation page", "19"],
    ["“Waiting for your approval” pause before a task sends", "Automation page", "20"],
    ["Live activity feed of automation and chat events", "Automation page", "23"],
    ["Timeline of every attempt, per task and overall", "Automation page", "29"],
  ]],
  ["Usage and limits", [
    ["Requests and tokens used today and this month, per AI provider", "Automation page (usage meter)", "21"],
    ["“Out of usage until 2:00 AM” with a live countdown", "Automation page (usage meter)", "22, N11"],
  ]],
  ["Desktop controls", [
    ["Tray icon: open, pause/resume, emergency stop, offline, quit", "Windows taskbar tray", "24, 25"],
    ["Windows pop-up notifications for done, failed, approval, reset", "Windows notification area", "26"],
    ["Keyboard shortcuts: Ctrl+Alt+O, Ctrl+Alt+P, Ctrl+Alt+S", "Anywhere in Windows", "30, 25"],
  ]],
  ["Statistics and storage", [
    ["CPU, RAM, uptime, OS and Omnex usage numbers", "Statistics page", "N8"],
    ["Each drive as a pie chart and bar graph; file types per folder", "Storage page", "N8"],
  ]],
  ["Slack messaging", [
    ["Your Slack channels and DMs; read and send messages", "Messages page", "N9"],
  ]],
  ["AI app connections", [
    ["Omnex bridge chats appear in Claude Code and Codex resume lists", "Chat (subscription models)", "N13"],
    ["Claude Code and Codex sessions on this PC appear in Omnex live", "Conversation list (Session Sync)", "N14"],
  ]],
  ["Computer actions", [
    ["Approve/Deny cards when the AI wants to open, read, write or run something", "Chat; turned on in Settings", "N15"],
  ]],
  ["Mac build", [
    ["Mac installers next to Windows ones on GitHub, clearly labeled", "GitHub Releases page", "N10"],
  ]],
];
const glanceRows = glance
  .map(([area, rows]) =>
    `<tr class="grp"><td colspan="3">${esc(area)}</td></tr>` +
    rows.map(([what, where, id]) => `<tr><td>${esc(what)}</td><td>${esc(where)}</td><td class="c ids">${esc(id)}</td></tr>`).join(""))
  .join("");

// ---------- diagrams (hand-drawn inline SVG) ----------
const svgDefs = (id) => `<defs><marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#7a2be0"/></marker></defs>`;
const box = (x, y, w, h, title, sub, dark = false) => `
  <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${dark ? "#16122b" : "#ffffff"}" stroke="#7a2be0" stroke-width="2"/>
  <text x="${x + w / 2}" y="${y + (sub ? h / 2 - 4 : h / 2 + 5)}" text-anchor="middle" font-size="13" font-weight="700" fill="${dark ? "#ffffff" : "#15112a"}">${title}</text>
  ${sub ? `<text x="${x + w / 2}" y="${y + h / 2 + 14}" text-anchor="middle" font-size="10.5" fill="${dark ? "#c9bff0" : "#6a6285"}">${sub}</text>` : ""}`;
let mk = "ah1";
const arrow = (x1, y1, x2, y2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#7a2be0" stroke-width="2" marker-end="url(#${mk})"/>`;

mk = "ah1";
const queueSvg = `<svg viewBox="0 0 680 210" width="100%" xmlns="http://www.w3.org/2000/svg" font-family="Segoe UI, Arial, sans-serif">${svgDefs(mk)}
  ${box(10, 30, 140, 64, "1. Queue", "3 prompts waiting")}
  ${arrow(150, 62, 178, 62)}
  ${box(180, 30, 140, 64, "2. Limit hit", "“resets at 2 AM”")}
  ${arrow(320, 62, 348, 62)}
  ${box(350, 30, 140, 64, "3. Countdown", "Out of usage · 4:12:09")}
  ${arrow(490, 62, 518, 62)}
  ${box(520, 30, 150, 64, "4. Auto-resume", "next prompt at 2:01 AM", true)}
  <path d="M595,94 C595,170 85,170 85,98" fill="none" stroke="#7a2be0" stroke-width="2" stroke-dasharray="5 4" marker-end="url(#ah1)"/>
  <text x="340" y="160" text-anchor="middle" font-size="11" fill="#3d3560">one at a time · waits for each reply to finish · repeats until the queue is empty</text>
  <text x="340" y="196" text-anchor="middle" font-size="10" fill="#6a6285">If the provider gives no reset time, Omnex shows a safe guess labeled “estimated”.</text>
</svg>`;

mk = "ah3";
const approvalSvg = `<svg viewBox="0 0 680 230" width="100%" xmlns="http://www.w3.org/2000/svg" font-family="Segoe UI, Arial, sans-serif">${svgDefs(mk)}
  ${box(5, 40, 130, 64, "1. AI proposes", "“Open report.xlsx”")}
  ${arrow(135, 72, 168, 72)}
  ${box(170, 30, 150, 84, "2. You decide", "Approve or Deny card", true)}
  ${arrow(320, 72, 383, 72)}
  <text x="351" y="64" text-anchor="middle" font-size="10" font-weight="700" fill="#2e9e6a">Approve</text>
  ${box(385, 40, 130, 64, "3. Omnex runs", "only that one action")}
  ${arrow(515, 72, 543, 72)}
  ${box(545, 40, 130, 64, "4. Audit log", "who, what, when")}
  ${arrow(245, 114, 245, 160)}
  <text x="255" y="142" font-size="10" font-weight="700" fill="#c0392b">Deny</text>
  ${box(170, 162, 150, 50, "Nothing runs", "the denial is logged too")}
  <polyline points="320,187 610,187 610,108" fill="none" stroke="#7a2be0" stroke-width="2" marker-end="url(#ah3)"/>
  <text x="465" y="180" text-anchor="middle" font-size="10" fill="#6a6285">every decision is recorded</text>
</svg>`;

mk = "ah2";
const syncSvg = `<svg viewBox="0 0 680 170" width="100%" xmlns="http://www.w3.org/2000/svg" font-family="Segoe UI, Arial, sans-serif">${svgDefs(mk)}
  ${box(10, 20, 190, 60, "Claude Code / Codex", "session files on this PC")}
  ${box(245, 20, 190, 60, "Omnex", "Session Sync + bridge", true)}
  ${box(480, 20, 190, 60, "claude.ai / ChatGPT apps", "cloud only")}
  <line x1="200" y1="42" x2="243" y2="42" stroke="#7a2be0" stroke-width="2" marker-end="url(#ah2)"/>
  <line x1="245" y1="60" x2="202" y2="60" stroke="#7a2be0" stroke-width="2" marker-end="url(#ah2)"/>
  <text x="222" y="104" text-anchor="middle" font-size="10" fill="#2e9e6a" font-weight="700">live, both ways</text>
  <line x1="435" y1="50" x2="478" y2="50" stroke="#c0392b" stroke-width="2" stroke-dasharray="4 4"/>
  <text x="457" y="104" text-anchor="middle" font-size="10" fill="#c0392b" font-weight="700">no live link</text>
  <text x="575" y="104" text-anchor="middle" font-size="10" fill="#6a6285">use Import (4.2) instead</text>
  <text x="340" y="146" text-anchor="middle" font-size="10.5" fill="#3d3560">Local sessions sync. Consumer cloud chats need a manual export and Import.</text>
</svg>`;

// ---------- area pages ----------
const area = ({ n, title, ids, what, steps, example, note }) => `
<section class="page">
  <div class="label">AREA ${n} · FEATURE IDS ${esc(ids)}</div>
  <h1>${esc(title)} ${PLANNED}</h1>
  <h2>What it does</h2>
  ${what.map((p) => `<p>${p}</p>`).join("")}
  <h2>How to use it</h2>
  <ol class="tight">${steps.map((s) => `<li>${s}</li>`).join("")}</ol>
  <div class="example"><div class="exlabel">EXAMPLE</div>${example}</div>
  ${note ?? ""}
</section>`;

const areas = [
  {
    n: 1, title: "Automation queue", ids: "11–15, 17–20, 23, 29",
    what: [
      "The Automation page becomes a visual to-do list for your AI prompts [1].",
      "You can drag tasks to reorder them and edit a queued task without deleting it [1].",
      "Each task shows a priority chip: low, normal, high or urgent [1].",
      "A task can wait for other tasks to finish first [1].",
      "A task can run at a set time, or repeat hourly, daily, weekly or on weekdays [1].",
      "A task marked “requires approval” pauses with “Waiting for your approval” before each send [1].",
      "A live feed and a timeline show what happened and when [1].",
    ],
    steps: [
      "Open <b>Automation</b> and click <b>New task</b>.",
      "Type the prompt, or insert a saved template and fill its blanks (for example <code>{{client}}</code>).",
      "Pick a priority. Optionally set <b>Run at</b>, <b>Repeat</b> and <b>Run after</b> (another task).",
      "Tick <b>Requires approval</b> if you want to check each send yourself.",
      "Drag the task up or down to change its place in line.",
      "Watch progress in the activity feed. Open a task to see its timeline and history.",
      "After a good result, click <b>Save as checkpoint</b> to keep a progress note in project memory.",
    ],
    example: "Every weekday at 7:00 AM you want a summary of yesterday's notes. You save a template “Summarize notes for {{date}}”, create a task from it, and set Repeat = weekdays. Each time it finishes, Omnex schedules the next run for the following weekday at 7:00 AM.",
    note: `<div class="box">Exact button labels are ${ASSUME}. The spec names the behaviors, not the final wording [1].</div>`,
  },
  {
    n: 2, title: "Usage and limits", ids: "21, 22, N11",
    what: [
      "A usage meter shows requests and tokens per AI provider, today and this month [1].",
      "Plan-based providers (for example a Claude Pro plan through Claude Code) show their limit status [1].",
      "Omnex notices when a provider says you are out of usage [1].",
      "It reads the reset time from the provider's message and shows a live countdown [1].",
      "The queue waits during the countdown and resumes by itself afterward [1].",
    ],
    steps: [
      "Open <b>Automation</b> and look at the usage meter at the top.",
      "Queue your prompts as usual. You do not need to do anything when a limit hits.",
      "If a provider is out of usage, its card reads “Out of usage until HH:MM” with a countdown.",
      "Leave Omnex running (it can sit in the tray). The queue resumes after the reset.",
      "If the time says <b>estimated</b>, the provider gave no exact time; Omnex is using a safe guess.",
    ],
    example: `You queue 3 prompts at night. Claude Code says the usage limit resets at 2 AM. Omnex shows a countdown and sends the next prompt at 2:01 AM. It sends them one at a time and waits for each to finish. ${EST} The one-minute buffer is illustrative.`,
    note: `<div class="figure">${queueSvg}<div class="cap">Figure 1. The usage-limit queue flow [1].</div></div>`,
  },
  {
    n: 3, title: "Desktop controls: tray, notifications, shortcuts", ids: "24, 25, 26, 30",
    what: [
      "Omnex gets an icon in the Windows tray, next to the clock [1], [5].",
      "The tray menu offers open, pause/resume automation, emergency stop, offline toggle and quit [1].",
      "Windows pop-up notifications tell you when a task finishes, fails, needs approval, or when usage resets [1], [3].",
      "Three keyboard shortcuts work even when Omnex is in the background [1], [4].",
    ],
    steps: [
      "Close the Omnex window. Omnex keeps running in the tray.",
      "Right-click the tray icon to pause, stop or go offline.",
      "Press <b>Ctrl+Alt+O</b> to bring Omnex to the front.",
      "Press <b>Ctrl+Alt+P</b> to pause or resume automation.",
      "Press <b>Ctrl+Alt+S</b> for an emergency stop.",
      "Click a notification to jump to the task it is about.",
    ],
    example: "You are in a spreadsheet when a notification says “Task needs approval.” You click it, Omnex opens on that task, and you approve it. Later you notice a task looping, so you press Ctrl+Alt+S without leaving your spreadsheet.",
    note: `<table class="compact"><thead><tr><th>Shortcut</th><th>Action</th></tr></thead><tbody>
      <tr><td><code>Ctrl+Alt+O</code></td><td>Open or focus Omnex</td></tr>
      <tr><td><code>Ctrl+Alt+P</code></td><td>Pause or resume automation</td></tr>
      <tr><td><code>Ctrl+Alt+S</code></td><td>Emergency stop</td></tr></tbody></table>
      <div class="assume">Another app may already use one of these shortcuts. In that case the shortcut may not reach Omnex ${ASSUME}. Clicking a notification to open its task is ${ASSUME}.</div>`,
  },
  {
    n: 4, title: "Statistics and storage", ids: "N8",
    what: [
      "A <b>Statistics</b> page shows your PC's CPU, memory, uptime and Windows version [1].",
      "It also shows how much you use Omnex [1].",
      "A <b>Storage</b> page shows every drive with a used/free pie chart and a bar graph [1].",
      "For folders you choose, it breaks space down by file type (photos, videos, documents and so on) [1].",
    ],
    steps: [
      "Open <b>Statistics</b> for a quick health check of your PC and Omnex use.",
      "Open <b>Storage</b> to see each drive's pie chart.",
      "Pick a folder and click <b>Scan</b> to see which file types fill it.",
      "Wait for the scan. Large folders stop at a time and file-count cap to keep Omnex responsive.",
    ],
    example: "Your N: drive feels full. The Storage page shows it is 91% used. You scan N:\\CodingStuff and see that videos take most of the space, so you move them to another drive.",
    note: `<div class="assume"><b>Honest limit.</b> ${md(honest.N8 ?? "")} [1]. The exact cap values are not in the spec ${UNVER}.</div>`,
  },
  {
    n: 5, title: "Slack messaging", ids: "N9",
    what: [
      "A new <b>Messages</b> page connects to Slack [1].",
      "It lists your channels and direct messages [1].",
      "It shows recent messages and lets you send messages and DMs [1], [2].",
      "Your Slack token is stored in Windows Credential Manager, not in the Omnex database [1].",
      "Discord is not included in 4.5.0 [1].",
    ],
    steps: [
      "Create a Slack app for your workspace and copy its user token (Slack's site walks you through it) [2].",
      "In Omnex, open <b>Messages</b> and paste the token.",
      "Pick a channel or person from the list.",
      "Read the recent messages, type a reply and click <b>Send</b>.",
    ],
    example: "A queued report finishes overnight. In the morning you open Messages, choose your #team channel, and post the summary without opening Slack.",
    note: `<div class="assume">The exact Slack permissions (scopes) the token needs are not in the spec ${UNVER}. Slack workspace admins may need to approve the app ${ASSUME}.</div>`,
  },
  {
    n: 6, title: "AI app connections", ids: "N13, N14",
    what: [
      "<b>Your Omnex chats appear in the AI tools.</b> Chats you send through the subscription bridge are saved as real Claude Code or Codex sessions [1].",
      "You can continue them later with <code>claude --resume</code> or <code>codex resume</code> [1].",
      "<b>The AI tools' chats appear in Omnex.</b> Session Sync watches the session folders of Claude Code and Codex on this PC [1].",
      "New and updated sessions show up in Omnex as conversations, live [1].",
    ],
    steps: [
      "Make sure Claude Code and/or Codex is installed and signed in (from release 4.4.1).",
      "In Omnex Chat, pick a “(subscription)” model and chat as usual.",
      "Open a terminal and run <code>claude --resume</code> or <code>codex resume</code>; your Omnex chat is in the list.",
      "Work in Claude Code in a terminal. Switch to Omnex; that session appears in your conversation list.",
    ],
    example: "You start a coding question in a terminal with Claude Code. Later you open Omnex and the same session is already in your conversation list, with the latest replies.",
    note: `<div class="figure">${syncSvg}<div class="cap">Figure 2. What syncs live and what does not [1].</div></div>`,
  },
  {
    n: 7, title: "Computer actions", ids: "N15",
    what: [
      "The AI can propose actions on your PC: open an app or website, read or write files, or run a command [1].",
      "Each proposal appears as an <b>Approve / Deny</b> card [1].",
      "Nothing runs until you click Approve [1].",
      "File access is limited to folders you grant [1].",
      "Commands are limited to an allow-list [1].",
      "Every action, approved or denied, is written to the audit log [1].",
      "The feature is off by default [1].",
    ],
    steps: [
      "Open <b>Settings</b> and turn on <b>Computer actions</b>.",
      "Grant the folders the AI may use (for example <code>Documents\\Reports</code>).",
      "In Chat, ask for something like “Open last month's report.”",
      "Read the card: it says exactly what will happen.",
      "Click <b>Approve</b> to run it, or <b>Deny</b> to cancel.",
      "Check the audit log any time to see what ran.",
    ],
    example: "You ask the AI to tidy a folder. It proposes 5 file moves, and each one shows its own card. You approve 4 and deny 1. The audit log lists all 5 decisions.",
    note: `<div class="figure">${approvalSvg}<div class="cap">Figure 3. The approval flow for computer actions [1].</div></div>
      <div class="assume">System settings changes are limited to <b>opening</b> the right Windows Settings page [1]. The Settings menu labels above are ${ASSUME}.</div>`,
  },
  {
    n: 8, title: "Mac build", ids: "N10",
    what: [
      "Omnex will build for macOS as well as Windows [1].",
      "An automatic GitHub workflow builds the installers [1].",
      "Each download is labeled by platform [1].",
      "The Mac app is unsigned until an Apple Developer ID exists [1].",
      "It has not been tested on a real Mac yet [1] " + UNVER + ".",
    ],
    steps: [
      "Open the Omnex GitHub Releases page.",
      "Pick the file that matches your computer (table below).",
      "On a Mac, open the installer. macOS will warn that the app is from an unidentified developer.",
      "Right-click the app and choose <b>Open</b> to allow it once " + ASSUME + ".",
    ],
    example: "You have a MacBook with an M2 chip. You download the file ending in <code>_macos_aarch64</code>. A friend with a 2019 Intel iMac downloads the <code>_macos_x64</code> file.",
    note: `<table class="compact"><thead><tr><th>File name ends with</th><th>For</th></tr></thead><tbody>
      <tr><td><code>_windows_x64</code></td><td>Windows PCs</td></tr>
      <tr><td><code>_macos_aarch64</code></td><td>Macs with Apple Silicon (M1, M2, M3 and later)</td></tr>
      <tr><td><code>_macos_x64</code></td><td>Older Macs with Intel chips</td></tr></tbody></table>
      <div class="assume">The exact steps to open an unsigned app vary by macOS version ${ASSUME}.</div>`,
  },
];

// ---------- html ----------
const html = `<!doctype html><html><head><meta charset="utf-8"><title>Omnex 4.5.0: What to Expect</title><style>
@page { size: Letter; margin: 0.7in 0.75in 0.8in; }
* { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { font-family: "Segoe UI", Arial, sans-serif; color: #1a1530; font-size: 10.5pt; line-height: 1.45; margin: 0; }
.page { page-break-after: always; }
.page:last-child { page-break-after: auto; }
.label { color: #7a2be0; font-weight: 700; font-size: 9pt; letter-spacing: .08em; margin-bottom: 6px; }
h1 { font-size: 22pt; margin: 0 0 8px; color: #15112a; }
h2 { color: #7a2be0; font-size: 13.5pt; margin: 16px 0 6px; page-break-after: avoid; }
p { margin: 5px 0; }
table { width: 100%; border-collapse: collapse; margin: 8px 0; }
tr { page-break-inside: avoid; }
th { background: #16122b; color: #fff; text-align: left; padding: 6px 8px; font-size: 9.5pt; border-bottom: 2px solid #7a2be0; }
td { padding: 5px 8px; vertical-align: top; border-bottom: 1px solid #ece8f6; }
tbody tr:nth-child(even) td { background: #f3f0fb; }
tr.grp td { background: #e7defb !important; color: #4a1a99; font-weight: 700; font-size: 9.2pt; padding: 4px 8px; }
.ids { font-size: 8.8pt; color: #3d3560; width: 70px; }
.c { text-align: center; white-space: nowrap; }
.compact td, .compact th { padding: 3px 6px; font-size: 9pt; }
.muted { color: #6a6285; }
.small { font-size: 9pt; }
.tag { background: #fff4d6; color: #7a5600; border: 1px solid #e8c766; border-radius: 3px; padding: 0 5px; font-size: 7.5pt; font-weight: 700; text-transform: uppercase; vertical-align: middle; white-space: nowrap; }
h1 .tag { font-size: 8pt; }
.cover h1 { font-size: 34pt; margin-top: 30px; }
.cover .ver { font-size: 15pt; color: #3d3560; }
.stats { display: flex; margin: 22px 0; } .stats div { flex: 1; background: #16122b; color: #fff; padding: 12px; font-weight: 700; border-right: 1px solid #3b3166; font-size: 15pt; }
.stats span { display: block; font-weight: 400; color: #c9bff0; font-size: 8.5pt; }
.box { background: #f3f0fb; border-left: 4px solid #7a2be0; padding: 8px 12px; margin: 10px 0; page-break-inside: avoid; }
.warn { background: #fff4f2; border-left: 4px solid #c0392b; padding: 8px 12px; margin: 10px 0; page-break-inside: avoid; }
.assume { background: #fffaea; border-left: 4px solid #d9a400; padding: 8px 12px; margin: 10px 0; page-break-inside: avoid; font-size: 9.6pt; }
.example { border: 1.5px solid #7a2be0; border-radius: 6px; padding: 8px 12px; margin: 12px 0; background: #fff; page-break-inside: avoid; }
.exlabel { color: #7a2be0; font-weight: 700; font-size: 8.5pt; letter-spacing: .08em; margin-bottom: 2px; }
code { font-family: Consolas, monospace; font-size: 8.8pt; background: #f3f0fb; padding: 1px 4px; border-radius: 2px; }
.foot { color: #3d3560; font-size: 9pt; }
ol.tight, ul.tight { margin: 4px 0 6px; padding-left: 22px; } ol.tight li, ul.tight li { margin: 2px 0; font-size: 10pt; }
.figure { margin: 12px 0; page-break-inside: avoid; border: 1px solid #ece8f6; border-radius: 6px; padding: 8px; }
.cap { font-size: 8.8pt; color: #6a6285; text-align: center; margin-top: 4px; }
.check { list-style: none; padding-left: 0; margin: 4px 0; } .check li { font-size: 10pt; margin: 3px 0; } .check li::before { content: "☐ "; color: #7a2be0; font-weight: 700; }
.cards { display: flex; gap: 10px; flex-wrap: wrap; } .card { flex: 1 1 45%; border: 1px solid #ddd5f3; border-top: 4px solid #7a2be0; border-radius: 5px; padding: 6px 10px; page-break-inside: avoid; }
.card h3 { margin: 2px 0 4px; font-size: 11pt; color: #15112a; }
.card p { font-size: 9.2pt; margin: 3px 0; }
.toc td:first-child { width: 30px; }
.glance td, .glance th { padding: 2px 6px; font-size: 8.6pt; line-height: 1.3; } .glance tr.grp td { padding: 2px 6px; font-size: 8.6pt; }
.figure svg { max-height: 190px; }
.flowon { page-break-after: auto !important; }
</style></head><body>

<section class="page cover">
  <div class="label">OMNEX · RELEASE GUIDE FOR THE OWNER</div>
  <h1>Omnex 4.5.0: What to Expect</h1>
  <div class="ver">Version 4.5.0 “Command center” · Planned · 2026-11-27</div>
  <div class="stats">
    <div>8<span>feature areas</span></div>
    <div>24<span>feature IDs delivered (17 roadmap + 7 new); N12 deferred</span></div>
    <div>4<span>decisions you made</span></div>
    <div>2<span>platforms: Windows and Mac</span></div>
  </div>
  <h2>Purpose</h2>
  <p>This guide explains, in plain language, what Omnex 4.5.0 will add and how you will use it.</p>
  <h2>Executive summary</h2>
  <p>Omnex 4.5.0 turns the Automation page into a command center that queues your prompts, waits out usage limits and resumes on its own [1]. It adds tray controls, Windows notifications, keyboard shortcuts, statistics, Slack messaging, live session sync with Claude Code and Codex, approval-only computer actions and a Mac build [1]. Everything in this guide is <b>planned</b> and has not yet been tested in a finished build.</p>
  <h2>Contents</h2>
  <table class="toc compact"><tbody>
    <tr><td>1</td><td>At a glance</td></tr>
    <tr><td>2</td><td>The eight areas, one page each</td></tr>
    <tr><td>3</td><td>Your decisions, reflected</td></tr>
    <tr><td>4</td><td>What's not possible, and why</td></tr>
    <tr><td>5</td><td>Safety and privacy</td></tr>
    <tr><td>6</td><td>How to update, and what to test first</td></tr>
    <tr><td>7</td><td>References</td></tr>
  </tbody></table>
  <div class="box"><b>How to read this guide.</b> Facts come from the 4.5 release spec [1] unless another source is cited. Labels mark anything uncertain: ${PLANNED} not built yet, ${UNVER} not checked, ${ASSUME} the author's guess, ${EST} a rough number.</div>
</section>

<section class="page">
  <div class="label">SECTION 1</div>
  <h1>At a glance</h1>
  <p>Every row is ${PLANNED} [1]. “Where it lives” names the page described in the spec. Feature IDs match the spec and the handbook [1], [6].</p>
  <table class="compact glance"><thead><tr><th>What you'll see</th><th>Where it lives in the app</th><th>Feature ID</th></tr></thead><tbody>${glanceRows}</tbody></table>
  <p class="small muted">The usage meter's exact position is ${ASSUME}. The spec ties the countdown to the queue on the Automation page [1].</p>
</section>

${areas.map(area).join("")}

<section class="page">
  <div class="label">SECTION 3</div>
  <h1>Your decisions, reflected</h1>
  <p>You made four choices on 2026-11-27 [1]. Each one shapes this release.</p>
  <div class="cards">
    <div class="card"><h3>1 · Phone app later</h3><p>A native iPhone/Android app is not in 4.5.0 [1].</p><p>It is planned as release 5.2, “Omnex Mobile” [1] ${PLANNED}.</p><p>The desktop half it needs, the queue that waits for usage resets, ships now [1].</p><p>Until then, use Windows Remote Desktop or Chrome Remote Desktop for remote control [1].</p></div>
    <div class="card"><h3>2 · Approve every computer action</h3><p>Every computer action needs your click [1].</p><p>There is no auto-approve setting [1].</p></div>
    <div class="card"><h3>3 · Mac build on GitHub, unsigned</h3><p>GitHub Actions builds the Mac installers on the private source repository [1].</p><p>You approved running it [1].</p><p>The Mac app stays unsigned until an Apple Developer ID is added [1].</p></div>
    <div class="card"><h3>4 · Slack only</h3><p>4.5.0 connects to Slack [1].</p><p>Discord is deferred [1].</p><p>Discord would need a bot, and automating a personal Discord account is forbidden [1].</p></div>
  </div>

  <div class="label" style="margin-top:14px">SECTION 4</div>
  <h1>What's not possible, and why</h1>
  <p>These limits come from the spec's “Honest limits” column [1].</p>
  <table class="compact"><thead><tr><th style="width:38%">Limit</th><th>Why, and what to do instead</th></tr></thead><tbody>
    <tr><td><b>Omnex messages cannot appear inside the claude.ai or ChatGPT consumer apps.</b></td><td>Those apps have no supported way for other software to post into them [1]. Omnex chats do appear in Claude Code and Codex [1].</td></tr>
    <tr><td><b>Cloud chats from claude.ai or ChatGPT cannot sync live.</b></td><td>Those chats live only in the vendor's cloud [1]. Export them from the vendor and use <b>Import</b> (release 4.2) [1].</td></tr>
    <tr><td><b>Reset times are exact only when the provider states them.</b></td><td>Some limit messages give no time [1]. Omnex then shows a safe guess labeled “estimated” [1].</td></tr>
    <tr><td><b>Full-drive file-type scans are capped.</b></td><td>The cap keeps Omnex responsive [1]. Scan smaller folders for a complete breakdown.</td></tr>
    <tr><td><b>Computer actions cannot change system settings directly.</b></td><td>They can only open the right Windows Settings page [1]. You make the change yourself.</td></tr>
    <tr><td><b>The Mac app is unsigned and untested on a real Mac.</b></td><td>No Apple Developer ID exists yet [1]. Expect a macOS warning on first open.</td></tr>
  </tbody></table>
</section>

<section class="page flowon">
  <div class="label">SECTION 5</div>
  <h1>Safety and privacy</h1>
  <p>The safety rules from earlier releases stay in place, and 4.5.0 extends them [1].</p>
  <table><thead><tr><th style="width:34%">Rule</th><th>What it means for you</th></tr></thead><tbody>
    <tr><td><b>Every AI request passes three checks.</b></td><td>The offline switch, your monthly budget and the privacy firewall still apply to every request, queued or not [1].</td></tr>
    <tr><td><b>Computer actions are off by default.</b></td><td>The AI cannot touch your PC until you turn the feature on [1].</td></tr>
    <tr><td><b>Every action needs approval.</b></td><td>You see each action before it runs. There is no auto-approve [1].</td></tr>
    <tr><td><b>Folder grants.</b></td><td>The AI can read or write only in folders you name [1].</td></tr>
    <tr><td><b>Command allow-list.</b></td><td>Only commands on an approved list can run [1].</td></tr>
    <tr><td><b>Full audit log.</b></td><td>Every action and decision is recorded, so you can review it later [1].</td></tr>
    <tr><td><b>Tokens stay in Credential Manager.</b></td><td>Your Slack token is stored in Windows Credential Manager, not in the Omnex database [1].</td></tr>
    <tr><td><b>Approval gates on tasks.</b></td><td>Any queued task can pause for your OK before it sends [1].</td></tr>
    <tr><td><b>Emergency stop everywhere.</b></td><td>Stop all automation from the app, the tray or Ctrl+Alt+S [1].</td></tr>
  </tbody></table>
  <div class="warn"><b>Patient data.</b> Treat Slack and cloud AI as outside services. Do not send protected health information through them unless your agreements with those vendors clearly cover it ${ASSUME}.</div>

  <div class="label" style="margin-top:22px">SECTION 6</div>
  <h1>How to update</h1>
  <h2>Windows</h2>
  <ol class="tight">
    <li>Open Omnex. The built-in updater offers 4.5.0 when it is published ${PLANNED}.</li>
    <li>Click <b>Update</b>. Omnex downloads the signed update and restarts.</li>
    <li>Open <b>What's New</b> to confirm you are on 4.5.0.</li>
  </ol>
  <h2>Mac</h2>
  <ol class="tight">
    <li>Open the Omnex GitHub Releases page.</li>
    <li>Download the file labeled <code>_macos_aarch64</code> (Apple Silicon) or <code>_macos_x64</code> (Intel) [1].</li>
    <li>Install it and allow the unsigned app once (see Area 8).</li>
  </ol>
  <h2>What to test first</h2>
  <ul class="check">
    <li>Queue 2 short prompts. Confirm they run one at a time, in order.</li>
    <li>Drag the second task above the first. Confirm the order changes.</li>
    <li>Turn on “Requires approval” for one task. Confirm it waits for you.</li>
    <li>Close the window. Confirm the tray icon pauses and resumes automation.</li>
    <li>Press Ctrl+Alt+S during a run. Confirm everything stops.</li>
    <li>Confirm a Windows notification appears when a task finishes.</li>
    <li>Open Statistics and Storage. Scan one small folder.</li>
    <li>Send yourself a Slack DM from the Messages page.</li>
    <li>Chat through a subscription model, then find it with <code>claude --resume</code>.</li>
    <li>Turn on Computer actions, grant one test folder, then approve one action and deny one. Check the audit log.</li>
    <li>When a usage limit hits, confirm the countdown appears and the queue resumes afterward.</li>
  </ul>
</section>

<section class="page">
  <div class="label">SECTION 7</div>
  <h1>References</h1>
  <p class="foot">
  [1] Omnex project, “Omnex 4.5.0, ‘Command center’ release spec,” docs/release-4.5-spec.md, Nov. 2026.<br>
  [2] Slack Technologies, “Web API,” Slack API Docs. [Online]. Available: https://api.slack.com/web (not accessed).<br>
  [3] Tauri Contributors, “Notifications,” Tauri 2 Docs. [Online]. Available: https://v2.tauri.app/plugin/notification/ (not accessed).<br>
  [4] Tauri Contributors, “Global Shortcut,” Tauri 2 Docs. [Online]. Available: https://v2.tauri.app/plugin/global-shortcut/ (not accessed).<br>
  [5] Tauri Contributors, “System Tray,” Tauri 2 Docs. [Online]. Available: https://v2.tauri.app/learn/system-tray/ (not accessed).<br>
  [6] <i>Omnex Master Development Handbook</i>, internal document, Nov. 2026 (not accessed while writing this guide).<br>
  [7] IEEE Standards Association, <i>IEEE SA - IEEE Style Manual</i>, IEEE, 2021.</p>
  <h2>Assumptions in this guide</h2>
  <ul class="tight">
    <li>Button and menu labels (for example “New task”, “Save as checkpoint”, “Scan”) are illustrative. The spec defines behaviors, not wording.</li>
    <li>The usage meter sits on the Automation page.</li>
    <li>Clicking a notification opens the related task.</li>
    <li>The one-minute resume buffer in the 2 AM example is illustrative.</li>
    <li>The steps for opening an unsigned Mac app depend on the macOS version.</li>
    <li>The release date shown is the planning date, not a ship date.</li>
  </ul>
  <p class="foot muted">Generated by <code>docs/build-4.5-expect-pdf.mjs</code> from docs/release-4.5-spec.md. Rerun with <code>node docs/build-4.5-expect-pdf.mjs</code>.</p>
</section>
</body></html>`;

const work = mkdtempSync(join(tmpdir(), "omnex-45-"));
const htmlPath = join(work, "expect.html");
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
