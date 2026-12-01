// The owner's plan (2026-11-30): build everything in docs/Omnex_Recommendations_Multi_AI_Dashboard.pdf,
// split into four updates after 5.6.11. build.mjs checks that every recommendation is covered,
// writes these releases into docs/roadmap.json (the official plan) and prints
// docs/Omnex_Roadmap_5.7_to_6.0.pdf.
//
// Feature: [key, id in roadmap.json, title, description, size S/M/L]. Existing roadmap features keep their id and text.

export const UPDATES = [
  {
    id: "5.7", name: "Live foundation", color: "#8b6cf6",
    goal: "Every Claude and ChatGPT number arrives the moment it happens, shows where it came from, and has a history; the home screen becomes your own dashboard.",
    exit: "Live telemetry from Claude Code and Codex, a usage history behind every chart, freshness badges on every number, pace forecasts, alerts, the Inbox and the first ten dashboard widgets all work on Windows, Mac and the phone.",
    features: [
      ["telemetry", "N68"], ["history", "N69"], ["fresh", "N70"], ["pace", "N71"], ["alerts", "N72"], ["value", "N73"], ["inbox", "N74"], ["fixtures", "N75"],
      ["widgets1", "28", "Customizable dashboard (first ten widgets)", "The Overview becomes a grid you arrange: plan meters, live tokens, context, cost, forecast, reset calendar, agents now, waiting on you, queue and work done. Today and Week views, resize and hide, every number opens its history.", "L"],
      ["bus", "N76", "Event bus and push updates", "One Rust event bus normalizes every source (AI, account, device, session, metric, value, time, source) and pushes updates to the window; polling remains only where a source cannot push, with per-source limits and backoff.", "M"],
      ["colors", "N77", "One color per AI, calm and readable", "Each AI keeps one color in meters, charts, avatars and badges on desktop and phone; the same 0–100 scales and 80%/100% thresholds everywhere; only live data moves; 4.5:1 contrast on every theme.", "S"],
      ["sidebyside", "N78", "Side-by-side accounts", "All accounts for one AI next to each other with the same scales, resets and headroom, and which one has the most room right now.", "S"],
      ["tokens", "N79", "Tokens, context and cache tracking", "Input, output, cache-read and cache-write tokens per message, session, day and account; context percent with a warning at 80%; cache hit rate; auto-compaction events.", "M"],
      ["notify", "N80", "Instant Codex events", "Omnex registers a Codex notify command so a finished Codex turn shows up immediately, alongside its session tokens.", "S"],
      ["localgpu", "N81", "Local AI speed and GPU", "Tokens per second on every local answer, loaded models and memory, GPU load, VRAM, temperature and power, and the share of answers that stayed on your PC with the money it saved.", "M"],
      ["credits", "N82", "Voice and image credits", "ElevenLabs characters used, limit and next reset, plus image and voice spend, on the Usage page and as a widget.", "S"],
      ["export", "N83", "CSV and JSON export", "Export any table or chart, plus a full metrics dump.", "S"],
      ["menu", "N84", "Menu quick tiles and account shortcut", "Pin your own four quick tiles, a one-line description on each menu place, and a keyboard shortcut to switch accounts.", "S"],
      ["multidelete", "N52"],
      // Owner request (2026-11-30), not from the recommendations report.
      ["versions", "N123", "Version switcher (developer)", "A developer toggle that lists every Omnex version already on this PC (past builds and installers) plus the latest local build. Pick one and Omnex closes and relaunches as that version, with no install, update or downgrade. Each version gets data it can read: a newer database is never opened by an older version; the switcher uses a separate copy restored from the newest compatible backup, so switching back and forth keeps your real data safe.", "M", "owner"],
      ["downgrade", "N124", "Downgrade from GitHub", "Pick any earlier release from GitHub and Omnex downloads that version (signature-checked like every update), installs it or keeps it ready to run from the version switcher, so an older version works even if it was never on this PC.", "M", "owner"],
    ],
  },
  {
    id: "5.8", name: "Every AI, every account", color: "#2dd4bf",
    goal: "Omnex becomes truly multi-AI: Gemini, OpenRouter, API keys and more local servers in the same live view, with accounts that rotate themselves and one history across every AI.",
    exit: "At least five AIs and their accounts show live in one view; an account or provider running out switches automatically; any chat from any AI can be found and continued elsewhere.",
    features: [
      ["gemini", "N85", "Gemini CLI and API", "Gemini CLI telemetry and logs, Gemini API keys with usage per request, Gemini in chat and in routing.", "M"],
      ["openrouter", "N86", "OpenRouter and OpenAI-compatible providers", "One generic connector (base URL, key, price table) for OpenRouter, Mistral, DeepSeek, xAI, Groq, Together and Fireworks, with OpenRouter credits and per-request cost.", "M"],
      ["orgusage", "N87", "API usage reports and rate-limit headroom", "Anthropic and OpenAI organization usage and cost reports (optional admin key in the vault), and live headroom from rate-limit headers on every request.", "M"],
      ["localservers", "N88", "More local servers", "LM Studio, llama.cpp and Jan next to Ollama, with loaded models and generation stats.", "S"],
      ["speed", "N89", "Speed, errors and provider status", "Time to first token and tokens per second per model, errors, overloads, rate-limit hits and retries, official provider status, and alerts when a model id changes or is retired.", "M"],
      ["rotation", "N90", "Account rotation and budgets", "Rules that switch accounts by percent, project or time of day, and soft budgets per account and project.", "M"],
      ["fallback", "N91", "Fallback chains and local-first privacy", "If an account or provider is out, try the next one automatically; anything the privacy firewall flags goes to a local model only.", "M"],
      ["history2", "N92", "One history across every AI", "Omnex chats, Claude Code and Codex sessions, and the official claude.ai and ChatGPT exports in one searchable history, filterable by AI, account and project.", "L"],
      ["movechat", "N93", "Move a chat to another AI", "Continue a chat in another AI or a local model with a summary of the context carried over.", "M"],
      ["prompts", "N94", "Prompt library", "Saved prompts with fill-in fields, shared with the phone and usable as CLI snippets.", "S"],
      ["weekly", "N95", "Weekly report", "Every Monday a one-page summary in the app, on the phone and as a PDF: usage, value, top projects, models, limits hit, time lost waiting and suggestions.", "S"],
      ["tray", "N96", "Tray popover and wallboard", "A tray and menu-bar popover with live meters, agents and the Inbox, and a full-screen read-only wallboard for a second monitor or tablet.", "M"],
      ["widgets2", "N97", "Full widget catalog and saved layouts", "All 24 widgets, saved layouts such as Coding day and Writing day, and a time range per widget.", "M"],
      ["nav", "N98", "Seven places, density and fewer themes", "Home, Chat, Agents, Usage, Library, Accounts and Settings; Comfortable and Compact density on every page; four or five themes kept polished.", "M"],
      ["search", "N63"],
      ["chatsync", "N66"],
    ],
  },
  {
    id: "5.9", name: "Agents and control", color: "#f472b6",
    goal: "Every coding agent on every device is visible and steerable from Omnex and the phone, and Omnex measures the work AIs actually do.",
    exit: "A Claude Code session started in any terminal appears live in Omnex, its permission prompt can be approved from the phone, and its files, lines and commits show up in Work done.",
    features: [
      ["agents", "N99", "Live agent list", "Every Claude Code and Codex session on every device: status (thinking, running a tool, waiting for permission, idle, finished), folder, model, context, cost and last action.", "L"],
      ["approve", "N100", "Approve, pause, stop and resume", "Permission prompts become Inbox items with Allow and Deny (through hooks), on desktop and phone; stop a runaway session or resume a finished one.", "L"],
      ["replay", "N101", "Agent replay and worktree manager", "A step-by-step timeline of one session (prompts, tool calls, diffs, tokens, cost) and a manager for the git worktrees agents create.", "M"],
      ["workdone", "N102", "Work done tracking", "Files edited, lines added and removed, commits and pull requests (including AI co-author lines on GitHub), edit decisions and tests run, per AI, project and day.", "M"],
      ["habits", "N103", "Sessions and habits", "Active time per AI, prompts per day, an hour-by-weekday heatmap, projects by AI time, model mix over time and time spent waiting for approvals.", "M"],
      ["mcp", "N104", "MCP hub and tool tracking", "Add an MCP server once and sync it to Claude Code, Codex and Gemini CLI; server health, tool calls and failures; one library for skills and plugins across CLIs.", "L"],
      ["memory", "N105", "One memory for every AI", "Your About you and project facts written into CLAUDE.md, AGENTS.md and Gemini's context files (with your OK) so every AI knows the same things.", "M"],
      ["statusline", "N106", "Claude Code status line", "An Omnex status line for Claude Code: Omnex's meters inside the terminal, and the session details reported back to Omnex.", "S"],
      ["phone", "N107", "Phone parity", "The phone shows the same live meters, agents, Inbox and approvals, with home-screen widgets for plan meters and agents waiting on you.", "M"],
      ["quality", "N108", "Release channels, crash reports and budgets", "Beta and Stable channels, opt-in crash reports with no message content, and startup, memory and page-switch budgets checked on every build.", "M"],
      ["runs", "N109", "Automation run analytics", "Runs, success rate, duration, cost per run and per step, failures by cause, subagents and parallel work.", "S"],
      ["security", "N110", "Account health and security", "Sign-in state and expiry per account, which account did which work, API key age and last use, privacy firewall hits, and per-device usage and sync lag.", "S"],
      ["aboutyou", "N53"],
    ],
  },
  {
    id: "6.0", name: "Platform and intelligence", color: "#fbbf24",
    goal: "Omnex picks the right AI for each job, learns which AI works best for you, and opens up to scripts, plugins, more platforms and more people.",
    exit: "A routing rule sends tasks to the right AI on its own, a third-party plugin adds a widget, the local API answers a script, and Omnex installs from winget, Homebrew and the Linux packages.",
    features: [
      ["routing", "N111", "Smart routing and cost-quality preview", "Routing rules in plain English (code to Claude, quick questions to a local model, images to ComfyUI) and an estimate of cost and time on each candidate AI before a big run.", "L"],
      ["bench", "N112", "Which AI is best for you", "Personal benchmarks from your own accept and reject decisions and retries, per task type.", "M"],
      ["recap", "N113", "Monthly recap", "A shareable \"Your AI month\" card with highlights and no private content.", "S"],
      ["branches", "N114", "Branching conversations", "Fork any message into a branch and compare branches side by side.", "M"],
      ["api", "N115", "Local API and command-line companion", "A token-protected local REST and WebSocket API, and omnex usage, omnex switch and omnex agents in any terminal.", "M"],
      ["plugins", "N116", "Plugin widgets and connectors", "Small packages that add a dashboard widget or a new AI source without a full Omnex release.", "L"],
      ["streamdeck", "N117", "Stream Deck and Raycast actions", "Buttons for switching accounts, pausing agents, starting workflows and showing meters.", "S"],
      ["linux", "N118", "Linux edition", "Omnex for Linux (AppImage and .deb), with the same features as Windows and Mac.", "M"],
      ["cloudai", "N119", "Cloud and enterprise AIs", "Azure OpenAI, AWS Bedrock, Google Vertex, Perplexity and GitHub Copilot usage where GitHub exposes it.", "M"],
      ["imageagents", "N120", "Image servers and more coding agents", "ComfyUI and Stable Diffusion WebUI queues, GPU time and outputs; Aider and other coding agents in the live agent list.", "M"],
      ["website", "N121", "Website, package managers and privacy promise", "A simple website with the reels, screenshots, downloads and changelog; winget, the Microsoft Store and Homebrew; local-first and no-telemetry-by-default said clearly everywhere.", "M"],
      ["community", "N122", "Community and content", "A Discord or GitHub Discussions space, a public roadmap with voting, one reel per feature release, a monthly what's-new post, positioning as the dashboard for every AI you pay for, and Omnex staying free with optional support.", "S"],
      ["extensions", "106"], ["mcpint", "107"], ["marketplace", "60"],
    ],
  },
];

