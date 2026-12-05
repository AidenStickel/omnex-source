// The real Omnex shell, as HTML strings, for the 20 feature-idea screens.
// Chat and Code use the 5.10 side panel: look 7 "Split Panel" with the big Menu button
// (docs/code-page-looks, src/code.css, src/code2.css). Every other page uses the Carbon Pro
// sidebar from src/components/Sidebar.tsx, as the real app does (App.tsx: ownPanel is Chat and Code only).
// Mock data only: the profile is "Alex".

export const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// ---- icons: the line icons of the prototype (docs/code-page-looks/app.js) plus a few more ----
const P = {
  menu: "M4 6h16M4 12h16M4 18h16", chevL: "M15 18l-6-6 6-6", chevR: "M9 18l6-6-6-6", chevD: "M6 9l6 6 6-6", chevU: "M18 15l-6-6-6 6",
  plus: "M12 5v14M5 12h14", check: "M5 12l5 5 9-10", x: "M6 6l12 12M18 6L6 18", chat: "M4 5h16v11H9l-5 4z",
  code: "M8 8l-4 4 4 4M16 8l4 4-4 4M14 5l-4 14", folder: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  pin: "M12 17v5M8 3h8l-1 6 3 3H6l3-3z", inbox: "M3 13l3-8h12l3 8v6H3zM3 13h5l1 3h6l1-3h5", docs: "M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5",
  auto: "M4 12a8 8 0 0 1 14-5l2 2M20 12a8 8 0 0 1-14 5l-2-2M20 4v5h-5M4 20v-5h5", usage: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  plug: "M9 2v6M15 2v6M7 8h10v4a5 5 0 0 1-10 0zM12 17v5", installs: "M12 3v12M7 10l5 5 5-5M4 21h16",
  sparkle: "M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z", terminal: "M4 6l5 5-5 5M11 18h9",
  diff: "M8 4v16M16 4v16M4 8h8M12 16h8", play: "M7 4l12 8-12 8z", exp: "M12 21V9M7 14l5-5 5 5M5 3h14", imp: "M12 3v12M7 10l5 5 5-5M5 21h14",
  up: "M12 19V5M5 12l7-7 7 7", clip: "M21 11l-9 9a5 5 0 0 1-7-7l9-9a3.5 3.5 0 0 1 5 5l-9 9a2 2 0 0 1-3-3l8-8",
  star: "M12 3l2.8 5.8 6.2.9-4.5 4.4 1 6.2L12 17.4 6.5 20.3l1-6.2L3 9.7l6.2-.9z", bell: "M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4",
  edit: "M4 20h4L19 9l-4-4L4 16zM14 6l4 4", refresh: "M20 11a8 8 0 0 0-14.5-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.5 4.5L20 16M20 20v-4h-4",
  link: "M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1",
  shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z", warn: "M12 3l10 18H2zM12 10v5M12 18v.5", quote: "M7 7h4v4c0 3-2 5-4 6M15 7h4v4c0 3-2 5-4 6",
  grip: "M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01", phone: "M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM11 19h2",
  target: "M12 2v4M12 18v4M2 12h4M18 12h4", stop: "M7 7h10v10H7z", collapse: "M3 4h18v16H3zM9 4v16M16 9l-3 3 3 3",
  tag: "M3 12V4h8l10 10-8 8z", list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01", flask: "M9 3h6M10 3v6L4 20h16L14 9V3",
  pkg: "M12 3l9 5v8l-9 5-9-5V8zM3 8l9 5 9-5M12 13v8", book: "M4 4h6a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H4zM20 4h-6a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h7z",
  mac: "M4 5h16v11H4zM2 19h20",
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
  accounts: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  settings: '<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="9" cy="6" r="2" fill="var(--fillbg,#141414)"/><circle cx="15" cy="12" r="2" fill="var(--fillbg,#141414)"/><circle cx="8" cy="18" r="2" fill="var(--fillbg,#141414)"/>',
  branch: '<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="7" r="2"/><path d="M6 7v10M18 9c0 5-6 4-12 8"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  worktree: '<rect x="3" y="4" width="8" height="7" rx="1"/><rect x="13" y="13" width="8" height="7" rx="1"/><path d="M7 11v4a2 2 0 0 0 2 2h4"/>',
  overlap: '<circle cx="9" cy="12" r="6"/><circle cx="15" cy="12" r="6"/>',
  pointer: '<path d="M5 3l14 7-6 2-2 6z"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  wave: '<path d="M3 12h2M7 8v8M11 5v14M15 9v6M19 11v2"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  wifi: '<path d="M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0"/><circle cx="12" cy="19" r="1"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  hex: '<path d="M12 2.5l8.2 4.75v9.5L12 21.5l-8.2-4.75v-9.5z"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3"/>',
};
export const I = (n, s = 16, cls = "") => `<svg class="i ${cls}" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${RAW[n] ?? `<path d="${P[n] ?? ""}"/>`}</svg>`;

