// Downloads concepts: shared mock data and pieces. Uses window.K (docs/page-layouts/gen-c/kit.js) and
// window.IC (docs/installs-concepts/ic.js). Names come from src/lib/installCatalog.ts, the voice tools and
// Omnex releases; sizes, speeds, times and versions are mock values for the concepts only.
(() => {
  const { I, btn, badge, dot, tog, sel } = window.K;
  const IC = window.IC;

  // ---- item icons ----
  const ico = (id, s = 32) => {
    const r = Math.round(s * 0.28);
    if (id === "omnex") return `<span class="dl-ico omnex" style="width:${s}px;height:${s}px;border-radius:${r}px"></span>`;
    if (id === "book") return `<span class="dl-ico book" style="width:${s}px;height:${s}px;border-radius:${r}px">${I("book", Math.round(s * 0.52))}</span>`;
    if (id === "para") return `<span class="dl-ico para" style="width:${s}px;height:${s}px;border-radius:${r}px;font-size:${Math.round(s * 0.34)}px">Pk</span>`;
    return IC.ico(id, s);
  };
  const TAG = { app: ["App", "app"], model: ["AI model", "model"], upd: ["Omnex update", "upd"], lib: ["Library", "lib"] };
  const tag = (t) => `<span class="dl-tag ${TAG[t][1]}">${TAG[t][0]}</span>`;
  const line = (pct, cls = "") => `<span class="dl-line ${cls}"><i style="width:${pct}%"></i></span>`;

  // ---- the downloads (one at a time) ----
  const NOW = { id: "ollama", name: "qwen3.5:4b", kind: "Ollama model", t: "model", size: "3.4 GB", done: "2.1 GB", pct: 62, speed: "24.6 MB/s", eta: "55 s left", from: "registry.ollama.ai", to: "G:\\OmnexWork\\models\\ollama", by: "AI & Setup → Local models", started: "11:02 AM" };
  const NEXT = [
    { id: "docker", name: "Docker Desktop 4.37.1", t: "app", size: "612 MB", eta: "≈ 25 s", by: "Installs" },
    { id: "omnex", name: "Omnex 5.13.0", t: "upd", size: "148 MB", eta: "≈ 6 s", by: "Auto-update · installs when you close Omnex" },
    { id: "para", name: "Parakeet TDT 0.6B v3 (speech model)", t: "model", size: "640 MB", eta: "≈ 26 s", by: "Voice → Listening" },
    { id: "huggingface", name: "gemma-3-4b-it-Q4_K_M.gguf", t: "model", size: "2.5 GB", eta: "≈ 1 min 42 s", by: "LM Studio · Hugging Face" },
    { id: "book", name: "Godot 4.4 manual.pdf", t: "lib", size: "48 MB", eta: "≈ 2 s", by: "Library → Books" },
  ];
  const QUEUE_SUM = "5 more · 3.9 GB · about 3 min";
  const PAUSED = [
    { id: "orpheus-pt", name: "Orpheus 3B voice copying (GGUF)", t: "model", size: "2.3 GB", pct: 38, line: "Paused by you at 38% · 0.9 of 2.3 GB", st: "paused" },
  ];
  const FAILED = [
    { id: "lmstudio", name: "LM Studio 0.3.36 installer", t: "app", size: "538 MB", pct: 71, line: "Connection lost at 71% · tried 3 times", st: "failed" },
    { id: "kokoro-small", name: "Kokoro voices (smaller)", t: "model", size: "132 MB", pct: 100, line: "Checksum didn't match (SHA-256) · file removed", st: "failed" },
  ];
  const DONE = [
    { id: "sherpa", name: "sherpa-onnx 1.12.1", t: "app", size: "384 MB", took: "19 s", at: "10:42 AM", to: "G:\\OmnexWork\\voice" },
    { id: "ollama", name: "nomic-embed-text", t: "model", size: "274 MB", took: "12 s", at: "10:31 AM", to: "G:\\OmnexWork\\models\\ollama" },
    { id: "omnex-mobile", name: "Omnex Mobile 5.13.0 (phone APK)", t: "upd", size: "92 MB", took: "5 s", at: "10:20 AM", to: "G:\\OmnexWork\\apk" },
    { id: "kokoro-model", name: "Kokoro multi-lang v1.0", t: "model", size: "350 MB", took: "16 s", at: "9:58 AM", to: "G:\\OmnexWork\\voice\\kokoro" },
    { id: "whisper-model", name: "ggml-large-v3-turbo.bin", t: "model", size: "1.6 GB", took: "1 min 04 s", at: "9:40 AM", to: "G:\\OmnexWork\\whisper\\models" },
    { id: "whisper", name: "whisper.cpp 1.8.2", t: "app", size: "18 MB", took: "2 s", at: "9:39 AM", to: "G:\\OmnexWork\\whisper" },
    { id: "book", name: "The Rust Programming Language.epub", t: "lib", size: "6.2 MB", took: "1 s", at: "9:12 AM", to: "Library\\Books" },
  ];
  const SUB = "1 downloading · 5 up next · 1 paused · 2 failed · 7 finished today (2.7 GB)";

  // ---- speed graph ----
  // 90 samples over the last 10 minutes (MB/s). A short pause near the middle, a 41.2 MB/s peak, 24.6 now.
  const NET = (() => {
    const out = [];
    for (let i = 0; i < 90; i++) {
      let v = 22 + 6 * Math.sin(i / 4.2) + 3.5 * Math.sin(i / 1.7 + 1) + 2 * Math.cos(i / 0.9);
      if (i < 4) v = 4 + i * 5;
      if (i >= 38 && i <= 44) v = i === 38 || i === 44 ? 6 : 0;
      if (i >= 60 && i <= 70) v += 12 * Math.sin(((i - 60) / 10) * Math.PI);
      if (i === 89) v = 24.6;
      out.push(Math.max(0, +v.toFixed(1)));
    }
    return out;
  })();
  const DISK = NET.map((v, i) => Math.max(0, +(v * 1.04 + 2 * Math.sin(i / 2.3)).toFixed(1)));
  // graph(w, h): blue network band, green disk line, grid, y and x labels (pixel exact, no stretching).
  const graph = (w, h, o = {}) => {
    const max = o.max ?? 45, n = NET.length, pad = o.pad ?? 26, gh = h - pad;
    const x = (i) => ((i / (n - 1)) * (w - 6)).toFixed(1);
    const y = (v) => (gh - (v / max) * (gh - 8)).toFixed(1);
    const pts = NET.map((v, i) => `${x(i)},${y(v)}`).join(" ");
    const dpts = DISK.map((v, i) => `${x(i)},${y(v)}`).join(" ");
    const col = o.color ?? "#5b8def";
    const gid = "g" + Math.round(w) + "x" + Math.round(h);
    const grid = [0.25, 0.5, 0.75].map((f) => `<line x1="0" x2="${w}" y1="${(gh * f).toFixed(1)}" y2="${(gh * f).toFixed(1)}" stroke="#222" stroke-width="1"/>`).join("");
    const vgrid = o.vgrid === false ? "" : [1, 2, 3, 4].map((k) => `<line y1="0" y2="${gh}" x1="${((w * k) / 5).toFixed(1)}" x2="${((w * k) / 5).toFixed(1)}" stroke="#1c1c1c" stroke-width="1"/>`).join("");
    const peakI = NET.indexOf(Math.max(...NET));
    const svg = `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".55"/><stop offset="1" stop-color="${col}" stop-opacity=".06"/></linearGradient></defs>${grid}${vgrid}<line x1="0" x2="${w}" y1="${gh}" y2="${gh}" stroke="#2a2a2a"/>
      <polygon points="0,${gh} ${pts} ${w},${gh}" fill="url(#${gid})"/><polyline points="${pts}" fill="none" stroke="${col}" stroke-width="1.6" stroke-linejoin="round"/>
      ${o.disk === false ? "" : `<polyline points="${dpts}" fill="none" stroke="var(--ok)" stroke-width="1.2" stroke-dasharray="3 3" opacity=".8"/>`}
      ${o.peak === false ? "" : `<circle cx="${x(peakI)}" cy="${y(NET[peakI])}" r="3" fill="#fff"/>`}
      <circle cx="${x(n - 1)}" cy="${y(NET[n - 1])}" r="3.5" fill="${col}" stroke="#fff" stroke-width="1.5"/></svg>`;
    const yl = o.ylabels === false ? "" : `<span class="yl" style="top:${(gh * 0.25 - 14).toFixed(0)}px">${Math.round(max * 0.75)} MB/s</span><span class="yl" style="top:${(gh * 0.5 - 14).toFixed(0)}px">${Math.round(max * 0.5)}</span><span class="yl" style="top:${(gh * 0.75 - 14).toFixed(0)}px">${Math.round(max * 0.25)}</span>`;
    const xl = o.xlabels === false ? "" : `<span class="xl" style="left:8px">10 min ago</span><span class="xl" style="left:${Math.round(w * 0.38)}px">paused 1 min</span><span class="xl" style="right:8px">now</span>`;
    return `<div class="dl-graph" style="width:${w}px;height:${h}px">${svg}${yl}${xl}</div>`;
  };
  const STATS = [["net", "Network", "24.6", "MB/s"], ["", "Peak", "41.2", "MB/s"], ["", "Total today", "9.8", "GB"], ["disk", "Disk usage", "26.1", "MB/s"]];
  const stat = ([k, l, v, u]) => `<div class="dl-stat"><span>${k ? `<i class="dl-key ${k}"></i>` : ""}${l}</span><b>${v}<small>${u}</small></b></div>`;

  // ---- rows ----
  const grip = `<span class="grip">${I("menu", 14)}</span>`;
  const nextRow = (q, i, o = {}) => `<div class="dl-r ${o.drag ? "drag" : ""}">${o.grip === false ? "" : grip}${o.num ? `<span class="num">${i + 1}</span>` : ""}${ico(q.id, 26)}<div class="nm"><b>${q.name}</b>${o.by === false ? "" : `<small>${q.by}</small>`}</div>${o.tag === false ? "" : tag(q.t)}<span class="c" style="width:64px">${q.size}</span>${o.eta === false ? "" : `<span class="c" style="width:84px">${q.eta}</span>`}<span class="dl-ib" title="Move to top">${I("up", 14)}</span><span class="dl-ib" title="Remove">${I("x", 14)}</span></div>`;
  const badRow = (q, o = {}) => `<div class="dl-r">${ico(q.id, 26)}<div class="nm"><b>${q.name}</b><small class="${q.st === "failed" ? "t-bad" : "t-warn"}">${q.line}</small></div>${o.tag === false ? "" : tag(q.t)}${q.st === "failed" ? btn("Retry", { sm: true, icon: "refresh" }) : btn("Resume", { sm: true, icon: "play" })}<span class="dl-ib" title="Remove">${I("x", 14)}</span></div>`;
  const doneRow = (q, o = {}) => `<div class="dl-r">${ico(q.id, 26)}<div class="nm"><b>${q.name}</b><small>${q.size} · ${q.took} · ${q.at}${o.to ? ` · <span class="mono">${q.to}</span>` : ""}</small></div>${o.tag === false ? "" : tag(q.t)}<span class="c t-ok" style="display:inline-flex;align-items:center;gap:4px">${I("check", 12)}Verified</span><span class="dl-ib" title="Open folder">${I("folder", 14)}</span></div>`;

  // ---- hero ----
  const hero = (o = {}) => `<div class="dl-hero">${ico(NOW.id, o.s ?? 56)}<div class="mid"><div class="t"><b>${NOW.name}</b>${tag(NOW.t)}<span class="dl-state">Downloading ${NOW.pct}%</span></div>
    <div class="meta">${NOW.kind} · from ${NOW.from} → <span class="mono">${NOW.to}</span></div>
    ${line(NOW.pct, (o.blue ? "blue " : "") + "big")}
    <div class="nums"><b>${NOW.done}</b> of ${NOW.size}<span class="t-dim">·</span><b>${NOW.speed}</b><span class="t-dim">·</span>${NOW.eta}<span class="t-dim">·</span>started ${NOW.started} from ${NOW.by}</div></div>
    <div class="right">${btn("Pause", { icon: "pause" })}<span class="dl-ib bd" title="Cancel" style="width:32px;height:32px">${I("x", 15)}</span></div></div>`;

  // ---- toasts (pop-up note + sound + voice says it) ----
  const toast = (style, o = {}) => `<div class="dl-toast ${o.bad ? "bad" : ""}" style="${style}"><div class="h">${o.bad ? I("xc", 20, "t-bad") : I("okc", 20, "t-ok")}<div><b>${o.t ?? "nomic-embed-text finished"}</b><small>${o.s ?? "274 MB in 12 s · Verified ✓ · models\\ollama"}</small></div>${btn(o.a ?? "Open folder", { sm: true, icon: o.bad ? "refresh" : "folder" })}<span class="dl-ib" style="width:24px;height:24px">${I("x", 13)}</span></div>
    <div class="say">${I("bell", 13)}<span>Sound</span><span class="t-dim">·</span>${I("voice", 13)}<i>Omnex said: “${o.said ?? "nomic embed text is ready."}”</i><span class="sp"></span><span class="t-dim" style="white-space:nowrap">Voice settings</span></div></div>`;

  // ---- settings controls ----
  const limit = (v = "No speed limit") => sel(v, { cls: "sm", icon: "gauge" });
  const gameMode = (on = true) => `<span class="dl-tog">${tog(on)}Pause during Game mode</span>`;
  const autoNote = () => `<span class="dl-note">${I("refresh", 13, "t-ok")}Auto-updates enabled · Omnex updates install when you close Omnex</span>`;

  // ---- Menu dropdown with the real pages (src/components/code/MainMenu.tsx groups) ----
  const MENU = [
    ["Work", [["chat", "AI Chat", 1], ["code", "Code"], ["globe", "Browser"], ["history", "History"], ["inbox", "Inbox"], ["projects", "Projects"]]],
    ["Create", [["docs", "Documents"], ["notes", "Notes"], ["voice", "Voice"], ["wave", "Voice Studio"]]],
    ["Automate", [["auto", "Automation"], ["bolt", "Improve"]]],
    ["Track", [["usage", "Usage & Stats"]]],
    ["Setup", [["plug", "AI & Setup"], ["server", "Server"], ["installs", "Installs"], ["imp", "Downloads", 2], ["terminal", "Developer"], ["accounts", "Accounts"], ["settings", "Settings"]]],
  ];
  const WAVE = `<svg class="i" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M3 12h2M7 8v8M11 5v14M15 9v6M19 11v2"/></svg>`;
  const menu = (style = "") => `<div class="dl-menu" style="${style}">${MENU.map(([g, items]) => `<div class="g">${g}</div>${items.map(([ic, n, f]) => `<div class="it ${f === 1 ? "on" : f === 2 ? "new" : ""}">${ic === "wave" ? WAVE : I(ic, 15)}<span>${n}</span>${f === 2 ? `<em>62% · +5</em>` : ""}</div>`).join("")}`).join("")}</div>`;

  // ---- AI Chat page (docs/code-page-looks/app.js chatMain), used behind the bar on the "a" screens ----
  const chat = (o = {}) => `<header class="mh"><div class="h-t"><b>${o.title ?? "Set up a local model for voice replies"}</b><span class="chip ghost">Claude · Opus 5.5</span></div><span class="sp"></span><div class="panels"><button class="ib" title="Share">${I("exp")}</button><button class="ib" title="More">${I("more")}</button></div></header>
    <div class="tx">
      <div class="msg u"><span>Which small local model should Omnex use for quick voice replies on my 3080?</span></div>
      <div class="msg a"><p>qwen3.5:4b is a good fit: it answers in well under a second on an RTX 3080 and leaves room on the card for the speech model. Gemma 3 4B is a close second if you want longer replies.</p><p>I've started the download in Ollama. You can keep chatting; the bar at the bottom shows its progress, and I'll tell you when it's ready.</p>
        <div class="tool">${I("imp", 14)}<span>Queued <code>ollama pull qwen3.5:4b</code> · 3.4 GB</span><span class="ok">Downloading</span></div></div>
      <div class="msg u"><span>Also grab the Parakeet speech model and the Gemma GGUF for LM Studio.</span></div>
      <div class="msg a"><p>Added both to Downloads after Docker Desktop and the Omnex 5.13.0 update. They'll run one at a time, so the voice model won't slow your current download.</p></div>
    </div>
    <div class="composer"><textarea placeholder="Ask anything…  (Enter to send, Shift+Enter for a new line)"></textarea><div class="cbar"><button class="chip">${I("globe", 13)}<span>Web</span></button><button class="chip">${I("star", 13)}<span>Smart pick · Claude Opus 5.5</span></button><span class="sp"></span><button class="send">${I("up", 16)}</button></div></div>`;

  window.DL = { ico, tag, line, NOW, NEXT, QUEUE_SUM, PAUSED, FAILED, DONE, SUB, NET, graph, STATS, stat, grip, nextRow, badRow, doneRow, hero, toast, limit, gameMode, autoNote, menu, chat };
})();
