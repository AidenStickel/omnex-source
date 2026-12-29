// Redesign concepts: shared mock data, small UI atoms and the pieces every concept keeps (the Downloads bar
// "Steam Strip", the Companion page "Live Stage" and the CRT Bot Neon bubble). Each concept file (c1.js ... c5.js)
// draws its own menu and page layouts from these. Page names come from src/lib/hubs.ts and src/lib/places.ts;
// chats, sessions, numbers and the profile "Alex" are mock values for the concepts only.
(() => {
  const { I, PI } = window.R;

  // ---------- atoms (styled per concept by CSS variables) ----------
  const ic = (n, s = 16, cls = "") => I(n, s, cls);
  const btn = (label, o = {}) => `<span class="b ${o.pri ? "pri" : ""} ${o.sm ? "sm" : ""} ${o.ghost ? "gh" : ""} ${o.go ? "go" : ""} ${o.cls ?? ""}">${o.icon ? ic(o.icon, o.sm ? 13 : 14) : ""}${label ? `<span>${label}</span>` : ""}${o.kbd ? `<kbd>${o.kbd}</kbd>` : ""}${o.caret ? ic("chevD", 12, "car") : ""}</span>`;
  const ib = (n, o = {}) => `<span class="ib ${o.on ? "on" : ""} ${o.cls ?? ""}" title="${o.t ?? ""}">${ic(n, o.s ?? 16)}</span>`;
  const chip = (label, o = {}) => `<span class="chip ${o.on ? "on" : ""} ${o.tone ?? ""}">${o.icon ? ic(o.icon, 12) : ""}${o.dot ? `<i class="dt ${o.dot}"></i>` : ""}${label}${o.n != null ? `<em>${o.n}</em>` : ""}</span>`;
  const tag = (label, tone = "") => `<span class="tg ${tone}">${label}</span>`;
  const tog = (on) => `<span class="sw ${on ? "on" : ""}"><i></i></span>`;
  const cb = (on) => `<span class="cbx ${on ? "on" : ""}">${on ? ic("check", 11) : ""}</span>`;
  const rad = (on) => `<span class="rad ${on ? "on" : ""}"></span>`;
  const kbd = (t) => `<kbd>${t}</kbd>`;
  const seg = (opts, on, cls = "") => `<span class="seg ${cls}">${opts.map((o) => `<span class="${o === on ? "on" : ""}">${o}</span>`).join("")}</span>`;
  const av = (t = "A", s = 28, cls = "") => `<span class="av ${cls}" style="width:${s}px;height:${s}px;font-size:${Math.round(s * 0.42)}px">${t}</span>`;
  const pi = (id, s = 20) => PI(id, s);
  const meter = (pct, tone = "") => `<span class="mt ${tone}"><i style="width:${pct}%"></i></span>`;
  const dot = (tone = "") => `<i class="dt ${tone}"></i>`;
  const logo = (s = 22) => `<span class="lg" style="width:${s}px;height:${s}px"></span>`;
  const spark = (vals, w = 120, h = 32, cls = "") => {
    const max = Math.max(...vals), min = Math.min(...vals);
    const pts = vals.map((v, i) => `${((i / (vals.length - 1)) * w).toFixed(1)},${(h - 3 - ((v - min) / (max - min || 1)) * (h - 6)).toFixed(1)}`).join(" ");
    return `<svg class="spk ${cls}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><polygon points="0,${h} ${pts} ${w},${h}" class="spk-a"/><polyline points="${pts}" class="spk-l"/></svg>`;
  };
  const bars = (vals, labels, h = 90, cls = "") => {
    const max = Math.max(...vals);
    return `<div class="bars ${cls}" style="height:${h}px">${vals.map((v, i) => `<div class="bc"><i style="height:${Math.max(4, (v / max) * (h - 20))}px" class="${i === vals.length - 1 ? "now" : ""}"></i><small>${labels[i]}</small></div>`).join("")}</div>`;
  };
  const gif = (who, state = "idle") => `../companion-gifs/${who}/${state}.gif`;

  // ---------- the 41 pages (src/lib/hubs.ts, places.ts; Developer tools, Messages and ChatGPT are hidden extras) ----------
  const PAGES = ["Overview", "Inbox", "Weekly report", "Slack", "AI Chat", "Multi-AI", "Images", "History", "Code", "Browser tasks", "GitHub", "Developer",
    "Projects", "Notes", "Documents", "PDF reader", "Library", "Voice", "Voice Studio", "Companion", "Queue & autopilot", "Workflows", "Schedules",
    "Improve", "Build itself", "Limits & resets", "Spending & charts", "AI status", "Storage", "Connections", "Local models", "AI models", "AI skills",
    "Apps", "Downloads", "Server", "Accounts", "Settings", "Profile", "What's New", "Roadmap"];
  const ICON = {
    "Overview": "overview", "Inbox": "inbox", "Weekly report": "flag", "Slack": "hash", "AI Chat": "chat", "Multi-AI": "split", "Images": "images", "History": "history",
    "Code": "code", "Browser tasks": "globe", "GitHub": "branch", "Developer": "terminal", "Projects": "projects", "Notes": "notes", "Documents": "docs",
    "PDF reader": "book", "Library": "book", "Voice": "voice", "Voice Studio": "wave", "Companion": "bot", "Queue & autopilot": "auto", "Workflows": "layers",
    "Schedules": "cal", "Improve": "trend", "Build itself": "refresh", "Limits & resets": "gauge", "Spending & charts": "usage", "AI status": "activity",
    "Storage": "db", "Connections": "plug", "Local models": "cpu", "AI models": "hex", "AI skills": "sparkle", "Apps": "installs", "Downloads": "dl",
    "Server": "server", "Accounts": "accounts", "Settings": "settings", "Profile": "accounts", "What's New": "gift", "Roadmap": "roadmap",
  };
  const pic = (p, s = 16) => ic(ICON[p] ?? "page", s);

  // Each concept groups all 41 pages its own way (checked by check-maps.mjs: every page once, nothing lost).
  const MAPS = {
    1: [
      { g: "Home", d: "Your day, the Inbox and Slack", p: ["Overview", "Inbox", "Slack", "Weekly report"] },
      { g: "Chat", d: "Talk to any AI", p: ["AI Chat", "Multi-AI", "Images", "History"] },
      { g: "Build", d: "Coding agents and the browser", p: ["Code", "Browser tasks", "GitHub", "Developer"] },
      { g: "Voice", d: "Commands, voices, Companion", p: ["Voice", "Voice Studio", "Companion"] },
      { g: "Knowledge", d: "Projects, notes and files", p: ["Projects", "Notes", "Documents", "PDF reader", "Library"] },
      { g: "Automate", d: "Queue, workflows, Improve", p: ["Queue & autopilot", "Workflows", "Schedules", "Improve", "Build itself"] },
      { g: "Track", d: "Limits, spending, status", p: ["Limits & resets", "Spending & charts", "AI status", "Storage"] },
      { g: "Setup", d: "AIs, models, apps, server", p: ["Connections", "Local models", "AI models", "AI skills", "Apps", "Downloads", "Server", "Accounts"] },
      { g: "Footer", d: "Bottom of the sidebar", p: ["Settings", "Profile", "What's New", "Roadmap"] },
    ],
    2: [
      { g: "Top", d: "Always at the top", p: ["Inbox"] },
      { g: "Work", d: "Chats, code and browser", p: ["Overview", "AI Chat", "Multi-AI", "Images", "History", "Code", "Browser tasks"] },
      { g: "Knowledge", d: "Your files", p: ["Projects", "Notes", "Documents", "PDF reader", "Library"] },
      { g: "Voice", d: "Speak and listen", p: ["Voice", "Voice Studio", "Companion"] },
      { g: "Automation", d: "Runs on its own", p: ["Queue & autopilot", "Workflows", "Schedules", "Improve", "Build itself"] },
      { g: "Insights", d: "Numbers and reports", p: ["Limits & resets", "Spending & charts", "AI status", "Weekly report", "Storage"] },
      { g: "Integrations", d: "Linked services", p: ["Connections", "Accounts", "GitHub", "Slack"] },
      { g: "Install", d: "Get more", p: ["Apps", "AI models", "Local models", "AI skills", "Downloads", "Server"] },
      { g: "Bottom", d: "Bottom of the sidebar", p: ["Settings", "Profile", "Developer", "What's New", "Roadmap"] },
    ],
    3: [
      { g: "Home", d: "What's happening", p: ["Overview", "Inbox", "Weekly report", "What's New", "Roadmap"] },
      { g: "Chat", d: "Talk, see and hear", p: ["AI Chat", "Multi-AI", "Images", "History", "Voice", "Voice Studio", "Companion"] },
      { g: "Build", d: "Agents and automation", p: ["Code", "Browser tasks", "GitHub", "Developer", "Queue & autopilot", "Workflows", "Schedules"] },
      { g: "Library", d: "Everything you keep", p: ["Projects", "Notes", "Documents", "PDF reader", "Library", "Slack"] },
      { g: "Store", d: "Get apps, models, skills", p: ["Apps", "AI models", "Local models", "AI skills", "Downloads"] },
      { g: "Stats", d: "Usage and self-improvement", p: ["Limits & resets", "Spending & charts", "AI status", "Storage", "Improve", "Build itself"] },
      { g: "Profile menu", d: "Under your name, top right", p: ["Settings", "Profile", "Accounts", "Connections", "Server"] },
    ],
    4: [
      { g: "Overview", d: "Home page", p: ["Overview", "Inbox", "Weekly report"] },
      { g: "AI Chat", d: "", p: ["AI Chat", "Multi-AI", "Images", "History"] },
      { g: "Code", d: "", p: ["Code", "Browser tasks", "GitHub", "Developer"] },
      { g: "Voice", d: "", p: ["Voice", "Voice Studio", "Companion"] },
      { g: "Projects", d: "", p: ["Projects", "Notes", "Documents", "PDF reader", "Library"] },
      { g: "Automation", d: "", p: ["Queue & autopilot", "Workflows", "Schedules"] },
      { g: "Improve", d: "", p: ["Improve", "Build itself"] },
      { g: "Usage", d: "", p: ["Limits & resets", "Spending & charts", "AI status", "Storage"] },
      { g: "Connections", d: "", p: ["Connections", "Accounts", "Slack", "Server", "Local models"] },
      { g: "Installs", d: "", p: ["Apps", "AI models", "AI skills", "Downloads"] },
      { g: "Settings", d: "", p: ["Settings", "Profile", "What's New", "Roadmap"] },
    ],
    5: [
      { g: "Home", d: "Your day and what needs you", p: ["Overview", "Inbox", "Weekly report", "Slack"] },
      { g: "Chat", d: "Every AI, voice and Companion", p: ["AI Chat", "Multi-AI", "Images", "Voice", "Companion", "Voice Studio", "History"] },
      { g: "Build", d: "Agents, browser, automation", p: ["Code", "Browser tasks", "GitHub", "Developer", "Queue & autopilot", "Workflows", "Schedules"] },
      { g: "Know", d: "Projects, notes, files", p: ["Projects", "Notes", "Documents", "PDF reader", "Library"] },
      { g: "My AI", d: "Connections, models, usage", p: ["Connections", "Local models", "AI models", "AI skills", "Improve", "Build itself", "Limits & resets", "Spending & charts", "AI status", "Accounts"] },
      { g: "System", d: "Settings, server, apps", p: ["Settings", "Server", "Storage", "Apps", "Downloads", "Profile", "What's New", "Roadmap"] },
    ],
  };

  // ---------- mock content ----------
  const CHATS = [
    { t: "Local model for voice replies", ai: "anthropic", m: "Claude", when: "now", on: true },
    { t: "Godot for app development", ai: "openai", m: "ChatGPT", when: "1 h" },
    { t: "Git command not recognized", ai: "anthropic", m: "Claude", when: "3 h" },
    { t: "Weekly usage report", ai: "anthropic", m: "Claude", when: "5 h" },
    { t: "Trip ideas for spring", ai: "gemini", m: "Gemini", when: "Yesterday" },
    { t: "Banana picture test", ai: "openai", m: "ChatGPT", when: "Yesterday" },
    { t: "Regex for phone numbers", ai: "anthropic", m: "Claude", when: "Mon" },
    { t: "Budget spreadsheet formulas", ai: "gemini", m: "Gemini", when: "Sun" },
    { t: "Rust lifetimes, explained simply", ai: "ollama", m: "qwen3.5:4b", when: "Sat" },
  ];
  const ENVS = [["NestEgg Finance", 1], ["omnex-source", 1], ["Omnex", 3], ["RovePlay", 1]];
  const SESSIONS = [
    { t: "Companion wake word setting", env: "Omnex", st: "Running", tone: "run", when: "now", agent: "Claude Code", br: "companion-part1d-chat", diff: "+65 −11" },
    { t: "Phone AI download screen", env: "omnex-source", st: "Needs you", tone: "warn", when: "12 min", agent: "Codex", br: "phone-dl-screen", diff: "+212 −40" },
    { t: "Fix Arrange menu drag", env: "Omnex", st: "Done", tone: "ok", when: "3 h", agent: "Claude Code", br: "fix-arrange-drag", diff: "+18 −6" },
    { t: "Monthly report export", env: "NestEgg Finance", st: "Done", tone: "ok", when: "Yesterday", agent: "Claude Code", br: "report-export", diff: "+96 −12" },
    { t: "Save system for levels", env: "RovePlay", st: "Paused", tone: "mut", when: "Mon", agent: "Codex", br: "save-system", diff: "+44 −3" },
  ];
  const STEPS = [
    ["page", "Read", "src/lib/companion/settings.ts", ""],
    ["edit", "Edited", "src/lib/companion/settings.ts", "+6"],
    ["edit", "Edited", "src/components/companion/HomeParts.tsx", "+38 −4"],
    ["edit", "Edited", "src/lib/companion/listen.ts", "+21 −7"],
    ["terminal", "Ran", "npm run build", "built in 41 s"],
    ["terminal", "Ran", "cargo test", "321 passed"],
  ];
  const DIFF = [
    ["n", "160", "      </Row>"],
    ["a", "161", "      <Row label=\"Always listen for my wake word\""],
    ["a", "162", "        sub={s.alwaysListen ? \"Mic stays on\" : \"Pauses wait for you\"}>"],
    ["a", "163", "        <Toggle on={s.alwaysListen} onChange={…} />"],
    ["a", "164", "      </Row>"],
    ["d", "165", "      <Row label=\"Listen after it answers\">"],
    ["a", "165", "      <Row label=\"Keep listening after it answers\">"],
    ["n", "166", "        <Seg value={s.followUpSecs} …/>"],
  ];
  const AIS = [
    { id: "anthropic", n: "Claude", plan: "Max · 5 h window", pct: 38, note: "resets in 2 h 14 m", tone: "" },
    { id: "openai", n: "ChatGPT", plan: "Plus · weekly", pct: 22, note: "resets Mon", tone: "" },
    { id: "gemini", n: "Gemini", plan: "Free · daily", pct: 64, note: "resets 4:00 PM", tone: "warn" },
    { id: "ollama", n: "Local · Ollama", plan: "qwen3.5:4b on GPU", pct: 12, note: "free and private", tone: "ok" },
  ];
  const STATS = [
    ["1.2k", "AI requests this month", "3.4M tokens"],
    ["$18.40", "spent this month", "of $40 budget"],
    ["46%", "answered by local AI", "free and private"],
    ["7", "tasks done today", "2 waiting"],
    ["2 / 2", "devices online", "synced"],
  ];
  const TASKS = [
    { t: "Summarize Slack #design", st: "Running", tone: "run", by: "Autopilot · Claude" },
    { t: "Refactor the usage meter", st: "Needs approval", tone: "warn", by: "Queue · Claude Code" },
    { t: "Weekly report export", st: "Waiting for reset", tone: "mut", by: "Schedule · Mon 9:00" },
  ];
  const DEVICES = [["monitor", "Desktop PC", "Windows · 5.12.0 · this computer"], ["laptop", "MacBook Air", "macOS · 5.12.0 · 2 min ago"], ["phone", "Pixel 8", "Omnex Mobile · 5.12.0"]];
  const WEEK = [210, 340, 280, 460, 390, 520, 300];
  const DAYS = ["Thu", "Fri", "Sat", "Sun", "Mon", "Tue", "Wed"];
  const VOICE = {
    sub: "268 commands · 23 made by you · 26 made by Omnex · 3 waiting for your OK",
    servers: [["Speech", "127.0.0.1:8081"], ["Orpheus voice", ":8095"], ["Home AI", ":1234"]],
    tiles: [["voice", "Commands", "268 · 3 waiting"], ["plus", "Create", "new command · scan"], ["wave", "Listening", "turbo on GPU · 62%"], ["headset", "Voices", "12 · British Assistant"],
      ["brain", "Memory", "15 things"], ["activity", "Activity", "47 today · 94%"], ["target", "Test my voice", "last score 91"], ["sliders", "Settings", "5 ask first"]],
    last: { said: "close notepad", did: "Asked: close all 3 Notepad windows?", heard: "180 ms", und: "40 ms", done: "310 ms" },
    waiting: [["start voice lab", "You do it often"], ["open Blender", "New app found"], ["what did Claude say", "Failed 3× today"]],
    cmds: [
      ["open {app}", "Opens any app on this PC", "Built in", "1,204"], ["close notepad", "Closes Notepad windows", "Built in", "88"], ["what's my usage", "Reads your AI limits aloud", "Omnex", "61"],
      ["new chat with {ai}", "Starts a chat with that AI", "Built in", "57"], ["start voice lab", "Opens Voice Studio's lab", "Waiting", "—"], ["morning brief", "Briefing + calendar + weather", "You", "40"],
      ["game mode", "Hides the companion, pauses downloads", "You", "33"], ["read that again", "Repeats the last answer", "Built in", "29"],
    ],
  };
  const SETTINGS_GROUPS = [
    ["settings", "General", "About you, mode, autonomy, voice control"], ["palette", "Appearance", "Theme, menu, density, intro"], ["accounts", "Account & sync", "Omnex account, cloud sync, API keys"],
    ["refresh", "Live sync", "Claude, ChatGPT, Claude Code, Codex"], ["shield", "Privacy & spending", "Firewall, offline switch, budget"], ["phone", "Phone & devices", "Now on the Server page"],
    ["gift", "Updates & about", "Auto-updates, version, support"], ["db", "Data", "Delete chats, open the data folder"], ["terminal", "Developer", "Version switcher"], ["sliders", "Advanced", "Multi-AI defaults, diagnostics"],
  ];

  // ---------- Downloads bar: "Steam Strip" kept (src/downloadsBar.css), restyled by each concept ----------
  const dlBar = (o = {}) => `<div class="dlb">
    <span class="dlb-l">${ic("dl", 15)}<span>Get more in ${o.get ?? "Installs"}</span></span>
    <div class="dlb-m">
      <div class="dlb-top"><span class="dlb-lab">Downloads</span>${pi("ollama", 16)}<b>qwen3.5:4b</b><span class="dlb-pct">62%</span><span class="sp"></span><span class="dlb-sp">24.6 MB/s · 55 s left</span><span class="dlb-more">+5 more</span></div>
      <span class="dlb-line"><i style="width:62%"></i></span>
    </div>
    <span class="dlb-r"><span>Auto-updates on</span><span class="dlb-ib">${ic("pause", 12)}</span></span>
  </div>`;

  // ---------- the CRT Bot with its Neon bubble (src/companion/companionWindow.css, owner's pick) ----------
  const neon = (o = {}) => `<div class="neon" style="--neon:${o.color ?? "#ffa53c"}">
    <span class="neon-who">${o.who ?? "CRT Bot"}</span>
    <span class="neon-said">${o.said ?? "Hey Omnex, is my download done yet?"}</span>
    <span class="neon-ans">${o.ans ?? "Almost. qwen3.5:4b is at 62%, about a minute left. I'll tell you when it's ready."}</span>
  </div>`;

  // ---------- Companion page: "Live Stage" kept (src/pages/CompanionPage.tsx, docs/companion-concepts/p1a.png) ----------
  const cpPanel = (icon, title, body, right = "") => `<section class="cp-p"><div class="cp-ph">${ic(icon, 14)}<span>${title}</span><span class="sp"></span>${right}</div>${body}</section>`;
  const companionGrid = () => {
    const chars = [["vio", "Vio"], ["axolotl", "Axolotl"], ["cube", "Holo Cube"], ["crt", "CRT Bot"]];
    const where = [["Follows the mouse", true, "fm"], ["Sits in a corner", false, "co"], ["Taskbar edge", false, "tb"], ["Only when called", false, "wc"]];
    const opt = (label, on) => `<div class="cp-opt ${on ? "on" : ""}">${rad(on)}<span>${label}</span></div>`;
    const chk = (label, on = true, icon = "") => `<div class="cp-opt ${on ? "on" : ""}">${cb(on)}${icon ? ic(icon, 13, "dim") : ""}<span>${label}</span></div>`;
    const row = (label, ctl, sub = "") => `<div class="cp-row"><div><b>${label}</b>${sub ? `<small>${sub}</small>` : ""}</div><span class="sp"></span>${ctl}</div>`;
    return `<div class="cp-grid">
      <div class="cp-col">
        ${cpPanel("eye", "Live preview", `<div class="cp-stage">
            <div class="cp-desk"><i class="w1"></i><i class="w2"></i><span class="cp-badge">${ic("eye", 11)} CRT Bot · talking</span></div>
            <img class="cp-bot" src="${gif("crt", "talking")}" alt="">
            <div class="cp-bub">${neon()}</div>
          </div>
          <div class="cp-states">${seg(["Idle", "Listening", "Thinking", "Talking"], "Talking", "cp-seg")}<span class="sp"></span><span class="cp-size">Size <span class="rng"><i style="width:55%"></i></span></span></div>`, `<small class="dim">drag it anywhere</small>`)}
        ${cpPanel("bot", "Character", `<div class="cp-chars">${chars.map(([id, n]) => `<div class="cp-char ${id === "crt" ? "on" : ""}"><img src="${gif(id, "idle")}" alt=""><span>${n}</span></div>`).join("")}</div>`)}
        ${cpPanel("heart", "Personality", `<div class="cp-pills">${["Friendly buddy", "Calm assistant", "Playful", "Custom"].map((p, i) => `<span class="${i === 0 ? "on" : ""}">${p}</span>`).join("")}</div>`)}
      </div>
      <div class="cp-col">
        ${cpPanel("pin", "Where it lives", `<div class="cp-where">${where.map(([l, on, k]) => `<div class="cp-w ${on ? "on" : ""}"><span class="cp-mini ${k}"><i></i></span><span class="cp-wl">${rad(on)}${l}</span></div>`).join("")}</div>`)}
        ${cpPanel("eye2", "When it shows", opt("Always, hide in games", true) + opt("Only while voice is on", false) + opt("Only after the wake word", false) + opt("Always", false))}
        ${cpPanel("voice", "How to call it", chk("Wake word", true, "voice") + chk("Push-to-talk key", true, "cmd") + chk("Click on it", true, "bolt") + row("Always listen for my wake word", tog(true), "Mic stays on; only Mic off pauses it"), kbd("Ctrl Shift Space"))}
      </div>
      <div class="cp-col">
        ${cpPanel("chat", "Speech bubble", chk("Show what I said") + chk("Show its answer") + chk("Show “thinking…” dots") + chk("Show lesson captions"), seg(["5 s", "10 s", "Stay"], "10 s", "sm"))}
        ${cpPanel("eye", "Screen vision", opt("Off", false) + opt("Ask each time", false) + opt("When I say “look”", true) + opt("Always allowed", false))}
        ${cpPanel("brain", "Voice and brain", row("Voice", `<span class="sel">British Assistant ${ic("chevD", 12)}</span>`) + row("Speak as it writes", tog(true)) + row("Speed", `<span class="rng sm"><i style="width:45%"></i></span><b class="num">1.0×</b>`) + row("Brain", seg(["Auto by task", "Faster", "Smarter"], "Auto by task", "sm")))}
      </div>
    </div>`;
  };
  const CP_SUB = "CRT Bot · follows your mouse · listening for “Hey Omnex” or “Hey CRT” · local only · Windows + Mac";
  const CP_TABS = [["Home", null], ["Lessons", "126"], ["Knowledge", null], ["Skills", null], ["Memory", null]];

  // ---------- AI Chat conversation (same content in every concept) ----------
  const CHAT = {
    title: "Local model for voice replies",
    u1: "Which small local model should Omnex use for quick voice replies on my 3080?",
    a1: "<b>qwen3.5:4b</b> is the best fit. It starts speaking in about a third of a second on an RTX 3080 and leaves room on the card for the speech model.",
    table: [["Model", "First word", "GPU memory", "Answers"], ["qwen3.5:4b", "0.31 s", "3.1 GB", "Best"], ["gemma-3-4b", "0.38 s", "3.4 GB", "Good, longer"], ["llama3.2:3b", "0.27 s", "2.6 GB", "Weaker"]],
    a1b: "I started the download in Ollama. The bar at the bottom shows its progress, and I'll tell you when it's ready.",
    tool: "ollama pull qwen3.5:4b",
    u2: "Also grab the Parakeet speech model.",
    a2: "Added it to Downloads after Docker Desktop and the Omnex 5.13.0 update. They run one at a time, so it won't slow the current download.",
  };
  const chatTable = () => `<table class="ctab">${CHAT.table.map((r, i) => `<tr>${r.map((c) => (i ? `<td>${c}</td>` : `<th>${c}</th>`)).join("")}</tr>`).join("")}</table>`;
  const toolLine = () => `<div class="tool">${ic("dl", 13)}<span>Queued</span><code>${CHAT.tool}</code><span class="dim">3.4 GB</span><span class="sp"></span><span class="acc">Downloading · 62%</span></div>`;

  window.RC = { ic, btn, ib, chip, tag, tog, cb, rad, kbd, seg, av, pi, meter, dot, logo, spark, bars, gif, PAGES, ICON, pic, MAPS, CHATS, ENVS, SESSIONS, STEPS, DIFF, AIS, STATS, TASKS, DEVICES, WEEK, DAYS, VOICE, SETTINGS_GROUPS, dlBar, neon, cpPanel, companionGrid, CP_SUB, CP_TABS, CHAT, chatTable, toolLine };
})();
