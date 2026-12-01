// Content for docs/Omnex_Recommendations_Multi_AI_Dashboard.pdf (owner request, 2026-11-30).
// Recommendations only. The official plan stays in docs/roadmap.json; the idea lists are
// docs/Omnex_200_New_Ideas.pdf and docs/Omnex_Roadmap_Next_Chapter.pdf.
//
// Rec card: [title, what, why, impact H/M/L, effort S/M/L, phase Now/Next/Later]

export const META = {
  title: "Omnex: recommendations for the ultimate multi-AI dashboard",
  sub: "What to add, what to track, and what to change so Omnex becomes the one place that sees, measures and steers every AI you use.",
  baseline: "Written against Omnex 5.6.10 (November 30, 2026), with the 5.6.11 work in progress (live meter every second, live token and context tracker, grouped Settings).",
};

export const VISION = {
  line: "Omnex should be the cockpit for every AI you use: one screen that knows what each AI is doing for you right now, what it costs, how much is left, what it changed, and lets you steer all of them from your PC or your phone.",
  pillars: [
    ["See everything", "Every Claude, ChatGPT, Gemini, local and API account in one live view, with the same units everywhere: percent of plan, tokens, context, dollars and time."],
    ["Trust every number", "Each number says where it came from and how fresh it is (live, from logs, estimated). Omnex prefers official data streams over guesses and shows the difference when they disagree."],
    ["Act from the dashboard", "Switch accounts, pause or approve agents, reroute a task to another AI, or queue work for after a reset, without leaving the screen you are looking at."],
    ["Learn over time", "History turns into insight: pace forecasts, weekly reports, which AI is best at what for you, and how much value each subscription really delivered."],
  ],
};

export const STRENGTHS = [
  "Claude and ChatGPT plan usage read the same way the official apps show it (5-hour and weekly windows, exact resets, extra usage).",
  "Several Claude, ChatGPT and GitHub accounts on one Accounts page, with one-click switching and a workspace switcher.",
  "A real command center (Overview) plus automation: queue, autopilot, visual workflows, AI teams and approval gates.",
  "Local AI (Ollama and friends), images, voice, documents, research, a privacy firewall and an offline switch.",
  "A phone app with stats, chat, PC control and push, and a self-hosted sync server you own.",
  "Fast, polished releases on Windows, both Macs and Android, with signed in-app updates.",
];

export const GAPS = [
  ["Live data is still pulled, not pushed", "Most numbers are polled. The official real-time streams (Claude Code and Codex telemetry, hooks, status line data) are not used yet, so Omnex is slower and less exact than it could be."],
  ["Coverage stops at two AIs", "Claude and ChatGPT are deep; Gemini, Copilot, OpenRouter, API keys and image or voice services are shallow or missing, so the dashboard is not yet truly multi-AI."],
  ["Numbers without history", "Usage is shown as it is now. There is no time-series store, so pace forecasts, heatmaps, trends and weekly reports are hard to build."],
  ["Agents are invisible until they finish", "Claude Code and Codex sessions running in terminals are not shown live (thinking, waiting for permission, idle), and you cannot approve or stop them from Omnex."],
  ["Too many places to look", "Pages grew release by release. The home screen is fixed, several pages overlap, and some (Messages) have no clear job yet."],
];

export const TOP20 = [
  ["Ingest the official telemetry streams", "Run a small local OpenTelemetry receiver in Omnex and point Claude Code, Codex and Gemini CLI at it. This gives live tokens, cost, sessions, lines changed, commits and tool decisions, pushed the moment they happen.", "H", "M", "Now"],
  ["Add a time-series store", "Keep every reading in SQLite with roll-ups (per second for an hour, per minute for a week, per hour for a year). Every chart, forecast and report builds on it.", "H", "M", "Now"],
  ["Customizable dashboard of widgets", "Turn Overview into a grid you can arrange: plan meters, live tokens, context, cost, forecasts, agents, approvals, provider status, local GPU and more.", "H", "L", "Now"],
  ["Agent air-traffic control", "A live list of every Claude Code and Codex session on every device: what it is doing, its context and cost, and buttons to approve, pause or stop it (through hooks).", "H", "L", "Next"],
  ["Pace forecasts and smart alerts", "\"At this pace you hit Claude's weekly limit Thursday at 3 PM.\" Alerts for pace, resets, finished agents and anything waiting on you.", "H", "S", "Now"],
  ["Every number shows its source and freshness", "A small badge on each number: Live 2 s ago, From Codex logs, Estimated. Builds trust and makes bugs obvious.", "H", "S", "Now"],
  ["Subscription value report", "Price your subscription usage at API list prices: \"Your $200 Claude plan did $1,430 of API work this month.\" Per account, per project, per model.", "H", "S", "Now"],
  ["Gemini, OpenRouter and API-key usage", "Bring the next tier of AIs in: Gemini CLI, OpenRouter credits, Anthropic and OpenAI organization usage and cost reports, ElevenLabs credits.", "H", "M", "Next"],
  ["Automatic account rotation", "Rules such as \"when Personal reaches 90%, switch Claude to Work\", with a preview of which account has the most room right now.", "H", "M", "Next"],
  ["One history across every AI", "Import and search every conversation: Omnex chats, Claude Code and Codex sessions, and the official claude.ai and ChatGPT exports.", "H", "M", "Next"],
  ["Weekly report and monthly recap", "An automatic summary (in-app, PDF and phone): usage, value, top projects, best models, limits hit and time lost waiting.", "M", "S", "Next"],
  ["MCP hub", "Configure MCP servers once in Omnex and sync them into Claude Code, Codex and Gemini CLI; show each server's health and tool-call counts.", "H", "M", "Next"],
  ["Smart routing", "Send each task to the cheapest AI that can do it well, fall back when an account is out, and keep private tasks on local models.", "H", "L", "Later"],
  ["Tray popover and wallboard", "A tray or menu-bar popover with live meters, and a full-screen wallboard view for a second monitor or a tablet.", "M", "S", "Next"],
  ["Phone parity for live usage", "The phone shows the same live meters, agents and approvals, with a home-screen widget that updates every minute.", "M", "M", "Next"],
  ["Simplify navigation", "Settle on seven top-level places (Home, Chat, Agents, Usage, Library, Accounts, Settings) and fold the rest into them.", "M", "M", "Now"],
  ["Decide what Messages is", "Recommended: an Inbox of everything that needs you (approvals, finished runs, alerts, agent questions) rather than another chat app.", "M", "S", "Now"],
  ["Parser fixtures and format alarms", "Keep sample Claude Code and Codex log lines as test fixtures and raise a visible alert when a new CLI version changes the format.", "H", "S", "Now"],
  ["Local REST and WebSocket API", "Let scripts, Stream Deck buttons, Raycast and other tools read Omnex's numbers and trigger actions.", "M", "M", "Later"],
  ["Plugin widgets and connectors", "A small extension system so new AIs and new widgets can be added without a full Omnex release.", "M", "L", "Later"],
];