// The Omnex hex mark (the prototype's logo) and the Carbon Pro glass ring used by the classic sidebar.
export const LOGO = (s = 26) => `<svg class="logo" width="${s}" height="${s}" viewBox="0 0 100 100" aria-label="Omnex"><path d="M50 8 L86.4 29 L86.4 71 L50 92 L13.6 71 L13.6 29Z" fill="none" stroke="#8f8f8f" stroke-width="11" stroke-linejoin="round"/><path d="M50 8 L86.4 29 L86.4 45" fill="none" stroke="#d4d4d4" stroke-width="11" stroke-linejoin="round" stroke-linecap="round" opacity=".7"/></svg>`;
const RING = (s = 30) => `<svg width="${s}" height="${s}" viewBox="0 0 100 100" aria-hidden="true"><defs><linearGradient id="rg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e9e9e9"/><stop offset=".55" stop-color="#8a8a8a"/><stop offset="1" stop-color="#4a4a4a"/></linearGradient></defs><path d="M50 7 L87 28.5 L87 71.5 L50 93 L13 71.5 L13 28.5Z" fill="none" stroke="url(#rg)" stroke-width="13" stroke-linejoin="round"/></svg>`;

// Status marks. shapes=true gives the Status Shapes idea's version.
export const dot = (s, shapes = false) => `<i class="dot ${s}${shapes ? " shp" : ""}"></i>`;