/** Items already in the roadmap that are not part of the recommendations; they keep a home after 6.0. */
export const LATER = [
  { id: "6.1", name: "Claude and ChatGPT features", goal: "The chat features chosen earlier from Claude and ChatGPT: artifacts and canvas, thinking control, versions, temporary chats, deep research, data analysis, voice mode and more, plus AI teams and parallel workflows.", exit: "Each chosen Claude and ChatGPT feature works in Omnex chat on desktop and phone.", features: ["N50", "N54", "N55", "N56", "N57", "N58", "N59", "N60", "N61", "N62", "N64", "N65", 56, 57, 58] },
  { id: "6.2", name: "Desktop assistant", goal: "Omnex everywhere in Windows and macOS.", exit: "Palette, floating window, screen and clipboard assistants work over any app with explicit consent.", features: [101, 102, 103, 104, 105] },
];

/** Already shipped in 5.6.x but still listed under a future release; moved to 5.6. */
export const SHIPPED_IN_56 = ["N51", "N67"];

// ---------- coverage: every item in the recommendations PDF → feature key(s) ----------
export const COVER = {
  TOP20: {
    "Ingest the official telemetry streams": "telemetry", "Add a time-series store": "history", "Customizable dashboard of widgets": ["widgets1", "widgets2"],
    "Agent air-traffic control": ["agents", "approve"], "Pace forecasts and smart alerts": ["pace", "alerts"], "Every number shows its source and freshness": "fresh",
    "Subscription value report": "value", "Gemini, OpenRouter and API-key usage": ["gemini", "openrouter", "orgusage", "credits"], "Automatic account rotation": "rotation",
    "One history across every AI": "history2", "Weekly report and monthly recap": ["weekly", "recap"], "MCP hub": "mcp", "Smart routing": "routing",
    "Tray popover and wallboard": "tray", "Phone parity for live usage": "phone", "Simplify navigation": "nav", "Decide what Messages is": "inbox",
    "Parser fixtures and format alarms": "fixtures", "Local REST and WebSocket API": "api", "Plugin widgets and connectors": "plugins",
  },
  AUDIT: {
    "Settle on seven places": "nav", "Make the menu teach the app": "menu", "One search for everything": "search",
    "Option A (recommended): turn it into the Inbox": "inbox", "Option B: unified conversation history": "history2", "Option C: remove it": "inbox",
    "Source and freshness badges": "fresh", "Reconcile and explain": "fresh", "A data-health panel": "fresh",
    "Keep fewer themes, polish them more": "nav", "One color per AI, everywhere": "colors", "Density modes": "nav",
    "Screenshot regressions for every page": "fixtures", "Opt-in crash and error reports": "quality", "Performance budgets": "quality", "Release channels": "quality",
  },
  // Widgets: the first ten ship in 5.7, the rest in 5.8 (by position in the catalog).
  WIDGETS_FIRST: 10,
  TRACKING: {
    "Plan windows and limits": "pace", "Tokens and context": "tokens", "Cost and value": ["value", "credits", "orgusage"], "Speed and reliability": "speed",
    "Work the AIs did": "workdone", "Sessions, habits and time": "habits", "Agents and automation": ["agents", "runs"], "Tools, MCP and integrations": "mcp",
    "Local AI and hardware": "localgpu", "Accounts, security and devices": "security",
  },
  SOURCES: {
    "Claude Code": ["telemetry", "statusline", "tokens"], "ChatGPT / Codex": ["notify", "telemetry", "history2"], "Anthropic API and OpenAI API": "orgusage",
    "Google Gemini": "gemini", "OpenRouter and other gateways": "openrouter", "Local AI": ["localgpu", "localservers"], "Other services": ["credits", "workdone", "history2"],
  },
  PROVIDERS: {
    "Gemini (CLI and API)": "gemini", "OpenRouter": "openrouter", "GitHub Copilot": "cloudai", "Mistral, DeepSeek, xAI, Groq, Together, Fireworks": "openrouter",
    "Azure OpenAI, AWS Bedrock, Google Vertex": "cloudai", "Perplexity": "cloudai", "LM Studio, llama.cpp, Jan": "localservers",
    "ComfyUI and Stable Diffusion WebUI": "imageagents", "ElevenLabs": "credits", "Aider and other coding agents": "imageagents",
  },
  FEATURES: {
    "Account rotation rules": "rotation", "Side-by-side account view": "sidebyside", "Reset calendar": "pace", "Pace coach": "pace", "Per-account budgets": "rotation",
    "Live agent list": "agents", "Approve from Omnex and the phone": "approve", "Pause, stop and resume": "approve", "Worktree manager": "replay", "Agent replay": "replay",
    "Unified history and search": "history2", "Move a chat to another AI": "movechat", "Cost and speed on every message": "value", "Prompt library with variables": "prompts", "Branching conversations": "branches",
    "One memory for every AI": "memory", "MCP hub": "mcp", "Skill and plugin library": "mcp",
    "Smart alerts": "alerts", "Weekly report": "weekly", "Monthly recap": "recap", "Which AI is best for you": "bench", "CSV and JSON export": "export",
    "Tray and menu-bar popover": "tray", "Wallboard mode": "tray", "Phone widgets with live meters": "phone", "Stream Deck and Raycast actions": "streamdeck", "Linux edition": "linux",
    "Routing rules": "routing", "Fallback chains": "fallback", "Cost-quality preview": "routing", "Local-first privacy rule": "fallback",
    "Local API": "api", "Plugin widgets and connectors": "plugins", "Command-line companion": "api",
  },
  DESIGN: {
    "Show freshness everywhere": "fresh", "Same scales, same colors": "colors", "Click any number to drill down": "widgets1", "Calm motion": "colors",
    "Compact by default for power users": "nav", "Empty states that teach": "fresh", "Errors in plain words": "fresh", "Keyboard first": "search",
    "Accessible contrast": "colors", "Phone and desktop look like one product": "phone",
  },
  ENGINEERING: {
    "Ingest pipeline": "bus", "Push to the UI": "bus", "Time-series store": "history", "Fixtures and format alarms": "fixtures", "Polite polling": "bus",
    "Local endpoint security": "telemetry", "Performance budgets in CI": "quality", "Release channels and staged rollout": "quality",
  },
  GROWTH: {
    "A real website": "website", "Package managers": "website", "Lead with the dashboard": "community", "Community and feedback": "community",
    "Content rhythm": "community", "Privacy as a feature": "website", "Stay free, accept support": "community",
  },
  QUICK_WINS: {
    "Source and freshness badge on every meter": "fresh", "Pace line on the weekly meters": "pace", "Reset reminders (\"tell me when Claude resets\")": "pace",
    "Cost or plan percent under each chat answer": "value", "Subscription value number on Usage": "value", "CSV export on every table": "export",
    "Inbox page in place of Messages": "inbox", "Per-AI colors unified across desktop and phone": "colors", "\"Data health\" list of every source": "fresh",
    "Hide stale numbers after their refresh window": "fresh", "One-click \"connect Claude Code telemetry\"": "telemetry", "Codex notify hook for instant \"finished\" alerts": "notify",
    "Tokens per second on local model answers": "localgpu", "GPU load and VRAM tile for local AI": "localgpu", "ElevenLabs credits meter": "credits",
    "Customizable quick tiles in the menu": "menu", "Keyboard shortcut to switch accounts": "menu", "Monday summary notification": "alerts",
    "Context warning at 80% of the window": "tokens", "Screenshot regression check before each release": "fixtures",
  },
};