export const AUDIT = [
  {
    area: "Navigation and structure",
    items: [
      ["Settle on seven places", "Home (dashboard), Chat, Agents (queue, autopilot, workflows, teams), Usage (limits, live, spending, reports), Library (projects, documents, images, outputs), Accounts, Settings. Everything else becomes a tab inside one of these.", "M", "M", "Now"],
      ["Make the menu teach the app", "Each place keeps its color, and its tooltip says in one line what lives there. Quick tiles should be customizable (pin your own four).", "L", "S", "Next"],
      ["One search for everything", "Ctrl+K should search pages, settings, chats from every AI, documents, agents and actions in one list.", "H", "M", "Next"],
    ],
  },
  {
    area: "Messages",
    items: [
      ["Option A (recommended): turn it into the Inbox", "Everything that needs you in one list: approvals, agent permission prompts, finished or failed runs, limit and pace alerts, replies from AI teams. It fits the dashboard idea and gives Messages a clear job.", "H", "S", "Now"],
      ["Option B: unified conversation history", "Every conversation from every AI in one timeline (Omnex, Claude Code, Codex, claude.ai and ChatGPT exports), searchable and filterable by AI and account.", "M", "M", "Next"],
      ["Option C: remove it", "If neither job is wanted, delete the page and its code so it stops costing maintenance.", "L", "S", "Now"],
    ],
  },
  {
    area: "Trust in the numbers",
    items: [
      ["Source and freshness badges", "Live (Anthropic, 2 s ago), From logs (Codex, 12 s ago), Estimated (price table). Grey out anything older than its expected refresh.", "H", "S", "Now"],
      ["Reconcile and explain", "When two sources disagree (logs vs official usage), show both and explain the gap instead of silently picking one.", "M", "S", "Next"],
      ["A data-health panel", "One panel lists every connected source, its last reading, errors and the CLI version it was read from.", "M", "S", "Now"],
    ],
  },
  {
    area: "Look and feel",
    items: [
      ["Keep fewer themes, polish them more", "Maintain four or five themes well (Aurora, Dark, Light, OLED, one dense pro look) rather than many that drift out of date.", "M", "S", "Next"],
      ["One color per AI, everywhere", "Claude, ChatGPT, Gemini, local and each API get one color used in meters, charts, avatars and badges on every page and on the phone.", "M", "S", "Now"],
      ["Density modes", "Comfortable and Compact for every page, not only Settings, so power users can fit a whole dashboard on one screen.", "M", "M", "Next"],
    ],
  },
  {
    area: "Quality and reliability",
    items: [
      ["Screenshot regressions for every page", "The mocked screenshot script already exists; run it on every release and compare against the last release to catch layout breaks.", "H", "S", "Now"],
      ["Opt-in crash and error reports", "Send nothing by default. If the user agrees, send crash reports (no message content) so silent failures on other machines become visible.", "M", "M", "Next"],
      ["Performance budgets", "Startup under two seconds, a page switch under 150 ms, and memory under a set limit with 10,000 chats; measure them on each release.", "M", "M", "Next"],
      ["Release channels", "A Beta channel for you and testers, and Stable for everyone else, so risky changes bake for a few days first.", "M", "S", "Next"],
    ],
  },
];

