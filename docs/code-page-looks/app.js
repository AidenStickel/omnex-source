// Working prototype for the 5.10 Code page, environments, Chat recents and the Menu button.
// One engine, ten looks (looks.js). Everything is clickable; nothing touches your real files.
// URL: look.html?look=1..10 [&menu=1..10] [&state=code|new|chat|menu|import] [&shot=1]
(() => {
  const q = new URLSearchParams(location.search);
  const LN = Math.min(10, Math.max(1, +q.get("look") || 1));
  const L = window.LOOKS[LN - 1];
  const o = { ...L.o };
  if (q.get("menu")) o.menu = Math.min(10, Math.max(1, +q.get("menu")));
  const SHOT = q.get("shot") === "1";

  // ---- icons (line icons, Carbon style) ----
  const P = {
    menu: "M4 6h16M4 12h16M4 18h16", chevL: "M15 18l-6-6 6-6", chevR: "M9 18l6-6-6-6", chevD: "M6 9l6 6 6-6", chevU: "M18 15l-6-6-6 6",
    plus: "M12 5v14M5 12h14", check: "M5 12l5 5 9-10", x: "M6 6l12 12M18 6L6 18", chat: "M4 5h16v11H9l-5 4z",
    code: "M8 8l-4 4 4 4M16 8l4 4-4 4M14 5l-4 14", folder: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
    pin: "M12 17v5M8 3h8l-1 6 3 3H6l3-3z", inbox: "M3 13l3-8h12l3 8v6H3zM3 13h5l1 3h6l1-3h5", docs: "M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5",
    auto: "M4 12a8 8 0 0 1 14-5l2 2M20 12a8 8 0 0 1-14 5l-2-2M20 4v5h-5M4 20v-5h5", usage: "M4 20V10M10 20V4M16 20v-7M22 20H2",
    plug: "M9 2v6M15 2v6M7 8h10v4a5 5 0 0 1-10 0zM12 17v5", installs: "M12 3v12M7 10l5 5 5-5M4 21h16",
    sparkle: "M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z", roadmap: "M4 21V4l8 3 8-3v14l-8 3-8-3M12 7v14", terminal: "M4 6l5 5-5 5M11 18h9",
    diff: "M8 4v16M16 4v16M4 8h8M12 16h8", play: "M7 4l12 8-12 8z", exp: "M12 21V9M7 14l5-5 5 5M5 3h14", imp: "M12 3v12M7 10l5 5 5-5M5 21h14",
    send: "M12 19V5M5 12l7-7 7 7", clip: "M21 11l-9 9a5 5 0 0 1-7-7l9-9a3.5 3.5 0 0 1 5 5l-9 9a2 2 0 0 1-3-3l8-8",
    star: "M12 3l2.8 5.8 6.2.9-4.5 4.4 1 6.2L12 17.4 6.5 20.3l1-6.2L3 9.7l6.2-.9z", bell: "M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4",
    back: "M19 12H5M11 18l-6-6 6-6", fwd: "M5 12h14M13 6l6 6-6 6", up: "M12 19V5M5 12l7-7 7 7",
  };
  const RAW = {
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    laptop: '<rect x="5" y="5" width="14" height="10" rx="1.5"/><path d="M3 19h18"/>',
    panel: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
    more: '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
    overview: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    history: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    projects: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5h8v2"/>',
    notes: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/>',
    voice: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
    images: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-8 8"/>',
    accounts: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    settings: '<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="9" cy="6" r="2" fill="var(--side)"/><circle cx="15" cy="12" r="2" fill="var(--side)"/><circle cx="8" cy="18" r="2" fill="var(--side)"/>',
    branch: '<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="7" r="2"/><path d="M6 7v10M18 9c0 5-6 4-12 8"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3"/>',
    worktree: '<rect x="3" y="4" width="8" height="7" rx="1"/><rect x="13" y="13" width="8" height="7" rx="1"/><path d="M7 11v4a2 2 0 0 0 2 2h4"/>',
  };
  const I = (n, s = 16) => `<svg class="i" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${RAW[n] ?? `<path d="${P[n] ?? ""}"/>`}</svg>`;
  const LOGO = `<svg class="logo" width="26" height="26" viewBox="0 0 100 100" aria-label="Omnex"><path d="M50 8 L86.4 29 L86.4 71 L50 92 L13.6 71 L13.6 29Z" fill="none" stroke="#8f8f8f" stroke-width="11" stroke-linejoin="round"/><path d="M50 8 L86.4 29 L86.4 45" fill="none" stroke="#d4d4d4" stroke-width="11" stroke-linejoin="round" stroke-linecap="round" opacity=".7"/></svg>`;
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  // ---- data (sample; mirrors the owner's real projects) ----
  const PAGES = [
    { id: "overview", g: "Work", label: "Overview", icon: "overview", desc: "Your day at a glance", key: 1 },
    { id: "chat", g: "Work", label: "Chat", icon: "chat", desc: "Talk to any AI", key: 2 },
    { id: "code", g: "Work", label: "Code", icon: "code", desc: "Agents working in your projects", live: "2 running", state: "run", key: 3 },
    { id: "history", g: "Work", label: "History", icon: "history", desc: "Every chat from every AI", key: 4 },
    { id: "inbox", g: "Work", label: "Inbox", icon: "inbox", desc: "Approvals, alerts and Slack", live: "3 new", state: "need", subs: ["Inbox", "Slack"], key: 5 },
    { id: "projects", g: "Work", label: "Projects", icon: "projects", desc: "Instructions, files and Drive", key: 6 },
    { id: "documents", g: "Create", label: "Documents", icon: "docs", desc: "Write and edit with AI", subs: ["Documents", "PDF reader"], key: 7 },
    { id: "notes", g: "Create", label: "Notes", icon: "notes", desc: "Notes on every device", key: 8 },
    { id: "voice", g: "Create", label: "Voice Studio", icon: "voice", desc: "Voices, music and video", key: 9 },
    { id: "images", g: "Create", label: "Images", icon: "images", desc: "Make and edit pictures" },
    { id: "automation", g: "Automate", label: "Automation", icon: "auto", desc: "Queue, autopilot and teams", live: "2 queued", state: "run", subs: ["Queue & autopilot", "Workflows", "Schedules"] },
    { id: "usage", g: "Track", label: "Usage & Stats", icon: "usage", desc: "Limits, spending, AI status", live: "5h 38%", subs: ["Limits & resets", "Spending & charts", "AI status", "Weekly report"] },
    { id: "connections", g: "Setup", label: "AI & Setup", icon: "plug", desc: "Connections and local models", subs: ["Connections", "Local models", "Private server guide"] },
    { id: "installs", g: "Setup", label: "Installs", icon: "installs", desc: "Apps, AI models and skills", subs: ["Apps", "AI models", "AI skills"] },
    { id: "accounts", g: "Setup", label: "Accounts", icon: "accounts", desc: "Claude, ChatGPT and GitHub", live: "Healthy" },
    { id: "settings", g: "Setup", label: "Settings", icon: "settings", desc: "Look, phone and privacy" },
    { id: "whatsnew", g: "About", label: "What's New", icon: "sparkle", desc: "5.10 Coding cockpit", live: "New" },
    { id: "roadmap", g: "About", label: "Roadmap", icon: "roadmap", desc: "What comes next" },
  ];
  const GROUPS = ["Work", "Create", "Automate", "Track", "Setup", "About"];
  const pagesIn = (g) => PAGES.filter((p) => p.g === g);

  let ENVS = [
    { id: "nest", name: "NestEgg Finance", path: "N:\\CodingStuff\\finance_tracker", pinned: true, from: "Claude Code", branch: "main",
      sessions: [{ id: "s6", t: "Budget charts and goals", agent: "Claude Code", state: "idle", ago: "1d" }] },
    { id: "ebf", name: "EverBetterFiles", path: "N:\\EverBetterFiles", from: "Omnex", branch: "main", sessions: [] },
    { id: "osrc", name: "omnex-source", path: "N:\\CodingStuff\\omnex-source", from: "Claude Code", synced: true, branch: "main",
      sessions: [{ id: "s1", t: "Omnex project phase 3 continuation", agent: "Claude Code", state: "run", ago: "now" }] },
    { id: "omnex", name: "Omnex", path: "N:\\CodingStuff\\Omnex", from: "Claude Code", branch: "omnex/coding-cockpit",
      sessions: [
        { id: "s2", t: "5.10 coding cockpit build", agent: "Claude Code", state: "run", ago: "now" },
        { id: "s3", t: "Phone AI download screen", agent: "Claude Code", state: "need", ago: "12m" },
        { id: "s4", t: "Fix Arrange menu drag", agent: "Codex", state: "idle", ago: "3h" },
      ] },
    { id: "rove", name: "RovePlay", path: "N:\\CodingStuff\\RovePlay", from: "Codex", branch: "main",
      sessions: [{ id: "s5", t: "RovePlay app setup", agent: "Codex", state: "need", ago: "25m" }] },
  ];
  const DETECTED = [
    { id: "d1", name: "RovePlay-web", path: "N:\\CodingStuff\\RovePlay\\web", from: "Claude Code", sessions: 3, note: "" },
    { id: "d2", name: "finance_tracker", path: "N:\\CodingStuff\\finance_tracker", from: "Codex", sessions: 4, note: "Same folder as NestEgg Finance: its sessions are added there" },
    { id: "d3", name: "godot-prototype", path: "C:\\Users\\you\\Games\\godot-prototype", from: "Claude Code", sessions: 2, note: "" },
  ];
  const FOLDERS = ["N:\\CodingStuff\\Omnex", "N:\\CodingStuff\\RovePlay", "N:\\CodingStuff\\finance_tracker", "N:\\EverBetterFiles"];
  const CHATS = {
    pinned: [{ t: "Ask EverBetter LLC", m: "Claude", star: true }],
    recent: [
      { t: "Get a morning brief", m: "Claude", tag: "Try" },
      { t: "Import memory", m: "Claude", tag: "Try" },
      { t: "Godot for app development", m: "ChatGPT" },
      { t: "Git command not recognized", m: "Claude" },
      { t: "Your first task", m: "Gemini" },
      { t: "Weekly usage report", m: "Claude" },
      { t: "Banana picture test", m: "ChatGPT" },
    ],
  };

  // ---- state ----
  const st = q.get("state") || "";
  const S = {
    page: st === "chat" || st === "menu" ? "chat" : "code",
    env: "omnex",
    session: o.picker === "home" ? null : "s2",
    chat: "Godot for app development",
    menuOpen: st === "menu",
    picker: st === "code" ? 2 : 0, // 0 closed, 1 recent list, 2 + search
    pickerQ: "",
    menuQ: "",
    megaG: "Setup",
    mgClosed: new Set(),
    closedEnv: new Set(["ebf"]),
    envMenu: null,
    modeOpen: false,
    mode: "Ask",
    dialog: st === "new" ? "new" : st === "import" ? "import" : null,
    nf: st === "new"
      ? { name: "My app", folders: ["N:\\CodingStuff\\Omnex"], adding: false, creating: true, newName: "My app", loc: "N:\\CodingStuff", vars: [{ k: "NODE_ENV", v: "development" }], varsOpen: false, step: 2 }
      : null,
    imp: new Set(["d1", "d3"]),
    keepSync: true,
    banner: true,
    favs: new Set(["code", "chat", "usage"]),
    toast: "",
  };
  const freshNf = () => ({ name: "", folders: [], adding: false, creating: false, newName: "", loc: "N:\\CodingStuff", vars: [], varsOpen: false, step: 1 });
  const curEnv = () => ENVS.find((e) => e.id === S.env) ?? ENVS[0];
  const allSessions = () => ENVS.flatMap((e) => e.sessions.map((s) => ({ ...s, env: e })));
  const curSession = () => allSessions().find((s) => s.id === S.session) ?? null;
  const counts = () => ({ run: allSessions().filter((s) => s.state === "run").length, need: allSessions().filter((s) => s.state === "need").length });

  // ---- pieces ----
  const dot = (s) => `<i class="dot ${s}" title="${s === "run" ? "Running" : s === "need" ? "Waiting for you" : "Idle"}"></i>`;
  const srcBadge = (e) => (e.from && e.from !== "Omnex" ? `<span class="src" title="Synced from ${e.from}">${e.from === "Codex" ? "Codex" : "Claude Code"}</span>` : "");
  const navItem = (p, extra = "") => `<button class="mi ${S.page === p.id ? "on" : ""}" data-act="go" data-page="${p.id}">${I(p.icon)}<span class="ml">${esc(p.label)}</span>${extra}</button>`;
  const live = (p) => (p.live ? `<span class="live ${p.state ?? ""}">${esc(p.live)}</span>` : "");

  // ---- the 10 menus ----
  const MENU = {
    1: () => `<div class="mn mn1">${GROUPS.map((g) => {
      const closed = S.mgClosed.has(g);
      return `<div class="mg"><button class="mg-h" data-act="mgroup" data-g="${g}">${esc(g)}${I(closed ? "chevR" : "chevD", 13)}</button>${closed ? "" : pagesIn(g).map((p) => navItem(p, live(p))).join("")}</div>`;
    }).join("")}</div>`,
    2: () => `<div class="mn mn2"><div class="mn-top"><b>All pages</b><span class="m">18 pages in 6 groups</span></div><div class="cols">${[["Work"], ["Create", "Automate"], ["Track", "Setup", "About"]].map((col) => `<div>${col.map((g) => `<div class="cg"><div class="cap">${g}</div>${pagesIn(g).map((p) => `<button class="mi2" data-act="go" data-page="${p.id}">${I(p.icon)}<span><b>${esc(p.label)}</b><small>${esc(p.desc)}</small></span>${live(p)}</button>`).join("")}</div>`).join("")}</div>`).join("")}</div></div>`,
    3: () => `<div class="mn mn3">${GROUPS.map((g) => `<div class="cap">${g}</div><div class="tiles">${pagesIn(g).map((p) => `<button class="tile ${S.page === p.id ? "on" : ""}" data-act="go" data-page="${p.id}">${I(p.icon, 18)}<span>${esc(p.label)}</span>${p.live ? `<em class="${p.state ?? ""}">${esc(p.live)}</em>` : ""}</button>`).join("")}</div>`).join("")}</div>`,
    4: () => {
      const c = counts();
      const need = [
        { p: PAGES.find((x) => x.id === "inbox"), t: "3 approvals and alerts" },
        { p: PAGES.find((x) => x.id === "code"), t: `${c.need} sessions waiting for you` },
      ];
      const run = [
        { p: PAGES.find((x) => x.id === "code"), t: `${c.run} sessions running` },
        { p: PAGES.find((x) => x.id === "automation"), t: "2 tasks queued for the 4:10 PM reset" },
        { p: PAGES.find((x) => x.id === "usage"), t: "Claude 5h at 38%, resets in 2h 14m" },
      ];
      const row = (r, cls) => `<button class="st-row ${cls}" data-act="go" data-page="${r.p.id}">${dot(cls)}<span><b>${esc(r.p.label)}</b><small>${esc(r.t)}</small></span>${I("chevR", 14)}</button>`;
      const rest = PAGES.filter((p) => !["inbox", "code", "automation", "usage"].includes(p.id));
      return `<div class="mn mn4"><div class="cap">Needs you</div>${need.map((r) => row(r, "need")).join("")}<div class="cap">Running</div>${run.map((r) => row(r, "run")).join("")}<div class="cap">Everything else</div><div class="rest">${rest.map((p) => `<button class="mi" data-act="go" data-page="${p.id}">${I(p.icon, 14)}<span class="ml">${esc(p.label)}</span></button>`).join("")}</div></div>`;
    },
    5: () => `<div class="mn mn5"><div class="grab"></div><div class="mn-top"><b>Menu</b><button class="ib" data-act="menu">${I("x", 15)}</button></div>${GROUPS.map((g) => `<div class="cap">${g}</div><div class="grid4">${pagesIn(g).map((p) => `<button class="ic ${S.page === p.id ? "on" : ""}" data-act="go" data-page="${p.id}"><span class="icb">${I(p.icon, 18)}${p.live ? `<i class="pip ${p.state ?? ""}"></i>` : ""}</span><span>${esc(p.label)}</span></button>`).join("")}</div>`).join("")}</div>`,
    6: () => {
      const f = S.menuQ.toLowerCase();
      const recent = ["usage", "inbox", "settings"].map((id) => PAGES.find((p) => p.id === id));
      const list = PAGES.filter((p) => !f || (p.label + " " + p.desc + " " + (p.subs ?? []).join(" ")).toLowerCase().includes(f));
      const row = (p, i) => `<button class="cm ${i === 0 ? "hl" : ""}" data-act="go" data-page="${p.id}">${I(p.icon)}<span class="ml">${esc(p.label)}</span>${live(p)}${p.key ? `<kbd>Alt ${p.key}</kbd>` : ""}</button>`;
      return `<div class="mn mn6"><label class="cmd">${I("search", 15)}<input data-in="menuQ" placeholder="Go to a page or tab…" value="${esc(S.menuQ)}"><kbd>Ctrl K</kbd></label>${f ? "" : `<div class="cap">Recent</div>${recent.map(row).join("")}<div class="cap">All pages</div>`}${list.map((p, i) => row(p, f ? i : -1)).join("") || `<p class="m pad">No page matches.</p>`}</div>`;
    },
    7: () => {
      const g = S.megaG;
      return `<div class="mn mn7"><div class="mg-l">${GROUPS.map((x) => `<button class="${x === g ? "on" : ""}" data-act="mega" data-g="${x}">${esc(x)}<span class="m">${pagesIn(x).length}</span>${I("chevR", 13)}</button>`).join("")}<div class="mg-foot">${I("settings", 14)} Customize menu</div></div><div class="mg-r"><div class="cap">${esc(g)}</div>${pagesIn(g).map((p) => `<div class="mp"><button class="mp-h" data-act="go" data-page="${p.id}">${I(p.icon)}<b>${esc(p.label)}</b>${live(p)}</button><small>${esc(p.desc)}</small>${p.subs ? `<div class="subs">${p.subs.map((s) => `<button data-act="go" data-page="${p.id}">${esc(s)}</button>`).join("")}</div>` : ""}</div>`).join("")}</div></div>`;
    },
    8: () => `<div class="mn mn8">${GROUPS.map((g) => `<div class="dg"><div class="cap">${g}</div>${pagesIn(g).map((p) => `<button class="dr ${S.page === p.id ? "on" : ""}" data-act="go" data-page="${p.id}"><span>${esc(p.label)}</span>${p.key ? `<kbd>Alt ${p.key}</kbd>` : p.live ? `<small>${esc(p.live)}</small>` : ""}</button>`).join("")}</div>`).join("")}</div>`,
    9: () => {
      const card = (p) => `<div class="fc ${S.page === p.id ? "on" : ""}"><button class="fc-b" data-act="go" data-page="${p.id}">${I(p.icon, 18)}<span><b>${esc(p.label)}</b><small>${esc(p.desc)}</small></span>${live(p)}</button><button class="star ${S.favs.has(p.id) ? "on" : ""}" data-act="fav" data-page="${p.id}" title="${S.favs.has(p.id) ? "Remove from favorites" : "Add to favorites"}">${I("star", 14)}</button></div>`;
      const fav = PAGES.filter((p) => S.favs.has(p.id));
      return `<div class="mn mn9"><div class="cap">Favorites</div>${fav.map(card).join("") || `<p class="m pad">Star a page to keep it here.</p>`}<div class="cap">Everything</div>${PAGES.filter((p) => !S.favs.has(p.id)).map(card).join("")}</div>`;
    },
    10: () => {
      const f = S.menuQ.toLowerCase();
      return `<div class="mn mn10"><label class="cmd">${I("search", 15)}<input data-in="menuQ" placeholder="Find a page" value="${esc(S.menuQ)}"></label>${GROUPS.map((g) => {
        const ps = pagesIn(g).filter((p) => !f || p.label.toLowerCase().includes(f));
        return ps.length ? `<div class="grid5">${ps.map((p) => `<button class="lc ${S.page === p.id ? "on" : ""}" data-act="go" data-page="${p.id}" title="${esc(p.label)}: ${esc(p.desc)}"><span class="icb">${I(p.icon, 19)}${p.live ? `<i class="pip ${p.state ?? ""}"></i>` : ""}</span><span>${esc(p.label)}</span></button>`).join("")}</div>` : "";
      }).join(`<hr>`)}</div>`;
    },
  };
  const FLOAT = new Set([2, 7, 10]);
  const SHEET = new Set([5]);
  const menuHtml = () => MENU[o.menu]();

  // ---- sidebar ----
  const switchHtml = () => {
    const b = (id, label, icon) => `<button class="sw ${S.page === id ? "on" : ""}" data-act="page" data-page="${id}" title="${label}">${I(icon)}<span>${label}</span></button>`;
    if (o.switch === "icons")
      return `<div class="topicons"><button class="ib" title="Hide sidebar">${I("panel")}</button><button class="ib" title="Back">${I("chevL")}</button><button class="ib dim" title="Forward">${I("chevR")}</button><span class="sp"></span><div class="icsw">${b("chat", "Chat", "chat")}${b("code", "Code", "code")}</div></div>`;
    if (o.switch === "segmented") return `<div class="brand">${LOGO}<b>Omnex</b></div><div class="seg">${b("chat", "Chat", "chat")}${b("code", "Code", "code")}</div>`;
    if (o.switch === "pills") return `<div class="brand">${LOGO}<b>Omnex</b><span class="sp"></span><div class="pills">${b("chat", "Chat", "chat")}${b("code", "Code", "code")}</div></div>`;
    if (o.switch === "bottom") return `<div class="brand">${LOGO}<b>Omnex</b><span class="sp"></span><button class="ib" title="Search">${I("search")}</button></div>`;
    return `<div class="brand"><b class="ttl">${S.page === "code" ? "Code" : "Chat"}</b><span class="sp"></span><button class="ib" title="Search">${I("search")}</button></div>`;
  };
  const menuBtn = (cls = "") => `<button class="menubtn ${cls} ${S.menuOpen ? "open" : ""}" data-act="menu" aria-expanded="${S.menuOpen}">${I("menu")}<span>Menu</span>${I(S.menuOpen ? "chevU" : "chevD", 14)}</button>`;
  const newRows = () =>
    S.page === "code"
      ? `<button class="row-a" data-act="newsession">${I("plus")}<span>New session</span><kbd>Ctrl N</kbd></button><button class="row-a" data-act="newenv">${I("laptop")}<span>New environment</span></button><button class="row-a" data-act="import">${I("imp")}<span>Import from Claude Code or Codex</span></button>`
      : `<button class="row-a" data-act="newchat">${I("plus")}<span>New chat</span><kbd>Ctrl N</kbd></button><button class="row-a">${I("search")}<span>Search chats</span><kbd>Ctrl K</kbd></button>`;

  const sessRow = (s, cls = "") => `<button class="sess ${cls} ${S.session === s.id ? "on" : ""}" data-act="session" data-id="${s.id}">${dot(s.state)}<span class="st">${esc(s.t)}</span><span class="ago">${esc(s.ago)}</span>${S.session === s.id ? `<span class="dots3">${I("more", 15)}</span>` : ""}</button>`;
  const envMenuHtml = (e) =>
    S.envMenu === e.id
      ? `<div class="pop envpop">${[["folder", "Open folder", "open"], ["exp", "Export environment file…", "export"], ["code", "Use in Claude Code", "useclaude"], ["code", "Use in Codex", "usecodex"], ["pin", e.pinned ? "Unpin" : "Pin", "pin"], ["notes", "Rename", "rename"], ["x", "Remove from Omnex", "remove"]].map(([ic, t, a]) => `<button data-act="env-${a}" data-id="${e.id}">${I(ic, 14)}${t}</button>`).join("")}</div>`
      : "";
  const envMore = (e) => `<button class="ib sm" data-act="envmenu" data-id="${e.id}" title="More">${I("more", 15)}</button>${envMenuHtml(e)}`;

  const ENVLIST = {
    groups: () => {
      const pinned = ENVS.filter((e) => e.pinned);
      const rest = ENVS.filter((e) => !e.pinned);
      const grp = (e) => {
        const closed = S.closedEnv.has(e.id);
        return `<div class="eg"><div class="eg-h"><button class="eg-n" data-act="envtoggle" data-id="${e.id}"><span>${esc(e.name)}</span>${I(closed ? "chevR" : "chevD", 13)}</button>${e.synced ? `<span class="new">New</span>` : ""}${envMore(e)}</div>${closed ? "" : e.sessions.map((s) => sessRow(s)).join("") || `<p class="empty">No sessions yet</p>`}</div>`;
      };
      return `<div class="cap row">Pinned${I("chevD", 12)}</div>${pinned.map((e) => `<button class="pinrow" data-act="envpick" data-id="${e.id}">${I("code", 15)}<span>${esc(e.name)}</span>${I("chevR", 13)}</button>`).join("")}${rest.map(grp).join("")}`;
    },
    cards: () =>
      ENVS.map((e) => {
        const open = S.env === e.id;
        return `<div class="ecard ${open ? "on" : ""}"><button class="ec-h" data-act="envpick" data-id="${e.id}"><span class="ec-ic">${I("laptop", 16)}</span><span class="ec-t"><b>${esc(e.name)}</b><small>${esc(e.path)}</small></span>${e.pinned ? I("pin", 13) : ""}</button><div class="ec-m"><span>${I("branch", 12)} ${esc(e.branch)}</span><span>${e.sessions.length} session${e.sessions.length === 1 ? "" : "s"}</span>${srcBadge(e)}${envMore(e)}</div>${open ? e.sessions.map((s) => sessRow(s)).join("") : ""}</div>`;
      }).join(""),
    dots: () =>
      ENVS.map((e) => {
        const need = e.sessions.some((s) => s.state === "need"), run = e.sessions.some((s) => s.state === "run");
        const open = S.env === e.id;
        return `<div class="drow-w"><button class="drow ${open ? "on" : ""}" data-act="envpick" data-id="${e.id}">${dot(need ? "need" : run ? "run" : "idle")}<span class="dn">${esc(e.name)}${o.dense ? `<small>${esc(e.path)}</small>` : ""}</span>${e.pinned ? I("pin", 12) : ""}<span class="cnt">${e.sessions.length}</span></button>${envMore(e)}</div>${open ? `<div class="subl">${e.sessions.map((s) => sessRow(s, "ind")).join("")}</div>` : ""}`;
      }).join(""),
    tree: () =>
      ENVS.map((e) => {
        const closed = S.closedEnv.has(e.id);
        return `<div class="tr"><div class="tr-h"><button class="tr-n" data-act="envtoggle" data-id="${e.id}">${I(closed ? "chevR" : "chevD", 12)}${I("folder", 15)}<span>${esc(e.name)}</span></button>${srcBadge(e)}${envMore(e)}</div>${closed ? "" : `<div class="tr-k">${e.sessions.map((s) => sessRow(s, "leaf")).join("") || `<p class="empty">No sessions yet</p>`}</div>`}</div>`;
      }).join(""),
    split: () => {
      const e = curEnv();
      return `<div class="split-top"><div class="cap">Environments</div>${ENVS.map((x) => `<button class="srow ${x.id === S.env ? "on" : ""}" data-act="envpick" data-id="${x.id}">${I("laptop", 14)}<span>${esc(x.name)}</span><span class="cnt">${x.sessions.length}</span></button>`).join("")}</div><div class="split-div"></div><div class="split-bot"><div class="cap row">Sessions in ${esc(e.name)}${envMore(e)}</div>${e.sessions.map((s) => sessRow(s)).join("") || `<p class="empty">No sessions yet. Start one with New session.</p>`}</div>`;
    },
  };
  const chatList = () =>
    `<div class="cap row">Pinned${I("chevD", 12)}</div>${CHATS.pinned.map((c) => `<button class="crow" data-act="chat" data-t="${esc(c.t)}">${I("star", 14)}<span>${esc(c.t)}</span></button>`).join("")}<div class="cap row">Recents${I("chevD", 12)}</div>${CHATS.recent.map((c) => `<button class="crow ${S.chat === c.t ? "on" : ""}" data-act="chat" data-t="${esc(c.t)}"><span>${esc(c.t)}</span>${c.tag ? `<span class="try">${c.tag}</span>` : `<small class="cm-m">${esc(c.m)}</small>`}</button>`).join("")}<button class="crow viewall">View all</button>`;

  const banner = () =>
    S.page === "code" && S.banner
      ? `<div class="banner">${I("imp", 15)}<div><b>Synced from Claude Code</b><span>omnex-source and its sessions were added. Omnex keeps them in step.</span><div class="bn-a"><button data-act="import">Review</button><button data-act="undo-sync">Undo</button></div></div><button class="ib sm" data-act="banner" title="Dismiss">${I("x", 13)}</button></div>`
      : "";

  const sidebar = () => {
    const inlineMenu = S.menuOpen && !FLOAT.has(o.menu) && !SHEET.has(o.menu) ? menuHtml() : "";
    const showMenuBtn = o.switch !== "rail" && o.switch !== "bottom";
    return `<aside class="side">
      ${switchHtml()}
      ${showMenuBtn ? menuBtn() + inlineMenu : ""}
      <div class="acts">${newRows()}</div>
      <div class="list">${banner()}${S.page === "code" ? ENVLIST[o.env]() : chatList()}</div>
      ${o.switch === "bottom" ? `<div class="bottombar">${menuBtn("small")}<div class="btabs"><button class="${S.page === "chat" ? "on" : ""}" data-act="page" data-page="chat">${I("chat")}<span>Chat</span></button><button class="${S.page === "code" ? "on" : ""}" data-act="page" data-page="code">${I("code")}<span>Code</span></button></div></div>` : `<div class="acct"><span class="av">A</span><span class="acn"><b>Your account</b><small>Claude 5h 38% · week 61%</small></span><button class="ib sm" title="Notifications">${I("bell", 15)}</button></div>`}
      ${S.menuOpen && SHEET.has(o.menu) ? `<div class="sheet-scrim" data-act="menu"></div>${menuHtml()}` : ""}
    </aside>`;
  };
  const rail = () =>
    o.switch !== "rail"
      ? ""
      : `<nav class="rail">${LOGO}<button class="rb ${S.page === "chat" ? "on" : ""}" data-act="page" data-page="chat" title="Chat">${I("chat", 19)}<span>Chat</span></button><button class="rb ${S.page === "code" ? "on" : ""}" data-act="page" data-page="code" title="Code">${I("code", 19)}<span>Code</span></button><span class="sp"></span><button class="rb ${S.menuOpen ? "on" : ""}" data-act="menu" title="Menu">${I("menu", 19)}<span>Menu</span></button><span class="av">A</span></nav>`;

  // ---- environment picker ----
  const pickerPanel = () => {
    if (!S.picker) return "";
    const e = curEnv();
    const recent = ENVS.filter((x) => !x.pinned).slice(-3).reverse();
    const f = S.pickerQ.toLowerCase();
    const list = ENVS.filter((x) => !f || x.name.toLowerCase().includes(f));
    return `<div class="pk-wrap"><div class="pk">${recent.map((x) => `<button class="pk-r" data-act="envpick" data-id="${x.id}" data-close="1">${I("laptop", 15)}<span>${esc(x.name)}</span>${x.id === e.id ? I("check", 15) : ""}</button>`).join("")}<button class="pk-choose" data-act="pickstage">Choose environment ${I(S.picker === 2 ? "chevU" : "chevD", 13)}</button></div>
      ${S.picker === 2 ? `<div class="pk2"><input data-in="pickerQ" placeholder="Search environments" value="${esc(S.pickerQ)}"><div class="cap">Local</div><button class="pk-r" data-act="envpick" data-id="this" data-close="1"><span>This computer</span><small>No folder: chat with tools off</small></button>${list.map((x) => `<button class="pk-r" data-act="envpick" data-id="${x.id}" data-close="1"><span>${esc(x.name)}</span>${srcBadge(x)}${x.id === e.id ? I("check", 15) : ""}</button>`).join("")}<hr><button class="pk-r add" data-act="import">${I("imp", 15)}<span>Import from Claude Code or Codex</span></button><button class="pk-r add" data-act="newenv">${I("plus", 15)}<span>New environment</span></button></div>` : ""}</div>`;
  };
  const envChip = (big = false) => `<span class="pk-anchor pa-${o.picker}"><button class="chip envchip ${big ? "big" : ""} ${S.picker ? "on" : ""}" data-act="picker">${I("laptop", big ? 17 : 14)}<span>${esc(curEnv().name)}</span>${I("chevD", 13)}</button>${pickerPanel()}</span>`;

  // ---- main area ----
  const MODES = [
    ["Ask", "Asks before every edit or command. Approvals reach the Inbox and your phone."],
    ["Accept edits", "Edits files in its worktree freely; still asks before running commands."],
    ["Plan", "Writes a checklist plan you edit and approve before anything changes."],
    ["Auto", "No prompts at all. Only inside a worktree; off until you turn it on."],
  ];
  const modeChip = () => `<span class="mode-anchor"><button class="chip" data-act="mode">${I("check", 13)}<span>${S.mode}</span>${I("chevD", 13)}</button>${S.modeOpen ? `<div class="modepop">${MODES.map(([m, d]) => `<button class="${S.mode === m ? "on" : ""}" data-act="setmode" data-m="${m}"><b>${m}${S.mode === m ? I("check", 14) : ""}</b><small>${d}</small></button>`).join("")}</div>` : ""}</span>`;
  const composer = (code) => `<div class="composer"><textarea placeholder="${code ? "Ask Claude Code to change something…  Type @ for files, folders, notes, chats or web pages" : "Ask anything…  (Enter to send, Shift+Enter for a new line)"}"></textarea><div class="cbar">${code && o.picker === "composer" ? envChip() : ""}${code ? modeChip() + `<button class="chip">${I("code", 13)}<span>Claude Code</span>${I("chevD", 13)}</button><button class="chip">${I("star", 13)}<span>Smart pick · Opus 5.5</span></button><button class="chip">High</button>` : `<button class="chip">${I("clip", 13)}</button><button class="chip">${I("globe", 13)}<span>Web</span></button><button class="chip">${I("star", 13)}<span>Smart pick · Claude Opus 5.5</span></button>`}<span class="sp"></span><button class="send">${I("up", 16)}</button></div></div>`;

  const crumbs = () => {
    const s = curSession(), e = curEnv();
    return `<div class="crumbs">${envChip()}<span class="sl">/</span><span class="crumb">${I("branch", 13)}${esc(e.branch)}</span>${s ? `<span class="sl">/</span><span class="crumb t">${esc(s.t)}</span>` : ""}</div>`;
  };
  const codeHeader = () => {
    const s = curSession(), e = curEnv();
    const left = o.picker === "breadcrumb" ? crumbs() : `<div class="h-t"><b>${esc(s ? s.t : "New session")}</b><span class="chip ghost">${I("branch", 12)}${esc(e.branch)}</span><span class="chip ghost">${I("worktree", 12)}worktree</span></div>`;
    return `<header class="mh">${left}<span class="sp"></span>${o.picker === "topbar" ? envChip() : ""}<span class="chip ghost">${I("code", 12)}${esc(s ? s.agent : "Claude Code")}</span><div class="panels"><button class="ib" title="Terminal">${I("terminal")}</button><button class="ib on" title="Changes">${I("diff")}</button><button class="ib" title="Files">${I("folder")}</button><button class="ib" title="Preview">${I("play")}</button><button class="ib" title="Open in terminal">${I("more")}</button></div></header>`;
  };
  const transcript = () => `<div class="tx">
    <div class="msg u"><span>Give every session its own worktree, and show Merge / Keep as branch / Discard when it's done.</span></div>
    <div class="msg a"><p>I'll add a worktree helper in Rust and a finish bar in the session header.</p>
      <div class="tool">${I("docs", 13)}Read <code>src-tauri/src/workbench.rs</code></div>
      <div class="tool">${I("diff", 13)}Edited <code>src-tauri/src/worktree.rs</code><span class="add">+142</span></div>
      <div class="tool">${I("diff", 13)}Edited <code>src/components/SessionBar.tsx</code><span class="add">+38</span><span class="del">−4</span></div>
      <div class="tool">${I("terminal", 13)}Ran <code>cargo test</code><span class="ok">321 passed</span></div>
      <div class="approve"><div><b>Claude Code wants to run a command</b><code>git worktree add .omnex/worktrees/fix-login -b omnex/fix-login</code></div><div class="ap-b"><button class="btn">Deny</button><button class="btn pri">Allow</button></div></div>
    </div></div>`;
  const home = () => `<div class="home"><h1>What should we build?</h1><p class="m">Pick an environment, then describe the task. Sessions get their own worktree.</p><div class="home-pk">${envChip(true)}</div>${composer(true)}<div class="cap">Recent environments</div><div class="hcards">${ENVS.slice(0, 4).map((e) => `<button class="hcard" data-act="envpick" data-id="${e.id}">${I("laptop", 16)}<b>${esc(e.name)}</b><small>${esc(e.path)}</small><span>${e.sessions[0] ? esc(e.sessions[0].t) : "No sessions yet"}</span></button>`).join("")}</div></div>`;
  const chatMain = () => `<header class="mh"><div class="h-t"><b>${esc(S.chat)}</b><span class="chip ghost">Claude · Opus 5.5</span></div><span class="sp"></span><div class="panels"><button class="ib" title="Share">${I("exp")}</button><button class="ib" title="More">${I("more")}</button></div></header><div class="tx"><div class="msg u"><span>Which engine should I use for a small 2D phone game, Godot or Unity?</span></div><div class="msg a"><p>For a small 2D phone game, Godot is the lighter choice: it is free, opens in seconds and exports to Android and iOS. Unity has a bigger asset store and more tutorials.</p><p>If you want, I can sketch a starter project layout for Godot 4.</p></div></div>${composer(false)}`;
  const main = () => {
    if (S.page === "chat") return `<main class="main">${chatMain()}</main>`;
    if (o.picker === "home" && !S.session) return `<main class="main">${codeHeader()}${home()}</main>`;
    return `<main class="main">${codeHeader()}${transcript()}${composer(true)}</main>`;
  };

  // ---- New environment and import dialogs ----
  const nfBody = (part = "all") => {
    const n = S.nf;
    const name = `<label class="lab">Name</label><div class="inp">${I("laptop", 15)}<input data-in="nf.name" placeholder="My app" value="${esc(n.name)}"></div>`;
    const folders = `<div class="fl-h"><label class="lab">Folders <span class="m">(optional)</span></label><span class="add-anchor"><button class="btn sm" data-act="nf-add">${I("plus", 13)} Add</button>${n.adding ? `<div class="pop addpop">${FOLDERS.map((f) => `<button data-act="nf-pick" data-f="${esc(f)}">${esc(f.split("\\").pop())}<small>${esc(f)}</small></button>`).join("")}<hr><button data-act="nf-choose">${I("folder", 14)} Choose…</button></div>` : ""}</span></div>
      ${n.folders.length ? n.folders.map((f, i) => `<div class="frow">${I("folder", 14)}<code>${esc(f)}</code><button class="ib sm" data-act="nf-rm" data-i="${i}">${I("x", 13)}</button></div>`).join("") : ""}
      ${n.creating ? `<div class="mk"><div class="mk-h"><b>Create a new folder</b><button class="ib sm" data-act="nf-create">${I("x", 13)}</button></div><label class="lab sm">Folder name</label><input class="in" data-in="nf.newName" value="${esc(n.newName)}" placeholder="My app"><label class="lab sm">Where on your PC</label><div class="loc"><input class="in mono" data-in="nf.loc" value="${esc(n.loc)}"><button class="btn sm" data-act="nf-browse">Browse…</button></div><p class="m sm">Creates <code>${esc((n.loc || "").replace(/\\$/, "") + "\\" + (n.newName || "My app"))}</code></p><button class="btn sm pri" data-act="nf-makefolder">Create folder</button></div>`
        : `<div class="drop">Add a folder, or <a data-act="nf-create">create one</a>.</div>`}`;
    const vars = `<button class="varrow" data-act="nf-vars"><span><b>Environment variables</b><small>${n.vars.length ? n.vars.map((v) => v.k).join(", ") : "None for this environment"}</small></span>${I(n.varsOpen ? "chevD" : "chevR", 15)}</button>${n.varsOpen ? `<div class="vars">${n.vars.map((v, i) => `<div class="var"><input class="in mono" value="${esc(v.k)}" data-in="nf.vars.${i}.k"><span>=</span><input class="in mono" value="${esc(v.v)}" data-in="nf.vars.${i}.v"><button class="ib sm" data-act="nf-vrm" data-i="${i}">${I("x", 13)}</button></div>`).join("")}<button class="btn sm" data-act="nf-vadd">${I("plus", 13)} Add variable</button><p class="m sm">Stored on this PC only. Values never sync.</p></div>` : ""}`;
    if (part === "name") return name + `<p class="m sm">A local environment is one or more folders on this PC that agents work in.</p>`;
    if (part === "folders") return folders;
    if (part === "vars") return vars;
    return name + folders + vars;
  };
  const nfFoot = (wizard) => {
    const n = S.nf, ok = n.name.trim().length > 0;
    if (!wizard) return `<div class="dlg-f"><button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="nf-done" ${ok ? "" : "disabled"}>Create environment</button></div>`;
    return `<div class="dlg-f"><span class="m sm">Step ${n.step} of 3</span><span class="sp"></span>${n.step > 1 ? `<button class="btn" data-act="nf-back">Back</button>` : `<button class="btn" data-act="close">Cancel</button>`}${n.step < 3 ? `<button class="btn pri" data-act="nf-next" ${ok ? "" : "disabled"}>Next</button>` : `<button class="btn pri" data-act="nf-done" ${ok ? "" : "disabled"}>Create environment</button>`}</div>`;
  };
  const newEnvDialog = () => {
    const head = `<div class="dlg-hd"><b>New environment</b><button class="ib" data-act="close">${I("x")}</button></div><div class="tabs"><span class="on">Local</span></div>`;
    if (o.dialog === "wizard") {
      const n = S.nf, steps = ["Name", "Folders", "Variables"];
      const part = ["name", "folders", "vars"][n.step - 1];
      return `<div class="scrim" data-act="close"></div><div class="dlg wizard">${head}<div class="steps">${steps.map((s, i) => `<span class="${i + 1 === n.step ? "on" : i + 1 < n.step ? "done" : ""}"><i>${i + 1 < n.step ? I("check", 11) : i + 1}</i>${s}</span>`).join("")}</div><div class="dlg-b">${nfBody(part)}</div>${nfFoot(true)}</div>`;
    }
    return `<div class="scrim" data-act="close"></div><div class="dlg ${o.dialog} ${o.dense ? "compact" : ""}">${head}<div class="dlg-b">${nfBody()}</div>${nfFoot(false)}</div>`;
  };
  const importDialog = () => `<div class="scrim" data-act="close"></div><div class="dlg ${o.dialog === "sheet" || o.dialog === "drawer" ? o.dialog : "modal"} imp"><div class="dlg-hd"><b>Bring environments into Omnex</b><button class="ib" data-act="close">${I("x")}</button></div>
    <div class="dlg-b"><p class="m">Omnex found these folders in Claude Code and Codex. Imported environments keep their sessions, and new ones sync in automatically.</p>
    ${DETECTED.map((d) => `<label class="det"><input type="checkbox" data-act="imp" data-id="${d.id}" ${S.imp.has(d.id) ? "checked" : ""}><span><b>${esc(d.name)}</b><code>${esc(d.path)}</code>${d.note ? `<small>${esc(d.note)}</small>` : ""}</span><span class="src">${d.from}</span><span class="cnt">${d.sessions} sessions</span></label>`).join("")}
    <label class="tgl"><input type="checkbox" data-act="keepsync" ${S.keepSync ? "checked" : ""}><span><b>Keep in sync</b><small>New sessions from Claude Code or Codex in these folders appear here by themselves.</small></span></label>
    <div class="cap">Export</div><p class="m sm">Use an Omnex environment in Claude Code or Codex: Omnex writes CLAUDE.md and AGENTS.md from its instructions and saves an environment file you can open anywhere.</p>
    <div class="exrow">${ENVS.slice(0, 4).map((e) => `<button class="btn sm" data-act="env-export" data-id="${e.id}">${I("exp", 13)} ${esc(e.name)}</button>`).join("")}</div></div>
    <div class="dlg-f"><button class="btn" data-act="close">Cancel</button><button class="btn pri" data-act="imp-done" ${S.imp.size ? "" : "disabled"}>Import ${S.imp.size}</button></div></div>`;

  const floatMenu = () => (S.menuOpen && FLOAT.has(o.menu) ? `<div class="float-scrim" data-act="menu"></div><div class="float-menu fm${o.menu}">${menuHtml()}</div>` : "");
  const toolbar = () =>
    SHOT
      ? ""
      : `<div class="proto"><a href="index.html" title="All looks">${I("overview", 14)}</a><a href="look.html?look=${LN === 1 ? 10 : LN - 1}${q.get("menu") ? "&menu=" + o.menu : ""}">${I("chevL", 14)}</a><b>${LN}. ${esc(L.name)}</b><a href="look.html?look=${LN === 10 ? 1 : LN + 1}${q.get("menu") ? "&menu=" + o.menu : ""}">${I("chevR", 14)}</a><span class="sep"></span><label>Menu <select data-act="pickmenu">${window.MENUS.map((m, i) => `<option value="${i + 1}" ${o.menu === i + 1 ? "selected" : ""}>${i + 1}. ${esc(m.name)}</option>`).join("")}</select></label></div>`;

  // ---- render and events ----
  const app = document.getElementById("app");
  function render() {
    const focus = document.activeElement?.dataset?.in;
    const sel = focus ? document.activeElement.selectionStart : null;
    document.body.className = `look${LN} sw-${o.switch} env-${o.env} pk-${o.picker} menu${o.menu} ${o.dense ? "dense" : ""} ${o.quiet ? "quiet" : ""}`;
    app.innerHTML = `<div class="shell">${rail()}${sidebar()}${main()}${floatMenu()}${S.dialog === "new" ? newEnvDialog() : S.dialog === "import" ? importDialog() : ""}${S.toast ? `<div class="toast">${esc(S.toast)}</div>` : ""}</div>${toolbar()}`;
    if (focus) {
      const el = app.querySelector(`[data-in="${focus}"]`) ?? document.querySelector(`[data-in="${focus}"]`);
      if (el) { el.focus(); if (sel != null) el.setSelectionRange(sel, sel); }
    }
  }
  let toastT;
  const toast = (t) => { S.toast = t; clearTimeout(toastT); toastT = setTimeout(() => { S.toast = ""; render(); }, 2400); };
  const pageLabel = (id) => PAGES.find((p) => p.id === id)?.label ?? id;

  document.addEventListener("click", (ev) => {
    const t = ev.target.closest("[data-act]");
    if (!t) { if (S.envMenu || S.modeOpen) { S.envMenu = null; S.modeOpen = false; render(); } return; }
    const a = t.dataset.act, id = t.dataset.id;
    if (a !== "envmenu" && !a.startsWith("env-")) S.envMenu = null;
    if (a !== "mode" && a !== "setmode") S.modeOpen = false;
    switch (a) {
      case "menu": S.menuOpen = !S.menuOpen; S.menuQ = ""; break;
      case "mgroup": S.mgClosed.has(t.dataset.g) ? S.mgClosed.delete(t.dataset.g) : S.mgClosed.add(t.dataset.g); break;
      case "mega": S.megaG = t.dataset.g; break;
      case "fav": { const p = t.dataset.page; S.favs.has(p) ? S.favs.delete(p) : S.favs.add(p); break; }
      case "go": {
        const p = t.dataset.page;
        if (p === "chat" || p === "code") S.page = p;
        else toast(`Opens ${pageLabel(p)} (the rest of Omnex is unchanged in this prototype)`);
        S.menuOpen = false;
        break;
      }
      case "page": S.page = t.dataset.page; S.picker = 0; break;
      case "session": S.session = id; S.env = allSessions().find((s) => s.id === id)?.env.id ?? S.env; break;
      case "chat": S.chat = t.dataset.t; break;
      case "newchat": S.chat = "New chat"; toast("New chat"); break;
      case "newsession": S.session = null; if (o.picker !== "home") { S.picker = 1; } break;
      case "envtoggle": S.closedEnv.has(id) ? S.closedEnv.delete(id) : S.closedEnv.add(id); break;
      case "envpick":
        if (id === "this") { toast("This computer: chat with tools off, no folder"); S.picker = 0; break; }
        S.env = id; S.session = ENVS.find((e) => e.id === id)?.sessions[0]?.id ?? null;
        if (o.picker !== "home" && !S.session) S.session = null;
        if (t.dataset.close) S.picker = 0;
        if (o.picker === "home" && t.dataset.close) S.session = null;
        break;
      case "envmenu": S.envMenu = S.envMenu === id ? null : id; break;
      case "picker": S.picker = S.picker ? 0 : 1; S.pickerQ = ""; break;
      case "pickstage": S.picker = S.picker === 2 ? 1 : 2; break;
      case "mode": S.modeOpen = !S.modeOpen; break;
      case "setmode": S.mode = t.dataset.m; S.modeOpen = false; if (S.mode === "Auto") toast("Auto runs only inside this session's worktree"); break;
      case "newenv": S.dialog = "new"; S.nf = freshNf(); S.picker = 0; S.menuOpen = false; break;
      case "import": S.dialog = "import"; S.picker = 0; break;
      case "close": S.dialog = null; break;
      case "banner": S.banner = false; break;
      case "undo-sync": S.banner = false; ENVS = ENVS.filter((e) => e.id !== "osrc"); toast("omnex-source removed from Omnex. Claude Code keeps it."); break;
      case "nf-add": S.nf.adding = !S.nf.adding; break;
      case "nf-pick": if (!S.nf.folders.includes(t.dataset.f)) S.nf.folders.push(t.dataset.f); S.nf.adding = false; if (!S.nf.name) S.nf.name = t.dataset.f.split("\\").pop(); break;
      case "nf-choose": S.nf.adding = false; S.nf.folders.push("N:\\CodingStuff\\new-project"); toast("A folder picker opens here in the app"); break;
      case "nf-rm": S.nf.folders.splice(+t.dataset.i, 1); break;
      case "nf-create": S.nf.creating = !S.nf.creating; if (S.nf.creating && !S.nf.newName) S.nf.newName = S.nf.name || ""; break;
      case "nf-browse": toast("Opens a folder picker to choose where the new folder goes"); break;
      case "nf-makefolder": { const p = (S.nf.loc || "").replace(/\\$/, "") + "\\" + (S.nf.newName || "My app"); S.nf.folders.push(p); S.nf.creating = false; if (!S.nf.name) S.nf.name = S.nf.newName; toast(`Created ${p}`); break; }
      case "nf-vars": S.nf.varsOpen = !S.nf.varsOpen; break;
      case "nf-vadd": S.nf.vars.push({ k: "", v: "" }); break;
      case "nf-vrm": S.nf.vars.splice(+t.dataset.i, 1); break;
      case "nf-next": S.nf.step++; break;
      case "nf-back": S.nf.step--; break;
      case "nf-done": {
        const n = S.nf, eid = "e" + Date.now();
        ENVS.push({ id: eid, name: n.name.trim(), path: n.folders[0] ?? "(no folder yet)", from: "Omnex", branch: "main", sessions: [] });
        S.env = eid; S.session = null; S.dialog = null; S.page = "code";
        toast(`Environment "${n.name.trim()}" created`);
        break;
      }
      case "imp": S.imp.has(id) ? S.imp.delete(id) : S.imp.add(id); break;
      case "keepsync": S.keepSync = !S.keepSync; break;
      case "imp-done": {
        for (const d of DETECTED.filter((x) => S.imp.has(x.id) && x.id !== "d2")) {
          if (!ENVS.some((e) => e.path === d.path)) ENVS.push({ id: d.id, name: d.name, path: d.path, from: d.from, synced: true, branch: "main", sessions: [{ id: d.id + "s", t: `${d.sessions} sessions from ${d.from}`, agent: d.from, state: "idle", ago: "synced" }] });
        }
        S.dialog = null; toast(`Imported ${S.imp.size} and kept in sync`);
        break;
      }
      case "env-export": {
        const e = ENVS.find((x) => x.id === id);
        const blob = new Blob([JSON.stringify({ omnexEnvironment: 1, name: e.name, folders: [e.path], branch: e.branch, sessions: e.sessions.map((s) => ({ title: s.t, agent: s.agent })) }, null, 2)], { type: "application/json" });
        const a2 = document.createElement("a"); a2.href = URL.createObjectURL(blob); a2.download = `${e.name}.omnex-env.json`; a2.click();
        S.envMenu = null; toast(`Saved ${e.name}.omnex-env.json`);
        break;
      }
      case "env-open": toast("Opens the folder in File Explorer"); break;
      case "env-useclaude": toast("Wrote CLAUDE.md and added the folder to Claude Code"); break;
      case "env-usecodex": toast("Wrote AGENTS.md and added the folder to Codex"); break;
      case "env-pin": { const e = ENVS.find((x) => x.id === id); e.pinned = !e.pinned; break; }
      case "env-rename": toast("Rename in place"); break;
      case "env-remove": ENVS = ENVS.filter((x) => x.id !== id); toast("Removed from Omnex. The folder stays on your PC."); break;
      case "pickmenu": return;
    }
    if (!a.startsWith("env-") && a !== "envmenu") S.envMenu = null;
    render();
  });
  // Mega menu: pointing at a group shows its pages.
  document.addEventListener("mouseover", (ev) => {
    const t = ev.target.closest('[data-act="mega"]');
    if (t && S.megaG !== t.dataset.g) { S.megaG = t.dataset.g; render(); }
  });
  document.addEventListener("input", (ev) => {
    const k = ev.target.dataset.in;
    if (!k) return;
    const parts = k.split(".");
    let obj = S;
    for (let i = 0; i < parts.length - 1; i++) obj = obj[parts[i]];
    obj[parts.at(-1)] = ev.target.value;
    if (k === "nf.name" && S.nf && !S.nf.creating) S.nf.newName = ev.target.value;
    render();
  });
  document.addEventListener("change", (ev) => {
    if (ev.target.dataset.act === "pickmenu") {
      const u = new URL(location.href); u.searchParams.set("menu", ev.target.value); location.href = u.toString();
    }
  });
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") { S.menuOpen = false; S.picker = 0; S.dialog = null; S.envMenu = null; S.modeOpen = false; render(); }
  });
  render();
})();
