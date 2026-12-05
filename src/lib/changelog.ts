// What's New content. Newest first. Add an entry for every release; the
// What's New tab opens automatically the first time a new version launches.

export interface ReleaseNote {
  version: string;
  date: string; // ISO date
  title: string;
  highlights: string[];
  fixes?: string[];
}

export const CHANGELOG: ReleaseNote[] = [
  {
    version: "5.11.1", date: "2026-12-05", title: "Easier extension install",
    highlights: [
      "Browser → Setup now walks you through installing the extension: Install copies it and shows its folder, then you paste chrome://extensions into the address bar, turn on Developer mode and choose Load unpacked (Copy path fills in the folder). A check turns green the moment the extension connects.",
      "Pick Chrome, Edge, Brave, Vivaldi or Opera to see that browser's own steps.",
    ],
    fixes: [
      "Install no longer opens an empty browser tab. Browsers don't let other programs open their extensions page, so Omnex shows you where to paste it.",
      "A test copy of Omnex never takes the browser helper away from your installed Omnex.",
    ],
  },
  {
    version: "5.11.0", date: "2026-12-05", title: "Omnex in Chrome",
    highlights: [
      "Omnex in your browser: install the Omnex extension from Omnex (Browser → Setup) into Chrome, Edge, Brave, Arc, Opera or Vivaldi. It talks to Omnex through native messaging, or through a paired local WebSocket if you prefer.",
      "Browser tasks: Claude or ChatGPT does tasks in your own browser with your sign-ins, in a purple Omnex tab group. Many tasks run in the background, and every step shows live on the Browser page and in the extension's side panel.",
      "Safety first: risky steps (send, post, delete, sign in) wait for your OK. Banks, health portals, government and adult sites stay blocked until you allow them one by one. A purchase shows the item, total and card before you approve it. The AI never types a password: you sign in, or your browser or password manager fills the login.",
      "Shortcuts: record a task once, edit the steps, save it as a / shortcut and chain shortcuts into bigger jobs. Schedules run browser tasks at set times, and page watching tells you when a page changes (a price drop, back in stock, a new post).",
      "Page tools and writing help: summarize a page or video, ask across several tabs, extract tables to Excel, CSV or Word, and translate a page in place. Select text anywhere to fix, rewrite, shorten or translate it; draft email replies in Gmail and Outlook; fill forms from your profile; type / for Omnex in any text box.",
      "Save the web into Omnex: pages and selections go to Notes, highlights come back when you return to a page, browsing memory is there if you turn it on, and the AI can search your browser history.",
      "From anywhere: Do it in the browser in AI Chat, browser tools for Claude Code and Codex sessions (open your app, click through it, read console and network logs), and start, watch and approve browser tasks from the phone. Voice in the side panel: push-to-talk, or talk and hear back.",
      "Server: one page for everything server related, with Docker and Tailscale run fully inside Omnex. Set them up, sign in, start and stop, see containers, logs, devices and backups, and track the server's health. Five layouts in Settings → Appearance; Tabbed Console is the default.",
      "Live sync: your Claude and ChatGPT conversations and your Claude Code and Codex sessions sync into Omnex with every message, so you can read them and carry on in Omnex with the full context.",
      "A Refresh button next to the logo (or F5) refreshes everything at once: sync, plan usage, AI status, sessions, installs, the phone link and the browser.",
      "The Code page opens with the AI Chat look: the logo, a greeting with your name and the same composer.",
    ],
  },
  {
    version: "5.10.1", date: "2026-12-04", title: "Skills and connectors per project",
    highlights: [
      "Skills just for one project: the new plug button on the Code page (also in each environment's menu) opens Skills and connectors. Skills you add there load only in that project's Claude Code and Codex sessions. Your other projects don't see them.",
      "Add a skill folder, move one of your own skills into the project, or pick \"One project only…\" when you install a skill from the skills store. Project skills are kept in Omnex's data folder, so your repository stays untouched.",
      "Turn any of your skills or connectors off for one project. Omnex passes the switches to Claude Code and Codex each time a session starts there.",
      "Editing an environment keeps its switches, environment files carry them, and removing an environment removes its project skills.",
    ],
  },
  {
    version: "5.10.0", date: "2026-12-04", title: "Coding cockpit",
    highlights: [
      "Code: a new page next to Chat where Claude Code and Codex work in your projects. Start a session, watch every reply, command and file edit live, and steer it with follow-ups. No terminal window needed.",
      "Environments: pick a folder or create one (name it and choose where on your PC), with optional environment variables. Choose environment sits in the top bar, like the Claude app.",
      "Omnex finds the projects Claude Code and Codex already use, adds the recent ones by itself (with Review and Undo), and keeps their sessions in sync. Bring any of them into Omnex and continue it, or export an environment to a file or open it in Claude Code or Codex.",
      "A worktree for every session: each one works on its own branch in .omnex/worktrees, so Claude Code and Codex can run at once on the same repository without clashing. When it's done: Merge, Keep as branch, or Discard.",
      "Pick how much each session may do: Ask, Accept edits, Plan or Auto (Auto only inside a worktree). In Plan, the agent's plan is a checklist you edit and approve before anything changes. Permission prompts show as Allow / Deny cards, in the Inbox and on your phone.",
      "Review: the full diff against where the session started, unified or side by side. Undo a file or a single change, comment on lines and send them all as one task, and commit with a message the AI suggests and you edit.",
      "Pull requests: push and open a draft pull request with an AI-drafted description you edit. It turns ready when every check passes; a failing check goes back to the same session to fix (three tries at most). Review comments reach the agent after you choose them. Merge asks first.",
      "Run and test: Omnex finds how to start and test each project. Run starts the dev server and shows the page in a preview pane; Tests shows the results, and Send the failure to the agent hands it over.",
      "Type @ to point the agent at files, folders, notes, chats or a web page. One editor keeps CLAUDE.md and AGENTS.md in step, with parts only one agent reads. Side chats fork a session without touching it.",
      "Keep going: when a plan or account runs out mid-task, Omnex offers to continue the same task on the other agent or another account, in the same worktree, with a summary of what was done (built by Omnex or written by AI). It asks first.",
      "A session board on Overview and in the Code sidebar, Code sessions in History (tagged Code), cost, plan use and context per session, notifications you choose (Settings → Code sessions), and a limit on how many run at once.",
      "Sessions on your always-on PC: run a session on the server PC and steer it from this computer or the phone. The phone shows every session with its live log and diff: approve, comment, merge or start a task.",
      "Chat and Code share a new side panel with one big Menu button that holds every page, so the panel shows your pinned and recent chats, or your environments and their sessions. Settings → Appearance has ten looks and ten menus; the default is Split Panel with the Icon launcher.",
    ],
  },
  {
    version: "5.9.0", date: "2026-12-04", title: "Every AI, every account",
    highlights: [
      "More AIs: Groq, Grok (xAI), llama.cpp, Jan, GPT4All and any OpenAI-compatible server join Claude, ChatGPT, Gemini, OpenRouter, Ollama and LM Studio. Usage → AI status shows each AI's health, speed and room left, and the model picker marks a ★ Smart pick.",
      "Accounts that look after themselves: when an account runs low, Omnex offers the next one (rules by percent, project or time of day), with soft budgets per account and project.",
      "One history: every chat from every AI in History, with folders, tags and archive. Move a chat to another AI with a summary carried over. Ctrl K opens a command palette.",
      "The AI makes Word, Excel, PowerPoint and PDF files. Turn on Code & files in a chat and it runs code with charts and tables in a sealed sandbox. Attach PDFs and Office files; scanned PDFs are read as pictures.",
      "Share a chat or publish an artifact as a link (the content travels in the link; nothing is stored). Artifacts can ask the AI and keep their own data.",
      "The AI can drive Omnex's built-in browser: give it a task and watch it click, type and read pages, with its own model picker and a Stop button.",
      "Quick entry over any app: Ctrl+Alt+Space opens a small ask box anywhere, with an optional screenshot. Click the tray icon for live meters; a full-screen wallboard and mini mode are one click away.",
      "Pictures in any chat: ask for a picture and it appears, made by Stable Diffusion on this PC, your OpenAI key or a free online engine. Or make it in ChatGPT inside Omnex on your own plan and save it into the chat.",
      "Slack inside Omnex: sign in to Slack right in the app, with no tokens or setup, in the Omnex look, with search and AI summaries.",
      "Google Drive in Projects (Settings → Google Drive) and an Omnex pane in Word, Excel and PowerPoint (Settings → Office).",
      "Writing tools: fix, rewrite, shorten and translate, slash commands, export a chat to PDF or Markdown, scheduled prompts and exports, a weekly report, and all 24 dashboard widgets with saved layouts and a time range per widget.",
      "Creative studio: edit and upscale pictures, and make music and video with your own keys. Local tools: a live CPU, GPU and temperature monitor, model benchmarks, best-model picks and model updates.",
      "Documents: a PDF reader with highlights and notes, and search inside your files, with text recognition for scans.",
      "Phone: an AI that runs on the phone itself, with no PC or internet (Settings → Phone AI). Hand a chat between PC and phone, send files to your phone, and let the AI use your location and calendar (off until you turn them on).",
      "Two looks: Carbon Pro and Light. Other looks move to the closest one.",
    ],
    fixes: [
      "Arrange menu: dragging pages to reorder the left menu works again, and ↑/↓ buttons move them too.",
      "Asking for a picture in a chat makes a picture instead of a drawing written in code.",
    ],
  },
  {
    version: "5.8.5", date: "2026-12-04", title: "Pay what you want",
    highlights: [
      "Pay what you want: Omnex stays free for everyone. Settings → About has a new Support card with suggested amounts, One time or Monthly, Ko-fi and PayPal. Payment opens in your browser; Omnex never sees your card.",
      "A small corner card now and then (after a big update, at most every 60 days) mentions that you can support Omnex. It never blocks anything, and \"I supported\" or \"Don't remind me\" turns it off on all your devices.",
      "The Windows installer's welcome page says Omnex is free and links to Ko-fi. Automatic updates skip it.",
      "Phone: the same Support card in Settings and the occasional corner card on Home.",
      "New download page at aidenstickel.github.io/Omnex: pick your device, then pay what you want or download free.",
    ],
  },
  {
    version: "5.8.4", date: "2026-12-03", title: "Phone and polish",
    highlights: [
      "Notes on every device: a new Notes page on Windows, Mac and the phone. Notes, checklists, pins and attached files sync live through your server. Start a chat from any note.",
      "Phone: Allow or Deny Claude Code's permission prompts from the app or straight from the notification, see the agents working on your PC and your plan meters, and update another computer from the phone.",
      "Phone: Share to Omnex from any app (save as a note or ask the AI), reply to a notification without opening the app, hold the mic to send a voice message, a new home-screen usage widget, and the Carbon Pro look.",
      "See the AI's reasoning: when a model shares its thinking (Claude Code, Codex, Claude API), it shows folded above the answer.",
      "AI Chat: type your next message while the AI is still answering; it sends when the answer finishes. Drop whole folders into a chat, and pictures you attach show a preview.",
      "Pick up where you left off: after a crash, restart or update a card restores what was open and reruns interrupted tasks, and Overview shows what changed since your last visit.",
      "Account health (Accounts → Health): sign-in state and expiry for each Claude and ChatGPT account, which account did the work this week, API key age and last use, and when each device last checked in.",
      "Usage guards: the tray shows each AI's usage and reset countdown, and Omnex warns when a limit is climbing unusually fast and says which session is using it.",
      "Sync watchdog: when your server can't be reached, Omnex says why (Docker stopped, server not answering, Tailscale sharing off) and repairs it in one click on the computer that runs it.",
      "Beta or Stable updates (Settings → Updates), opt-in crash reports with no message content, and start-up time and memory checked against budgets.",
      "Arrange menu: drag to reorder the left menu and hide pages you don't use. Smoother motion, with a Reduce motion switch.",
    ],
    fixes: [
      "Add to my voices in the Voice Library shows Adding, confirmation or the error beside the voice, and is no longer blocked by a stale permission estimate.",
      "Thinking levels now work with the newest Claude models over an API key (they use adaptive thinking).",
      "The data-analysis sandbox moves to 6.0.",
    ],
  },
  {
    version: "5.8.2", date: "2026-12-02", title: "Claude accounts on a Mac",
    highlights: [
      "Claude accounts you add in Omnex on a Mac now show as signed in after you sign in. Omnex reads each account's own entry in the macOS Keychain (where Claude Code keeps it), and Sign out removes it again.",
    ],
    fixes: ["Coming in 5.8.3: agents and approvals on the phone, updating devices from the phone, a data-analysis sandbox, release channels and account health."],
  },
  {
    version: "5.8.1", date: "2026-12-01", title: "The right account, live",
    highlights: [
      "Live tokens, plan meters, the menu and your usage history now follow the Claude or ChatGPT account you are actually using: the one whose Claude Code or Codex was active in the last 30 minutes. Before, they always followed the account selected in Omnex, so working on your other account showed and recorded the wrong one. The account selected in Omnex still decides which account Omnex's own chats use.",
    ],
    fixes: ["Coming in 5.8.3: agents and approvals on the phone, updating devices from the phone, a data-analysis sandbox, release channels and account health."],
  },
  {
    version: "5.8.0", date: "2026-12-01", title: "Claude and ChatGPT in Omnex, and agents you can steer",
    highlights: [
      "Answers look like Claude and ChatGPT: headings, lists, tables and code with Copy. Click Preview on a web page, app or SVG the AI writes to see it live in a sealed side panel (Artifacts), or Canvas on any answer to edit it together with the AI.",
      "Edit any message you sent and ask again; Retry and Edit keep earlier answers, so you can flip between versions and bring an old one back.",
      "Thinking control (Off to High), quick model picks (Fast, Thinking, Best for code), response styles (or your own from a writing sample), suggested follow-ups, temporary chats that are never kept or synced, and About you: one profile every AI gets.",
      "Deep research: the AI plans several searches, Omnex reads up to 12 sources and you get a cited report. Make images in chat, drop files or paste screenshots, and talk hands-free in voice mode.",
      "Agents: approve Claude Code permission prompts from Omnex's Inbox, see every Claude Code and Codex session from today with Replay and Resume, Omnex meters in Claude Code's status line, and Remember from this chat.",
      "Connectors: add GitHub, Notion, Linear, web pages or a folder once and Claude Code and Codex get it on every account. Share About you and your memories with Claude Code and Codex in the terminal.",
      "Habits and automation stats on Spending & charts, and a What's New tour: click Show me what's new on this page.",
    ],
    fixes: [
      "Things only Claude.ai and ChatGPT keep on their own servers (your chat history there, their memory, custom GPTs) stay there; Omnex has its own memory, projects and imported history instead.",
      "Coming in 5.8.2: agents and approvals on the phone, updating devices from the phone, a data-analysis sandbox, release channels and account health.",
    ],
  },
  {
    version: "5.7.1", date: "2026-12-01", title: "Carbon Pro: a cleaner, more professional look",
    highlights: [
      "Carbon Pro is the new look and the default for new installs: flat charcoal panels with thin borders, line icons instead of emoji everywhere, grey charts and one quiet violet accent. It replaces Aurora Glass; if you used Aurora, you are moved to Carbon Pro automatically.",
      "Less color: status colors are muted, each AI keeps its color but softer, and amber and red appear only when something is close to or at a limit.",
      "Edit your workspace: open the workspace card at the top of the menu and choose Edit workspace to set its name, initials and photo. They sync to your other computers.",
      "ElevenLabs connects in one click: copy your key on elevenlabs.io and Omnex checks it, saves it and clears the clipboard. Features your key can't use show as off with a Fix connection button instead of errors.",
    ],
    fixes: [
      "Live tokens and context now follow every Claude and ChatGPT account on this computer, each counted under its own account. Before, Claude Code used in a terminal went uncounted whenever another account was in use in Omnex.",
      "Telemetry from each Claude Code account folder is now credited to that account instead of the one in use.",
      "Voice Studio audio only plays when you click it (no more replays when you switch pages or tabs).",
      "Fewer usage notices: one per 15% used by default (10, 15, 20 or 25 in Smart alerts), remembered across restarts; context alerts at most every 30 minutes; the weekly summary once a week.",
    ],
  },
  {
    version: "5.7.0", date: "2026-12-01", title: "Live foundation: your AI dashboard, Inbox and Voice Studio",
    highlights: [
      "Your dashboard: the Overview now has ten live widgets you can arrange (plan meters, live tokens, context, subscription value, limit forecast, reset calendar, agents, what needs you, queue and work done). Pick Today or Week, and click any number to see its history.",
      "Omnex now keeps a history of every usage reading and pushes updates every second. Each number says where it came from and how fresh it is, and Data health on the Usage page shows every source.",
      "Connect Claude Code and Codex in one click (Usage → Data health): Omnex hears the moment an agent uses a tool, needs your permission or finishes, and counts tokens, cost, lines changed, commits and pull requests live.",
      "Inbox replaces Messages: task approvals, agents waiting for you, finished runs and alerts in one place, with an unread count in the menu.",
      "Usage & Stats: pace and a forecast under every plan window, accounts side by side, a reset calendar with reminders, what your subscriptions did at API prices, local AI and GPU, voice credits, smart alerts with quiet hours and a Monday summary, and export of your whole history.",
      "Voice Studio with ElevenLabs: speak with any voice, design and clone voices, browse the Voice Library, change voices in recordings, remove background noise, transcribe, make sound effects, and Read aloud any chat answer. Connect it in Accounts → ElevenLabs.",
      "Version switcher (Settings → Developer): run any Omnex version on this PC without installing, on a separate copy of your data, or install an older version from GitHub.",
    ],
    fixes: [
      "Countdowns no longer show times like \"1h 60m\".",
      "Select several chats in AI Chat and delete them together; one color per AI everywhere; pick your own quick tiles in the menu; Ctrl+Alt+A opens the account switcher.",
    ],
  },
  {
    version: "5.6.11", date: "2026-12-01", title: "Live usage every second and a tidier Settings",
    highlights: [
      "Your Claude and ChatGPT plan meters now refresh every second. ChatGPT is read straight from Codex; Claude is checked with Anthropic every few seconds while you work, and the app shows how fresh each reading is.",
      "New live tracker for the account in use: context used of the model's window, tokens in the last minute, this session and today, replies, input, output, cache and reasoning tokens, models used and a 30-minute chart. It's read from Claude Code's and Codex's logs on this computer. You'll see it at the bottom of the menu, in the chat side panel and on Usage & Stats.",
      "Switching Claude or ChatGPT accounts anywhere now moves your workspace to that account straight away: the menu says who you switched to, and every meter shows the new account's live usage.",
      "Settings are grouped into categories you click to open, with a search bar at the top (Ctrl+F). Each category opens to show its settings, and the page is more compact.",
      "The Collapse menu button is now a big button right next to the Omnex logo.",
    ],
    fixes: [
      "The autopilot plan box and other multi-line text boxes are rectangles again instead of capsules.",
      "The Messages page is hidden for now.",
    ],
  },
  {
    version: "5.6.10", date: "2026-11-30", title: "Multiple AI accounts and a new look",
    highlights: [
      "Add as many Claude and ChatGPT accounts as you like and switch between them in one click. The new Accounts page (in the menu) has a tab each for GitHub, ChatGPT, Claude and your Omnex account: sign in, sign out, rename, remove, and see each account's plan usage.",
      "New look for the menu: every area has its own color, quick tiles for AI Chat, Projects, Automation and Usage, and live plan usage bars at the bottom.",
      "Workspace switcher at the top of the menu: see which Claude and ChatGPT accounts are in use, switch accounts, or go to your Local workspace (offline), where only the AI on this PC is used.",
      "Chat list: each chat shows a colored badge for its AI and how long ago you used it. Search chats is now at the very top, and the model picker has an account switcher next to it.",
      "Panels, menus and popups are solid by default so everything is easy to read (turn see-through glass back on in Settings → Appearance). The new-chat logo now has a looping animation you can turn off there too.",
    ],
    fixes: [
      "The new-chat page has more room: the starter cards and the Your AIs row were removed.",
      "GitHub & Skills moved from Developer into Accounts → GitHub.",
    ],
  },
  {
    version: "5.6.9", date: "2026-11-30", title: "Live plan usage and a collapsible menu",
    highlights: [
      "See how much of your Claude and ChatGPT plans you've used, the same numbers the real apps show: the 5-hour and weekly windows with exact reset times, plus Claude's extra usage. Usage & Stats → Limits & resets, Overview → Your AIs, and the chat side panel.",
      "Claude's numbers come live from your Claude Code sign-in on this computer; ChatGPT's come from Codex (they update when you use Codex). When a window hits 100%, Omnex counts down to the exact reset and queued tasks wait for it.",
      "Aurora Glass now has the full menu with labels, like the other themes, and every theme has a Collapse menu button at the bottom of the menu (or Ctrl+B) to shrink it to icons.",
      "The Orbit and Synthwave Command themes were removed. If you used one, Omnex switches you to Aurora Glass.",
    ],
  },
  {
    version: "5.6.8", date: "2026-11-30", title: "AI Chat toolbar: terminal, changes, browser and files",
    highlights: [
      "AI Chat has a new toolbar at the top right: hide the chat list, Terminal, Changes, Browser, Files and More. Click a button to open its panel on the right, click it again to hide it. Each chat remembers its panel.",
      "Terminal: a real PowerShell (or your Mac shell) inside Omnex, starting in your project folder, with tabs (Ctrl+`). You type in it; the AI never runs commands there.",
      "Changes: every file Omnex changed for you (AI actions you approved and Developer Studio saves) with a side-by-side diff, your project's Git changes, and Undo (Ctrl+Shift+G).",
      "Browser: browse the web right next to your chat, with back, forward, reload and open in your browser (Ctrl+Shift+O).",
      "Files: the files in this chat, files Omnex changed, and your project folder, with preview, open and show in folder (Ctrl+Shift+E). Pick a project folder once and the terminal, Files and Changes all use it.",
    ],
  },
  {
    version: "5.6.7", date: "2026-11-30", title: "Aurora Glass, a new logo and intro",
    highlights: [
      "Aurora Glass is the new look and the default for new installs: frosted glass panels over a soft aurora on every page, with three background strengths to choose from (1 Frosted fog, 2 Vignette, 3 Muted mesh) in Settings → Appearance.",
      "A new Omnex logo, the glass ring, in the app, the menu and the app icon, and a new intro: stars connect into the ring, OMNEX appears beside it and Omnex greets you by name.",
      "Omnex greets you for the time of day on Overview and AI Chat. The AI Chat start screen now shows your greeting big, plus a Pick up where you left off row with your latest Claude Code, Codex and Omnex chats.",
      "Report a bug or send feedback right from Omnex: ✉ Feedback at the bottom of the menu, or Settings → About.",
    ],
  },
  {
    version: "5.6.5", date: "2026-11-30", title: "New look and Continue where you left off",
    highlights: [
      "Continue where you left off: pick up a chat from Claude Code, Codex, Claude or ChatGPT in Omnex with its context carried over. Claude Code and Codex sessions on this PC appear by themselves; import your Claude or ChatGPT data export once to add those chats. AI Chat → Continue where you left off.",
      "Overview is now a command center: usage, spending, tasks, your AIs, automation, devices, recent outputs and what's new at a glance.",
      "AI Chat feels like the Claude and ChatGPT apps: a centered start screen with starter cards, one rounded message box with the AI picker, Pinned chats, Projects, chats grouped by date and a side panel with this chat's context, usage and files.",
      "Every page has the new store-style look, and the main menu collapses to icons with the « button or Ctrl+B.",
    ],
  },
  {
    version: "5.6.4", date: "2026-11-30", title: "Installs: apps, AI models and AI skills",
    highlights: [
      "Installs is now its own page in the sidebar, with three tabs: Apps, AI models and AI skills.",
      "AI skills: over a million skills for Claude Code and Codex (ChatGPT) from skillsmp.com. Browse 12 domains and 60+ categories, search, read a skill and all its files, and install it to either coding AI in one click. Update or remove skills Omnex installed.",
      "AI models: the live Hugging Face store, Popular for Ollama (now with a page per model and every size) and the models on this PC, all in one place with download progress at the top.",
    ],
  },
  {
    version: "5.6.3", date: "2026-11-30", title: "Installs store",
    highlights: [
      "AI & Setup → Installs now looks like an app store: a Recommended next banner for this computer, your progress, and rows for Local AI, Sync & devices, and Subscriptions & coding with a status and Get or Open on every card.",
      "Search installs, filter by category or hide what you already have. Each install has its own page with what it unlocks in Omnex, the install steps and a copyable install command.",
    ],
  },
  {
    version: "5.6.2", date: "2026-11-29", title: "Hugging Face store",
    highlights: [
      "Browse models → Search Hugging Face is now a live store: this week's trending model, rows for models that run great on your PC, coding, vision and embeddings, plus search, sort, task filters and a Runs in Ollama / LM Studio switch.",
      "Each model has its own page with stats, license, context length, the model card, and every size with a Fits your PC badge. The best size is marked Recommended and downloads in one click.",
      "Open huggingface.co opens the real site in its own window beside Omnex. Open a model there and Omnex shows a Live banner to jump straight to its sizes and download.",
    ],
  },
  {
    version: "5.6.1", date: "2026-11-29", title: "Support Omnex",
    highlights: [
      "Omnex is free and always will be. If it helps you, you can now support the project with any amount: Settings → About → Support Omnex on PayPal, or Settings → Support Omnex on the phone. It is optional, and every feature stays free.",
    ],
  },
  {
    version: "5.6.0", date: "2026-11-29", title: "Teams, documents, images and research",
    highlights: [
      "Workflows: build an AI team as boxes and arrows (Researcher → Writer → Reviewer…). Start from 4 templates, give each step a role and model, run it now, schedule it, or start it from your phone. Automation → Workflows.",
      "Autopilot: paste your roadmap or update list and Omnex works through it one update at a time, waits through usage limits, and writes progress reports with what's done and what's next.",
      "Out of usage? The popup now offers to switch to your other account for that AI so you can keep working.",
      "Documents: write a Page (like a word processor) or Blocks (like Notion) with AI help. AI edits appear as tracked changes to accept or reject. Export to Word, PDF, Markdown or HTML.",
      "Web research: turn on 🌐 in chat and the AI answers from the top web pages with numbered sources.",
      "Images: generate pictures on your PC (Stable Diffusion WebUI or Forge) or in the cloud (OpenAI), chosen per image. AI Chat → Images.",
      "Push-to-talk: hold 🎙 and speak; your words are typed into the chat box (local speech first).",
      "Mission control: a morning briefing on Overview, plus Daily digest and Continue where I left off.",
      "Feature tutorial: a guided tour of every feature. Press ? or F1 anytime.",
      "Phone: built-in notifications (no extra app), a home-screen widget (limits, queue, spending, Ask), photos in chat, push-to-talk, web research, live view of running tasks, workflows, and the tutorial.",
    ],
    fixes: [
      "Synced settings can now hold larger values, so the phone's statistics and big plans save reliably.",
      "Fixed a crash path when controlling a switched-off provider.",
    ],
  },
  {
    version: "5.5.0", date: "2026-11-29", title: "Simpler, organized Omnex",
    highlights: [
      "Simple and Advanced modes: Omnex now opens simple and compact with just the essentials. Turn on Advanced (bottom of the sidebar, Settings → General, or Ctrl+Shift+A) for Messages, Developer, a chat side panel with usage limits and your task queue, more detail and diagnostics. Each computer and phone chooses its own mode.",
      "Pages merged: Usage & Stats (limits and spending), AI & Setup (Connections, Local models, Installs and the new server guide), Developer (Studio and GitHub & skills) and What's New (with the Roadmap).",
      "Settings now has tabs: General, Appearance, Account & Server, Privacy & Spending, Mobile & Devices and Advanced.",
      "Three new looks: Mica Violet (the new default for new installs), Graphite Pro and Sand & Ink, on Windows, Mac and the phone. The theme picker is grouped into Dark and Light.",
      "Private server guide: a step-by-step guide to running your own sync server with Docker and Tailscale, with live checks of what's already done and copyable commands for Windows and Mac. Docker Desktop is now a required install for the server computer.",
      "Omnex opens Docker Desktop when it starts, so your private server is never down after a restart (turn it off per computer in Settings → Account & Server).",
      "Update all your devices: when this computer is up to date and others aren't, Omnex asks to update them. Other computers install the update on their own; the phone shows an Update button.",
      "Phone: a new Settings page (updates, your devices, connection, appearance, notifications, account), update Omnex Mobile from inside the app, simple mode (Home, Chat, Tasks) and Advanced mode (adds Stats and PC), and the three new looks.",
    ],
    fixes: [
      "OmniRoute is switched off for now: it no longer appears in Connections, Local models, Installs, the model pickers or the phone.",
      "Sync shows \"502 Bad Gateway\" when the server computer's Docker isn't running; the guide and Settings now explain it and can start Docker for you.",
    ],
  },
  {
    version: "5.4.0", date: "2026-11-29", title: "Omnex Mobile 2.0",
    highlights: [
      "Chat from your phone with any model your PC can reach: local models (Ollama, LM Studio), your Claude and ChatGPT subscriptions and API keys. Replies stream live; the privacy firewall, budgets and offline mode still apply.",
      "Every statistic on the phone: spending, requests, tokens, monthly forecast, budget, savings from local AI, models, projects, daily spending and when you use AI (this month, 7 days, 30 days or all time).",
      "Tasks and PC control from the phone: approve, pause, resume, cancel or retry any task; turn automation and dry run on or off; start and stop local AI servers; emergency stop.",
      "Live link: the phone connects straight to your PC over Tailscale or home Wi-Fi, encrypted and locked to your PC's certificate and your Omnex account. Without it, everything still works through your sync server. Settings → Omnex Mobile → Live link.",
      "Push notifications on your phone through your own ntfy server: task finished, usage back, spend alerts and more. Settings → Omnex Mobile → Phone notifications.",
      "The phone app follows your desktop theme.",
    ],
  },
  {
    version: "5.2.0", date: "2026-11-29", title: "Developer Studio, Omnex Mobile and Installs",
    highlights: [
      "Developer Studio: edit code in your own folders, review every save as a line-by-line diff, stage and commit with Git, run approved commands and tests, search code, and ask AI to review or debug.",
      "Omnex Mobile for Android: queue prompts from your phone; your computer runs them (after a usage limit resets if needed) and the answers show up on the phone. Turn it on in Settings → Omnex Mobile.",
      "New Installs page: everything Omnex works with, what's installed on this computer, what each one unlocks and how to install it.",
      "Local AI Center: search your downloaded models, browse popular Ollama models with a RAM-fit check, and search Hugging Face for more.",
      "AI Chat and Multi-AI are now one page: switch between Chat and Multi-AI at the top.",
    ],
    fixes: [
      "Checkbox labels on the Automation page stay next to their box.",
      "The Developer page no longer scrolls sideways.",
      "Analytics chart labels like $0.0050 are no longer cut off.",
      "The OmniRoute gateway card says Checking… while it loads instead of Not checked.",
    ],
  },
  {
    version: "4.10.0", date: "2026-11-28", title: "OmniRoute gateway",
    highlights: ["Connect OmniRoute with an optional OS-vault API key and browse its models.", "Start, check and stop an installed OmniRoute server from Local AI Center. Managed servers bind to localhost.", "Gateway requests retain cloud privacy, budget and offline protections."],
    fixes: ["Optional gateway keys and unauthenticated gateway availability now display correctly."],
  },
  {
    version: "4.9.0",
    date: "2026-11-28",
    title: "Usage and cost",
    highlights: [
      "New Analytics page: spend, requests and tokens for this month, 7 or 30 days or all time, with a daily chart and a heatmap of when you use AI.",
      "See what every project and conversation costs; each chat shows its running cost in the header.",
      "Month-end forecast that warns before you go over your budget, and a 'saved by local AI' total.",
      "Subscription tracker for Claude, ChatGPT, Gemini and anything else, with a reminder the day before each renewal.",
      "Model price comparison with a built-in price list for OpenAI, Gemini, Mistral and DeepSeek (checked Nov. 28, 2026), live OpenRouter prices, and your own overrides.",
      "Cost preview before sending a long message, with a cheaper model suggestion.",
      "Automation tasks can have a cost cap; they pause for your approval before going over it.",
      "Export usage to CSV or save the report as a PDF.",
    ],
    fixes: ["The Exit button's power icon now shows correctly on Windows."],
  },
  {
    version: "4.8.0",
    date: "2026-11-28",
    title: "Local AI Center, GitHub and multiple accounts",
    highlights: [
      "Local AI Center: manage Ollama and LM Studio models, load/unload, track downloads, run benchmarks and save performance profiles.",
      "See live system memory, runtime-reported GPU allocation and rough quantization/memory estimates. Unavailable hardware metrics are labeled clearly.",
      "GitHub: connect personal access tokens, browse and search accessible repositories, create branches, edit UTF-8 files and review before committing.",
      "Import reviewed SKILL.md instructions from GitHub. Skills start disabled and local-only; scripts and dependencies are not installed automatically.",
      "Keep multiple GitHub and AI API accounts, plus isolated Claude Code and ChatGPT/Codex sign-ins. Choose the active account in Connections.",
      "Account switches preserve separate usage-limit state and wait for active AI requests. GitHub commits verify the reviewed account and original file SHA.",
    ],
    fixes: ["LM Studio API tokens are stored in the OS credential store and confined to localhost connections."],
  },
  {
    version: "4.7.2",
    date: "2026-11-28",
    title: "Exit button",
    highlights: ["New Exit button (⏻) in every theme's menu, next to the bell and your profile picture. It closes Omnex completely."],
  },
  {
    version: "4.7.1",
    date: "2026-11-28",
    title: "Usage alert fix and tidier icons",
    highlights: [
      "The notifications bell and your profile picture now sit inside each theme's menu (sidebar, top bar or menu bar), so they never cover other buttons. The notifications panel opens next to the bell.",
    ],
    fixes: [
      "Fixed a false \"You're out of usage\" alert: Omnex mistook an ordinary Claude Code reply that mentioned usage limits for a real limit. Only Claude Code's and Codex's actual limit notices count now, and the false alert clears itself.",
    ],
  },
  {
    version: "4.7.0",
    date: "2026-11-28",
    title: "Usage alerts, live sync, Multi-AI and new themes",
    highlights: [
      "Out of usage? When Claude Code, Codex or an API key runs out, Omnex pops up with when it comes back, a live countdown (Usage page) and buttons to continue to the queue or wait. Get notified when it resets.",
      "New notification center (the bell, top right) for updates, low/empty/reset usage and tasks, plus desktop notifications.",
      "Faster sign-in: your accounts show on the sign-in screen, so you only type your password. Tick \"Remember password\" to sign in with one click.",
      "New Profile page: picture, name and password.",
      "Live sync: changes on one computer appear on the other within seconds.",
      "Multi-AI page: compare models side by side (or blind), debate, consensus and review chains, an Auto model router, automatic fallback, local-first mode, cost estimates, scores, personas and structured output.",
      "Local AI speed and computer-use control next to the chat box (Ollama and LM Studio).",
      "New themes: Orbit and Workbench. Connections is now an organized list of blocks with icons. The roadmap is now a page in the app.",
      "Mac: one-click \"Move to Applications\" fixes the read-only update error.",
      "Account tools: deleting a key removes it on your other computers; move a local account to the cloud; recovery key; start fresh to switch accounts; server health check.",
    ],
  },
  {
    version: "4.6.2",
    date: "2026-11-28",
    title: "Smoother sign-in and sync between computers",
    highlights: [
      "New installs connect to your private sync server over Tailscale automatically, so a second computer only needs to sign in.",
      "Change server now tests the address and key before saving, and tells you exactly what's wrong. Leave the key blank to use the built-in one.",
      "If the sync server rejects your password, Omnex now says so instead of quietly signing you in to an account that exists only on this computer.",
      "On a Mac, Omnex detects when it's running from a temporary read-only copy and shows the steps to fix updates.",
    ],
    fixes: [
      "Fixed 401 errors after pasting an incomplete server key.",
      "Fixed the confusing \"Read-only file system (os error 30)\" update error on Mac.",
    ],
  },
  {
    version: "4.6.1",
    date: "2026-11-28",
    title: "Built-in sync server",
    highlights: [
      "Omnex now connects to your own self-hosted sync server automatically. No URL or key to paste.",
      "Sign up and sign in work even when no server can be reached. The account is stored on this PC only, as a salted hash; your password is never saved.",
      "Local accounts show as \"Local account\" in Settings → Account, with a \"Sign in to cloud\" button for when the server is reachable.",
      "New: Settings → Account → Change server, to switch to a hosted or public server later.",
    ],
  },
  {
    version: "4.6.0",
    date: "2026-11-28",
    title: "Accounts, cloud sync and full screen",
    highlights: [
      "New sign-in page after the intro (Halo Card design). Create an account with email and password, or continue with Google.",
      "Cloud sync: chats, messages, projects, memories, knowledge, tasks, templates, settings, attachments and snapshots sync to your account, so you can sign in on another computer and pick up where you left off.",
      "API keys and tokens sync end-to-end encrypted with your own sync passphrase. The cloud can't read them.",
      "Automation tasks only ever run on the computer that created them, so two PCs never send the same task twice.",
      "Prefer to stay local? Choose \"Use offline on this PC\" on the sign-in page. You can sign in later from Settings → Account.",
      "Omnex now opens in full screen. Turn it off in Settings → Display, or press F11 any time.",
    ],
  },
  {
    version: "4.5.0",
    date: "2026-11-27",
    title: "Task control, usage limits and computer actions",
    highlights: [
      "Automation queue: reorder tasks, start them at a set time, repeat them (hourly, daily, weekdays, weekly), run them after another task, and require your approval before each send.",
      "Usage limits: when Claude or ChatGPT says you're out of usage, Omnex shows when it resets with a live countdown, waits, and resumes the queue by itself.",
      "Live usage meter and live activity feed on the Automation page. Finished tasks can save their result to project memory.",
      "Prompt templates with {{blanks}} in chat and in new tasks.",
      "System tray: open Omnex, turn automation on or off, emergency stop and offline mode, even with the window closed. Windows notifications for finished, failed and waiting tasks. Optional global shortcuts in Settings.",
      "Computer actions (off by default): turn on 🖱 Actions in a chat and the AI can propose opening apps or links, working with files in folders you allow, or running a command. Nothing runs until you click Approve.",
      "Claude subscription chats are saved as real Claude Code sessions: click ⧉ Claude Code to continue one in the terminal. Session Sync (Connections) shows your terminal Claude Code and Codex sessions in Omnex for the folders you tick.",
      "New Messages page for Slack, and a Storage page with system statistics and drive charts.",
      "A macOS build now comes from GitHub Actions (unsigned, Apple Silicon and Intel).",
    ],
  },
  {
    version: "4.4.2",
    date: "2026-11-27",
    title: "Sign-in fix",
    highlights: [
      "Connections → Sign in… now opens the Claude Code and Codex sign-in correctly.",
      "The subscription card updates by itself while you sign in, then shows a clear ✓ Connected state with a \"Start a chat\" button that opens a chat already set to your plan.",
    ],
    fixes: ["Fixed the \"is not recognized as an internal or external command\" error when the sign-in or install terminal opened."],
  },
  {
    version: "4.4.1",
    date: "2026-11-27",
    title: "Subscription bridge (no API key)",
    highlights: [
      "Chat with Claude and ChatGPT through your existing Claude Pro/Max or ChatGPT plan, with no API key. Connections → Your subscriptions.",
      "Omnex uses the official Claude Code and OpenAI Codex command-line tools: install them and sign in once from Connections. Your sign-in stays inside those tools.",
      "Bridge chats run with tools turned off and a read-only sandbox, stream replies live, and still pass the offline switch and privacy firewall. Usage counts toward your plan's limits instead of the dollar budget.",
    ],
  },
  {
    version: "4.4.0",
    date: "2026-11-27",
    title: "Automation core and themed layouts",
    highlights: [
      "Automation is back, rebuilt safely on official APIs: queue tasks that run in the background, with live status and a history of every attempt.",
      "Each task is locked to one conversation and waits while you're using it. Replies cut off at the length limit continue automatically from where they stopped.",
      "Rate limits and outages back off automatically using the provider's retry time. Answers can be verified (must contain, a pattern, or updated files) before a task counts as done.",
      "Every send is recorded before it happens. If Omnex closes mid-send, the task stops at \"Unknown outcome\" for you to check, and it is never sent twice by itself.",
      "Dry run (on by default) shows exactly what would be sent without sending. A health monitor watches the worker heartbeat, and the emergency stop halts everything instantly.",
      "The themes now change the whole layout to match their designs. Aurora Glass gets a floating icon rail. Bento Board gets a top bar and live tiles (active model, tokens over 7 days, local runtimes, automation). Synthwave Command gets a Ctrl+K command panel with keycap navigation.",
    ],
  },
  {
    version: "4.3.0",
    date: "2026-11-27",
    title: "Memory, knowledge and new themes",
    highlights: [
      "Three new themes from the design directions: Aurora Glass (frosted glass over northern lights), Bento Board (tiles and lime) and Synthwave Command (neon sunset). Pick one in Settings → Appearance.",
      "Knowledge base: add documents to a project. Chats include the most relevant passages automatically, labeled as reference data and never as instructions.",
      "Search documents by keyword or by meaning. Meaning search uses a local Ollama embedding model, so documents never leave your PC.",
      "Conversation summaries (≡ Summary): summarize with any model, or make a quick summary with no AI. When older messages no longer fit, the summary carries the context to the next model.",
      "Global memory: facts and preferences shared across every project and model (Projects → 🌐 Global memory).",
      "Memory permissions: each memory can go to any model, local models only, or never be sent. Projects can keep document excerpts away from cloud models.",
      "Offline projects only allow local models, even when the rest of Omnex is online.",
    ],
  },
  {
    version: "4.2.0",
    date: "2026-11-27",
    title: "Workspaces and history",
    highlights: [
      "Projects: give each project its own instructions, default model and settings. Pick the active project at the top of the chat list, and new chats go there.",
      "Project memory: record decisions, requirements and progress, and Omnex adds them to every chat in the project. Use \"✚ memory\" on any message to save it.",
      "Search every message you've ever sent or received, across all projects, with highlighted matches.",
      "Branch a conversation from any message (⑂) to try a different direction without losing the original.",
      "Import your ChatGPT and Claude history from their data exports (.zip or conversations.json). Importing twice skips duplicates.",
      "Snapshots save a project at a milestone. Export and restore projects as .omnex.json files (API keys are never included).",
      "Automatic daily backups of the Omnex database (the newest 7 are kept), plus Back up now in Settings.",
    ],
  },
  {
    version: "4.1.0",
    date: "2026-11-27",
    title: "Unified chat",
    highlights: [
      "Chat with real AI: Claude (Anthropic API), ChatGPT (OpenAI API), Gemini, OpenRouter, Mistral and DeepSeek in the cloud, plus Ollama and LM Studio on your PC.",
      "Omnex detects Ollama and LM Studio automatically. Connections shows what's running, which models are installed, and lets you test each provider.",
      "Switch models mid-conversation. The new model gets the earlier messages as context, and a divider marks the switch.",
      "Attach text, code and image files to a message (📎). Images go to models that accept them.",
      "Privacy firewall: before a cloud request, Omnex checks for emails, phone numbers, SSNs, card numbers, API keys, medical record numbers and dates of birth, and asks first. You can redact them with one click.",
      "Emergency offline switch in the sidebar blocks every cloud request instantly. Local models keep working.",
      "Monthly cloud budget ($5 by default, change it in Settings). Each reply shows tokens and cost, and Analytics shows this month's usage.",
      "Context meter under the composer shows how full the model's context window is.",
    ],
  },
  {
    version: "4.0.0",
    date: "2026-11-27",
    title: "Windows foundation",
    highlights: [
      "New Omnex desktop app (Tauri 2 + React) with sidebar navigation for Overview, Chat, Projects, Automation, Local Models, Connections, Analytics and Settings.",
      "Logo intro with a synthesized startup sound. Turn either off in Settings.",
      "Chat with a built-in mock AI that streams, stops and regenerates, with history saved to a local SQLite database.",
      "Split view: two chats side by side, each with its own model. Open extra Omnex windows from the Chat toolbar.",
      "Delete one conversation or all of them, with confirmation.",
      "API keys are stored in Windows Credential Manager. Only a reference is kept in the database.",
      "In-app updates from GitHub Releases, signed and verified before install.",
      "What's New tab and a hidden Developer mode (tap the version in Settings 7 times).",
    ],
  },
];

export const LATEST = CHANGELOG[0];