export const WIDGETS = [
  ["Plan meters", "5-hour, weekly and per-model windows for each account, with resets and pace."],
  ["Live tokens", "Tokens per minute right now, streaming dot, today's total per AI."],
  ["Context meter", "Context used in each active session, with a warning before auto-compaction."],
  ["Cost today and this month", "API spend plus subscription value, against your budget."],
  ["Limit forecast", "When each window will run out at the current pace."],
  ["Reset calendar", "Upcoming resets across every account on a timeline."],
  ["Agents now", "Running Claude Code and Codex sessions with status and quick actions."],
  ["Waiting on you", "Approvals, permission prompts and questions from agents."],
  ["Queue and autopilot", "What runs next and what is waiting for a reset."],
  ["Work done", "Files changed, lines added and removed, commits and PRs by AI today."],
  ["Model mix", "Share of work per model and per AI over a chosen period."],
  ["Speed", "Time to first token and tokens per second per model."],
  ["Errors and limits", "Rate-limit hits, overloads, failures and retries."],
  ["Provider status", "Official status for Anthropic, OpenAI and Google, next to your own error rate."],
  ["Local AI and GPU", "Loaded models, VRAM, GPU load and temperature, local tokens per second."],
  ["Local vs cloud", "Share of answers that stayed on your PC, and the money it saved."],
  ["Top projects", "Projects (folders) ranked by usage, cost or time."],
  ["Activity heatmap", "When you use AI by hour and weekday."],
  ["Subscription value", "API-equivalent value delivered by each subscription this month."],
  ["Devices", "Each PC, Mac and phone: online, version, usage."],
  ["MCP servers", "Connected servers, health and tool calls."],
  ["Recent chats", "Last chats across every AI, one click to continue."],
  ["Notes and pins", "Pinned answers, a scratch note, or a goal for the day."],
  ["Streaks and goals", "Daily goals such as \"keep Claude under 80% before Friday\"."],
];

