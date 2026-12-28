// Omnex overhaul looks: the shared hub map and the real content every look shows.
// Sources: src/lib/hubs.ts, src/lib/places.ts, src/components/Sidebar.tsx (Page ids), src/pages/*,
// src/lib/camera/pageTabs.ts, src/lib/camera/hub/guide.ts, src/components/companion/p2/HomeP2.tsx,
// src/components/DownloadsBar.tsx, src/lib/argus/talk/hud.ts. Spec: docs/superpowers/specs/2026-12-27-full-overhaul-looks.md.
(() => {
  // The 9 hubs. A tab with adv: true shows only in Advanced mode. set = the Settings category the hub's gear opens.
  const HUBS = [
    { id: "home", label: "Home", icon: "home", key: "1", set: "general", desc: "Your day, the Inbox, the weekly report and what is new",
      tabs: [["today", "Today"], ["inbox", "Inbox"], ["report", "Weekly report"], ["news", "What's New"], ["roadmap", "Roadmap", 1]] },
    { id: "chat", label: "Chat", icon: "chat", key: "2", set: "ai", desc: "Talk to any AI, side by side, with pictures",
      tabs: [["chat", "Chat"], ["multi", "Multi-AI"], ["images", "Images"], ["history", "History"], ["chatgpt", "ChatGPT", 1], ["slack", "Slack", 1], ["messages", "Messages", 1]] },
    { id: "argus", label: "Argus", icon: "ring", key: "3", set: "argus", desc: "Argus and CRT Bot, voice, control and lessons",
      tabs: [["stage", "Stage"], ["voice", "Voice"], ["control", "Control"], ["lessons", "Lessons"], ["studio", "Voice Studio", 1], ["mind", "Memory & mind", 1]] },
    { id: "camera", label: "Camera", icon: "cam", key: "4", set: "camera", desc: "Gestures, face and body, games, scan and record",
      tabs: [["live", "Live"], ["gestures", "Gestures"], ["face", "Face & body"], ["games", "Games"], ["media", "Scan & record"], ["calls", "Calls", 1]] },
    { id: "code", label: "Code", icon: "code", key: "5", set: "code", desc: "Coding agents, browser tasks, the queue and workflows",
      tabs: [["sessions", "Sessions"], ["browser", "Browser tasks"], ["queue", "Queue & autopilot"], ["workflows", "Workflows"], ["schedules", "Schedules", 1], ["github", "GitHub", 1], ["developer", "Developer", 1]] },
    { id: "library", label: "Library", icon: "book", key: "6", set: "privacy", desc: "Projects, notes, documents, PDFs and the offline Library",
      tabs: [["projects", "Projects"], ["notes", "Notes"], ["docs", "Documents"], ["pdf", "PDF reader"], ["offline", "Offline Library"]] },
    { id: "ai", label: "AI", icon: "ai", key: "7", set: "ai", desc: "Models, connections, usage and Improve",
      tabs: [["models", "Models"], ["connections", "Connections"], ["usage", "Usage"], ["improve", "Improve"], ["skills", "AI skills", 1], ["status", "AI status", 1], ["selfbuild", "Build itself", 1]] },
    { id: "system", label: "System", icon: "sys", key: "8", set: "sync", desc: "PC health, your server, apps, downloads and storage",
      tabs: [["health", "Health"], ["server", "Server"], ["apps", "Apps"], ["downloads", "Downloads"], ["storage", "Storage"], ["pcsetup", "New PC setup", 1], ["devtools", "Developer tools", 1]] },
    { id: "settings", label: "Settings", icon: "gear", key: "9", set: "general", desc: "Every setting in one place, with search", tabs: [] },
  ];

  // Old page (src/components/Sidebar.tsx Page ids + page files) -> hub and tab. "where" = its place in the 5.12 menu.
  const MAP = [
    ["overview", "Overview", "Overview", "home", "Today"], ["inbox", "Inbox", "Inbox", "home", "Inbox"],
    ["report", "Weekly report", "Usage & Stats", "home", "Weekly report"], ["whatsnew", "What's New", "What's New", "home", "What's New"],
    ["roadmap", "Roadmap", "What's New", "home", "Roadmap (Advanced)"],
    ["chat", "AI Chat", "AI Chat", "chat", "Chat"], ["multi", "Multi-AI", "AI Chat", "chat", "Multi-AI"], ["images", "Images", "AI Chat", "chat", "Images"],
    ["history", "History", "History", "chat", "History"], ["chatgpt", "ChatGPT", "hidden", "chat", "ChatGPT (Advanced)"],
    ["slack", "Slack", "Inbox", "chat", "Slack (Advanced)"], ["messages", "Messages", "hidden", "chat", "Messages (Advanced)"],
    ["companion", "Companion", "Companion", "argus", "Stage"], ["CompanionChatPage", "Companion chat window", "Companion", "argus", "Stage → Talk"],
    ["voicecontrol", "Voice", "Voice", "argus", "Voice"], ["voice", "Voice Studio", "Voice Studio", "argus", "Voice Studio (Advanced)"],
    ["LocalVoiceStudio", "Local Voice Studio", "Voice Studio", "argus", "Voice Studio → Local"], ["argus-control", "Argus Control cards", "Companion", "argus", "Control"],
    ["companion-lessons", "Lessons cards", "Companion", "argus", "Lessons"],
    ["camera", "Camera", "Camera", "camera", "Live, Gestures, Face & body, Games, Scan & record"], ["CameraHost", "Camera host", "Camera", "camera", "runs behind every tab"],
    ["camera-call", "Calls", "Camera → Scan & record", "camera", "Calls (Advanced)"],
    ["code", "Code", "Code", "code", "Sessions"], ["browser", "Browser", "Browser", "code", "Browser tasks"],
    ["automation", "Queue & autopilot", "Automation", "code", "Queue & autopilot"], ["workflows", "Workflows", "Automation", "code", "Workflows"],
    ["schedules", "Schedules", "Automation", "code", "Schedules (Advanced)"], ["github", "GitHub", "Accounts", "code", "GitHub (Advanced)"],
    ["studio", "Developer", "Developer", "code", "Developer (Advanced)"],
    ["projects", "Projects", "Projects", "library", "Projects"], ["notes", "Notes", "Notes", "library", "Notes"],
    ["documents", "Documents", "Documents", "library", "Documents"], ["pdf", "PDF reader", "Documents", "library", "PDF reader"],
    ["library", "Library", "Installs", "library", "Offline Library"],
    ["models", "Local models", "AI & Setup", "ai", "Models"], ["aimodels", "AI models", "Installs", "ai", "Models → Get models"],
    ["connections", "Connections", "AI & Setup", "ai", "Connections"], ["usage", "Limits & resets", "Usage & Stats", "ai", "Usage"],
    ["analytics", "Spending & charts", "Usage & Stats", "ai", "Usage → Spending"], ["improve", "Improve", "Improve", "ai", "Improve"],
    ["skills", "AI skills", "Installs", "ai", "AI skills (Advanced)"], ["aistatus", "AI status", "Usage & Stats", "ai", "AI status (Advanced)"],
    ["selfbuild", "Build itself", "Improve", "ai", "Build itself (Advanced)"],
    ["server", "Server", "Server", "system", "Server"], ["ServerGuidePage", "Server guide", "Server", "system", "Server → Guide"],
    ["installs", "Installs (Apps)", "Installs", "system", "Apps"], ["downloads", "Downloads", "Installs", "system", "Downloads"],
    ["storage", "Storage", "Usage & Stats", "system", "Storage"], ["pcsetup", "New PC setup", "Installs", "system", "New PC setup (Advanced)"],
    ["guardian", "PC guardian", "Companion", "system", "Health"], ["developer", "Developer tools", "Settings (dev mode)", "system", "Developer tools (Advanced)"],
    ["settings", "Settings", "Settings", "settings", "8 categories"], ["accounts", "Accounts", "Accounts", "settings", "Accounts & sync"],
    ["profile", "Profile", "Settings", "settings", "Accounts & sync → Profile"], ["camera-settings", "Camera → Settings tab", "Camera", "settings", "Camera & gestures"],
    ["LoginPage", "Sign-in screen", "before the app", "—", "stays a start screen"],
  ];

  // Settings hub: 8 categories with search. Rows: [label, sub, control, adv]. Controls: seg:a|*b|c (star = chosen), tog:1/0, sel:text, btn:text, val:text.
  const SET = [
    { id: "general", label: "General", icon: "sliders", rows: [
      ["Mode", "Simple hides advanced buttons and tabs in every hub", "seg:*Simple|Advanced"],
      ["Open on start", "The hub Omnex shows first", "sel:Home"],
      ["Play the intro when Omnex starts", "With sound at 40% volume", "tog:1"],
      ["Notifications", "Pop-up notes for finished tasks and downloads", "seg:All|*Important|Off"],
      ["Exit button", "Quits Omnex right away", "val:No confirm"],
      ["Updates", "Omnex 5.12.0 · checks by itself", "btn:Check now"],
      ["Developer mode", "Shows Developer tools in System", "tog:0", 1] ] },
    { id: "appearance", label: "Appearance", icon: "eye", rows: [] },
    { id: "argus", label: "Argus & voice", icon: "ring", rows: [
      ["Companion", "Who lives on your desktop", "seg:*Argus|CRT Bot"],
      ["Wake word", "Say it, then talk", "val:“Hey Argus”"],
      ["Personality", "How Argus talks to you", "seg:*Adapts to me|British butler|Professional"],
      ["Speaks up", "Proactivity", "seg:*When it matters|Often|Only when asked"],
      ["HUD panels", "Small panels beside Argus for timers, stats and lessons", "tog:1"],
      ["Voice", "Orpheus char:atlas, British male", "sel:char:atlas"],
      ["Voice says when downloads finish", "", "tog:1", 1] ] },
    { id: "camera", label: "Camera & gestures", icon: "cam", rows: [
      ["Camera sees you", "Presence for check-ins and away briefings", "sel:While Omnex is open"],
      ["Gestures", "Hand gestures run their actions", "sel:Always"],
      ["Gesture profile", "Switches the whole set", "seg:*Music|Gaming|Lessons|Presenting"],
      ["Switch by context", "Music playing, lesson, slideshow", "tog:1"],
      ["Hands-free mouse", "Move the pointer with a finger or your head", "seg:Off|*Finger|Head"],
      ["Everything stays on this PC", "No frames leave the computer", "val:On"] ] },
    { id: "ai", label: "AI & models", icon: "ai", rows: [
      ["Answer with", "Local first, cloud for hard questions (says so)", "seg:*Local first|Smart pick|Cloud"],
      ["Smart model", "Answers, lessons and summaries", "sel:qwen4:35b-a3b"],
      ["Quick model", "Fast voice replies", "sel:qwen3:1.7b"],
      ["Ask before switching AI", "When a limit is near", "tog:1"],
      ["Thinking", "Show the model's steps", "seg:Off|*Collapsed|Open"],
      ["API keys and tokens", "Claude, OpenAI, Gemini, OpenRouter", "btn:Manage", 1] ] },
    { id: "code", label: "Code & automation", icon: "code", rows: [
      ["Edits", "What a coding agent may do by itself", "seg:*Ask|Accept edits"],
      ["Auto mode", "Only inside a worktree", "tog:1"],
      ["Merging", "Before a branch is merged", "val:Always ask"],
      ["Workflow autonomy", "Steps that may run without you", "seg:*Safe steps|All|None"],
      ["Run tasks on", "Where coding sessions run", "sel:This PC"] ] },
    { id: "privacy", label: "Privacy & data", icon: "lock", rows: [
      ["Spending limit", "Cloud AI per month", "val:$40"],
      ["Backups", "Nightly to G:\\Backups at 2:00 AM", "tog:1"],
      ["Argus memory", "Everything, local, searchable, deletable", "btn:Open memory"],
      ["Screen vision", "When Argus may look at the screen", "sel:When I ask"],
      ["Delete all conversations", "Cannot be undone", "btn:Delete…", 1] ] },
    { id: "sync", label: "Accounts & sync", icon: "user", rows: [
      ["Omnex account", "Alex · main account", "btn:Profile"],
      ["Sync server", "Your own server over Tailscale · healthy", "val:Synced 2 min ago"],
      ["Devices", "This PC, MacBook, Android phone", "btn:Update all"],
      ["Sign-ins", "GitHub, Claude, ChatGPT", "btn:Accounts"],
      ["Offline mode", "Pause sync and cloud AI", "tog:0"] ] },
  ];

  const D = {
    user: "Alex", date: "Sunday, December 27", time: "8:40 PM",
    models: [
      ["qwen4:35b-a3b", "Smart default", "14.2 tok/s", "10/10", "2.5 GB on GPU, rest in RAM", "ollama"],
      ["qwen3:1.7b", "Quick replies", "131.8 tok/s", "8/10", "on GPU", "ollama"],
      ["qwen3.5:9b", "Downloading 62%", "8.1 tok/s", "10/10", "on GPU", "ollama"],
      ["Whisper base.en", "Hearing", "0.4–0.8 s", "—", "speech to text", "local-openai"],
      ["Orpheus char:atlas", "Argus's voice", "0.6× real time", "—", "127.0.0.1:8095", "local-openai"],
    ],
    clouds: [["anthropic", "Claude", "Max · 5 h window", 38, "resets in 2 h 14 m"], ["openai", "ChatGPT", "Plus · weekly", 22, "resets Mon"], ["gemini", "Gemini", "Free · daily", 64, "resets 4:00 PM"]],
    chats: [
      ["Why does it hear “hey August”?", "qwen4:35b-a3b", "now", "ollama"], ["Gesture doctor: personal models", "Claude", "1 h", "anthropic"],
      ["Lesson: photosynthesis in 5 steps", "qwen4:35b-a3b", "3 h", "ollama"], ["SignalRGB scene by voice", "qwen4:35b-a3b", "5 h", "ollama"],
      ["Downloads bar: pause in Game mode", "Claude", "Yesterday", "anthropic"], ["Offline wiki: lessons from articles", "qwen4:35b-a3b", "Yesterday", "ollama"],
      ["VRAM split for voice and the LLM", "ChatGPT", "Fri", "openai"], ["Protocol ideas: Night and Movie", "qwen4:35b-a3b", "Thu", "ollama"],
    ],
    thread: [
      ["u", "Argus keeps hearing “hey August” when I say the wake word. What can I tune?"],
      ["a", "Three things help. Add “August” and “Angus” as near-misses, so they need a second check. Raise the wake threshold from 0.55 to 0.62. Then run the 2-minute voice calibration. Want me to do the first two now?"],
      ["u", "Yes, and tell me when it's done."],
      ["a", "Done. Near-misses are added and the threshold is 0.62. Say “Hey Argus” three times and I'll show you the hit rate."],
    ],
    sessions: [
      ["run", "Gesture doctor: why-overlay", "Claude Code", "now"], ["need", "Argus HUD panels fade on drop", "Claude Code", "12 min"],
      ["done", "Hearing guards for misheard words", "Claude Code", "2 h"], ["done", "Downloads bar: pause in Game mode", "Codex", "Yesterday"],
      ["pause", "Lessons from offline wiki articles", "Claude Code", "Fri"],
    ],
    steps: [
      ["Read", "src/lib/argus/talk/hud.ts", ""], ["Edited", "src/companion/HudPanels.tsx", "+24 −6"], ["Edited", "src/lib/argus/talk/hud.ts", "+8 −2"],
      ["Ran", "npm run build", "built in 38 s"], ["Ran", "node --test tests/ui/argusTalk.test.mjs", "41 passed"],
    ],
    gestures: [
      ["Thumbs up", "Like the song · Yes in lessons", 96, "hand"], ["Open palm (stop)", "Pause or play the music", 91, "hand"],
      ["Swipe right", "Next song", 88, "hand"], ["Swipe left", "Previous song", 84, "hand"],
      ["Wave", "Wake Argus", 97, "hand"], ["Thumbs down", "Dislike the song", 72, "hand"],
    ],
    groups: [["music", "Music", "music"], ["pc", "Windows & PC", "monitor"], ["companion", "Companion & Argus", "ring"], ["lessons", "Lessons & quizzes", "cap"], ["games", "Games", "game"], ["mouse", "Mouse", "mouse"]],
    hud: [
      ["Status report", ["2 coding sessions running", "qwen3.5:9b download 62%", "Disk C: 8 GB free"]],
      ["Timer", ["Pasta · 07:42 left"]],
      ["Lesson 2 of 5", ["Chlorophyll absorbs red and blue light."]],
    ],
    pc: [["GPU", "58 °C", "RX 6600", 58, "temp"], ["VRAM", "6.4 / 8 GB", "Ollama + voice", 80, "cpu"], ["RAM", "21 / 64 GB", "", 33, "layers"], ["Disk C:", "8 GB free", "Clean up", 96, "disk"]],
    schedule: [["9:00 PM", "Evening wrap-up", "Argus briefing"], ["11:00 PM", "Night protocol", "Lights dim, downloads resume"], ["2:00 AM", "Nightly backup", "G:\\Backups"], ["7:30 AM", "Morning briefing", "Weather, calendar, sessions"]],
    inbox: [["Code", "Argus HUD panels fade on drop needs you", "12 min"], ["Argus", "Self-improve: 2 changes wait for your OK", "1 h"], ["Mail", "3 new emails, 1 draft reply ready", "2 h"], ["Camera", "Thumbs down is unreliable: practice it?", "3 h"]],
    protocols: [["Gaming", "Hides Argus, pauses downloads", "game"], ["Work", "Opens Code and Notes", "code"], ["Night", "Lights low, downloads on", "moon"], ["Movie", "Lights off, Do Not Disturb", "film"]],
    downloads: { name: "qwen3.5:9b", pct: 62, speed: "24.6 MB/s", left: "3 min left", more: 2 },
    queue: [["Whisper small.en", "466 MB", "AI model"], ["Wikipedia offline (December)", "112 GB", "Library"]],
    finished: [["Omnex 5.12.0", "Update · today"], ["SignalRGB 2.4", "App · yesterday"], ["qwen3:1.7b", "AI model · Fri"]],
    library: [["Omnex 6.0 plan", "Project · 14 notes · 6 docs", "folder"], ["Argus Control", "Project · protocols, guardian, SignalRGB", "folder"], ["Wake word fixes", "Note · edited 20 min ago", "note"], ["Protocol ideas", "Note · edited yesterday", "note"], ["Omnex_Argus_Guide.pdf", "PDF · 60 pages · 12 highlights", "pdf"], ["Wikipedia (English)", "Offline Library · 6.9 million articles", "book"]],
    lessons: [["Photosynthesis in 5 steps", "Science · 4 min", 2], ["How GPUs share VRAM", "Tech · 6 min", 0], ["Spanish: ordering food", "Language · 5 min", 5]],
  };

  window.OX = Object.assign(window.OX || {}, { HUBS, MAP, SET, D, hub: (id) => HUBS.find((h) => h.id === id) });
})();
