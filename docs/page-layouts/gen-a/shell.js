// gen-a kit: icons, the Split Panel shell (look 7 + menu 10) and shared components.
// Every page module (p-*.js) builds its 10 layouts from these pieces so all 60 images match.
(() => {
  const P = {
    menu: "M4 6h16M4 12h16M4 18h16", chevL: "M15 18l-6-6 6-6", chevR: "M9 18l6-6-6-6", chevD: "M6 9l6 6 6-6", chevU: "M18 15l-6-6-6 6",
    plus: "M12 5v14M5 12h14", check: "M5 12l5 5 9-10", x: "M6 6l12 12M18 6L6 18", chat: "M4 5h16v11H9l-5 4z",
    code: "M8 8l-4 4 4 4M16 8l4 4-4 4M14 5l-4 14", folder: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
    pin: "M12 17v5M8 3h8l-1 6 3 3H6l3-3z", inbox: "M3 13l3-8h12l3 8v6H3zM3 13h5l1 3h6l1-3h5", docs: "M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5",
    auto: "M4 12a8 8 0 0 1 14-5l2 2M20 12a8 8 0 0 1-14 5l-2-2M20 4v5h-5M4 20v-5h5", usage: "M4 20V10M10 20V4M16 20v-7M22 20H2",
    plug: "M9 2v6M15 2v6M7 8h10v4a5 5 0 0 1-10 0zM12 17v5", installs: "M12 3v12M7 10l5 5 5-5M4 21h16",
    spark: "M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z", terminal: "M4 6l5 5-5 5M11 18h9",
    diff: "M8 4v16M16 4v16M4 8h8M12 16h8", play: "M7 4l12 8-12 8z", exp: "M12 21V9M7 14l5-5 5 5M5 3h14", imp: "M12 3v12M7 10l5 5 5-5M5 21h14",
    up: "M12 19V5M5 12l7-7 7 7", clip: "M21 11l-9 9a5 5 0 0 1-7-7l9-9a3.5 3.5 0 0 1 5 5l-9 9a2 2 0 0 1-3-3l8-8",
    star: "M12 3l2.8 5.8 6.2.9-4.5 4.4 1 6.2L12 17.4 6.5 20.3l1-6.2L3 9.7l6.2-.9z", bell: "M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4",
    refresh: "M20 11a8 8 0 1 0-2 6M20 4v7h-7", split: "M12 4v16M4 6h5M4 12h5M4 18h5M15 6h5M15 12h5M15 18h5",
    edit: "M4 20h4L19 9l-4-4L4 16zM14 6l4 4", trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
    share: "M8 12v7h8v-7M12 3v12M8 7l4-4 4 4", phone: "M8 2h8a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zM11 18h2",
    archive: "M3 4h18v4H3zM5 8v12h14V8M10 12h4", filter: "M3 5h18l-7 8v6l-4 2v-8z", sort: "M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4",
    grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z", list: "M8 6h13M8 12h13M8 18h13M3 6h1M3 12h1M3 18h1",
    copy: "M9 9h11v11H9zM5 15V4h11", thumb: "M7 10v10H4V10zM7 10l4-7a2 2 0 0 1 3 2l-1 4h6a2 2 0 0 1 2 2l-2 7a2 2 0 0 1-2 1H7",
    mic: "M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3", bolt: "M13 2L4 14h7l-1 8 9-12h-7z",
    wand: "M4 20L15 9M14 4v2M19 9h2M18 5l1.5-1.5M10 5l-1-1M18 12l1 1", stop: "M6 6h12v12H6z", send: "M12 19V5M5 12l7-7 7 7",
    test: "M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3M7 15h10", pr: "M6 3v12M6 21a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM6 7a2 2 0 1 0 0-4M18 21a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 17V9a3 3 0 0 0-3-3h-4M13 3l-2 3 2 3",
    open: "M14 4h6v6M20 4l-9 9M18 14v6H4V6h6", side: "M4 5h16v14H4zM14 5v14", book: "M4 4h6a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H4zM20 4h-6a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h7z",
    brain: "M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 3 3h1V4zM15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-3 3h-1V4z",
    camera: "M4 8h3l2-3h6l2 3h3v11H4zM12 17a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z", cloud: "M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 9a4.5 4.5 0 0 0 1 9z",
    shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z", calendar: "M4 6h16v14H4zM4 10h16M8 3v5M16 3v5", tag: "M3 12V4h8l10 10-8 8zM7.5 7.5h.01",
    eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", link: "M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1",
    sun: "M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4",
    moon: "M21 13a9 9 0 1 1-10-10 7 7 0 0 0 10 10z", image: "M3 5h18v14H3zM8.5 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM21 16l-5-5-8 8",
    template: "M4 4h16v5H4zM4 13h7v7H4zM15 13h5M15 17h5", text: "M5 6V4h14v2M12 4v16M9 20h6", globe2: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18",
    gear: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H9a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V9a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z",
    clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2", user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0",
    server: "M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01", laptopP: "M5 5h14v10H5zM3 19h18", hash: "M5 9h14M5 15h14M10 4L8 20M16 4l-2 16",
    upload: "M12 21V9M7 14l5-5 5 5M4 3h16", key: "M8 19a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM11 12l9-9M17 6l3 3", dots: "",
    branch2: "", warn: "M12 3l10 18H2zM12 10v5M12 18h.01", info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v6M12 7h.01",
    ok: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12l3 3 5-6", fail: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9 9l6 6M15 9l-6 6",
    wave: "M3 12h2l2-6 3 12 3-9 2 5 2-2h4", sliders: "M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4",
    dollar: "M12 2v20M17 6H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6", hdd: "M3 13l3-8h12l3 8v6H3zM3 13h18M7 16h.01",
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
    accounts: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    branch: '<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="7" r="2"/><path d="M6 7v10M18 9c0 5-6 4-12 8"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    worktree: '<rect x="3" y="4" width="8" height="7" rx="1"/><rect x="13" y="13" width="8" height="7" rx="1"/><path d="M7 11v4a2 2 0 0 0 2 2h4"/>',
    voice: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.5"/>',
    file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>',
    at: '<circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/>',
    fileCode: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M10 12l-2 2 2 2M14 12l2 2-2 2"/>',
  };
  const I = (n, s = 16, sw = 1.7) => `<svg class="i" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${RAW[n] ?? `<path d="${P[n] ?? ""}"/>`}</svg>`;
  const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const cls = (...a) => a.filter(Boolean).join(" ");

  // ---- AI identity: muted Carbon tones ----
  const AI = {
    claude: { n: "Claude", c: "#c98a66", l: "C" }, chatgpt: { n: "ChatGPT", c: "#74b39a", l: "G" }, gemini: { n: "Gemini", c: "#86a5e0", l: "G" },
    local: { n: "Local", c: "#8fb5a0", l: "L" }, codex: { n: "Codex", c: "#a9a9a9", l: "X" }, cc: { n: "Claude Code", c: "#c98a66", l: "C" },
    openrouter: { n: "OpenRouter", c: "#a693d9", l: "O" }, claudeai: { n: "claude.ai", c: "#c98a66", l: "C" }, slack: { n: "Slack", c: "#b48fc7", l: "S" },
    omnex: { n: "Omnex", c: "#b49cfb", l: "O" },
  };
  const av = (k, s = 24) => {
    const a = AI[k] ?? AI.omnex;
    return `<span class="aiav" style="--c:${a.c};width:${s}px;height:${s}px;font-size:${Math.round(s * 0.46)}px">${a.l}</span>`;
  };

  // ---- small components ----
  const btn = (label, o = {}) => `<button class="${cls("btn", o.pri && "pri", o.ghost && "ghost", o.sm && "sm", o.danger && "danger", o.cls)}">${o.icon ? I(o.icon, o.sm ? 13 : 14) : ""}${label ? `<span>${esc(label)}</span>` : ""}${o.kbd ? `<kbd>${o.kbd}</kbd>` : ""}${o.caret ? I("chevD", 12) : ""}</button>`;
  const ib = (icon, o = {}) => `<button class="${cls("ib", o.on && "on", o.sm && "sm", o.cls)}" title="${esc(o.t ?? "")}">${I(icon, o.s ?? 16)}${o.badge ? `<em class="ibadge">${o.badge}</em>` : ""}</button>`;
  const chip = (label, o = {}) => `<span class="${cls("chip", o.ghost && "ghost", o.on && "on", o.cls)}">${o.icon ? I(o.icon, 13) : ""}${label ? `<span>${esc(label)}</span>` : ""}${o.count != null ? `<em class="cc">${o.count}</em>` : ""}${o.caret ? I("chevD", 12) : ""}</span>`;
  const tag = (label, tone = "muted", o = {}) => `<span class="${cls("tag", "t-" + tone, o.cls)}">${o.dot ? `<i class="tdot"></i>` : ""}${esc(label)}</span>`;
  const dot = (s) => `<i class="dot ${s}"></i>`;
  const kbd = (k) => `<kbd>${esc(k)}</kbd>`;
  const meter = (pct, tone = "ok", o = {}) => `<span class="${cls("meter", o.cls)}"><i class="t-${tone}" style="width:${Math.max(2, Math.min(100, pct))}%"></i></span>`;
  const search = (ph, o = {}) => `<label class="${cls("search", o.cls)}">${I("search", 14)}<span class="ph">${esc(ph)}</span>${o.kbd ? kbd(o.kbd) : ""}</label>`;
  const seg = (items, on = 0, o = {}) => `<div class="${cls("sg", o.cls)}">${items.map((x, i) => {
    const [t, n] = Array.isArray(x) ? x : [x];
    return `<button class="${i === on ? "on" : ""}">${esc(t)}${n != null ? `<em>${n}</em>` : ""}</button>`;
  }).join("")}</div>`;
  const tabs = (items, on = 0, o = {}) => `<div class="${cls("tb", o.cls)}">${items.map((x, i) => {
    const [t, n] = Array.isArray(x) ? x : [x];
    return `<button class="${i === on ? "on" : ""}">${esc(t)}${n != null ? `<em>${n}</em>` : ""}</button>`;
  }).join("")}</div>`;
  const cap = (t, right = "") => `<div class="kcap"><span>${esc(t)}</span>${right ? `<span class="sp"></span>${right}` : ""}</div>`;
  const more = (t) => `<button class="more">${esc(t)}${I("chevR", 12)}</button>`;
  const card = (title, body, o = {}) => `<section class="${cls("card", o.cls)}"${o.style ? ` style="${o.style}"` : ""}>${title != null ? `<div class="card-h">${o.icon ? I(o.icon, 15) : ""}<h3>${esc(title)}</h3>${o.badge ?? ""}<span class="sp"></span>${o.right ?? ""}${o.more ? more(o.more) : ""}</div>` : ""}${body}</section>`;
  const wl = (left, right = "", o = {}) => `<div class="${cls("wl", o.cls)}">${o.icon ? `<span class="wl-i">${I(o.icon, 14)}</span>` : ""}${o.lead ?? ""}<span class="wl-l">${left}</span>${right ? `<span class="${cls("wl-r", o.tone && "c-" + o.tone)}">${right}</span>` : ""}</div>`;
  const stat = (v, label, note = "", tone = "muted", o = {}) => `<div class="${cls("stat", o.cls)}"><div class="stat-v">${v}</div><div class="stat-l">${esc(label)}</div>${note ? `<div class="stat-n c-${tone}">${esc(note)}</div>` : ""}</div>`;
  const stats = (items, o = {}) => `<div class="${cls("stats", o.cls)}" style="grid-template-columns:repeat(${items.length},1fr)">${items.map((s) => stat(...s)).join("")}</div>`;
  const toggle = (on, label = "", o = {}) => `<span class="${cls("tog", o.cls)}"><i class="${on ? "on" : ""}"></i>${label ? `<span>${esc(label)}</span>` : ""}</span>`;
  const cb = (on) => `<i class="${cls("cbx", on && "on")}">${on ? I("check", 11, 2.4) : ""}</i>`;
  const field = (label, value, o = {}) => `<div class="${cls("fld", o.cls)}"><label>${esc(label)}</label><div class="${cls("inp", o.area && "area", o.mono && "mono")}">${value}</div>${o.hint ? `<small>${esc(o.hint)}</small>` : ""}</div>`;
  const prop = (k, v) => `<div class="prop"><span>${esc(k)}</span><b>${v}</b></div>`;
  const bars = (vals, labels, o = {}) => {
    const max = Math.max(...vals);
    return `<div class="${cls("bars", o.cls)}" style="height:${o.h ?? 88}px">${vals.map((v, i) => `<div class="bar"><i style="height:${Math.max(4, (v / max) * 100)}%" class="${i === vals.length - 1 ? "now" : ""}"></i><span>${esc(labels[i])}</span></div>`).join("")}</div>`;
  };
  const spark = (vals, o = {}) => {
    const w = o.w ?? 120, h = o.h ?? 32, max = Math.max(...vals), min = Math.min(...vals);
    const pts = vals.map((v, i) => `${((i / (vals.length - 1)) * w).toFixed(1)},${(h - 3 - ((v - min) / Math.max(1, max - min)) * (h - 6)).toFixed(1)}`).join(" ");
    return `<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><polyline points="${pts}" fill="none" stroke="${o.c ?? "var(--accent-soft)"}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
  };
  const hex = (s = 24, cl = "") => `<span class="hexw ${cl}" style="width:${s}px;height:${s}px"><span class="hexlogo"></span></span>`;

  // ---- composer (same as AI Chat / Code) ----
  const composer = (o = {}) => {
    const code = !!o.code;
    const tools = code
      ? `${ib("plus", { t: "Attach files", s: 15 })}${ib("at", { t: "Mention a file, folder, note, chat or web page (@)", s: 15 })}${o.compact ? "" : `${ib("image", { t: "Screenshot", s: 15 })}${ib("wand", { t: "Improve prompt", s: 15 })}`}${o.env === false ? "" : chip(o.env ?? "Omnex", { icon: "laptop", caret: true })}`
      : `${ib("plus", { t: "Attach files", s: 15 })}${ib("template", { t: "Templates", s: 15 })}${ib("text", { t: "Text tools", s: 15 })}${ib("globe", { t: "Web research", s: 15 })}${ib("code", { t: "Code & files", s: 15 })}${ib("wand", { t: "Improve prompt", s: 15 })}${ib("image", { t: "Image", s: 15 })}`;
    const right = code
      ? `${chip(o.model ?? (o.compact ? "Smart pick" : "Claude Code · Smart pick"), { icon: "spark", caret: true })}${chip(o.mode ?? "Ask", { icon: "check", caret: true, cls: "mode" })}${o.mic === false || o.compact ? "" : ib("mic", { t: "Hold to talk", s: 15 })}`
      : `${chip(o.model ?? "Claude Opus 5.5", { icon: "spark", caret: true })}${chip(o.mode ?? "Auto", { icon: "bolt", cls: "mode" })}${ib("mic", { t: "Hold to talk", s: 15 })}`;
    const ph = o.ph ?? (code ? "Ask Claude Code to build or change something…  Type @ for files, folders, notes, chats or web pages" : "Ask anything…  (Enter to send, Shift+Enter for a new line)");
    return `<div class="${cls("cmp", o.big && "big", o.cls)}"${o.style ? ` style="${o.style}"` : ""}><div class="cmp-t ${o.text ? "filled" : ""}">${esc(o.text ?? ph)}</div><div class="cmp-bar"><div class="cmp-tools">${tools}</div><span class="sp"></span>${right}<button class="send">${I("up", 16, 2)}</button></div></div>`;
  };
  const greet = (o = {}) => `<div class="${cls("greet", o.cls)}">${hex(o.size ?? 76, "glow")}<div class="g-hello">Working late, Alex</div><div class="g-sub">${esc(o.sub ?? "What should we work on today?")}</div></div>`;

  // ---- the shell: Split Panel sidebar (look 7) with the big Menu button (menu 10) ----
  const CHATS = {
    pinned: [{ t: "Omnex release checklist", m: "claude" }],
    groups: [
      ["Today", [
        { t: "Godot for app development", m: "chatgpt" }, { t: "Git command not recognized", m: "claude" }, { t: "Tauri updater signing", m: "claude" }]],
      ["Yesterday", [
        { t: "Weekly usage report", m: "claude" }, { t: "Trip budget for March", m: "gemini" }, { t: "Banana picture test", m: "chatgpt" }]],
      ["Previous 7 days", [
        { t: "Rust lifetimes explained", m: "claude" }, { t: "Meal plan for the week", m: "local" }, { t: "Resume bullet points", m: "chatgpt" }]],
    ],
  };
  const ENVS = [
    { id: "nest", name: "NestEgg Finance", n: 1 }, { id: "osrc", name: "omnex-source", n: 1 }, { id: "omnex", name: "Omnex", n: 3 },
    { id: "rove", name: "RovePlay", n: 1 }, { id: "port", name: "Portfolio site", n: 1 },
  ];
  const OMNEX_SESS = [
    { t: "5.10 coding cockpit build", s: "run", ago: "now" }, { t: "Phone AI download screen", s: "need", ago: "12m" }, { t: "Fix Arrange menu drag", s: "idle", ago: "3h" },
  ];
  const sidebar = (page, o = {}) => {
    const isCode = page === "code";
    const sw = (id, icon, t) => `<button class="sw ${page === id ? "on" : ""}" title="${t}">${I(icon)}</button>`;
    const head = `<div class="topicons">${hex(22)}<b class="bn">Omnex</b><span class="sp"></span><div class="icsw">${sw("chat", "chat", "Chat")}${sw("code", "code", "Code")}</div></div>`;
    const menuBtn = `<button class="menubtn big">${I("menu", 22)}<span>Menu</span><em class="mb-need" title="4 need you">4</em>${I("chevD", 16)}</button>`;
    const acts = isCode
      ? `<button class="row-a">${I("plus")}<span>New session</span><kbd>Ctrl N</kbd></button><button class="row-a">${I("laptop")}<span>New environment</span></button><button class="row-a">${I("imp")}<span>Import from Claude Code or Codex</span></button>`
      : `<button class="row-a">${I("plus")}<span>New chat</span><kbd>Ctrl N</kbd></button><button class="row-a">${I("refresh")}<span>Continue where you left off</span></button><button class="row-a">${I("split")}<span>Compare AIs</span></button><button class="row-a">${I("spark")}<span>Images</span></button>`;
    const activeChat = "chat" in o ? o.chat : page === "chat" ? "Godot for app development" : null;
    const list = isCode
      ? `<div class="sb-board"><span class="bchip need">${dot("need")}Phone AI download screen</span><span class="bchip need">${dot("need")}RovePlay app setup</span><span class="bchip">${dot("run")}5.10 coding cockpit build</span><span class="bchip">${dot("run")}Phase 3 continuation</span></div><div class="split-top"><div class="cap">Environments</div>${ENVS.map((e) => `<button class="srow ${e.id === "omnex" ? "on" : ""}">${I("laptop", 14)}<span>${esc(e.name)}</span><span class="cnt">${e.n}</span></button>`).join("")}</div><div class="split-div"></div><div class="split-bot"><div class="cap row">Sessions in Omnex<span class="sp"></span>${I("more", 15)}</div>${OMNEX_SESS.map((s, i) => `<button class="sess ${o.session === i ? "on" : ""}">${dot(s.s)}<span class="st">${esc(s.t)}</span><span class="ago">${s.ago}</span></button>`).join("")}</div>`
      : `<div class="sb-search">${I("search", 14)}<span>Search chats</span><kbd>Ctrl K</kbd></div><div class="cap">Pinned</div>${CHATS.pinned.map((c) => `<button class="crow">${I("star", 14)}<span>${esc(c.t)}</span></button>`).join("")}${CHATS.groups.map(([g, rows]) => `<div class="cap">${g}</div>${rows.map((c) => `<button class="crow ${activeChat === c.t ? "on" : ""}"><span>${esc(c.t)}</span><small class="cm-m">${AI[c.m].n}</small></button>`).join("")}`).join("")}<button class="crow viewall"><span>View all</span>${I("chevR", 13)}</button>`;
    const foot = isCode
      ? `<div class="acct"><span class="av">${I("laptop", 14)}</span><span class="acn"><b>This PC</b><small>2 need you · 2 running</small></span><button class="ib sm" title="Sessions on the server PC">${I("server", 15)}</button><button class="ib sm" title="Code settings">${I("edit", 15)}</button></div>`
      : `<div class="acct"><span class="av">A</span><span class="acn"><b>Alex</b><small>Claude 5h 38% · week 61%</small></span><button class="ib sm" title="Notifications">${I("bell", 15)}</button></div>`;
    return `<aside class="side">${head}${menuBtn}<div class="acts">${acts}</div><div class="list">${list}</div>${foot}</aside>`;
  };

  // ---- shared page-area pieces ----
  const topbar = (title, o = {}) => `<header class="${cls("pbar", o.cls)}">${o.icon ? `<span class="pbar-i">${I(o.icon, 16)}</span>` : ""}<div class="pbar-t"><b>${esc(title)}</b>${o.sub ? `<small>${esc(o.sub)}</small>` : ""}</div>${o.mid ?? ""}<span class="sp"></span>${o.right ?? ""}</header>`;
  const bigHead = (title, sub, right = "", o = {}) => `<header class="${cls("bighead", o.cls)}"><div class="bh-t">${o.kicker ? `<div class="kick">${esc(o.kicker)}</div>` : ""}<h1>${esc(title)}</h1><p>${sub}</p></div><div class="bh-r">${right}</div></header>`;
  const fab = (inner, o = {}) => `<div class="${cls("fab", o.cls)}">${inner}</div>`;
  const dayrule = (t, right = "") => `<div class="day"><span>${esc(t)}</span><i></i>${right ? `<small>${esc(right)}</small>` : ""}</div>`;
  const calendar = (o = {}) => {
    const days = ["M", "T", "W", "T", "F", "S", "S"];
    const marks = new Set(o.marks ?? [1, 2, 3, 4, 5]);
    const cells = [];
    for (let i = 0; i < 1; i++) cells.push(`<span class="cd blank"></span>`);
    for (let d = 1; d <= 31; d++) cells.push(`<span class="${cls("cd", d === (o.today ?? 5) && "today", marks.has(d) && "has", d > (o.today ?? 5) && "future")}">${d}</span>`);
    return `<div class="cal"><div class="cal-h"><b>December 2026</b><span class="sp"></span>${I("chevL", 13)}${I("chevR", 13)}</div><div class="cal-g">${days.map((d) => `<span class="cw">${d}</span>`).join("")}${cells.join("")}</div></div>`;
  };

  window.K = { I, esc, cls, AI, av, btn, ib, chip, tag, dot, kbd, meter, search, seg, tabs, cap, more, card, wl, stat, stats, toggle, cb, field, prop, bars, spark, hex, composer, greet, sidebar, topbar, bigHead, fab, dayrule, calendar };
  window.PAGES = window.PAGES || {};
})();