// Tracking catalog: [metric, why it matters, where it comes from, freshness]
export const TRACKING = [
  {
    cat: "Plan windows and limits",
    intro: "The numbers that decide whether you can keep working.",
    rows: [
      ["Percent used per window (5-hour, weekly, per model)", "The core meter; tells you how much room is left.", "Claude: Claude Code sign-in usage endpoint (already used). ChatGPT: Codex rate_limits records and telemetry.", "Live / seconds"],
      ["Exact reset time per window", "Countdowns, queue timing, reset calendar.", "Same sources as above.", "Live"],
      ["Extra usage spent and its cap", "Avoid surprise charges on Claude's extra usage.", "Claude usage endpoint (extra_usage).", "Live"],
      ["Pace (percent per hour)", "Turns a static meter into a forecast.", "Computed from the time-series store.", "Every reading"],
      ["Projected time to limit", "\"You will hit the weekly limit Thursday 3 PM.\"", "Computed: pace plus reset times.", "Every reading"],
      ["Limit hits and time lost waiting", "Shows whether a second account or a bigger plan would pay off.", "Computed from limit events and resets.", "Per event"],
      ["Headroom across all accounts", "Which account to use next.", "All accounts' windows combined.", "Live"],
    ],
  },
  {
    cat: "Tokens and context",
    intro: "What actually flows through each AI, message by message.",
    rows: [
      ["Input, output, cache-read and cache-write tokens", "The raw cost driver for every model.", "Claude Code session logs (message.usage) and telemetry; Codex token_count events; API responses.", "Per message"],
      ["Context used per session (and percent of window)", "Warns before the AI forgets or auto-compacts.", "Claude Code logs (latest usage per session); Codex last_token_usage with model_context_window.", "Per message"],
      ["Cache hit rate", "High cache use means cheaper, faster work; low means prompts could be structured better.", "cache_read vs total input tokens.", "Per message"],
      ["Auto-compaction events", "Explains sudden context drops and lost detail.", "Claude Code hooks (PreCompact) and logs.", "Per event"],
      ["Tokens per minute (live rate)", "Shows what is running right now and how hard.", "Computed from the stream.", "Every second"],
      ["Tokens per day, week and month per AI and account", "Trends and comparisons.", "Time-series store.", "Roll-ups"],
    ],
  },
  {
    cat: "Cost and value",
    intro: "Money spent, money saved, and what each subscription is really worth.",
    rows: [
      ["API spend per provider, key and project", "The real bill for pay-as-you-go use.", "Anthropic and OpenAI organization usage and cost reports (admin key); OpenRouter key and credits endpoints; per-response usage.", "Minutes to hourly"],
      ["Subscription value at API prices", "\"Your plan did $1,430 of API work this month.\"", "Tokens per model × Omnex's price table (with your overrides).", "Per message"],
      ["Cost per chat, project, agent run and outcome", "Find expensive habits and the tasks worth automating.", "Tokens and spend joined to chats, projects and runs.", "Per message"],
      ["Budget burn and forecast", "Stop surprise bills before they happen.", "Time-series store plus budget settings.", "Every reading"],
      ["Savings from local AI", "What answering on your PC saved versus the cloud.", "Local tokens × the cloud model you would have used.", "Per message"],
      ["Voice and image credits", "ElevenLabs characters, image generations and similar non-chat spend.", "ElevenLabs subscription endpoint (character count, limit, reset); image service usage.", "Minutes"],
    ],
  },
  {
    cat: "Speed and reliability",
    intro: "How well each AI is serving you, measured on your machine.",
    rows: [
      ["Time to first token", "The wait you feel before an answer starts.", "Omnex's own requests; telemetry api_request events.", "Per request"],
      ["Tokens per second", "Real speed per model, cloud and local.", "Streaming timings; Ollama eval_count and eval_duration.", "Per request"],
      ["Errors, overloads and rate-limit hits", "Separates your limits from provider outages.", "HTTP status codes, CLI error events, telemetry api_error events.", "Per event"],
      ["Retries and fallbacks used", "Shows how often the safety nets saved a task.", "Omnex routing and queue logs.", "Per event"],
      ["Provider status and incidents", "Explains slowdowns that are not your fault.", "Official status pages' public feeds.", "Minutes"],
      ["Model changes and retirements", "Catch silent model swaps and deprecations.", "Model ids in logs and responses; provider announcements.", "Daily"],
    ],
  },
  {
    cat: "Work the AIs did",
    intro: "Output, not just input: what changed because of AI.",
    rows: [
      ["Files edited and created by agents", "What each session actually touched.", "Claude Code tool calls (Edit, Write) in logs and hooks; Codex exec and patch events.", "Per tool call"],
      ["Lines added and removed", "Size of AI changes per day, project and AI.", "Claude Code telemetry (lines of code) and diffs.", "Per tool call"],
      ["Commits and pull requests", "AI's share of shipped work.", "Telemetry (commit and PR counts); git history with AI co-author lines; GitHub API.", "Per event"],
      ["Edit decisions (accepted, rejected)", "Quality signal: how often you keep what the AI proposes.", "Claude Code telemetry edit decisions; Omnex document AI edits.", "Per decision"],
      ["Commands run and tests passed", "Agents that verify their work vs ones that do not.", "Bash tool calls and their results in logs and hooks.", "Per tool call"],
      ["Documents, research reports and images made", "Non-code output in Omnex.", "Omnex's own database.", "Per item"],
    ],
  },
  {
    cat: "Sessions, habits and time",
    intro: "How you work with AI, so you can work better.",
    rows: [
      ["Sessions and active time per AI", "Real time spent working with each AI.", "Claude Code telemetry active time; session start and end hooks; Omnex chats.", "Per session"],
      ["Prompts per day and average prompt size", "Spot heavy days and long rambling prompts.", "User prompt events and logs.", "Per prompt"],
      ["Hour-by-weekday heatmap", "Plan big work around resets and your own rhythm.", "Time-series store.", "Roll-ups"],
      ["Projects (folders) and their AI time", "Which projects consume your AI budget.", "cwd in Claude Code and Codex logs; Omnex projects.", "Per session"],
      ["Model mix over time", "Whether you use the right model for the job.", "Model ids per message.", "Per message"],
      ["Waiting time", "Time an agent spent waiting for your approval.", "Hooks (Notification events) and Omnex approvals.", "Per event"],
    ],
  },
  {
    cat: "Agents and automation",
    intro: "Everything that runs without you.",
    rows: [
      ["Live status of each agent session", "Thinking, running a tool, waiting for permission, idle, finished.", "Claude Code hooks (PreToolUse, Notification, Stop) and Codex notify events, sent to Omnex.", "Real time"],
      ["Runs, success rate and duration", "Which workflows are reliable.", "Omnex queue, autopilot and workflow tables.", "Per run"],
      ["Cost per run and per step", "Find steps worth moving to a cheaper model.", "Runs joined to tokens and spend.", "Per run"],
      ["Failures by cause", "Limit, error, rejected, timed out.", "Run results.", "Per run"],
      ["Subagents and parallel work", "How much work is fanned out at once.", "Claude Code SubagentStop hooks and logs; Omnex teams.", "Per event"],
    ],
  },
  {
    cat: "Tools, MCP and integrations",
    intro: "The tools your AIs reach for.",
    rows: [
      ["MCP servers connected per AI", "One view of which tools each AI can use.", "Claude Code, Codex and Gemini CLI config files.", "On change"],
      ["Tool calls per server and tool", "Which tools matter; which never get used.", "Tool events in logs, hooks and telemetry.", "Per call"],
      ["Tool failures and latency", "Broken servers show up before they waste a session.", "Tool results in logs and hooks.", "Per call"],
      ["Web searches and fetches", "Research volume and cost.", "Tool events; Omnex research runs.", "Per call"],
      ["Skills and plugins used", "Which skills earn their place.", "Skill events in logs.", "Per call"],
    ],
  },
  {
    cat: "Local AI and hardware",
    intro: "What your own machine contributes.",
    rows: [
      ["Loaded models and memory", "Know what is using your RAM and VRAM.", "Ollama /api/ps; LM Studio's API.", "Seconds"],
      ["GPU load, VRAM, temperature and power", "Keep local AI fast and the PC healthy.", "nvidia-smi or NVML on NVIDIA; Windows performance counters; Apple tools on Mac.", "Seconds"],
      ["Local tokens per second per model", "Choose the best local model for your hardware.", "Ollama eval stats.", "Per request"],
      ["Share answered locally", "Privacy and savings at a glance.", "Omnex routing records.", "Per message"],
    ],
  },
  {
    cat: "Accounts, security and devices",
    intro: "Keep every account healthy and every secret safe.",
    rows: [
      ["Sign-in state and expiry per account", "Fix a broken sign-in before it stops a run.", "Local credential files (read-only) and API checks.", "Minutes"],
      ["Which account did which work", "Fair comparisons and per-account budgets.", "Active account recorded with every reading.", "Per message"],
      ["API key age and last use", "Rotate old keys; remove unused ones.", "Omnex vault metadata.", "Daily"],
      ["Privacy firewall hits", "Sensitive data that almost left the PC.", "Omnex firewall log.", "Per event"],
      ["Per-device usage and sync lag", "See which machine does what and whether sync is healthy.", "Fleet status and sync server.", "Minutes"],
    ],
  },
];