// ---- document wrapper ----
export function doc({ title, bodyClass = "", body, css = "" }) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title>
<link rel="stylesheet" href="../../code-page-looks/base.css"><link rel="stylesheet" href="../feature.css">${css ? `<style>${css}</style>` : ""}</head>
<body class="${bodyClass}">${body}</body></html>`;
}

// ---- 5.10 side panel (look 7 Split Panel, menu 10 Icon launcher, big Menu button) ----
const menuBtn = (need = 0) => `<button class="menubtn big">${I("menu", 22)}<span>Menu</span>${need ? `<em class="mb-need">${need}</em>` : ""}${I("chevD", 16)}</button>`;
export const acct = (sub = "Claude 5h 38% · week 61%") => `<div class="acct"><span class="av">A</span><span class="acn"><b>Alex</b><small>${esc(sub)}</small></span><button class="ib sm">${I("bell", 15)}</button></div>`;

export function splitSide({ page, list, need = 3, acctSub }) {
  const sw = (id, icon) => `<button class="sw ${page === id ? "on" : ""}">${I(icon)}</button>`;
  const acts = page === "code"
    ? `<button class="row-a">${I("plus")}<span>New session</span><kbd>Ctrl N</kbd></button><button class="row-a">${I("laptop")}<span>New environment</span></button><button class="row-a">${I("imp")}<span>Import from Claude Code or Codex</span></button>`
    : `<button class="row-a">${I("plus")}<span>New chat</span><kbd>Ctrl N</kbd></button><button class="row-a">${I("search")}<span>Search chats</span><kbd>Ctrl K</kbd></button>`;
  return `<aside class="side"><div class="topicons"><button class="ib">${I("panel")}</button><button class="ib">${I("chevL")}</button><button class="ib dim">${I("chevR")}</button><span class="sp"></span><div class="icsw">${sw("chat", "chat")}${sw("code", "code")}</div></div>
  ${menuBtn(need)}<div class="acts">${acts}</div><div class="list">${list}</div>${acct(acctSub)}</aside>`;
}

export const CHATS = [
  { t: "Get a morning brief", m: "Claude", tag: "Try" },
  { t: "Ollama vs API cost", m: "Claude" },
  { t: "Local models for 12 GB VRAM", m: "Claude" },
  { t: "Godot for app development", m: "ChatGPT" },
  { t: "Git command not recognized", m: "Claude" },
  { t: "Weekly usage report", m: "Claude" },
  { t: "Trip packing list", m: "Claude" },
  { t: "Banana picture test", m: "ChatGPT" },
];
export function chatList(active) {
  return `<div class="cap row">Pinned${I("chevD", 12)}</div><button class="crow">${I("star", 14)}<span>Ask about RovePlay</span></button>
  <div class="cap row">Recents${I("chevD", 12)}</div>${CHATS.map((c) => `<button class="crow ${c.t === active ? "on" : ""}"><span>${esc(c.t)}</span>${c.tag ? `<span class="try">${c.tag}</span>` : `<small class="cm-m">${esc(c.m)}</small>`}</button>`).join("")}<button class="crow viewall">View all</button>`;
}

export const ENVS = [
  { id: "nest", name: "NestEgg Finance", n: 1 },
  { id: "omnex", name: "Omnex", n: 3 },
  { id: "osrc", name: "omnex-source", n: 1 },
  { id: "rove", name: "RovePlay", n: 3 },
  { id: "pixel", name: "Pixel Garden", n: 0 },
];
/** Split list: environments on top, the chosen one's sessions below. sessions: [{t, s, ago, on, extra}] */
export function codeList(env, sessions) {
  const e = ENVS.find((x) => x.id === env);
  return `<div class="split-top"><div class="cap">Environments</div>${ENVS.map((x) => `<button class="srow ${x.id === env ? "on" : ""}">${I("laptop", 14)}<span>${esc(x.name)}</span><span class="cnt">${x.n}</span></button>`).join("")}</div><div class="split-div"></div>
  <div class="split-bot"><div class="cap row">Sessions in ${esc(e.name)}<button class="ib sm">${I("more", 15)}</button></div>${sessions.map((s) => `<button class="sess ${s.on ? "on" : ""}">${dot(s.s, s.shapes)}<span class="st">${esc(s.t)}</span>${s.extra ?? ""}${s.on ? `<span class="dots3">${I("more", 15)}</span>` : `<span class="ago">${esc(s.ago)}</span>`}</button>`).join("")}</div>`;
}

/** Code page header. pane: which panel icon is lit. */
export function codeHeader({ title, branch = "main", env, agent = "Claude Code", pane = "diff", status = "", extraPanels = "" }) {
  const p = (n, k) => `<button class="ib ${pane === k ? "on" : ""}">${I(n)}</button>`;
  return `<header class="mh"><div class="h-t"><b>${esc(title)}</b>${status}<span class="chip ghost">${I("branch", 12)}${esc(branch)}</span><span class="chip ghost">${I("worktree", 12)}worktree</span></div><span class="sp"></span>
  <span class="chip envchip">${I("laptop", 14)}<span>${esc(env)}</span>${I("chevD", 13)}</span><span class="chip ghost">${I("code", 12)}${esc(agent)}</span>
  <div class="panels">${p("terminal", "term")}${p("diff", "diff")}${p("folder", "files")}${p("play", "preview")}${extraPanels}<button class="ib">${I("more")}</button></div></header>`;
}

export function chatHeader(title, model = "Claude · Opus 5.5", extra = "") {
  return `<header class="mh"><div class="h-t"><b>${esc(title)}</b><span class="chip ghost">${esc(model)}</span>${extra}</div><span class="sp"></span><div class="panels"><button class="ib">${I("exp")}</button><button class="ib">${I("more")}</button></div></header>`;
}

export function composer({ code = false, placeholder, mode = "Ask", agent = "Claude Code", model, cls = "" } = {}) {
  const ph = placeholder ?? (code ? `Ask ${agent} to change something…  Type @ for files, folders, notes, chats or web pages` : "Ask anything…  (Enter to send, Shift+Enter for a new line)");
  const chips = code
    ? `<span class="chip">${I("check", 13)}<span>${esc(mode)}</span>${I("chevD", 13)}</span><span class="chip">${I("code", 13)}<span>${esc(agent)}</span>${I("chevD", 13)}</span><span class="chip">${I("star", 13)}<span>${esc(model ?? "Smart pick · Opus 5.5")}</span></span><span class="chip">High</span>`
    : `<span class="chip">${I("clip", 13)}</span><span class="chip">${I("globe", 13)}<span>Web</span></span><span class="chip">${I("star", 13)}<span>${esc(model ?? "Smart pick · Claude Opus 5.5")}</span></span>`;
  return `<div class="composer ${cls}"><div class="ta">${esc(ph)}</div><div class="cbar">${chips}<span class="sp"></span><button class="send">${I("up", 16)}</button></div></div>`;
}

export const splitShell = (side, main, extra = "") => `<div class="shell">${side}${main}${extra}</div>`;

// ---- Carbon Pro sidebar (src/components/Sidebar.tsx) for every page other than Chat and Code ----
const NAV = [
  ["overview", "Overview", "overview"], ["chat", "AI Chat", "chat"], ["code", "Code", "code"], ["history", "History", "history"],
  ["inbox", "Inbox", "inbox"], ["projects", "Projects", "projects"], ["documents", "Documents", "docs"], ["notes", "Notes", "notes"],
  ["voice", "Voice Studio", "voice"], ["automation", "Automation", "auto"], ["usage", "Usage & Stats", "usage"], ["connections", "AI & Setup", "plug"],
  ["installs", "Installs", "installs"], ["studio", "Developer", "code"], ["accounts", "Accounts", "accounts"], ["settings", "Settings", "settings"],
];
const TILES = [["chat", "chat"], ["inbox", "inbox"], ["automation", "auto"], ["usage", "usage"], ["notes", "edit"]];
export function classicSide(active, { inbox = 3, version = "5.10.1", meters } = {}) {
  const m = meters ?? [
    { t: "Claude · 5-hour", v: 38, sub: "1.84M today · ctx 41%" },
    { t: "ChatGPT · 5-hour", v: 12, sub: "220k today" },
  ];
  return `<nav class="cl-side">
  <div class="cl-brand">${RING(30)}<div class="grow"><div class="cl-bn">OMNEX</div><div class="cl-bv">v${version}</div></div><button class="cl-collapse">${I("collapse", 20)}</button></div>
  <div class="cl-ws"><span class="cl-wsav">A</span><span class="grow"><b>Alex</b><small>Claude · ChatGPT · Gemini</small></span>${I("chevD", 13)}</div>
  <div class="cl-tiles">${TILES.map(([id, ic]) => `<span class="${id === active ? "on" : ""}">${I(ic, 16)}</span>`).join("")}</div>
  <div class="cl-nav">${NAV.map(([id, label, ic]) => `<div class="cl-ni ${id === active ? "on" : ""}">${I(ic, 16)}<span>${label}</span>${id === "inbox" && inbox ? `<em>${inbox}</em>` : ""}</div>`).join("")}</div>
  <div class="cl-arr">Arrange menu</div>
  <div class="cl-meters">${m.map((x) => `<div class="cl-m"><div class="cl-mt"><span>${esc(x.t)}</span><b>${x.v}%</b></div><div class="cl-bar"><i style="width:${x.v}%"></i></div><small><i class="dot run"></i>${esc(x.sub)}</small></div>`).join("")}</div>
  <div class="cl-foot"><span class="cf">${I("bell", 15)}<em>3</em></span><span class="cf">${I("chat", 15)}</span><span class="cf">${I("sparkle", 15)}</span><span class="sp"></span><span class="tgl2 on"><i></i>Advanced</span></div>
  </nav>`;
}
export function classicShell(active, { tabs, tabOn, body, side, cardCls = "", nocard = false } = {}) {
  const t = tabs ? `<div class="cl-tabs">${tabs.map(([ic, label]) => `<span class="${label === tabOn ? "on" : ""}">${I(ic, 13)}${esc(label)}</span>`).join("")}</div>` : "";
  return `<div class="cl">${classicSide(active, side)}<main class="cl-main">${t}${nocard ? body : `<div class="cl-card ${cardCls}">${body}</div>`}</main></div>`;
}

// ---- Omnex Mobile (Carbon Pro on the phone: mobile/lib/theme.dart, main.dart) ----
const TABS = [["home", "Home", "overview"], ["chat", "Chat", "chat"], ["code", "Code", "code"], ["notes", "Notes", "notes"], ["stats", "Stats", "usage"], ["tasks", "Tasks", "check"], ["pc", "PC", "laptop"]];
export function phone({ tab = "code", body, title, appbar = true, time = "9:41", nav = true, cls = "" }) {
  return `<div class="phone ${cls}"><div class="scr"><div class="pstat"><b>${time}</b><span class="sp"></span>${I("wifi", 13)}<span class="batt"><i></i></span></div>
  ${appbar ? `<div class="pbar">${title ? `<button class="pib">${I("chevL", 20)}</button><b class="pt">${esc(title)}</b>` : `${LOGO(22)}<b class="pbrand">OMNEX</b>`}<span class="sp"></span><span class="plive">${I("sparkle", 12)}Live</span></div>` : ""}
  <div class="pbody">${body}</div>
  ${nav ? `<div class="pnav">${TABS.map(([id, l, ic]) => `<span class="${id === tab ? "on" : ""}"><i>${I(ic, 18)}</i>${l}</span>`).join("")}</div>` : ""}</div></div>`;
}
