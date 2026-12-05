// gen-b kit: the Omnex shell (look 7 Split Panel, big Menu button) and the small components every
// page layout is built from. Plain functions returning HTML strings; window.K holds them.
(() => {
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  // ---- icons (line icons, Carbon style; same set as docs/code-page-looks/app.js plus page icons) ----
  const P = {
    menu: "M4 6h16M4 12h16M4 18h16", chevL: "M15 18l-6-6 6-6", chevR: "M9 18l6-6-6-6", chevD: "M6 9l6 6 6-6", chevU: "M18 15l-6-6-6 6",
    plus: "M12 5v14M5 12h14", minus: "M5 12h14", check: "M5 12l5 5 9-10", x: "M6 6l12 12M18 6L6 18", chat: "M4 5h16v11H9l-5 4z",
    code: "M8 8l-4 4 4 4M16 8l4 4-4 4M14 5l-4 14", folder: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
    pin: "M12 17v5M8 3h8l-1 6 3 3H6l3-3z", inbox: "M3 13l3-8h12l3 8v6H3zM3 13h5l1 3h6l1-3h5", docs: "M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5",
    doc: "M6 3h9l4 4v14H6zM14 3v5h5", auto: "M4 12a8 8 0 0 1 14-5l2 2M20 12a8 8 0 0 1-14 5l-2-2M20 4v5h-5M4 20v-5h5", usage: "M4 20V10M10 20V4M16 20v-7M22 20H2",
    plug: "M9 2v6M15 2v6M7 8h10v4a5 5 0 0 1-10 0zM12 17v5", download: "M12 3v12M7 10l5 5 5-5M4 21h16", upload: "M12 21V9M7 14l5-5 5 5M4 3h16",
    sparkle: "M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z", terminal: "M4 6l5 5-5 5M11 18h9", play: "M7 4l12 8-12 8z",
    send: "M12 19V5M5 12l7-7 7 7", clip: "M21 11l-9 9a5 5 0 0 1-7-7l9-9a3.5 3.5 0 0 1 5 5l-9 9a2 2 0 0 1-3-3l8-8",
    star: "M12 3l2.8 5.8 6.2.9-4.5 4.4 1 6.2L12 17.4 6.5 20.3l1-6.2L3 9.7l6.2-.9z", bell: "M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4",
    back: "M19 12H5M11 18l-6-6 6-6", fwd: "M5 12h14M13 6l6 6-6 6", up: "M12 19V5M5 12l7-7 7 7", down: "M12 5v14M5 12l7 7 7-7",
    music: "M9 18V5l11-2v13", filter: "M4 5h16l-6 8v5l-4 2v-7z", sort: "M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4",
    list: "M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01", dollar: "M12 2v20M17 6H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6",
    bolt: "M13 2L4 14h7l-1 8 9-12h-7z", shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z", trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
    edit: "M4 20h4L19 9l-4-4L4 16z", link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
    refresh: "M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4", house: "M3 11l9-7 9 7M5 10v10h14V10",
    cloud: "M7 18a4.5 4.5 0 0 1-.5-9A6 6 0 0 1 18 8a4.5 4.5 0 0 1 0 10z", swap: "M4 8h14l-3-3M20 16H6l3 3", quote: "M7 7h4v4c0 3-1.5 5-4 6M15 7h4v4c0 3-1.5 5-4 6",
    hl: "M15 4l5 5-9 9H6v-5zM4 21h7", expand: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5", logout: "M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10",
    heart: "M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z", speaker: "M4 9h4l5-4v14l-5-4H4zM17 9a4 4 0 0 1 0 6",
    github: "M9 19c-4 1.5-4-2-6-2.5M15 22v-3.5a3 3 0 0 0-.9-2.4c3-.3 6-1.5 6-6.6a5 5 0 0 0-1.4-3.6 4.7 4.7 0 0 0-.1-3.5s-1.1-.3-3.6 1.4a12.4 12.4 0 0 0-6.6 0C6 1.6 4.9 1.9 4.9 1.9a4.7 4.7 0 0 0-.1 3.5A5 5 0 0 0 3.4 9c0 5.1 3 6.3 6 6.6a3 3 0 0 0-.9 2.4V22",
    grip: "M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01", mail: "M3 6h18v12H3zM3 7l9 6 9-6",
  };
  const RAW = {
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    laptop: '<rect x="5" y="5" width="14" height="10" rx="1.5"/><path d="M3 19h18"/>',
    more: '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    projects: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5h8v2"/>',
    notes: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
    image: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-8 8"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6"/>',
    sliders: '<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="9" cy="6" r="2" fill="var(--bg)"/><circle cx="15" cy="12" r="2" fill="var(--bg)"/><circle cx="8" cy="18" r="2" fill="var(--bg)"/>',
    branch: '<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="7" r="2"/><path d="M6 7v10M18 9c0 5-6 4-12 8"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3"/>',
    flow: '<rect x="3" y="4" width="7" height="6" rx="1.5"/><rect x="14" y="14" width="7" height="6" rx="1.5"/><path d="M10 7h3a2 2 0 0 1 2 2v5"/>',
    book: '<path d="M4 4h6a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H4z"/><path d="M20 4h-6a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h7z"/>',
    blocks: '<rect x="4" y="4" width="16" height="6" rx="1.5"/><rect x="4" y="14" width="16" height="6" rx="1.5"/>',
    checksq: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 12l3 3 5-6"/>',
    video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3z"/>',
    musicf: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
    pause: '<rect x="6.5" y="5" width="3.5" height="14" rx="1"/><rect x="14" y="5" width="3.5" height="14" rx="1"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
    cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    phone: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
    monitor: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
    cpu: '<rect x="6" y="6" width="12" height="12" rx="2"/><rect x="9.5" y="9.5" width="5" height="5"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>',
    alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v4M12 17.5v.5"/>',
    checkc: '<circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/>',
    xc: '<circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
    robot: '<rect x="5" y="8" width="14" height="11" rx="3"/><path d="M12 4v4M9 13h.01M15 13h.01"/>',
    zoomin: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5M11 8v6M8 11h6"/>',
    zoomout: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5M8 11h6"/>',
    wand: '<path d="M4 20L15 9"/><path d="M14 3v3M19 8h3M17 5l2-2M12.5 5.5L11 4M18.5 11.5L20 13"/>',
    gauge: '<path d="M4 18a8 8 0 1 1 16 0"/><path d="M12 18l4-6"/>',
  };
  const I = (n, s = 16, cls = "") => `<svg class="i ${cls}" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${RAW[n] ?? `<path d="${P[n] ?? ""}"/>`}</svg>`;

  // ---- provider marks (muted, Carbon) ----
  const PV = {
    claude: { c: "var(--c-claude)", g: '<path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6L5.6 18.4" stroke-width="2.2"/>' },
    chatgpt: { c: "var(--c-gpt)", g: '<path d="M12 3.5l7.4 4.25v8.5L12 20.5l-7.4-4.25v-8.5z" stroke-width="2"/><circle cx="12" cy="12" r="3" stroke-width="2"/>' },
    gemini: { c: "var(--c-gem)", g: '<path d="M12 2c.6 5.4 4.6 9.4 10 10-5.4.6-9.4 4.6-10 10-.6-5.4-4.6-9.4-10-10 5.4-.6 9.4-4.6 10-10z" fill="currentColor" stroke="none"/>' },
    openrouter: { c: "#a9a3c9", g: '<path d="M3 12h6l4-6h8M13 18h8M9 12l4 6M17 3l4 3-4 3M17 15l4 3-4 3" stroke-width="2"/>' },
    local: { c: "#bdbdbd", g: RAW.cpu.replace(/<path/, '<path stroke-width="2"') },
    eleven: { c: "#e8e8e8", g: '<path d="M9 4v16M15 4v16" stroke-width="3"/>' },
    github: { c: "#e8e8e8", g: `<path d="${P.github}" stroke-width="1.9"/>` },
    openai: { c: "var(--c-gpt)", g: '<path d="M12 3.5l7.4 4.25v8.5L12 20.5l-7.4-4.25v-8.5z" stroke-width="2"/>' },
    omnex: { c: "var(--accent-soft)", g: '<path d="M12 2.5l8.2 4.75v9.5L12 21.5l-8.2-4.75v-9.5z" stroke-width="2.4"/><path d="M12 7.5l3.9 2.25v4.5L12 16.5l-3.9-2.25v-4.5z" stroke-width="2"/>' },
    hf: { c: "#e3b341", g: '<circle cx="12" cy="12" r="8.5" stroke-width="2"/><path d="M8.5 14.5c1.8 2 5.2 2 7 0M9 10h.01M15 10h.01" stroke-width="2.4"/>' },
    pollinations: { c: "#9fd18b", g: '<circle cx="12" cy="12" r="3" stroke-width="2"/><path d="M12 3v4M12 17v4M3 12h4M17 12h4" stroke-width="2"/>' },
    sd: { c: "#c9a6f5", g: RAW.image.replace(/<rect/, '<rect stroke-width="2"') },
  };
  const prov = (id, cls = "", s = 14) => { const p = PV[id] ?? PV.local; return `<span class="k-pv ${cls}" style="color:${p.c}"><svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${p.g}</svg></span>`; };
  const pvDot = (id) => `<i style="display:inline-block;width:8px;height:8px;border-radius:2px;background:${(PV[id] ?? PV.local).c};flex:none"></i>`;

  // ---- components ----
  const btn = (label, o = {}) => `<button class="btn ${o.pri ? "pri" : ""} ${o.ghost ? "ghost" : ""} ${o.out ? "out" : ""} ${o.danger ? "danger" : ""} ${o.sm ? "sm" : ""} ${o.xs ? "xs" : ""} ${!label ? "icon" : ""} ${o.cls ?? ""}" ${o.style ? `style="${o.style}"` : ""}>${o.icon ? I(o.icon, o.xs ? 13 : 15) : ""}${label ? `<span>${label}</span>` : ""}${o.kbd ? `<kbd>${o.kbd}</kbd>` : ""}${o.caret ? I("chevD", 13) : ""}</button>`;
  const chip = (label, o = {}) => `<span class="k-chip ${o.on ? "on" : ""}">${o.icon ? I(o.icon, 13) : ""}${label}${o.n != null ? `<span class="n">${o.n}</span>` : ""}${o.x ? I("x", 12) : ""}${o.caret ? I("chevD", 12) : ""}</span>`;
  const badge = (t, tone = "", icon) => `<span class="k-badge ${tone}">${icon ? I(icon, 12) : ""}${t}</span>`;
  const dot = (s = "") => `<i class="dot ${s}"></i>`;
  const tone = (pct) => (pct >= 95 ? "bad" : pct >= 75 ? "warn" : "");
  const meter = (pct, t, cls = "") => `<div class="k-meter ${cls}"><i class="${t ?? tone(pct)}" style="width:${Math.max(pct > 0 ? 2 : 0, Math.min(100, pct))}%"></i></div>`;
  const mrow = (label, pct, reset, o = {}) => `<div class="k-mrow"><div class="row"><span class="grow ell">${label}</span><span class="pct ${o.t ?? tone(pct)}">${o.val ?? `${pct}% used`}</span></div>${meter(pct, o.t, o.h ?? "")}${reset ? `<span class="rst">${reset}</span>` : ""}</div>`;
  const toggle = (on) => `<span class="k-toggle ${on ? "on" : ""}"></span>`;
  const check = (on, half) => `<span class="k-check ${on ? "on" : ""} ${half ? "half" : ""}">${on ? I("check", 11) : ""}</span>`;
  const radio = (on) => `<span class="k-radio ${on ? "on" : ""}"></span>`;
  const search = (ph, o = {}) => `<label class="k-search" style="${o.w ? `width:${o.w}px;` : ""}${o.style ?? ""}">${I("search", 15)}<span>${ph}</span>${o.kbd ? `<span class="k-kbd" style="flex:none">${o.kbd}</span>` : ""}</label>`;
  const select = (v, o = {}) => `<span class="k-select ${o.sm ? "sm" : ""} ${o.full ? "full" : ""}" style="${o.w ? `width:${o.w}px;` : ""}">${o.icon ? I(o.icon, 14) : ""}${o.pv ? prov(o.pv, "", 11).replace('class="k-pv ', 'style="width:18px;height:18px;border-radius:5px" class="k-pv ') : ""}${o.pre ? `<span class="pre">${o.pre}</span>` : ""}<span class="v">${v}</span>${I("chevD", 13)}</span>`;
  const seg = (items, on = 0, o = {}) => `<span class="k-seg ${o.sm ? "sm" : ""}">${items.map((t, i) => `<b class="${i === on ? "on" : ""}">${t}</b>`).join("")}</span>`;
  const tabs = (items, on = 0, o = {}) => `<nav class="k-tabs" style="${o.style ?? ""}">${items.map((t, i) => { const x = typeof t === "string" ? { l: t } : t; return `<span class="k-tab ${i === on ? "on" : ""}">${x.i ? I(x.i, 15) : ""}${x.l}${x.n != null ? `<span class="n">${x.n}</span>` : ""}</span>`; }).join("")}</nav>`;
  const stat = (label, value, note, t = "") => `<div class="k-stat"><span class="k-cap">${label}</span><span class="k-stat-v">${value}</span>${note ? `<span class="k-stat-n ${t}">${note}</span>` : ""}</div>`;
  const stats = (arr, style = "") => `<div class="k-stats" style="grid-template-columns:repeat(${arr.length},1fr);${style}">${arr.map((s) => stat(...s)).join("")}</div>`;
  const cap = (t) => `<span class="k-cap">${t}</span>`;
  const card = (title, body, o = {}) => `<div class="k-card ${o.cls ?? ""}" style="${o.style ?? ""}">${title != null ? `<div class="k-card-h">${o.icon ? I(o.icon, 14, "mut") : ""}${cap(title)}${o.extra ?? ""}</div>` : ""}${body}</div>`;
  const sec = (title, body, o = {}) => `<section style="${o.style ?? ""}" class="${o.cls ?? ""}"><div class="k-sec-h"><span class="k-sec-t">${title}</span>${o.n != null ? `<span class="k-sec-n">${o.n}</span>` : ""}<span class="sp"></span>${o.extra ?? ""}</div>${body}</section>`;
  const kv = (rows) => `<div class="k-kv">${rows.map(([k, v]) => `<div><span>${k}</span><span>${v}</span></div>`).join("")}</div>`;
  const field = (label, inner, o = {}) => `<div class="k-field" style="${o.style ?? ""}">${label ? `<span class="k-label">${label}</span>` : ""}${inner}</div>`;
  const input = (v, o = {}) => `<div class="k-input ${o.ph ? "ph" : ""} ${o.focus ? "focus" : ""} ${o.mono ? "mono" : ""}" style="${o.style ?? ""}">${o.icon ? I(o.icon, 15) : ""}<span class="grow ell">${v}</span>${o.right ?? ""}</div>`;
  const area = (v, o = {}) => `<div class="k-area ${o.ph ? "ph" : ""}" style="${o.h ? `height:${o.h}px;` : ""}${o.style ?? ""}">${v}</div>`;
  const slider = (label, v, pct, hint) => `<div class="k-slider"><div class="row t12"><span class="grow">${label}</span><span class="mut">${v}</span></div><div class="tr"><i style="width:${pct}%"></i><b style="left:${pct}%"></b></div>${hint ? `<span class="t11 dim">${hint}</span>` : ""}</div>`;
  const table = (cols, rows, o = {}) => `<table class="k-tbl ${o.cls ?? ""}"><colgroup>${cols.map((c) => `<col style="width:${c.w ?? "auto"}">`).join("")}</colgroup><thead><tr>${cols.map((c) => `<th class="${c.num ? "num" : ""}">${c.h}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr class="${r.sel ? "sel" : ""}">${r.c.map((v, i) => `<td class="${cols[i].num ? "num" : ""}">${v}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  const ib = (icon, cls = "", s = 16) => `<span class="k-ib ${cls}">${I(icon, s)}</span>`;
  const av = (l, cls = "", style = "") => `<span class="k-av ${cls}" style="${style}">${l}</span>`;
  const kbd = (t) => `<span class="k-kbd">${t}</span>`;
  const hdr = (left, right = "", cls = "k-hd", style = "") => `<header class="${cls}" style="${style}">${left}<span class="sp"></span>${right}</header>`;

  // ---- small calendar (December 2026 starts on a Tuesday) ----
  const cal = (o = {}) => {
    const today = o.today ?? 5;
    const ev = o.ev ?? {};
    const head = ["M", "T", "W", "T", "F", "S", "S"].map((d) => `<span class="h">${d}</span>`).join("");
    const cells = [`<span class="d o">30</span>`];
    for (let d = 1; d <= 31; d++) cells.push(`<span class="d ${d === today ? "today" : ""} ${ev[d] ? "ev " + (ev[d] === true ? "" : ev[d]) : ""} ${o.rng && d >= o.rng[0] && d <= o.rng[1] && d !== today ? "rng" : ""}">${d}</span>`);
    for (let d = 1; d <= 3; d++) cells.push(`<span class="d o">${d}</span>`);
    return `<div><div class="row" style="margin-bottom:8px"><b class="grow">December 2026</b><span class="btn ghost sm icon" style="width:24px;height:24px">${I("chevL", 14)}</span><span class="btn ghost sm icon" style="width:24px;height:24px">${I("chevR", 14)}</span></div><div class="k-cal">${head}${cells.join("")}</div></div>`;
  };

  // ---- generated pictures (stand-ins for images made in Studio) ----
  const trees = (y, n, h, col, op, seed) => {
    let s = "";
    for (let i = 0; i < n; i++) {
      const x = (i * 160) / (n - 1) + ((i * seed) % 7) - 3, th = h * (0.75 + ((i * 37 + seed) % 10) / 22);
      s += `<path d="M${x} ${y - th} L${x - th * 0.32} ${y} L${x + th * 0.32} ${y}Z" fill="${col}" opacity="${op}"/>`;
    }
    return s;
  };
  const ART = [
    // 0 sunrise mountains
    () => `<defs><linearGradient id="g0" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b2a5c"/><stop offset=".55" stop-color="#c46a5a"/><stop offset="1" stop-color="#f2b46b"/></linearGradient></defs><rect width="160" height="120" fill="url(#g0)"/><circle cx="104" cy="68" r="15" fill="#ffd9a0" opacity=".92"/><path d="M0 84 L30 56 L52 74 L80 46 L112 78 L136 60 L160 76 V120 H0Z" fill="#5a3a5e"/><path d="M0 97 L24 83 L50 95 L78 77 L108 97 L140 85 L160 93 V120 H0Z" fill="#3a2744"/><path d="M0 110 L40 100 L90 112 L130 102 L160 108 V120 H0Z" fill="#22172a"/>`,
    // 1 misty pines
    () => `<defs><linearGradient id="g1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#cfd9d4"/><stop offset="1" stop-color="#8fa5a0"/></linearGradient></defs><rect width="160" height="120" fill="url(#g1)"/><circle cx="118" cy="34" r="12" fill="#f4efe0" opacity=".8"/>${trees(70, 14, 26, "#6f8a86", 0.55, 3)}${trees(92, 12, 34, "#4b6662", 0.75, 5)}${trees(122, 10, 46, "#2c403e", 0.95, 2)}`,
    // 2 neon city at night
    () => { let b = ""; const hs = [52, 70, 40, 84, 60, 46, 76, 58, 66, 44]; hs.forEach((h, i) => { const x = i * 16; b += `<rect x="${x + 1}" y="${92 - h}" width="14" height="${h}" fill="${i % 2 ? "#171b33" : "#1d2140"}"/>`; for (let r = 0; r < h / 9 - 1; r++) for (let c = 0; c < 3; c++) if ((i * 7 + r * 3 + c) % 4 === 0) b += `<rect x="${x + 3 + c * 4}" y="${96 - h + r * 9}" width="2" height="3" fill="${(i + r) % 3 ? "#f5c86b" : "#7fd3ff"}" opacity=".85"/>`; }); return `<defs><linearGradient id="g2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0d0f22"/><stop offset=".8" stop-color="#3a1d4a"/></linearGradient></defs><rect width="160" height="120" fill="url(#g2)"/><ellipse cx="80" cy="92" rx="90" ry="20" fill="#ff5fa2" opacity=".22"/>${b}<rect y="92" width="160" height="28" fill="#0c0d1c"/><rect x="0" y="96" width="160" height="2" fill="#ff5fa2" opacity=".35"/><rect x="20" y="104" width="120" height="1.5" fill="#7fd3ff" opacity=".25"/>`; },
    // 3 dunes at dusk
    () => `<defs><linearGradient id="g3" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e9a77a"/><stop offset="1" stop-color="#f6d3a2"/></linearGradient></defs><rect width="160" height="120" fill="url(#g3)"/><circle cx="46" cy="52" r="13" fill="#fff3d6"/><path d="M0 78 C40 60 70 64 100 76 S150 70 160 66 V120 H0Z" fill="#d18a52"/><path d="M0 96 C30 80 70 84 110 98 S150 92 160 88 V120 H0Z" fill="#b2683a"/><path d="M0 112 C50 100 100 104 160 110 V120 H0Z" fill="#7d4226"/>`,
    // 4 lake cabin, winter
    () => `<defs><linearGradient id="g4" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b5c9dc"/><stop offset="1" stop-color="#e9eff5"/></linearGradient></defs><rect width="160" height="120" fill="url(#g4)"/><path d="M0 64 L40 44 L76 60 L118 38 L160 58 V80 H0Z" fill="#f4f7fa"/>${trees(78, 9, 22, "#35504f", 0.9, 4)}<rect x="62" y="62" width="26" height="16" fill="#7a4a32"/><path d="M58 63 L75 52 L92 63Z" fill="#3a2a26"/><rect x="72" y="68" width="6" height="10" fill="#f3c66b"/><rect y="80" width="160" height="40" fill="#8fb0c8"/><rect x="62" y="82" width="26" height="10" fill="#7a4a32" opacity=".3"/><path d="M10 96h40M90 104h50M30 112h30" stroke="#d6e3ee" stroke-width="1.5" opacity=".6"/>`,
    // 5 orbit station
    () => { let s = ""; for (let i = 0; i < 40; i++) s += `<circle cx="${(i * 53) % 160}" cy="${(i * 29) % 80}" r="${i % 5 ? 0.6 : 1.1}" fill="#fff" opacity="${0.4 + (i % 4) / 6}"/>`; return `<defs><linearGradient id="g5" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4f6fc7"/><stop offset="1" stop-color="#16204a"/></linearGradient></defs><rect width="160" height="120" fill="#080812"/>${s}<circle cx="130" cy="130" r="70" fill="url(#g5)"/><ellipse cx="130" cy="122" rx="92" ry="16" fill="none" stroke="#b49cfb" stroke-width="1.5" opacity=".55" transform="rotate(-12 130 122)"/><rect x="40" y="38" width="22" height="6" rx="2" fill="#c9cbd6"/><rect x="34" y="30" width="4" height="22" fill="#6f84c9"/><rect x="64" y="30" width="4" height="22" fill="#6f84c9"/><circle cx="51" cy="41" r="2" fill="#ffd36b"/>`; },
    // 6 lavender field
    () => { let r = ""; for (let i = -6; i <= 6; i++) r += `<path d="M80 62 L${80 + i * 34} 120 L${80 + i * 34 + 16} 120Z" fill="${i % 2 ? "#7a52a8" : "#9b72c6"}"/>`; return `<defs><linearGradient id="g6" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6c9a8"/><stop offset="1" stop-color="#c58ab7"/></linearGradient></defs><rect width="160" height="120" fill="url(#g6)"/><circle cx="80" cy="56" r="14" fill="#fff0d0" opacity=".9"/><rect y="60" width="160" height="60" fill="#5f3f88"/>${r}<path d="M0 62 Q80 56 160 62 V66 H0Z" fill="#4b3170"/>`; },
    // 7 ocean waves
    () => `<defs><linearGradient id="g7" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2f78a6"/><stop offset="1" stop-color="#0f2f4c"/></linearGradient></defs><rect width="160" height="120" fill="#d7e7ef"/><rect y="50" width="160" height="70" fill="url(#g7)"/><path d="M0 62 C20 56 30 66 50 60 S90 54 110 60 S140 66 160 58" stroke="#e8f4fa" stroke-width="2" fill="none" opacity=".75"/><path d="M0 82 C25 74 40 88 65 80 S105 72 125 82 S150 86 160 78" stroke="#e8f4fa" stroke-width="2.5" fill="none" opacity=".6"/><path d="M0 104 C30 94 50 110 80 100 S130 92 160 102" stroke="#e8f4fa" stroke-width="3" fill="none" opacity=".5"/><circle cx="122" cy="26" r="10" fill="#fff6dc"/>`,
    // 8 reading nook, watercolor
    () => `<rect width="160" height="120" fill="#e9dcc8"/><rect y="88" width="160" height="32" fill="#cdae86"/><rect x="96" y="14" width="46" height="56" rx="2" fill="#fbf4e0" stroke="#d6c2a0" stroke-width="2"/><path d="M119 14v56M96 42h46" stroke="#d6c2a0" stroke-width="2"/><path d="M96 70 L70 120 L150 120 L142 70Z" fill="#fff8e6" opacity=".35"/><rect x="28" y="48" width="56" height="44" rx="13" fill="#6a4cae"/><rect x="24" y="76" width="64" height="20" rx="7" fill="#7c5ec2"/><rect x="16" y="66" width="15" height="32" rx="7" fill="#5c419c"/><rect x="81" y="66" width="15" height="32" rx="7" fill="#5c419c"/><rect x="26" y="96" width="4" height="8" fill="#5a3d2a"/><rect x="82" y="96" width="4" height="8" fill="#5a3d2a"/><rect x="40" y="58" width="16" height="12" rx="4" fill="#d8c6f2" opacity=".8"/><rect x="104" y="80" width="18" height="24" rx="2" fill="#8a6142"/><path d="M113 80 V60 M106 60 h14 l-3 -10 h-8z" stroke="#5a4636" stroke-width="2" fill="#f3d38b"/>`,
  ];
  const art = (k, o = {}) => `<svg class="k-art" viewBox="0 0 160 120" preserveAspectRatio="xMidYMid slice" style="${o.style ?? ""}">${ART[k % ART.length]()}</svg>`;
  const thumb = (k, w, h, o = {}) => `<span class="k-thumb" style="width:${w}px;height:${h}px;${o.style ?? ""}">${art(k)}</span>`;

  // ---- waveform ----
  const wave = (seed, n, o = {}) => {
    const w = o.w ?? n * 4, h = o.h ?? 32, bw = w / n, played = o.played ?? 0;
    let s = "";
    for (let i = 0; i < n; i++) {
      const v = 0.18 + 0.82 * Math.abs(Math.sin(i * 0.37 + seed) * Math.cos(i * 0.11 + seed * 1.7));
      const bh = Math.max(2, v * h);
      s += `<rect x="${(i * bw).toFixed(1)}" y="${((h - bh) / 2).toFixed(1)}" width="${Math.max(1, bw - 1.4).toFixed(1)}" height="${bh.toFixed(1)}" rx="1" fill="${i / n < played ? (o.c ?? "#b49cfb") : "#3a3a3a"}"/>`;
    }
    return `<svg class="k-wave" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${s}</svg>`;
  };

  // ---- charts (single series in the accent; categorical slots from the dataviz validator) ----
  const niceMax = (v) => { const p = Math.pow(10, Math.floor(Math.log10(v))); const m = v / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p; };
  const topRound = (x, y, w, h, r) => (h <= 0 ? "" : `M${x} ${y + h}V${y + Math.min(r, h)}Q${x} ${y} ${x + Math.min(r, w / 2)} ${y}H${x + w - Math.min(r, w / 2)}Q${x + w} ${y} ${x + w} ${y + Math.min(r, h)}V${y + h}Z`);
  const bars = (o) => {
    const w = o.w, h = o.h, pl = o.pl ?? 40, pb = o.pb ?? 22, pt = 8, pr = 4;
    const series = o.series ?? [{ v: o.values, c: o.color ?? "#8b5cf6" }];
    const n = series[0].v.length;
    const totals = Array.from({ length: n }, (_, i) => series.reduce((a, s) => a + (s.v[i] ?? 0), 0));
    const max = o.max ?? niceMax(Math.max(...totals, ...(o.ghost ?? [0])));
    const ph = h - pt - pb, pw = w - pl - pr, slot = pw / n, bw = Math.max(3, slot * (o.fill ?? 0.62));
    const y = (v) => pt + ph - (v / max) * ph;
    let g = "";
    const ticks = o.ticks ?? 4;
    for (let t = 0; t <= ticks; t++) { const v = (max / ticks) * t, yy = y(v); g += `<line x1="${pl}" x2="${w - pr}" y1="${yy}" y2="${yy}" stroke="${t ? "#222" : "#333"}" stroke-width="1"/><text x="${pl - 8}" y="${yy + 3.5}" text-anchor="end" font-size="10.5" fill="#7a7a7a">${o.fmt ? o.fmt(v) : v}</text>`; }
    let b = "";
    for (let i = 0; i < n; i++) {
      const x = pl + slot * i + (slot - bw) / 2;
      if (o.ghost && o.ghost[i]) { const gy = y(o.ghost[i]); b += `<path d="${topRound(x, gy, bw, pt + ph - gy, 3)}" fill="none" stroke="#4a3d73" stroke-dasharray="3 3"/>`; }
      let acc = 0;
      series.forEach((s, si) => {
        const v = s.v[i] ?? 0; if (!v) return;
        const y0 = y(acc + v), y1 = y(acc), top = si === series.length - 1 || series.slice(si + 1).every((q) => !(q.v[i] ?? 0));
        const hh = y1 - y0 - (acc > 0 ? 2 : 0);
        b += top ? `<path d="${topRound(x, y0, bw, hh, 3)}" fill="${s.c}" opacity="${o.hl != null && o.hl !== i ? 0.55 : 1}"/>` : `<rect x="${x}" y="${y0}" width="${bw}" height="${Math.max(0, hh)}" fill="${s.c}" opacity="${o.hl != null && o.hl !== i ? 0.55 : 1}"/>`;
        acc += v;
      });
      if (o.labels && o.labels[i] !== "") b += `<text x="${x + bw / 2}" y="${h - 6}" text-anchor="middle" font-size="10.5" fill="#7a7a7a">${o.labels[i] ?? ""}</text>`;
    }
    return `<svg class="k-chart" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${g}${b}</svg>`;
  };
  const spark = (vals, w, h, c = "#b49cfb", o = {}) => {
    const max = Math.max(...vals) * 1.08, min = o.min ?? 0;
    const pts = vals.map((v, i) => [(i / (vals.length - 1)) * (w - 4) + 2, h - 3 - ((v - min) / (max - min)) * (h - 8)]);
    const d = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join("");
    return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><path d="${d}L${w - 2} ${h}L2 ${h}Z" fill="${c}" opacity=".10"/><path d="${d}" fill="none" stroke="${c}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${pts.at(-1)[0]}" cy="${pts.at(-1)[1]}" r="3" fill="${c}"/></svg>`;
  };
  const heat = (rows, o = {}) => {
    // rows: 7 arrays of 24 values 0..1 ; one hue (violet) light -> dark on the dark surface
    const cs = o.cs ?? 14, gap = 3, lw = 30;
    const ramp = ["#1d1b24", "#2d2547", "#46367a", "#6a4fb8", "#9a7ff0", "#c7b6fb"];
    let s = "";
    rows.forEach((r, ri) => {
      s += `<text x="0" y="${ri * (cs + gap) + cs - 3}" font-size="10" fill="#7a7a7a">${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][ri]}</text>`;
      r.forEach((v, ci) => { s += `<rect x="${lw + ci * (cs + gap)}" y="${ri * (cs + gap)}" width="${cs}" height="${cs}" rx="3" fill="${ramp[Math.min(5, Math.round(v * 5))]}"/>`; });
    });
    [0, 6, 12, 18].forEach((hh) => { s += `<text x="${lw + hh * (cs + gap)}" y="${7 * (cs + gap) + 10}" font-size="10" fill="#7a7a7a">${hh === 0 ? "12a" : hh === 12 ? "12p" : hh < 12 ? hh + "a" : hh - 12 + "p"}</text>`; });
    const w = lw + 24 * (cs + gap), h = 7 * (cs + gap) + 14;
    return `<svg class="k-chart" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${s}</svg>`;
  };
  const ring = (pct, size = 64, o = {}) => {
    const r = size / 2 - 5, c = 2 * Math.PI * r;
    return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="#262626" stroke-width="6"/><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${o.c ?? "#8b5cf6"}" stroke-width="6" stroke-linecap="round" stroke-dasharray="${(c * pct) / 100} ${c}" transform="rotate(-90 ${size / 2} ${size / 2})"/>${o.label ? `<text x="50%" y="50%" dy="4.5" text-anchor="middle" font-size="${o.fs ?? 13}" font-weight="700" fill="#ededed">${o.label}</text>` : ""}</svg>`;
  };
  const paper = (lines, o = {}) => `<div class="k-paper" style="${o.style ?? ""}">${lines.map((l) => `<i class="${l.c ?? ""}" style="${l.w ? `width:${l.w}%` : ""}"></i>`).join("")}</div>`;

  // ---- the side panel (same in every image) ----
  const CHATS = [["Godot for app development", "ChatGPT"], ["Git command not recognized", "Claude"], ["Weekly usage report", "Claude"], ["Trip ideas for spring", "Gemini"], ["Banana picture test", "ChatGPT"], ["Regex for phone numbers", "Claude"], ["Budget spreadsheet formulas", "Gemini"]];
  const sidebar = () => `<aside class="side">
    <div class="topicons"><span class="logo-img" role="img" aria-label="Omnex"></span><b class="brandname">Omnex</b><span class="sp"></span><div class="icsw"><button class="sw" title="Chat">${I("chat")}</button><button class="sw" title="Code">${I("code")}</button></div></div>
    <button class="menubtn big">${I("menu", 22)}<span>Menu</span><em class="mb-need">3</em>${I("chevD", 16)}</button>
    <div class="acts"><button class="row-a">${I("plus")}<span>New chat</span><kbd>Ctrl N</kbd></button><button class="row-a">${I("search")}<span>Search chats</span><kbd>Ctrl K</kbd></button></div>
    <div class="list"><div class="cap row">Pinned${I("chevD", 12)}</div><button class="crow">${I("star", 14)}<span>Weekly planning</span></button>
    <div class="cap row">Recents${I("chevD", 12)}</div>${CHATS.map(([t, m]) => `<button class="crow"><span>${t}</span><small class="cm-m">${m}</small></button>`).join("")}<button class="crow viewall">View all</button></div>
    <div class="acct"><span class="av">A</span><span class="acn"><b>Alex</b><small>Claude 5h 38% · week 61%</small></span><button class="ib sm" title="Notifications">${I("bell", 15)}</button></div>
  </aside>`;
  const shell = (pageHtml) => `<div class="shell">${sidebar()}${pageHtml}</div>`;

  // ---- layout check, used by render.mjs ----
  window.QA = () => {
    const out = [];
    const pg = document.querySelector(".pg");
    if (!pg) return ["no page"];
    const pr = pg.getBoundingClientRect();
    const name = (el) => (el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : el.tagName.toLowerCase()) + ` "${(el.textContent || "").trim().slice(0, 40)}"`;
    for (const el of pg.querySelectorAll("*")) {
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden") continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      if (el.closest("svg") && el.tagName.toLowerCase() !== "svg") continue;
      if (r.right > pr.right + 1 || r.bottom > pr.bottom + 1) { if (!el.closest(".k-fab")) out.push(`past page edge: ${name(el)} (${Math.round(r.right)},${Math.round(r.bottom)})`); continue; }
      const clipX = cs.overflowX !== "visible" && el.scrollWidth > el.clientWidth + 1;
      const clipY = cs.overflowY !== "visible" && el.scrollHeight > el.clientHeight + 2;
      if (clipX && cs.textOverflow !== "ellipsis" && el.children.length === 0) out.push(`text clipped (x): ${name(el)}`);
      if (clipX && cs.textOverflow === "ellipsis") out.push(`ellipsis: ${name(el)}`);
      if (clipY && !el.closest("[data-clipok], .k-fade")) out.push(`content cut (y) by ${Math.round(el.scrollHeight - el.clientHeight)}px: ${name(el)}`);
    }
    // children that spill out of their card, column card or timeline box
    for (const box of pg.querySelectorAll(".k-card, .l6-k, .bx, .l2-it, .k-stat")) {
      const br = box.getBoundingClientRect();
      for (const el of box.querySelectorAll("*")) {
        if (el.closest("svg") && el.tagName.toLowerCase() !== "svg") continue;
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        if (r.bottom > br.bottom + 1 || r.right > br.right + 1) { out.push(`spills out of ${box.className.split(" ")[0]}: ${name(el)}`); break; }
      }
    }
    const pri = pg.querySelectorAll(".btn.pri").length;
    if (pri > 1) out.push(`${pri} primary buttons (want one)`);
    return [...new Set(out)];
  };

  window.K = { esc, I, P, RAW, prov, pvDot, btn, chip, badge, dot, tone, meter, mrow, toggle, check, radio, search, select, seg, tabs, stat, stats, cap, card, sec, kv, field, input, area, slider, table, ib, av, kbd, hdr, cal, art, thumb, wave, bars, spark, heat, ring, paper, shell, niceMax };
  window.PAGES = {};
})();