// Data sources by AI: [source, what it gives, how Omnex connects, notes]
export const SOURCES = [
  {
    ai: "Claude Code",
    rows: [
      ["OpenTelemetry export", "Token usage, cost, sessions, active time, lines of code, commits, pull requests, edit decisions; events for prompts, API requests, API errors and tool results.", "Omnex runs a local OTLP receiver; Omnex sets the telemetry environment variables for the sessions it starts and offers to add them to your Claude Code settings.", "The most complete official stream. Check the current Claude Code monitoring docs for exact metric names."],
      ["Hooks", "Real-time events: session start and end, each tool call before and after, notifications (waiting for permission), stop, subagent stop, pre-compaction.", "A tiny hook command posts each event to Omnex's local endpoint.", "Enables live agent status and approving from Omnex or the phone."],
      ["Status line command", "The session JSON Claude Code gives a status line (model, session, cost and more, depending on version).", "Omnex provides a status line script that shows Omnex's meters in the terminal and reports back.", "A nice two-way integration: Omnex's numbers inside Claude Code."],
      ["Session logs (projects/*.jsonl)", "Per-message usage, model, tool calls, folder and timestamps.", "Incremental tailing (5.6.11 tracker).", "Works with no setup; format can change between versions, so keep fixtures."],
      ["Plan usage endpoint", "5-hour, weekly, per-model windows and extra usage.", "Already used, read-only, with throttling.", "Not a documented public API; keep requests polite and never refresh the sign-in."],
    ],
  },
  {
    ai: "ChatGPT / Codex",
    rows: [
      ["Session logs (sessions/**/*.jsonl)", "token_count events (session totals, last turn, context window) and rate_limits (plan windows, plan type).", "Incremental tailing (already used).", "Updates only when Codex is used; keep fixtures."],
      ["notify program", "An event when an agent turn completes (with the last message).", "Omnex registers a notify command that posts to its local endpoint.", "Lets Omnex show \"Codex finished\" instantly."],
      ["OpenTelemetry export", "Recent Codex versions document an otel section in config.toml for exporting events.", "Point it at Omnex's OTLP receiver.", "Check the current Codex docs; fields vary by version."],
      ["ChatGPT data export", "Your full ChatGPT conversation history (official export).", "Import the export zip into Omnex's unified history.", "Manual, but complete and allowed."],
    ],
  },
  {
    ai: "Anthropic API and OpenAI API",
    rows: [
      ["Usage in every response", "Exact tokens for each request Omnex makes.", "Already available to Omnex's own calls.", "Ground truth for Omnex's own chats."],
      ["Rate-limit response headers", "Remaining requests and tokens and their reset times.", "Read on every Omnex request.", "Gives live headroom for API keys."],
      ["Organization usage and cost reports", "Usage and cost across every key in an organization, by model and day.", "Optional admin key stored in the vault, read-only.", "Best for people who pay per token; admin keys need care."],
    ],
  },
  {
    ai: "Google Gemini",
    rows: [
      ["Gemini CLI telemetry", "Gemini CLI documents OpenTelemetry settings (tokens, tool calls, API requests).", "Point it at Omnex's OTLP receiver.", "Brings a third CLI into the same live view."],
      ["API response usage metadata", "Tokens per request for Gemini API keys.", "Read on Omnex's own calls.", "Pair with a price table for cost."],
    ],
  },
  {
    ai: "OpenRouter and other gateways",
    rows: [
      ["Key and credits endpoints", "Usage, limit and remaining credits for a key.", "Poll every few minutes.", "One key reaches hundreds of models, so it is a cheap way to widen coverage."],
      ["Generation stats", "Cost, latency and provider per generation.", "Look up after each request Omnex sends.", "Per-request truth for routing decisions."],
    ],
  },
  {
    ai: "Local AI",
    rows: [
      ["Ollama API", "Running models and memory (/api/ps), installed models, and per-response timing stats.", "Already partly used; add per-response speed and memory.", "Free, private, very detailed."],
      ["LM Studio and llama.cpp servers", "Loaded models and generation stats through their local APIs.", "Same connector pattern as Ollama.", "Covers people who do not use Ollama."],
      ["GPU tools", "Load, VRAM, temperature, power.", "nvidia-smi or NVML on Windows and Linux; system tools on Mac.", "Read-only, low overhead."],
    ],
  },
  {
    ai: "Other services",
    rows: [
      ["ElevenLabs", "Characters used, limit and next reset for your subscription.", "API key in the vault, read every few minutes.", "You already use it for reels narration."],
      ["GitHub", "Commits and pull requests, including AI co-author lines; Copilot metrics for organizations.", "GitHub account already connected in Accounts.", "Shows AI's share of shipped work."],
      ["claude.ai and the Claude desktop app", "Conversation history through the official data export.", "Import the export into unified history.", "There is no official live usage API for the web app; do not scrape it."],
    ],
  },
];

export const PROVIDERS = [
  ["Gemini (CLI and API)", "Telemetry, CLI logs, API keys", "Plan and token tracking, chat, routing", "Next"],
  ["OpenRouter", "API key", "Hundreds of models through one key, with credits and per-request cost", "Next"],
  ["GitHub Copilot", "GitHub account", "Usage where GitHub exposes it, AI commits", "Later"],
  ["Mistral, DeepSeek, xAI, Groq, Together, Fireworks", "API keys (mostly OpenAI-compatible)", "Chat, routing, cost per request", "Next"],
  ["Azure OpenAI, AWS Bedrock, Google Vertex", "Cloud credentials", "Work and company accounts", "Later"],
  ["Perplexity", "API key", "Research answers with sources", "Later"],
  ["LM Studio, llama.cpp, Jan", "Local APIs", "Local models beyond Ollama", "Next"],
  ["ComfyUI and Stable Diffusion WebUI", "Local APIs", "Image queues, GPU time and outputs", "Later"],
  ["ElevenLabs", "API key", "Voice credits and generations", "Next"],
  ["Aider and other coding agents", "Their logs or telemetry where available", "Agent sessions in the same live list", "Later"],
];

