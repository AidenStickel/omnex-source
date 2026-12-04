// "What the Claude app can do that Omnex can't yet" (owner request, 2026-12-04) -> docs/Omnex_vs_Claude_App.pdf
// Omnex column checked against the code (5.8.5 + 5.9 work in progress). Claude column from Anthropic's
// product documentation as known in mid-2026; Anthropic ships often, so re-check before acting.
// Usage: PLAYWRIGHT_CORE=<path> node docs/claude-gaps/build.mjs   (uses Microsoft Edge)
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const LOGO = "data:image/png;base64," + fs.readFileSync(path.join(root, "mobile/assets/omnex-mark.png")).toString("base64");

// status: missing | partial ; plan: where it is on the Omnex roadmap
const GAPS = [
  { area: "Files and documents", items: [
    { f: "Claude creates real files", claude: "Makes Word, Excel, PowerPoint and PDF files you can download, built with code it runs.", omnex: "Exports chats and Documents, but the AI can't produce new files itself.", status: "missing", plan: "Not planned yet" },
    { f: "Run code and analyze data", claude: "Runs code on uploaded spreadsheets and data, with charts in the chat.", omnex: "No code sandbox in chat (the data-analysis sandbox was moved).", status: "missing", plan: "6.0 (data analysis)" },
    { f: "Read PDFs, Word, Excel and slides", claude: "Upload PDFs (text and pictures), Word, Excel and PowerPoint files and ask about them.", omnex: "Chat attachments take text, code and pictures only; PDFs and Office files are refused.", status: "missing", plan: "5.9 adds a PDF reader with highlights, not PDF attachments" },
    { f: "Google Drive in Projects", claude: "Projects can pull knowledge straight from Google Drive and keep it in sync.", omnex: "Project knowledge comes from files on your computer.", status: "missing", plan: "Not planned yet" },
  ]},
  { area: "Connectors, skills and agents", items: [
    { f: "Connectors in chat", claude: "A directory of one-click connectors (Google Drive, Gmail, Calendar, Slack, Notion, Asana, Canva and more) that work in any chat.", omnex: "Connectors (MCP) are set up for Claude Code and Codex, not for Omnex chat with every AI. Slack arrives in 5.9.", status: "partial", plan: "Slack in 5.9; others not planned yet" },
    { f: "Skills in chat", claude: "Skills (Anthropic's and your own) load automatically in chats, e.g. for Word, Excel and PowerPoint work.", omnex: "Installs skills for Claude Code and Codex; Omnex chat doesn't use them.", status: "partial", plan: "Not planned yet" },
    { f: "Claude in Chrome", claude: "An extension that lets Claude browse, click and fill forms in your own Chrome.", omnex: "A browser panel to look at pages beside a chat; the AI can't operate it.", status: "missing", plan: "6.2 desktop assistant is closest" },
    { f: "Desktop agent tasks", claude: "Claude can work across files and apps on your computer for longer tasks, asking before risky steps.", omnex: "Computer actions limited to opening apps, links, files and approved commands.", status: "partial", plan: "6.2 (desktop assistant)" },
    { f: "Desktop extensions", claude: "One-click installable extensions add tools to the Claude desktop app.", omnex: "Adds MCP servers to Claude Code and Codex only.", status: "partial", plan: "6.0 (plugins)" },
  ]},
  { area: "Artifacts and sharing", items: [
    { f: "Share a chat by link", claude: "Make a read-only link to any chat to send to someone.", omnex: "No sharing links (export only).", status: "missing", plan: "Not planned yet" },
    { f: "Publish artifacts", claude: "Publish an artifact as a web page anyone can open, and remix others' artifacts.", omnex: "Artifacts preview privately in the app.", status: "missing", plan: "Not planned yet" },
    { f: "AI-powered artifacts", claude: "Artifacts can call Claude and save data, so they work as small apps.", omnex: "Artifacts are sealed: no network, no AI, no storage (by design, for safety).", status: "missing", plan: "Not planned yet" },
  ]},
  { area: "Desktop and phone", items: [
    { f: "Quick entry over any app", claude: "A hotkey opens a small Claude box over whatever you're doing, with screenshot and window capture.", omnex: "Global shortcuts bring Omnex forward; no floating box or screen capture.", status: "missing", plan: "6.2 (palette, floating window, screen help)" },
    { f: "Live voice conversation on the phone", claude: "Talk back and forth with Claude by voice on your phone, hands-free.", omnex: "Desktop voice mode; the phone sends voice messages (5.8.4).", status: "partial", plan: "Not planned (phone talk mode was not picked)" },
    { f: "Phone works without your computer", claude: "The phone app talks to Claude directly from anywhere.", omnex: "The phone uses your PC's AIs through your server; 5.9 adds a small offline AI on the phone.", status: "partial", plan: "5.9 (on-phone offline AI)" },
    { f: "Phone integrations", claude: "On the phone, Claude can use things like location, calendar and reminders with permission.", omnex: "Not available on the phone.", status: "missing", plan: "Not planned yet" },
  ]},
  { area: "Memory and research", items: [
    { f: "Recall past chats automatically", claude: "Claude can search and use your earlier chats when they're relevant.", omnex: "Memories you approve, project memory and search; 5.9 adds one history across every AI, but the AI doesn't search it by itself.", status: "partial", plan: "Partly in 5.9" },
    { f: "Research across your Google Workspace", claude: "Research can read your Gmail, Calendar and Drive alongside the web.", omnex: "Deep research covers the web only.", status: "partial", plan: "Not planned yet" },
    { f: "Office add-ins", claude: "Claude works inside Excel and other Office apps through add-ins.", omnex: "No Office add-ins.", status: "missing", plan: "Not planned yet" },
  ]},
];
const PARITY = [
  "Projects with instructions and knowledge", "Artifacts (preview) and an editable Canvas", "Memory and About you", "Thinking control with visible reasoning",
  "Earlier answers kept as versions; edit and ask again", "Temporary (incognito) chats", "Web research and deep research with sources", "Writing styles",
  "Pictures in chat (fixed in 5.9)", "Voice mode on the desktop", "Search across chats", "Your Claude plan with the latest models, no API key",
];
const EXTRA = [
  "Every AI in one place: ChatGPT, Gemini, OpenRouter, local models and more", "Live plan usage, reset countdowns and fast-usage warnings", "Coding agents live, with approvals from the phone",
  "Automatic task queue that waits out usage limits", "Visual AI teams and autopilot", "Notes and chats on every device through your own server", "Multi-AI compare, blind vote and debate", "Account health, sync watchdog and spending tracking",
];

