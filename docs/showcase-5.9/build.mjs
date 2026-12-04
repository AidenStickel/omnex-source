// Omnex 5.9 "Every AI, every account": showcase of every new feature (owner request, 2026-12-04)
// -> docs/Omnex_5.9_Whats_New.pdf. Screenshots in shots/ come from an isolated test copy of the app.
// Usage: PLAYWRIGHT_CORE=<path> node docs/showcase-5.9/build.mjs   (uses Microsoft Edge)
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const img = (name) => {
  const p = path.join(here, "shots", `${name}.png`);
  return fs.existsSync(p) ? "data:image/png;base64," + fs.readFileSync(p).toString("base64") : null;
};
const LOGO = "data:image/png;base64," + fs.readFileSync(path.join(root, "mobile/assets/omnex-mark.png")).toString("base64");

// status: built | finishing
const CATS = [
  {
    title: "Every AI in one place",
    intro: "5.9 widens Omnex from a Claude-and-ChatGPT app into a home for every AI you use, with live health and a picker that knows which model is fast, cheap and has usage left.",
    items: [
      { f: "Gemini with your Google account", s: "built", d: "Omnex now drives Google's official Gemini CLI, so you can chat with Gemini 2.5 Pro and Flash on your own Google account with no API key, the same way Claude Code and Codex already work. Answers stream into Omnex chat, and the CLI's own sign-in stays in charge of your account.", how: "Install the Gemini CLI from Installs, sign in once, then pick “Gemini (your Google account)” in any chat." },
      { f: "Groq, xAI Grok and more local servers", s: "built", d: "New providers: Groq (very fast open models) and xAI's Grok through their APIs, plus local servers next to Ollama and LM Studio: llama.cpp's llama-server, Jan, GPT4All and any OpenAI-compatible server (vLLM, LocalAI, KoboldCpp, text-generation-webui). Local ones stay private and free; new AIs only show in the picker once they are set up, so the list stays clean.", how: "AI & Setup → Connections (or the presets gallery): add a key for Groq/xAI, or start the local server." },
      { f: "AI status page", s: "built", img: "ai-status", d: "One page that shows how each AI did over the last 24 hours: answers, errors and error rate, average time, speed in tokens per second, the rate-limit headroom the API reported on its last reply, and today's tokens and spending. A second section reads the public status pages of Anthropic, OpenAI, OpenRouter, Groq, xAI, Mistral, DeepSeek, GitHub and Slack, so you can tell at a glance whether a problem is yours or theirs.", how: "Usage & Stats → AI status." },
      { f: "Smart model picker", s: "built", d: "Every model in the picker now shows what matters for choosing it: measured speed (tokens per second on your own answers), price per million tokens or “plan” / “free”, and the share of usage left on your plan or rate limit. A ★ Smart pick at the top chooses the fastest model that still has enough usage left, breaking ties by price.", how: "Open the model menu under the message box." },
      { f: "Pictures in chat", s: "built", d: "Images in answers now show: pictures Omnex or an agent made, files in folders you allowed, and web pictures (fetched by Omnex, so the window never loads remote content; you can turn web pictures off). Pictures you send show as thumbnails you can click to view full size, they now reach Claude Code and Codex too, and asking a text model to “make an image” offers to switch to the image tool.", how: "Just chat; Settings → Appearance has the web-pictures switch." },
    ],
  },
  {
    title: "The Claude app features, in Omnex",
    intro: "All 11 features from the “What the Claude app can do that Omnex can't yet” report are now built into Omnex, and they work with every AI, not only Claude.",
    items: [
      { f: "Code & files: AI-made Word, Excel, PowerPoint and PDF", s: "built", img: "code-runner", d: "Turn on ⚙ Code & files in a chat and the AI can run code on this chat's files in a sealed sandbox. It analyzes spreadsheets and data, draws charts right in the chat, and makes real Word, Excel, PowerPoint and PDF files you open or save with one click. The sandbox has no internet and no access to Omnex or your files beyond what you attached; it was tested to block the network, outside scripts and Omnex's own commands. Results stay under the answer and come back when you reopen the chat; an error has an “Ask the AI to fix it” button.", how: "⚙ in the message box (or /code), then ask, e.g. “chart this CSV and make a summary deck”." },
      { f: "PDF, Word, Excel and PowerPoint attachments", s: "built", d: "Attach PDFs, Word, Excel (xlsx, xls, ods) and PowerPoint files. Omnex reads their text on your PC (slides in order with speaker notes, every sheet as a table) and gives it to any AI. A scanned PDF with no text gets pictures of its first pages so vision models can read it. Projects take the same files as knowledge.", how: "＋ or drag files into the message box." },
      { f: "Google Drive in Projects", s: "built", d: "Link Google Docs, Sheets, Slides, PDFs and Office files from your Drive to a project. Omnex reads them into the project's knowledge and re-reads them when they change (every 30 minutes, or Sync now). Access is read-only and the sign-in stays in your computer's secure vault.", how: "Settings → Google Drive (a 5-minute, one-time Google setup, steps included), then a project's Knowledge tab." },
      { f: "The AI drives the built-in browser", s: "built", img: "browser-agent", d: "Omnex's own “Claude in Chrome”, with no extension: tell the AI what to do on a website and it reads the page, then clicks, types, scrolls and navigates one step at a time inside Omnex's browser panel. Anything that sends, buys, deletes, signs in or changes settings waits for your OK, it never types passwords or card numbers, and text on web pages is treated as information, never as instructions. Tested end to end with a real AI.", how: "AI Chat toolbar → 🌐 browser → 🤖 Let the AI do it." },
      { f: "Share a chat by link", s: "built", img: "share-chat", d: "Make a read-only link to any chat. The chat is compressed into the link itself (the part after #, which browsers never send to a server), so nothing is uploaded or stored; your download site's page unpacks and shows it. Long chats drop their oldest messages so the link fits in other apps. Links can't be taken back, and the dialog says so.", how: "↗ Share at the top of a chat, then Copy link." },
      { f: "Publish artifacts and remix", s: "built", d: "Publish an artifact (a web page, SVG or small app the AI made) as a link anyone can open. It runs in a sealed frame on the page, with no network. Paste someone's link into Omnex to bring a shared chat in, or to open an artifact in a new chat and remix it.", how: "↗ in the artifact panel; History → Open a shared link." },
      { f: "AI-powered artifacts", s: "built", d: "Artifacts can now ask the AI and save data, so they work as little apps: a quiz that grades answers, a flashcard tool that remembers your progress. Each artifact asks once before it may use the AI, and keeps up to 1 MB of its own data.", how: "Ask the AI for an app that uses window.omnex.ask, get and set; click Allow when it asks." },
      { f: "Quick entry over any app", s: "built", img: "quick-entry", d: "Press Ctrl+Alt+Space anywhere: a small box opens on top of whatever you're doing. Omnex has already captured the screen and the window you were in; tick them to attach. Enter sends your question to a new chat in Omnex. Omnex never captures itself, and only keeps the 10 newest captures.", how: "Ctrl+Alt+Space (change or turn off in Settings → Desktop), or the tray's Quick entry." },
      { f: "Phone integrations", s: "built", d: "On the phone, the AI can use your location and calendar when you allow it. Your location and next 7 days of events go with a message for that answer only, and the AI can suggest adding an event, a reminder or a map search, which show as cards that do nothing until you tap Add.", how: "Phone → Settings → What the AI may use." },
      { f: "Office add-ins", s: "built", d: "Omnex inside Excel, Word and PowerPoint: ask about your selection and insert the answer; tables become cells in Excel. The add-in talks only to Omnex on your computer, accepts only your download site as the caller and needs a pairing code.", how: "Settings → Office add-ins → Install, copy the code, then the Omnex button on Office's Home tab." },
    ],
  },
  {
    title: "Accounts, money and privacy",
    intro: "More control over which account answers, what it costs, and what leaves your computer.",
    items: [
      { f: "Account rotation that asks first", s: "built", img: "rotation", d: "When the account in use gets near its limit (you pick the percent), Omnex shows a popup with your next account and a Switch button. It never switches by itself. Rules can also suggest an account for a project or at certain hours.", how: "Accounts → Rotation & budgets." },
      { f: "Soft budgets", s: "built", d: "Set a monthly budget per AI, per project or per account. Omnex warns at 80% and 100% (once a month each); nothing is blocked. Spending now records which account answered, so per-account budgets are exact.", how: "Accounts → Rotation & budgets → Soft budgets." },
      { f: "Flagged messages stay on your PC", s: "built", d: "When the privacy firewall finds sensitive data, you can now send the message to a local model instead, or turn on “send flagged messages to a local model only” so it happens without asking.", how: "The privacy dialog's Use a local model button; Settings → Privacy & spending." },
      { f: "Remove a device", s: "built", img: "account-health", d: "Account health lists every device on your account; old PCs, reset phones and test copies can now be removed. A device still in use adds itself back when it starts.", how: "Accounts → Health → Your devices → Remove." },
    ],
  },
  {
    title: "One history across every AI",
    intro: "Every conversation you've had with any AI, in one searchable place.",
    items: [
      { f: "History", s: "built", img: "history", d: "Omnex chats on every AI, Claude Code and Codex sessions on this PC, and imported claude.ai and ChatGPT chats in one list. Filter by AI, project, folder and tag; search titles and the text of every Omnex message.", how: "History in the menu (or Ctrl K)." },
      { f: "Folders, tags and archive", s: "built", d: "Put chats in folders, give them tags and archive old ones. They sync to every device like the rest of the chat, and the chat list gets folder chips.", how: "📁 and 🗄 next to a chat." },
      { f: "Continue in another AI", s: "built", d: "Move any chat, from any source, to another AI or a local model: Omnex starts a new chat there with a summary of the old one in the message box, ready for you to check and send.", how: "History → ⇄ Another AI." },
      { f: "Search inside files", s: "built", img: "history-files", d: "Search the text inside every file attached to your chats: text and code, PDFs, Word, Excel, PowerPoint, and the words in pictures, read by Windows' built-in text recognition on your PC. Text is remembered, so later searches are instant.", how: "History → Inside files." },
      { f: "Claude and ChatGPT reminders", s: "built", d: "When your imported claude.ai or ChatGPT export is over a week old, Omnex reminds you once a week to import a fresh one, so History has your newest chats.", how: "Automatic; import from AI Chat → Continue where you left off." },
    ],
  },
  {
    title: "Slack in Omnex",
    intro: "Your Slack, inside Omnex, in the Omnex look.",
    items: [
      { f: "Slack's own app, themed", s: "built", d: "Inbox → Slack runs Slack's full web app inside Omnex, restyled to Carbon Pro or Light and following theme changes live. Messages, threads, files, huddles and calls work as in Slack. Only Slack's own sites stay inside; other links open in your browser, and Slack's page can't reach any Omnex command (tested).", how: "Inbox → Slack, sign in once." },
      { f: "Slack AI tools", s: "finishing", img: "slack-tools", d: "Catch me up, summarize a channel, draft a reply (you edit, then send, with the privacy check) and search every channel and DM, with any AI. Being finished now: these tools will work straight from your signed-in Slack, with no app setup or tokens at all.", how: "Inbox → Slack → AI tools." },
    ],
  },
  {
    title: "Writing and chat tools",
    intro: "Small tools that save time in every chat.",
    items: [
      { f: "Writing tools and translate", s: "built", img: "writing-tools", d: "Aa next to the message box fixes grammar, makes your draft more formal, friendlier, shorter or longer, or translates it into 17 languages. Answers get a 🌐 Translate button that shows the translation under them.", how: "Aa in the message box; 🌐 Translate under an answer." },
      { f: "Slash commands", s: "built", img: "slash-commands", d: "Type / for commands: /web, /deep, /image, /code, /new, /share, /export md|pdf, /fix, /formal, /friendly, /shorter, /translate Language: text and /summary.", how: "Type / at the start of the message box." },
      { f: "Export a chat", s: "built", img: "export-menu", d: "Save any chat as Markdown or as a PDF you can print or send.", how: "⤓ Export at the top of a chat, or /export pdf." },
      { f: "Ctrl K command palette", s: "built", img: "command-palette", d: "One box to jump to any page, open any chat (archived ones too) or run a command: new chat, quick entry, offline mode, pause agents, emergency stop, mini mode, wallboard, weekly report.", how: "Ctrl K anywhere." },
      { f: "Note formatting", s: "built", img: "notes-preview", d: "Notes understand Markdown: a toolbar for bold, italic, headings, lists, checklists, quotes, code and links (Ctrl+B, Ctrl+I), and a Preview. Notes stay plain Markdown, so the phone and older versions read them.", how: "Notes → the toolbar above the note." },
    ],
  },
  {
    title: "Automation and insight",
    intro: "Omnex works on a schedule and tells you how your week went.",
    items: [
      { f: "Scheduled prompts", s: "built", img: "schedules", d: "Have an AI answer a prompt every day, on weekdays or once a week at a set time: a morning brief, a weekly summary. The answer lands in its own chat and a notice tells you. Missed runs catch up within 6 hours.", how: "Automation → Schedules." },
      { f: "Scheduled exports", s: "built", d: "Every chat saved as Markdown into a folder you pick, daily or weekly: a plain-text backup or a feed for your notes app.", how: "Automation → Schedules → Scheduled exports." },
      { f: "Weekly report", s: "built", img: "weekly-report", d: "Every Monday: last week on one page. Messages, chats, tokens, spending, time active in Omnex, limits hit and time spent waiting for resets, top models and projects, and suggestions from fixed rules. Save it as a PDF.", how: "Usage & Stats → Weekly report." },
      { f: "Full widget catalog and layouts", s: "built", img: "dashboard", d: "The dashboard grows from 10 to 24 widgets (API spending, budgets, AI status, company status, recent chats, notes, projects, rotation, headroom, fastest AI, sync, devices, time in Omnex, last week). Save layouts such as Coding day and Writing day, and give widgets their own time range.", how: "Overview → Customize and Layout." },
      { f: "Tray popover and wallboard", s: "built", img: "wallboard", d: "Left-click the tray icon for a small panel with plan meters, agents now, the Inbox, Pause and Emergency stop. The wallboard is a read-only, full-screen dashboard for a second monitor or tablet.", how: "Click the tray icon; Ctrl K → wallboard." },
      { f: "Mini mode, offline queue, pause anywhere", s: "built", d: "Mini mode shrinks Omnex into a small always-on-top chat. Messages that fail for lack of a connection wait and send themselves when you're back online. Agents pause from the tray, the popover, the wallboard, Ctrl K, a global shortcut or the phone.", how: "Ctrl K → Mini mode; the rest is automatic." },
      { f: "Time tracking and CLI snippets", s: "built", d: "Omnex counts the minutes you're active in it, per page, for the dashboard and the report. Your prompt templates can become /commands in Claude Code and Codex, with {{blanks}} filled from what you type after the command.", how: "Automation → Schedules → Update CLI commands." },
    ],
  },
  {
    title: "Creative studio and local AI tools",
    intro: "Being finished now (the engines are built and tested; the screens are being added).",
    items: [
      { f: "Edit and upscale pictures", s: "finishing", d: "Change a picture with words, on your local Stable Diffusion (free, private) or OpenAI's image edit. Upscale 2× or 4× with your local Real-ESRGAN.", how: "Images → Edit / Upscale." },
      { f: "Music and video", s: "finishing", d: "Make music from a description with ElevenLabs Music (your Voice Studio key), and short videos with OpenAI Sora (your OpenAI key). Both are blocked in offline mode and pass the privacy firewall.", how: "Images → Music / Video." },
      { f: "CPU/GPU monitor and heat warning", s: "finishing", d: "Live CPU, memory and NVIDIA GPU load, memory and temperature, with a warning (at most every 30 minutes) when your GPU or CPU passes the limit you set while a local model runs.", how: "AI & Setup → Local models." },
      { f: "Benchmarks, best model per task, auto-update", s: "finishing", d: "Time the same tasks on each model on your PC. See the best model for quick questions, coding, writing, thinking and private work, from your own results, and turn a pick into a Smart Router rule. Optionally update your Ollama models once a week.", how: "AI & Setup → Local models." },
      { f: "PDF reader with highlights", s: "finishing", d: "Read PDFs inside Omnex, highlight passages and ask the AI about them.", how: "Documents → PDF reader." },
    ],
  },
  {
    title: "Phone",
    intro: "Omnex Mobile keeps up with the desktop.",
    items: [
      { f: "Every AI, account and history on the phone", s: "finishing", d: "Every new AI, your accounts and the one history on your phone.", how: "Omnex Mobile." },
      { f: "Hand off chats and send files", s: "finishing", d: "Move a chat from PC to phone and back mid-conversation, and send a file between devices.", how: "Omnex Mobile and the desktop chat menu." },
      { f: "On-phone offline AI", s: "finishing", d: "A small AI that runs on the phone itself, for when the PC and the internet are out of reach.", how: "Omnex Mobile → Settings." },
    ],
  },
  {
    title: "Look and feel",
    intro: "",
    items: [
      { f: "Two polished themes", s: "built", d: "Omnex keeps Carbon Pro (the default) and Light. Older looks are retired: Sand & Ink moves to Light, everything else to Carbon Pro, automatically.", how: "Settings → Appearance." },
    ],
  },
];