export const FEATURES = [
  {
    area: "Live usage and accounts",
    recs: [
      ["Account rotation rules", "Switch accounts automatically by rule (by percent, by project, by time of day) and show which account has the most room right now.", "Nobody wants to babysit five meters; rules let the work keep moving.", "H", "M", "Next"],
      ["Side-by-side account view", "All accounts for one AI next to each other with the same scales and resets.", "Makes the choice of account obvious.", "M", "S", "Now"],
      ["Reset calendar", "Every upcoming reset across all accounts on one timeline, with \"remind me\" on any reset.", "Plan heavy work for the hours after a reset.", "M", "S", "Now"],
      ["Pace coach", "A gentle bar that shows ideal pace for the week vs your actual pace.", "Turns a weekly limit into a budget you can steer.", "M", "S", "Now"],
      ["Per-account budgets", "Soft limits per account and project (\"Work account only for work folders\").", "Keeps personal and work usage separate.", "M", "M", "Next"],
    ],
  },
  {
    area: "Agents (coding and beyond)",
    recs: [
      ["Live agent list", "Every Claude Code and Codex session on every device with status, folder, model, context, cost and last action.", "The single biggest dashboard upgrade for people who run agents.", "H", "L", "Next"],
      ["Approve from Omnex and the phone", "Permission prompts become Inbox items with Allow and Deny (through hooks), including from the phone.", "Agents stop waiting for you to walk back to the terminal.", "H", "L", "Next"],
      ["Pause, stop and resume", "Stop a runaway session or resume a finished one in a new terminal.", "Control, not just observation.", "M", "M", "Next"],
      ["Worktree manager", "See and clean up the git worktrees agents create, with their branches and status.", "Parallel agents leave clutter behind.", "M", "M", "Later"],
      ["Agent replay", "A timeline of one session: prompts, tool calls, diffs, tokens and cost per step.", "Understand what an agent did and why it cost what it cost.", "M", "M", "Later"],
    ],
  },
  {
    area: "Chat across every AI",
    recs: [
      ["Unified history and search", "One searchable history across Omnex chats, CLI sessions and official exports, filterable by AI, account and project.", "Find anything you ever asked any AI.", "H", "M", "Next"],
      ["Move a chat to another AI", "Continue a Claude chat in ChatGPT (or a local model) with a summary of the context carried over.", "Keep working when one account runs out.", "H", "M", "Next"],
      ["Cost and speed on every message", "A small line under each answer: tokens, cost or plan percent, time to first token.", "Builds intuition for what is expensive.", "M", "S", "Now"],
      ["Prompt library with variables", "Saved prompts with fill-in fields, shared across Omnex, the phone and CLI snippets.", "Reuse what works.", "M", "S", "Next"],
      ["Branching conversations", "Fork any message into a branch and compare branches side by side.", "Explore alternatives without losing the main thread.", "M", "M", "Later"],
    ],
  },
  {
    area: "Knowledge, memory and MCP",
    recs: [
      ["One memory for every AI", "Your About you and project facts are written into CLAUDE.md, AGENTS.md and Gemini's context files automatically (with your OK).", "Every AI knows the same things about you.", "H", "M", "Next"],
      ["MCP hub", "Add an MCP server once; Omnex syncs it to each CLI's config and tracks health and tool calls.", "MCP setup is the most repeated chore across CLIs.", "H", "M", "Next"],
      ["Skill and plugin library", "See which skills and plugins each CLI has, install them everywhere, and see which ones get used.", "Reduces drift between tools.", "M", "M", "Later"],
    ],
  },
  {
    area: "Alerts, reports and insight",
    recs: [
      ["Smart alerts", "Pace warnings, reset reminders, agent finished or waiting, sign-in expiring, cost spike, provider outage; each with quiet hours and per-channel choices (desktop, phone, email).", "The dashboard should come to you when it matters.", "H", "S", "Now"],
      ["Weekly report", "A one-page summary every Monday: usage, value, top projects, models, limits hit, time lost waiting, suggestions.", "Builds the habit of looking at the data.", "M", "S", "Next"],
      ["Monthly recap", "A shareable card (\"Your AI month\") with highlights; no private content.", "Fun, and good for social posts.", "L", "S", "Later"],
      ["Which AI is best for you", "From your own accept and reject decisions and retries, show which model works best per task type.", "Personal benchmarks beat public leaderboards.", "M", "M", "Later"],
      ["CSV and JSON export", "Export any chart or table, plus a full metrics dump.", "Your data stays yours.", "M", "S", "Now"],
    ],
  },
  {
    area: "Everywhere you are",
    recs: [
      ["Tray and menu-bar popover", "Live meters, agents and the Inbox in a small popover from the tray icon.", "Glance without opening the full app.", "M", "S", "Next"],
      ["Wallboard mode", "A full-screen, read-only dashboard for a second monitor or tablet; never shows message content.", "The \"mission control\" feeling.", "M", "S", "Next"],
      ["Phone widgets with live meters", "Home-screen widgets for plan meters and agents waiting on you.", "The phone becomes the remote for your AIs.", "M", "M", "Next"],
      ["Stream Deck and Raycast actions", "Buttons for switch account, pause agents, start a workflow, show meters.", "Power users love physical buttons.", "L", "M", "Later"],
      ["Linux edition", "Tauri already supports it; many agent users work on Linux.", "Widens the audience.", "M", "M", "Later"],
    ],
  },
  {
    area: "Smart routing",
    recs: [
      ["Routing rules", "\"Code to Claude, quick questions to a local model, images to ComfyUI\", editable in plain English.", "The right AI for each job without thinking.", "H", "M", "Later"],
      ["Fallback chains", "If an account is out or a provider is down, try the next one automatically.", "Work never stops on a limit.", "H", "M", "Next"],
      ["Cost-quality preview", "Before a big run, show the estimated cost and time on each candidate AI.", "Informed choices for expensive tasks.", "M", "M", "Later"],
      ["Local-first privacy rule", "Anything the privacy firewall flags goes to a local model only.", "Privacy by default, without extra clicks.", "M", "S", "Next"],
    ],
  },
  {
    area: "Platform and extensibility",
    recs: [
      ["Local API", "A local REST and WebSocket API (token protected) to read metrics and trigger actions.", "Everything else (widgets, scripts, Stream Deck) builds on it.", "M", "M", "Later"],
      ["Plugin widgets and connectors", "Small packages that add a dashboard widget or a new AI source.", "New AIs appear faster than releases.", "M", "L", "Later"],
      ["Command-line companion", "omnex usage, omnex switch, omnex agents in any terminal.", "Agents and scripts can ask Omnex directly.", "L", "S", "Later"],
    ],
  },
];