const count = (s) => GAPS.flatMap((g) => g.items).filter((i) => i.status === s).length;
const total = GAPS.flatMap((g) => g.items).length;
const badge = (s) => s === "missing" ? '<span class="b miss">Not in Omnex</span>' : '<span class="b part">Partly</span>';
const html = `<!doctype html><html><head><meta charset="utf-8"><link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet"><style>
@page{size:A4;margin:0}*{box-sizing:border-box}body{margin:0;font-family:"Plus Jakarta Sans",sans-serif;background:#111;color:#ededed;font-size:11.5px;line-height:1.45}
.pg{width:210mm;min-height:297mm;padding:14mm 14mm;page-break-after:always}
h1{font-size:28px;margin:10px 0 6px;letter-spacing:-.01em}h2{font-size:17px;margin:0 0 10px}
.m{color:#9a9a9a}.k{font-size:10px;letter-spacing:.12em;text-transform:uppercase;color:#b49cfb;font-weight:600}
.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:18px 0}.stat{border:1px solid #2a2a2a;border-radius:8px;padding:12px;background:#181818}.stat b{font-size:26px;display:block}
table{width:100%;border-collapse:collapse;margin-bottom:14px}th{text-align:left;color:#a1a1a1;font-weight:500;font-size:10.5px;border-bottom:1px solid #2a2a2a;padding:6px}
td{border-bottom:1px solid #222;padding:7px 6px;vertical-align:top}td:first-child{font-weight:600;width:22%}
.b{display:inline-block;border-radius:4px;padding:1px 6px;font-size:10px;font-weight:600;margin-bottom:3px}.miss{background:#3a1f22;color:#f3a7ad}.part{background:#3a321c;color:#e9cf8e}
.plan{color:#b49cfb;font-size:10.5px}.cols{display:grid;grid-template-columns:1fr 1fr;gap:16px}.box{border:1px solid #2a2a2a;border-radius:8px;padding:12px;background:#181818}
ul{margin:6px 0 0 16px;padding:0}li{margin:3px 0}
</style></head><body>
<div class="pg"><div style="display:flex;align-items:center;gap:12px"><img src="${LOGO}" style="width:44px;height:44px;border-radius:10px"><span class="k">Omnex · comparison</span></div>
<h1>What the Claude app can do that Omnex can't yet</h1>
<p class="m" style="font-size:12.5px;max-width:165mm">Features of Anthropic's Claude apps (claude.ai, Claude for desktop and the Claude phone app) that Omnex doesn't have yet, or only partly. Omnex is checked against its own code as of 5.8.5 plus the 5.9 work in progress. Each item notes whether it's already on the Omnex roadmap.</p>
<div class="stats"><div class="stat"><b>${total}</b><span class="m">features compared</span></div><div class="stat"><b style="color:#f3a7ad">${count("missing")}</b><span class="m">not in Omnex yet</span></div><div class="stat"><b style="color:#e9cf8e">${count("partial")}</b><span class="m">partly in Omnex</span></div></div>
<div class="cols"><div class="box"><div class="k">Biggest gaps</div><ul><li>Claude making real files (Word, Excel, PowerPoint, PDF)</li><li>Running code on your data, with charts</li><li>PDF and Office files as chat attachments</li><li>One-click connectors and skills inside every chat</li><li>Claude in Chrome and quick entry over any app</li></ul></div>
<div class="box"><div class="k">Already on the roadmap</div><ul><li>Slack connector, on-phone offline AI, one history (5.9)</li><li>Data analysis sandbox, plugins (6.0)</li><li>Palette, floating window, screen help (6.2)</li></ul></div></div>
<p class="m" style="margin-top:16px;font-size:10.5px">Assumption: the Claude column reflects Anthropic's products as documented up to mid-2026 [1]–[4]. Anthropic adds features often, so newer ones may be missing here.</p></div>
${GAPS.map((g, gi) => `${gi % 2 === 0 ? '<div class="pg">' : ""}<h2>${g.area}</h2><table><tr><th>Feature</th><th>In the Claude app</th><th>In Omnex today</th></tr>${g.items.map((i) => `<tr><td>${i.f}<br>${badge(i.status)}</td><td>${i.claude}</td><td>${i.omnex}<div class="plan">Roadmap: ${i.plan}</div></td></tr>`).join("")}</table>${gi % 2 === 1 || gi === GAPS.length - 1 ? "</div>" : ""}`).join("")}
<div class="pg"><h2>Where Omnex already matches Claude</h2><div class="box"><ul>${PARITY.map((p) => `<li>${p}</li>`).join("")}</ul></div>
<h2 style="margin-top:18px">What Omnex does that the Claude app doesn't</h2><div class="box"><ul>${EXTRA.map((p) => `<li>${p}</li>`).join("")}</ul></div>
<h2 style="margin-top:18px">Suggested next steps</h2><div class="box"><ul>
<li><b>5.9 (small additions):</b> accept PDF and Office files as chat attachments, reusing the 5.9 PDF reader.</li>
<li><b>6.0:</b> the data-analysis sandbox plus AI-made files (Word, Excel, PowerPoint, PDF) built on it; skills in Omnex chat; connectors for every AI.</li>
<li><b>6.2:</b> quick entry over any app with screenshot capture; an AI that can operate the built-in browser.</li>
<li><b>Later:</b> share-by-link and published artifacts (through your download site), Google Drive in projects.</li></ul></div>
<h2 style="margin-top:18px">References</h2><p class="m" style="font-size:10px">[1] Anthropic, "Claude Help Center," support.anthropic.com.<br>[2] Anthropic, "Create and edit files with Claude," Claude Help Center.<br>[3] Anthropic, "Connectors and the Claude directory," Claude Help Center.<br>[4] Anthropic, "Claude in Chrome," Claude Help Center.</p></div>
</body></html>`;
const browser = await chromium.launch({ channel: "msedge" });
const p = await browser.newPage();
await p.setContent(html, { waitUntil: "networkidle" });
const out = path.join(root, "docs/Omnex_vs_Claude_App.pdf");
await p.pdf({ path: out, format: "A4", printBackground: true });
await p.setViewportSize({ width: 794, height: 1123 });
await p.screenshot({ path: path.join(here, "page1.png") });
await browser.close();
console.log("Wrote", out, total, "features");
