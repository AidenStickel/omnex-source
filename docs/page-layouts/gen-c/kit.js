// gen-c shared kit: icons, provider marks, small UI pieces and the Omnex shell (look 7 Split Panel,
// big Menu button). Pages (pages/*.js) build their page area from these and layouts.js.
(() => {
  // ---- line icons (24 grid, Carbon style; most come from docs/code-page-looks/app.js) ----
  const P = {
    menu: "M4 6h16M4 12h16M4 18h16", chevL: "M15 18l-6-6 6-6", chevR: "M9 18l6-6-6-6", chevD: "M6 9l6 6 6-6", chevU: "M18 15l-6-6-6 6",
    plus: "M12 5v14M5 12h14", check: "M5 12l5 5 9-10", x: "M6 6l12 12M18 6L6 18", chat: "M4 5h16v11H9l-5 4z",
    code: "M8 8l-4 4 4 4M16 8l4 4-4 4M14 5l-4 14", folder: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
    pin: "M12 17v5M8 3h8l-1 6 3 3H6l3-3z", inbox: "M3 13l3-8h12l3 8v6H3zM3 13h5l1 3h6l1-3h5", docs: "M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5",
    auto: "M4 12a8 8 0 0 1 14-5l2 2M20 12a8 8 0 0 1-14 5l-2-2M20 4v5h-5M4 20v-5h5", usage: "M4 20V10M10 20V4M16 20v-7M22 20H2",
    plug: "M9 2v6M15 2v6M7 8h10v4a5 5 0 0 1-10 0zM12 17v5", installs: "M12 3v12M7 10l5 5 5-5M4 21h16",
    sparkle: "M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z", roadmap: "M4 21V4l8 3 8-3v14l-8 3-8-3M12 7v14", terminal: "M4 6l5 5-5 5M11 18h9",
    diff: "M8 4v16M16 4v16M4 8h8M12 16h8", play: "M7 4l12 8-12 8z", exp: "M12 21V9M7 14l5-5 5 5M5 3h14", imp: "M12 3v12M7 10l5 5 5-5M5 21h14",
    star: "M12 3l2.8 5.8 6.2.9-4.5 4.4 1 6.2L12 17.4 6.5 20.3l1-6.2L3 9.7l6.2-.9z", bell: "M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4",
    back: "M19 12H5M11 18l-6-6 6-6", fwd: "M5 12h14M13 6l6 6-6 6", up: "M12 19V5M5 12l7-7 7 7",
    refresh: "M20 11a8 8 0 0 0-14.9-3M4 4v4h4M4 13a8 8 0 0 0 14.9 3M20 20v-4h-4", external: "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
    shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z", thermo: "M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0z", trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
    filter: "M4 5h16l-6 7v6l-4 2v-8z", sort: "M7 4v16M4 17l3 3 3-3M17 20V4M14 7l3-3 3 3", listv: "M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01",
    bolt: "M13 2L4 14h7l-1 8 9-12h-7z", pkg: "M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5",
    puzzle: "M10 4a2 2 0 0 1 4 0v2h4v4h-2a2 2 0 0 0 0 4h2v4h-4v-2a2 2 0 0 0-4 0v2H6v-4h2a2 2 0 0 0 0-4H6V6h4z",
    heart: "M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z", hash: "M5 9h14M5 15h14M10 4L8 20M16 4l-2 16",
    cloud: "M7 18a4 4 0 0 1-.5-8A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9z", edit: "M4 20h4L19 9l-4-4L4 16zM14 6l4 4",
    tag: "M3 12V4h8l10 10-8 8zM7.5 7.5h.01", activity: "M3 12h4l3-8 4 16 3-8h4", layers: "M12 3l9 5-9 5-9-5zM3 13l9 5 9-5",
    link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1", gauge: "M4 18a8 8 0 1 1 16 0M12 18l4-6",
    flag: "M5 21V4h11l-2 4 2 4H5", book: "M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 21V5", pause: "M8 5v14M16 5v14", stop: "M6 6h12v12H6z",
    bug: "M8 9h8v6a4 4 0 0 1-8 0zM12 9V5M9 5l1.5 2M15 5l-1.5 2M4 12h4M16 12h4M5 18l3-2M19 18l-3-2M5 6l3 2M19 6l-3 2",
    gift: "M4 10h16v10H4zM2 7h20v3H2zM12 7v13M12 7c-2-4-6-4-6-1 0 1 2 1 6 1zM12 7c2-4 6-4 6-1 0 1-2 1-6 1z", undo: "M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3",
    split: "M4 4h16v16H4zM4 12h16", eye2: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z",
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
    settings: '<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="9" cy="6" r="2" fill="var(--icbg, #111)"/><circle cx="15" cy="12" r="2" fill="var(--icbg, #111)"/><circle cx="8" cy="18" r="2" fill="var(--icbg, #111)"/>',
    branch: '<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="7" r="2"/><path d="M6 7v10M18 9c0 5-6 4-12 8"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3"/>',
    worktree: '<rect x="3" y="4" width="8" height="7" rx="1"/><rect x="13" y="13" width="8" height="7" rx="1"/><path d="M7 11v4a2 2 0 0 0 2 2h4"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h9"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    cpu: '<rect x="6" y="6" width="12" height="12" rx="2"/><rect x="9.5" y="9.5" width="5" height="5" rx=".5"/><path d="M9 2.5v3.5M15 2.5v3.5M9 18v3.5M15 18v3.5M2.5 9h3.5M2.5 15h3.5M18 9h3.5M18 15h3.5"/>',
    memory: '<rect x="3" y="7" width="18" height="10" rx="1.5"/><path d="M7 10v4M11 10v4M15 10v4M6 17v3M10 17v3M14 17v3M18 17v3"/>',
    gpu: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="9" cy="12" r="3"/><circle cx="16.5" cy="12" r="1.5"/>',
    phone: '<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 18h2"/>',
    monitor: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
    palette: '<path d="M12 3a9 9 0 0 0 0 18c1 0 1.5-.8 1.5-1.5 0-1.2-1-1.5-1-2.5 0-.8.7-1.5 1.5-1.5H16a5 5 0 0 0 5-5c0-4.1-4-7.5-9-7.5z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10.5" cy="7" r="1"/><circle cx="15.5" cy="8" r="1"/>',
    alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18h.01"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>',
    okc: '<circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/>',
    xc: '<circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/>',
    db: '<ellipse cx="12" cy="5.5" rx="8" ry="3"/><path d="M4 5.5v13c0 1.7 3.6 3 8 3s8-1.3 8-3v-13M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
    cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    server: '<rect x="4" y="4" width="16" height="7" rx="1.5"/><rect x="4" y="13" width="16" height="7" rx="1.5"/><path d="M8 7.5h.01M8 16.5h.01"/>',
    sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
    mcp: '<circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.3 11l7.4-3.8M8.3 13l7.4 3.8"/>',
  };
  const I = (n, s = 16, extra = "") => `<svg class="i ${extra}" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${RAW[n] ?? `<path d="${P[n] ?? ""}"/>`}</svg>`;
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  // ---- provider marks (src/components/ProviderIcon.tsx: colored discs with a white mark) ----
  const mono = (t, s = 12) => `<text x="16" y="16.5" text-anchor="middle" dominant-baseline="central" font-size="${s}" font-weight="700" font-family="Segoe UI, system-ui, sans-serif" fill="currentColor">${t}</text>`;
  const D = {
    starburst: `<g stroke="currentColor" stroke-width="2.4" stroke-linecap="round">${[0, 45, 90, 135].map((a) => `<line x1="16" y1="8" x2="16" y2="24" transform="rotate(${a} 16 16)"/>`).join("")}</g>`,
    knot: `<g fill="none" stroke="currentColor" stroke-width="1.9">${[0, 60, 120].map((a) => `<rect x="11.5" y="7.5" width="9" height="17" rx="4.5" transform="rotate(${a} 16 16)"/>`).join("")}</g>`,
    fourStar: `<path d="M16 6 C17 13 19 15 26 16 C19 17 17 19 16 26 C15 19 13 17 6 16 C13 15 15 13 16 6 Z" fill="currentColor"/>`,
    llama: `<g fill="currentColor"><rect x="10.5" y="6" width="3.6" height="9" rx="1.8"/><rect x="17.9" y="6" width="3.6" height="9" rx="1.8"/><rect x="9" y="12" width="14" height="14" rx="7"/><circle cx="13.2" cy="18" r="1.3" fill="var(--pi-bg)"/><circle cx="18.8" cy="18" r="1.3" fill="var(--pi-bg)"/></g>`,
    pixelM: `<g fill="currentColor">${[[8, 9], [21, 9], [8, 13], [12, 13], [17, 13], [21, 13], [8, 17], [14.5, 17], [21, 17], [8, 21], [21, 21]].map(([x, y]) => `<rect x="${x}" y="${y}" width="3.4" height="3.4" rx=".6"/>`).join("")}</g>`,
    route: `<g fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 16 H13 C16 16 16 10 20 10 H24"/><path d="M13 16 C16 16 16 22 20 22 H24"/><path d="M21.5 7.5 L24 10 L21.5 12.5 M21.5 19.5 L24 22 L21.5 24.5"/></g>`,
    wave: `<g fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M7 18 C10 12 15 11 19 14 C21 15.5 23 15 25 12"/><path d="M9 22 C13 24 19 24 23 20"/></g>`,
    flask: `<g fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round"><path d="M13 7 H19 M14 7 V13 L8.5 23 C8 24 8.7 25 9.8 25 H22.2 C23.3 25 24 24 23.5 23 L18 13 V7"/><path d="M11 19.5 H21"/></g>`,
    server: `<g fill="none" stroke="currentColor" stroke-width="1.9"><rect x="8" y="8" width="16" height="6.5" rx="1.8"/><rect x="8" y="17.5" width="16" height="6.5" rx="1.8"/><circle cx="12" cy="11.25" r=".9" fill="currentColor"/><circle cx="12" cy="20.75" r=".9" fill="currentColor"/></g>`,
    sync: `<g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 13 A7.5 7.5 0 0 0 9.6 11.4"/><path d="M9 19 A7.5 7.5 0 0 0 22.4 20.6"/><path d="M23.5 8.5 V13 H19 M8.5 23.5 V19 H13"/></g>`,
    dotGrid: `<g fill="currentColor">${[9, 16, 23].flatMap((x) => [9, 16, 23].map((y) => `<circle cx="${x}" cy="${y}" r="2.3" opacity="${y === 9 ? 0.45 : 1}"/>`)).join("")}</g>`,
    branch: `<g stroke="currentColor" stroke-width="2.4" fill="none" stroke-linecap="round"><line x1="11" y1="8" x2="11" y2="24"/><path d="M21 11 C21 17 11 15 11 20"/><circle cx="11" cy="8" r="2.2" fill="currentColor"/><circle cx="11" cy="24" r="2.2" fill="currentColor"/><circle cx="21" cy="10" r="2.2" fill="currentColor"/></g>`,
    boxes: `<g fill="currentColor">${[[7, 16], [12.5, 16], [18, 16], [12.5, 10.5], [18, 10.5]].map(([x, y]) => `<rect x="${x}" y="${y}" width="4.6" height="4.6" rx=".8"/>`).join("")}<path d="M6 22 H26 C25 25 21 27 16 27 C10 27 7 25 6 22 Z" opacity=".9"/></g>`,
    globe: `<g stroke="currentColor" stroke-width="2" fill="none"><circle cx="16" cy="16" r="9"/><ellipse cx="16" cy="16" rx="4" ry="9"/><line x1="7" y1="16" x2="25" y2="16"/></g>`,
    phone: `<g stroke="currentColor" stroke-width="2.2" fill="none" stroke-linejoin="round"><rect x="10.5" y="6" width="11" height="20" rx="2.6"/><line x1="14.5" y1="22.5" x2="17.5" y2="22.5" stroke-linecap="round"/></g>`,
    mcp: `<g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="10" cy="16" r="3"/><circle cx="22" cy="10" r="3"/><circle cx="22" cy="22" r="3"/><path d="M12.7 14.6l6.6-3.2M12.7 17.4l6.6 3.2"/></g>`,
    wave2: `<g fill="currentColor"><rect x="9" y="9" width="3.4" height="14" rx="1.2"/><rect x="19.6" y="9" width="3.4" height="14" rx="1.2"/></g>`,
    folder: `<path d="M8 11a1.6 1.6 0 0 1 1.6-1.6h4l2 2H22.4A1.6 1.6 0 0 1 24 13v7.4a1.6 1.6 0 0 1-1.6 1.6H9.6A1.6 1.6 0 0 1 8 20.4z" fill="none" stroke="currentColor" stroke-width="2"/>`,
  };
  const MARKS = {
    anthropic: ["#d97757", D.starburst], "claude-cli": ["#d97757", D.starburst], openai: ["#1f1f24", D.knot], "codex-cli": ["#1f1f24", D.knot],
    gemini: ["#4a72e8", D.fourStar], "gemini-cli": ["#4a72e8", D.fourStar], omniroute: ["#087f8c", D.route], ollama: ["#3b3b40", D.llama],
    lmstudio: ["#5b4bdb", mono("LM", 11)], openrouter: ["#6467f2", D.route], mistral: ["#f2621f", D.pixelM], deepseek: ["#4d6bfe", D.wave],
    groq: ["#f55036", mono("gq", 12)], xai: ["#111114", mono("x", 16)], llamacpp: ["#3b3b40", mono("cpp", 10)], jan: ["#2b2f3a", mono("J", 15)],
    gpt4all: ["#2f5d50", mono("4A", 11)], "local-openai": ["#3b3b40", D.server], slack: ["#4a154b", mono("#", 16)], mock: ["#212121", D.flask, "#8f8f8f"],
    "sync-server": ["#8b5cf6", D.server], "session-sync": ["#2a2140", D.sync, "#b49cfb"], tailscale: ["#242424", D.dotGrid], git: ["#e4572e", D.branch],
    node: ["#3c873a", mono("JS", 11)], docker: ["#1d63ed", D.boxes], webview2: ["#0f6cbd", D.globe], "omnex-mobile": ["#8b3dff", D.phone],
    github: ["#24292f", D.branch], notion: ["#2b2b2b", mono("N", 15)], linear: ["#5e6ad2", mono("L", 15)], fetch: ["#2d4a6b", D.globe], files: ["#3b3b40", D.folder],
    custom: ["#2a2a2a", D.mcp, "#b49cfb"], elevenlabs: ["#1a1a1a", D.wave2], huggingface: ["#3a3220", mono("HF", 11), "#ffd21e"],
  };
  const PI = (id, s = 32, live = null) => {
    const m = MARKS[id] ?? ["#3b3b40", mono(String(id).slice(0, 2).toUpperCase(), 11)];
    const dot = live === null ? "" : `<i class="x-pidot ${live === true ? "ok" : live === "warn" ? "warn" : "off"}"></i>`;
    return `<span class="x-pi" style="width:${s}px;height:${s}px;background:${m[0]};color:${m[2] ?? "#fff"};--pi-bg:${m[0]}"><svg viewBox="0 0 32 32" width="${Math.round(s * 0.72)}" height="${Math.round(s * 0.72)}">${m[1]}</svg>${dot}</span>`;
  };
  // Model tile (AiModelsPage Tile: a gradient square with the first letter). Toned down a little for Carbon.
  const MT = (name, s = 34) => {
    const hue = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 3);
    return `<span class="x-mt" style="width:${s}px;height:${s}px;font-size:${Math.round(s * 0.44)}px;background:linear-gradient(135deg, hsl(${hue} 42% 58%), hsl(${(hue + 100) % 360} 36% 38%))">${esc(name[0].toUpperCase())}</span>`;
  };

  // ---- small pieces ----
  const btn = (label, o = {}) => `<span class="btn ${o.pri ? "pri" : ""} ${o.sm ? "sm" : ""} ${o.ghost ? "x-ghost" : ""} ${o.danger ? "x-danger" : ""} ${o.cls ?? ""}">${o.icon ? I(o.icon, o.sm ? 13 : 14) : ""}${label}${o.chev ? I("chevD", 13) : ""}</span>`;
  const iconBtn = (icon, o = {}) => `<span class="x-ib ${o.on ? "on" : ""}" title="${o.title ?? ""}">${I(icon, o.s ?? 16)}</span>`;
  const chip = (label, o = {}) => `<span class="x-chip ${o.on ? "on" : ""} ${o.dashed ? "dashed" : ""}">${o.icon ? I(o.icon, 13) : ""}${label}${o.count != null ? `<em>${o.count}</em>` : ""}${o.x ? I("x", 12, "x-chipx") : ""}${o.chev ? I("chevD", 12) : ""}</span>`;
  const badge = (t, tone = "") => `<span class="x-b ${tone}">${t}</span>`;
  const dot = (tone = "") => `<i class="x-dot ${tone}"></i>`;
  const tog = (on) => `<span class="x-sw ${on ? "on" : ""}"></span>`;
  const cb = (on) => `<span class="x-cb ${on ? "on" : ""}">${on ? I("check", 11) : ""}</span>`;
  const rd = (on) => `<span class="x-rd ${on ? "on" : ""}"></span>`;
  const seg = (opts, active, o = {}) => `<span class="x-seg ${o.cls ?? ""}">${opts.map((x) => `<span class="${x === active ? "on" : ""}">${x}</span>`).join("")}</span>`;
  const input = (ph, o = {}) => `<span class="x-in ${o.cls ?? ""}" ${o.w ? `style="width:${o.w}px"` : ""}>${o.icon === false ? "" : I(o.icon ?? "search", 14)}<span class="${o.value ? "v" : ""} ${o.mono ? "mono" : ""}">${o.value ?? ph}</span>${o.kbd ? `<kbd>${o.kbd}</kbd>` : ""}</span>`;
  const sel = (label, o = {}) => `<span class="x-sel ${o.cls ?? ""}" ${o.w ? `style="width:${o.w}px"` : ""}>${o.icon ? I(o.icon, 14) : ""}<span>${label}</span>${I("chevD", 13)}</span>`;
  const meter = (pct, tone = "") => `<span class="x-meter ${tone}"><i style="width:${Math.max(0, Math.min(100, pct))}%"></i></span>`;
  const kv = (rows, o = {}) => `<dl class="x-kv ${o.cls ?? ""}" ${o.w ? `style="grid-template-columns:${o.w}px 1fr"` : ""}>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>`;
  const h3 = (t, right = "") => `<div class="x-h3"><span>${t}</span>${right ? `<span class="x-h3r">${right}</span>` : ""}</div>`;
  const link = (t) => `<span class="x-link">${t}</span>`;
  const tone = (t, s) => `<span class="t-${t}">${s}</span>`;
  const stat = (v, l, o = {}) => `<div class="x-stat"><span class="x-statl">${o.icon ? I(o.icon, 13) : ""}${l}</span><b>${v}</b>${o.sub ? `<small class="${o.subTone ? "t-" + o.subTone : ""}">${o.sub}</small>` : ""}${o.meter != null ? meter(o.meter, o.meterTone ?? "") : ""}</div>`;
  const ring = (pct, size = 120, stroke = 10, label = "", sub = "") => {
    const r = (size - stroke) / 2, c = 2 * Math.PI * r;
    return `<span class="x-ring" style="width:${size}px;height:${size}px"><svg width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke="#262626" stroke-width="${stroke}" fill="none"/><circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke="var(--accent-soft)" stroke-width="${stroke}" fill="none" stroke-linecap="round" stroke-dasharray="${(c * pct) / 100} ${c}" transform="rotate(-90 ${size / 2} ${size / 2})"/></svg><span><b>${label}</b><small>${sub}</small></span></span>`;
  };
  const spark = (vals, w = 200, h = 40, color = "var(--accent-soft)") => {
    const max = Math.max(...vals), min = Math.min(...vals), step = w / (vals.length - 1);
    const pts = vals.map((v, i) => `${(i * step).toFixed(1)},${(h - 4 - ((v - min) / (max - min || 1)) * (h - 8)).toFixed(1)}`).join(" ");
    return `<svg class="x-spark" height="${h}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><polygon points="0,${h} ${pts} ${w},${h}" fill="${color}" opacity=".08"/><polyline points="${pts}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>`;
  };
  const bars = (vals, o = {}) => `<div class="x-bars" style="height:${o.h ?? 80}px">${vals.map(([lab, v, hi, top]) => `<div>${top != null ? `<b class="x-barv">${top}</b>` : ""}<i style="height:${v}%" class="${hi ? "hi" : ""}"></i><small>${lab}</small></div>`).join("")}</div>`;
  // Mini month calendar (December 2026 starts on a Tuesday).
  const cal = (o = {}) => {
    const marks = new Set(o.marks ?? []), today = o.today ?? 5, start = 2, days = 31;
    const cells = [];
    for (let i = 0; i < start; i++) cells.push(`<span class="o">${30 - start + i + 1}</span>`);
    for (let d = 1; d <= days; d++) cells.push(`<span class="${d === today ? "t" : ""} ${marks.has(d) ? "dm" : ""} ${d > today ? "f" : ""}">${d}</span>`);
    while (cells.length % 7) cells.push(`<span class="o">${cells.length - days - start + 1}</span>`);
    return `<div class="x-cal"><div class="x-cal-h"><b>December 2026</b><span>${I("chevL", 14)}${I("chevR", 14)}</span></div><div class="x-cal-g">${["S", "M", "T", "W", "T", "F", "S"].map((d) => `<em>${d}</em>`).join("")}${cells.join("")}</div></div>`;
  };

  // ---- the shell: look 7 Split Panel with the big Menu button (src/components/code/SidePanel.tsx) ----
  // The panel shows the Chat recents (docs/code-page-looks/app.js chatList), the same in every image
  // and the same as the other page-layout generators.
  const RECENTS = [["Godot for app development", "ChatGPT"], ["Git command not recognized", "Claude"], ["Weekly usage report", "Claude"], ["Trip ideas for spring", "Gemini"], ["Banana picture test", "ChatGPT"], ["Regex for phone numbers", "Claude"], ["Budget spreadsheet formulas", "Gemini"]];
  const shell = (pageHtml) => `<div class="shell">
    <aside class="side">
      <div class="topicons x-top-ic"><span class="x-logo" aria-label="Omnex"></span><b class="x-brandname">Omnex</b><span class="sp"></span><div class="icsw"><button class="sw" title="Chat">${I("chat")}</button><button class="sw" title="Code">${I("code")}</button></div></div>
      <button class="x-menubig">${I("menu", 22)}<span>Menu</span><em class="x-need">3</em>${I("chevD", 16)}</button>
      <div class="acts"><button class="row-a">${I("plus")}<span>New chat</span><kbd>Ctrl N</kbd></button><button class="row-a">${I("search")}<span>Search chats</span><kbd>Ctrl K</kbd></button></div>
      <div class="list">
        <div class="cap row">Pinned${I("chevD", 12)}</div><button class="crow">${I("star", 14)}<span>Weekly planning</span></button>
        <div class="cap row">Recents${I("chevD", 12)}</div>${RECENTS.map(([t, m]) => `<button class="crow"><span>${t}</span><small class="cm-m">${m}</small></button>`).join("")}<button class="crow viewall">View all</button>
      </div>
      <div class="acct"><span class="av">A</span><span class="acn"><b>Alex</b><small>Claude 5h 38% · week 61%</small></span><button class="ib sm" title="Notifications">${I("bell", 15)}</button></div>
    </aside>
    <main class="main x-page">${pageHtml}</main>
  </div>`;

  window.K = { I, esc, PI, MT, btn, iconBtn, chip, badge, dot, tog, cb, rd, seg, input, sel, meter, kv, h3, link, tone, stat, ring, spark, bars, cal, shell };
})();