export const DESIGN = [
  ["Show freshness everywhere", "Every live number gets a tiny age label or pulsing dot; stale numbers fade. This is the single most important design rule for a live dashboard."],
  ["Same scales, same colors", "Percent bars always 0 to 100 with the same thresholds (80% amber, 100% red); each AI keeps one color across desktop, phone and charts."],
  ["Click any number to drill down", "A meter opens its history, sources and related sessions; a cost opens the chats and runs behind it."],
  ["Calm motion", "Only live data moves (a soft pulse when streaming). No looping animations on numbers; the logo animation stays optional."],
  ["Compact by default for power users", "Density modes, smaller cards, more on one screen; the new grouped Settings is the pattern to follow."],
  ["Empty states that teach", "When a source has no data yet, say exactly how to connect it, with one button."],
  ["Errors in plain words", "\"Claude Code's sign-in needs a refresh: open Claude Code once\" instead of status codes; always offer the next step."],
  ["Keyboard first", "Ctrl+K for everything, shortcuts for switching accounts and opening the Inbox, and visible focus rings."],
  ["Accessible contrast", "Keep text at 4.5:1 or better on every theme, including glass; never rely on color alone for status."],
  ["Phone and desktop look like one product", "Same widgets, colors and words on both, so switching devices needs no relearning."],
];

export const ENGINEERING = [
  ["Ingest pipeline", "Sources (telemetry receiver, hooks endpoint, log tailers, API pollers) feed one event bus in Rust; events are normalized into a common shape (AI, account, device, session, metric, value, time, source)."],
  ["Push to the UI", "The bus pushes updates to the window through Tauri events instead of the UI polling every second; polling stays only for sources that cannot push."],
  ["Time-series store", "SQLite tables with raw readings for an hour, one-minute roll-ups for a week and one-hour roll-ups for a year; small and fast, synced to the self-hosted server for the phone."],
  ["Fixtures and format alarms", "Sample lines from each CLI version live in tests; at runtime, an unknown format raises a visible \"source changed\" warning instead of silently showing zero."],
  ["Polite polling", "Per-source minimum intervals, backoff on 429, and never touching sign-in tokens beyond reading them."],
  ["Local endpoint security", "The hooks and telemetry endpoints listen on localhost only, with a per-install secret, and accept nothing that is not a known event shape."],
  ["Performance budgets in CI", "Startup time, memory and page-switch time measured on each build, with alerts when they regress."],
  ["Release channels and staged rollout", "Beta and Stable channels in latest.json, and a pause switch if crash reports spike after a release."],
];

export const GROWTH = [
  ["A real website", "A simple site with the reels, screenshots, download buttons for every platform, privacy promises and the changelog."],
  ["Package managers", "winget and the Microsoft Store on Windows, Homebrew on Mac; easier installs and automatic trust."],
  ["Lead with the dashboard", "Position Omnex as \"the dashboard for every AI you pay for\"; the live meters and value report are the hook people share."],
  ["Community and feedback", "A Discord or GitHub Discussions space, a public roadmap with voting, and the in-app feedback you already have."],
  ["Content rhythm", "One short reel per feature release (you have the pipeline), a monthly \"what's new\" post, and before-after clips of the dashboard."],
  ["Privacy as a feature", "Local-first, no telemetry by default, self-hosted sync; say it clearly on the website and in the README."],
  ["Stay free, accept support", "Keep every feature free as promised; the PayPal support link and optional sponsors fund the work."],
];