const all = CATS.flatMap((c) => c.items);
const built = all.filter((i) => i.s === "built").length;
const chip = (s) => (s === "built" ? '<span class="b ok">Built</span>' : '<span class="b fin">Finishing now</span>');
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);

const body = CATS.map((c, ci) => `
  <section class="cat">
    <h2><span class="num">${String(ci + 1).padStart(2, "0")}</span> ${esc(c.title)}</h2>
    ${c.intro ? `<p class="intro">${esc(c.intro)}</p>` : ""}
    ${c.items.map((i) => {
      const pic = i.img && img(i.img);
      return `<article class="feat${pic ? " has-img" : ""}">
        <div class="head"><h3>${esc(i.f)}</h3>${chip(i.s)}</div>
        <p>${esc(i.d)}</p>
        <p class="how"><b>How to use:</b> ${esc(i.how)}</p>
        ${pic ? `<img src="${pic}" alt="${esc(i.f)}">` : ""}
      </article>`;
    }).join("")}
  </section>`).join("");

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
  @page { size: A4; margin: 16mm 14mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font: 10.5pt/1.5 "Plus Jakarta Sans","Segoe UI",system-ui,sans-serif; color: #e8e8ea; background: #111111; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .cover { min-height: 260mm; display: flex; flex-direction: column; justify-content: center; padding: 0 6mm; page-break-after: always; }
  .cover .brand { display: flex; align-items: center; gap: 12px; color: #a59cc6; letter-spacing: .18em; font-size: 10pt; text-transform: uppercase; }
  .cover img { width: 44px; height: 44px; }
  .cover h1 { font-size: 34pt; line-height: 1.1; margin: 18px 0 10px; color: #fff; }
  .cover .sub { font-size: 13pt; color: #b7b7bd; max-width: 150mm; }
  .stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-top: 26px; max-width: 160mm; }
  .stat { border: 1px solid #262626; border-radius: 6px; padding: 12px 14px; background: #181818; }
  .stat b { display: block; font-size: 24pt; color: #fff; }
  .stat span { color: #8f8f8f; font-size: 9.5pt; }
  .toc { margin-top: 26px; columns: 2; color: #b7b7bd; font-size: 10pt; max-width: 160mm; }
  .toc div { break-inside: avoid; padding: 2px 0; }
  .toc .n { color: #8b5cf6; font-weight: 700; margin-right: 6px; }
  .cat { padding: 0 2mm; }
  .cat + .cat { page-break-before: always; }
  h2 { font-size: 19pt; margin: 0 0 4px; color: #fff; }
  h2 .num { color: #8b5cf6; font-size: 13pt; margin-right: 6px; vertical-align: 3px; }
  .intro { color: #a9a9af; margin: 0 0 12px; }
  .feat { border: 1px solid #262626; border-radius: 6px; background: #161616; padding: 12px 14px; margin: 0 0 10px; break-inside: avoid; }
  .feat.has-img { break-inside: avoid; }
  .head { display: flex; align-items: baseline; gap: 10px; }
  h3 { margin: 0; font-size: 12pt; color: #fff; flex: 1; }
  .feat p { margin: 6px 0 0; color: #d4d4d8; }
  .how { color: #b7b7bd !important; font-size: 9.5pt; }
  .how b { color: #b49cfb; }
  .feat img { display: block; width: 100%; margin-top: 10px; border-radius: 4px; border: 1px solid #262626; }
  .b { font-size: 8pt; padding: 2px 8px; border-radius: 999px; white-space: nowrap; }
  .b.ok { background: #1d2a22; color: #8fd4a6; border: 1px solid #2c4535; }
  .b.fin { background: #2a2618; color: #e6c97a; border: 1px solid #4a4027; }
  .foot { color: #8f8f8f; font-size: 8.5pt; margin-top: 14px; }
</style></head><body>
  <div class="cover">
    <div class="brand"><img src="${LOGO}" alt=""> Omnex · What's new</div>
    <h1>Omnex 5.9<br>Every AI, every account</h1>
    <p class="sub">Every new feature in the biggest Omnex update yet, by category, with what it does, how to use it, and screenshots from the app.</p>
    <div class="stats">
      <div class="stat"><b>${all.length}</b><span>new features</span></div>
      <div class="stat"><b>${built}</b><span>built and tested</span></div>
      <div class="stat"><b>11 / 11</b><span>Claude app features added</span></div>
    </div>
    <div class="toc">${CATS.map((c, i) => `<div><span class="n">${String(i + 1).padStart(2, "0")}</span>${esc(c.title)} <span style="color:#6f6f75">(${c.items.length})</span></div>`).join("")}</div>
    <p class="foot">Screenshots are from a test copy of Omnex with sample data. “Finishing now” items are being completed for the 5.9 release. ${new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })}.</p>
  </div>
  ${body}
</body></html>`;

fs.writeFileSync(path.join(here, "showcase.html"), html);
const out = path.join(root, "docs", "Omnex_5.9_Whats_New.pdf");
const browser = await chromium.launch({ channel: "msedge" });
const p = await browser.newPage();
await p.setContent(html, { waitUntil: "load" });
await p.pdf({ path: out, format: "A4", printBackground: true, margin: { top: "14mm", bottom: "14mm", left: "12mm", right: "12mm" } });
await browser.close();
console.log("wrote", out, `${all.length} features, ${built} built`);