export const PHASES = [
  {
    name: "Phase 1 · 5.7 · Live foundation",
    time: "About 3 to 4 weeks",
    items: [
      "OpenTelemetry receiver plus hooks endpoint; Claude Code and Codex connected with one click",
      "Time-series store with roll-ups; source and freshness badges on every number",
      "Pace forecasts, reset calendar and smart alerts (desktop and phone)",
      "Subscription value report and cost on every message",
      "Dashboard widgets v1 (the first ten widgets) and the Inbox replacing Messages",
      "Parser fixtures and format alarms; screenshot regressions on each release",
    ],
    exit: "Every Claude and ChatGPT number updates within a few seconds of real use, shows where it came from, and has a history.",
  },
  {
    name: "Phase 2 · 5.8 · Every AI, every account",
    time: "About 4 to 6 weeks",
    items: [
      "Gemini CLI, OpenRouter, API organization reports, ElevenLabs and more local servers",
      "Live agent list with approve, pause and stop; phone approvals",
      "Account rotation rules and fallback chains",
      "Unified history and search across every AI; move a chat to another AI",
      "Weekly report, CSV export, tray popover and wallboard mode",
      "Navigation settled on the seven places",
    ],
    exit: "At least five AIs and their accounts in one live view, and agents controllable from desktop and phone.",
  },
  {
    name: "Phase 3 · 6.0 · Platform",
    time: "About 6 to 8 weeks",
    items: [
      "MCP hub and one memory for every AI",
      "Smart routing rules and cost-quality preview",
      "Local API, command-line companion and plugin widgets and connectors",
      "Phone parity for every widget; Linux edition",
      "Personal model benchmarks from your own decisions",
    ],
    exit: "Omnex is the place where every AI you use is set up, measured and steered, and others can extend it.",
  },
];

export const SUCCESS = [
  ["Freshness", "Median age of a live number under 5 seconds while an AI is in use."],
  ["Accuracy", "Plan percentages within 1 point of the official apps; token totals within 1% of the providers' reports."],
  ["Coverage", "Number of AIs and accounts connected per user; aim for 3 or more."],
  ["Time to first insight", "From first launch to a live meter on screen in under 2 minutes."],
  ["Reliability", "Crash-free sessions above 99.5% (for people who opt in to reports)."],
  ["Speed", "Startup under 2 seconds; page switches under 150 ms."],
];

export const RISKS = [
  ["Undocumented endpoints change", "The Claude plan usage endpoint is not a public API. Keep it read-only and throttled, show a clear message if it stops working, and prefer official telemetry where possible."],
  ["Log formats change", "CLI log formats change between versions; fixtures and format alarms keep the damage visible and small."],
  ["Terms of service", "Do not scrape claude.ai or chatgpt.com; use official exports, APIs, telemetry and local files you own."],
  ["Secrets", "Never refresh, copy or upload sign-in tokens; admin API keys live in the system vault only; local endpoints accept localhost only."],
  ["Battery and CPU", "Every-second updates must stay cheap: incremental reads, push instead of poll, and slower refresh on battery or when the window is hidden."],
  ["Scope creep", "A dashboard can grow forever; keep the seven-place structure and retire features that nobody uses (track it)."],
];

export const QUICK_WINS = [
  "Source and freshness badge on every meter",
  "Pace line on the weekly meters",
  "Reset reminders (\"tell me when Claude resets\")",
  "Cost or plan percent under each chat answer",
  "Subscription value number on Usage",
  "CSV export on every table",
  "Inbox page in place of Messages",
  "Per-AI colors unified across desktop and phone",
  "\"Data health\" list of every source",
  "Hide stale numbers after their refresh window",
  "One-click \"connect Claude Code telemetry\"",
  "Codex notify hook for instant \"finished\" alerts",
  "Tokens per second on local model answers",
  "GPU load and VRAM tile for local AI",
  "ElevenLabs credits meter",
  "Customizable quick tiles in the menu",
  "Keyboard shortcut to switch accounts",
  "Monday summary notification",
  "Context warning at 80% of the window",
  "Screenshot regression check before each release",
];

export const DICTIONARY = [
  ["Plan window percent", "Share of a subscription window used (0 to 100).", "%"],
  ["Reset time", "When a plan window empties again.", "time"],
  ["Pace", "Change in window percent per hour, averaged over the last hour.", "%/h"],
  ["Time to limit", "Estimated time until a window reaches 100% at the current pace.", "h:m"],
  ["Input tokens", "Tokens sent to the model that were not served from cache.", "tokens"],
  ["Cache-read tokens", "Input tokens served from the prompt cache (cheaper, faster).", "tokens"],
  ["Cache-write tokens", "Input tokens written to the prompt cache.", "tokens"],
  ["Output tokens", "Tokens the model generated, including reasoning where reported.", "tokens"],
  ["Context used", "Tokens in the model's working memory for the latest turn of a session.", "tokens, %"],
  ["Cache hit rate", "Cache-read tokens divided by all input tokens.", "%"],
  ["API-equivalent value", "Tokens per model multiplied by API list prices (with overrides).", "$"],
  ["Time to first token", "Time from sending a request to the first streamed token.", "ms"],
  ["Tokens per second", "Output tokens divided by generation time.", "tok/s"],
  ["Active time", "Time a person or agent was actively working in a session.", "min"],
  ["Edit acceptance", "Accepted AI edits divided by all AI edit decisions.", "%"],
  ["Local share", "Messages answered by local models divided by all messages.", "%"],
  ["Headroom", "Remaining percent across all accounts of one AI, weighted by window.", "%"],
  ["Freshness", "Age of the newest reading behind a number.", "s"],
];
