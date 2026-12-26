// Installs page concepts: shared mock data and pieces. Uses window.K from docs/page-layouts/gen-c/kit.js.
// Item names come from src/lib/installCatalog.ts plus the owner's local voice tools (G:\OmnexWork\voicelab).
// Sizes, versions and memory figures are mock values for the concepts only.
(() => {
  const { I, PI, btn, chip, badge, dot, seg, input, sel, meter } = window.K;

  // ---- icons for items the shared kit has no mark for ----
  const OWN = {
    voicelab: ["#8b5cf6", "server"], "orpheus-ft": ["#5b3fb0", "voice"], "orpheus-pt": ["#5b3fb0", "copy"], snac: ["#34495e", "SN"],
    chatterbox: ["#c2552d", "chat"], whisper: ["#0f766e", "eye2"], sherpa: ["#9d3d74", "K"], "kokoro-small": ["#9d3d74", "k"],
    ffmpeg: ["#2f7d32", "FF"], uv: ["#2b2140", "uv"], rustdesk: ["#1f6fd1", "monitor"], audacity: ["#1d4fb8", "wave"],
    qwen: ["#5546d6", "Q"], nomic: ["#2d2d2d", "n"], "whisper-model": ["#0f766e", "W"], "kokoro-model": ["#9d3d74", "Ko"],
    godot: ["#3d7ebf", "Gd"], vscode: ["#1f77c9", "code"], python: ["#2f5f8f", "Py"], rust: ["#a0472d", "Rs"], gh: ["#24292f", "gh"],
    "copilot-cli": ["#3b3b40", "Co"], vercel: ["#111", "▲"], "roblox-studio": ["#2b2b2b", "R"], flutter: ["#1f6fb5", "Fl"],
    "android-studio": ["#2f7d4f", "A"], jdk: ["#b8432f", "J"], visualstudio: ["#6b3fb5", "VS"], blender: ["#d9700f", "B"],
  };
  const ico = (id, s = 34, live = null) => {
    const o = OWN[id];
    if (!o) return PI(id, s, live);
    const [bg, g] = o;
    const isIcon = g.length > 3 || ["server", "voice", "copy", "chat", "eye2", "monitor", "code"].includes(g);
    const inner = isIcon ? (g === "wave" ? `<svg width="${s * .55}" height="${s * .55}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 12h2M7 8v8M11 5v14M15 9v6M19 11v2"/></svg>` : g === "eye2" ? `<svg width="${s * .55}" height="${s * .55}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M4 15h2M18 15h2"/></svg>` : I(g, Math.round(s * .52))) : `<span style="font-size:${Math.round(s * (g.length > 1 ? .36 : .46))}px">${g}</span>`;
    const dotH = live === null ? "" : `<i class="x-pidot ${live === true ? "ok" : live === "warn" ? "warn" : "off"}"></i>`;
    return `<span class="ic-ico" style="width:${s}px;height:${s}px;background:${bg};border-radius:${Math.round(s * .28)}px">${inner}${dotH}</span>`;
  };

  // ---- categories ----
  const CATS = [
    { id: "ai", name: "AI & models", icon: "cpu", n: 10, inst: 7, note: "1 update" },
    { id: "voice", name: "Voice", icon: "voice", n: 10, inst: 8, note: "4 running" },
    { id: "code", name: "Coding & Game dev", icon: "code", n: 17, inst: 9, note: "1 update" },
    { id: "media", name: "Media, Remote & System", icon: "monitor", n: 6, inst: 5, note: "2 running" },
  ];
  const count = (c) => `${c.n} items · ${c.inst} installed`;

  // ---- Voice items, "Recommended first" ----
  const VOICE = [
    { id: "voicelab", name: "Omnex voice lab servers", purp: "Starts and watches the local speech servers.", size: "1.9 GB", lic: "Free (Omnex)", st: "run", rec: true, ver: "5.13", svc: { port: "8091 · 8095", mem: "1.8 GB", up: "2 h 14 m" }, folder: "G:\\OmnexWork\\voicelab" },
    { id: "orpheus-ft", name: "Orpheus 3B (built-in voices)", purp: "Natural voice model with 8 ready voices (tara, leo…).", size: "2.3 GB", lic: "Apache-2.0", st: "run", rec: true, model: true, svc: { port: "8090", mem: "2.9 GB GPU", up: "2 h 14 m" }, models: [["orpheus-3b-0.1-ft-Q4_K_M.gguf", "2.3 GB"]], folder: "G:\\OmnexWork\\models" },
    { id: "orpheus-pt", name: "Orpheus 3B (voice copying)", purp: "Copies a voice from a short recording.", size: "2.3 GB", lic: "Apache-2.0", st: "ing", rec: true, model: true, prog: { pct: 61, done: "1.4 GB", total: "2.3 GB", speed: "24 MB/s", eta: "about 40 s left" }, models: [["orpheus-3b-0.1-pretrained-Q4_K_M.gguf", "2.3 GB"]], folder: "G:\\OmnexWork\\models" },
    { id: "llamacpp", name: "llama.cpp", purp: "Runs the Orpheus model files fast on your graphics card.", size: "210 MB", lic: "MIT", st: "run", rec: true, ver: "b4410", svc: { port: "8090 · 8094", mem: "5.7 GB GPU", up: "2 h 14 m" }, models: [["orpheus-3b-0.1-ft-Q4_K_M.gguf", "2.3 GB"], ["orpheus-3b-0.1-pretrained-Q4_K_M.gguf", "2.3 GB"]], folder: "G:\\OmnexWork\\voicelab\\tools" },
    { id: "sherpa", name: "sherpa-onnx + Kokoro", purp: "Fast natural voice for quick replies: 28 English voices.", size: "384 MB", lic: "Apache-2.0", st: "ok", rec: true, ver: "1.12.1", models: [["kokoro-multi-lang-v1_0", "350 MB"]], folder: "G:\\OmnexWork\\voice" },
    { id: "whisper", name: "whisper.cpp", purp: "Hears you: speech to text for push-to-talk.", size: "1.6 GB", lic: "MIT", st: "upd", rec: true, ver: "1.7.4 → 1.8.2", svc: { port: "8081", mem: "1.1 GB", up: "5 h 02 m" }, models: [["ggml-large-v3-turbo.bin", "1.6 GB"], ["ggml-base.en.bin", "142 MB"]], folder: "G:\\OmnexWork\\whisper" },
    { id: "snac", name: "SNAC decoder/encoder", purp: "Turns Orpheus output into sound, and sound back into tokens.", size: "80 MB", lic: "MIT", st: "ok", ver: "24 kHz", folder: "G:\\OmnexWork\\voicelab" },
    { id: "chatterbox", name: "Chatterbox", purp: "Second voice engine for copied voices with emotion control.", size: "3.4 GB", lic: "MIT", st: "stop", ver: "0.1.2", svc: { port: "8092", mem: "—", up: "—" }, folder: "G:\\OmnexWork\\voicelab\\chatterbox" },
    { id: "ffmpeg", name: "FFmpeg", purp: "Converts, trims and joins audio for exports. Also in Media.", size: "92 MB", lic: "LGPL-2.1", st: "ok", ver: "7.1", folder: "C:\\ffmpeg" },
    { id: "kokoro-small", name: "Kokoro voices (smaller)", purp: "The same voices in a smaller, faster download for older PCs.", size: "132 MB", lic: "Apache-2.0", st: "miss" },
  ];
  const V = (id) => VOICE.find((x) => x.id === id);

  const ST = {
    run: ["Running", "run", true], ok: ["Installed", "ok"], upd: ["Update available", "upd"], stop: ["Stopped", "stop"], miss: ["Not installed", "miss"], ing: ["Installing", "ing"],
  };
  const stat = (it, extra = "") => {
    const [t, c] = ST[it.st];
    const lead = it.st === "run" ? dot("ok") : it.st === "ok" ? I("check", 13) : it.st === "upd" ? I("up", 13) : it.st === "stop" ? I("pause", 12) : it.st === "ing" ? I("imp", 13) : "";
    return `<span class="ic-st ${c}">${lead}${t}${it.st === "run" && it.svc ? ` <span class="t-mut" style="font-weight:500">· port ${it.svc.port}</span>` : ""}${it.st === "ing" ? ` ${it.prog.pct}%` : ""}${extra}</span>`;
  };

  // Text progress bar + % + speed + ETA.
  const tbar = (pct, n = 22) => {
    const k = Math.round((pct / 100) * n);
    return `<span class="t"><i>${"█".repeat(k)}</i>${"░".repeat(n - k)}</span>`;
  };
  const prog = (p, o = {}) => `<div class="ic-prog"><span class="ic-tbar">${tbar(p.pct, o.n ?? 22)}<b style="color:var(--text)">${p.pct}%</b></span><span class="ic-pmeta">${p.done} of ${p.total}<span class="t-dim">·</span>${p.speed}<span class="t-dim">·</span>${p.eta}</span></div>`;

  const meta = (it) => `<div class="ic-meta">${it.rec ? badge("Recommended", "acc") : ""}<span>${it.size}</span><span class="sep">|</span><span>${it.lic}</span>${it.ver && it.st !== "upd" ? `<span class="sep">|</span><span>v${it.ver}</span>` : ""}${it.st === "upd" ? `<span class="sep">|</span><span class="t-acc">v${it.ver}</span>` : ""}</div>`;

  const svcLine = (it) => it.svc ? `<div class="ic-svc">${it.st === "run" ? dot("ok") : dot()}<span style="white-space:nowrap">Port <b class="mono">${it.svc.port}</b></span><span style="white-space:nowrap">Memory <b>${it.svc.mem}</b></span><span class="sp"></span>${it.st === "run" ? btn("Stop", { sm: true, icon: "stop" }) : btn("Start", { sm: true, icon: "play", pri: false })}</div>` : "";

  const models = (it, max = 2) => it.models ? `<div class="ic-models"><span>Models for this</span>${it.models.slice(0, max).map(([f, s]) => `<div class="ic-mrow">${I("layers", 13, "t-dim")}<span class="mono">${f}</span><small>${s}</small></div>`).join("")}</div>` : "";

  const actsFor = (it, o = {}) => {
    if (it.st === "ing") return `<div class="ic-acts">${btn("Pause", { sm: true, icon: "pause" })}${btn("Cancel", { sm: true, ghost: true })}<span class="sp"></span><span class="x-small">Queue 1 of 3</span></div>`;
    if (it.st === "miss") return `<div class="ic-acts">${btn("Install", { sm: true, pri: true, icon: "imp" })}${btn("Details", { sm: true, ghost: true })}<span class="sp"></span><span class="x-small">to G:\\OmnexWork\\voice</span></div>`;
    const full = o.full;
    return `<div class="ic-acts">${btn("Open", { sm: true })}${btn("Show folder", { sm: true, icon: "folder" })}${it.st === "upd" ? btn("Update", { sm: true, pri: true, icon: "up" }) : ""}${full ? (it.st === "upd" ? "" : btn("Update", { sm: true, icon: "up" })) + btn("Move to another drive", { sm: true }) + btn("Uninstall", { sm: true, danger: true }) : ""}<span class="sp"></span>${full ? "" : `<span class="x-ib" style="width:28px;height:28px">${I("more", 15)}</span>`}</div>`;
  };

  // Full item card (used by most concepts).
  const card = (it, o = {}) => `<div class="ic-card ${it.st === "ing" ? "ing" : ""} ${o.on ? "on" : ""}" ${o.style ? `style="${o.style}"` : ""}>
    <div class="ic-ch">${ico(it.id, 36, it.st === "run" ? true : null)}<div><b>${it.name}</b>${stat(it)}</div>${it.badge ?? ""}</div>
    <div class="ic-purp">${it.purp}</div>
    ${meta(it)}
    ${it.st === "ing" ? prog(it.prog) : ""}
    ${o.svc !== false ? svcLine(it) : ""}
    ${o.models ? models(it, o.models) : ""}
    ${o.acts !== false ? actsFor(it, o) : ""}
  </div>`;

  // ---- category tile ----
  const tile = (c, o = {}) => {
    const icon = `<span class="ic-ti ${o.gray ? "gray" : ""}">${I(c.icon, o.sq ? 22 : 18)}</span>`;
    if (o.row) return `<div class="ic-tile row ${o.hov ? "hov" : ""}">${icon}<div style="min-width:0;flex:1"><b>${c.name}</b><small>${o.countText ?? count(c)}</small></div>${o.right ?? I("chevR", 15, "t-dim")}</div>`;
    if (o.sq) return `<div class="ic-tile sq ${o.hov ? "hov" : ""}">${icon}<b>${c.name}</b><small>${o.countText ?? count(c)}</small></div>`;
    return `<div class="ic-tile ${o.hov ? "hov" : ""} ${o.alt ? "alt" : ""}">${icon}${o.tag ? `<span class="ic-tn">${o.tag}</span>` : ""}<div><b>${c.name}</b><small>${o.countText ?? count(c)}</small></div>${o.meter === false ? "" : meter(Math.round((c.inst / c.n) * 100), "acc thin")}</div>`;
  };

  // ---- My setup (installed, most used first) ----
  const SETUP = [
    { id: "voicelab", name: "Omnex voice lab", st: `<span class="ic-st run">${dot("ok")}Running · 8095</span>`, used: "Used today" },
    { id: "lmstudio", name: "LM Studio", st: `<span class="ic-st run">${dot("ok")}Running · 1234</span>`, used: "Used today" },
    { id: "claude-cli", name: "Claude Code", b: badge("Costs money", "money"), st: `<span class="ic-st upd">${I("up", 12)}Update 2.1.6</span>`, used: "Used today" },
    { id: "whisper", name: "whisper.cpp", st: `<span class="ic-st upd">${I("up", 12)}Update 1.8.2</span>`, used: "Used today" },
    { id: "docker", name: "Docker Desktop", st: `<span class="ic-st run">${dot("ok")}Running</span>`, used: "Sync server" },
    { id: "git", name: "Git", st: `<span class="ic-st ok">${I("check", 12)}Installed</span>`, used: "Used yesterday" },
    { id: "tailscale", name: "Tailscale", b: badge("Needs account", "acct"), st: `<span class="ic-st run">${dot("ok")}Running</span>`, used: "Always on" },
    { id: "ollama", name: "Ollama", st: `<span class="ic-st stop">${I("pause", 11)}Stopped</span>`, used: "3 days ago" },
  ];
  const su = (x) => `<div class="ic-su">${ico(x.id, 30)}<div><b>${x.name}</b>${x.st}</div></div>`;

  // ---- bundles ----
  const BUNDLES = [
    { name: "Local voice setup", icon: "voice", ids: ["voicelab", "orpheus-ft", "orpheus-pt", "llamacpp", "snac", "whisper"], n: 9, size: "7.9 GB", have: "7 of 9 installed", folder: "G:\\OmnexWork\\voicelab", sub: "Orpheus, Kokoro, Whisper and the servers" },
    { name: "Game dev kit", icon: "code", ids: ["godot", "vscode", "git", "python", "audacity", "ffmpeg"], n: 7, size: "3.4 GB", have: "4 of 7 installed", folder: "G:\\Tools\\gamedev", sub: "Godot, VS Code, Git, Python, Audacity" },
    { name: "Local AI kit", icon: "cpu", ids: ["ollama", "lmstudio", "llamacpp", "qwen", "nomic"], n: 5, size: "7.1 GB", have: "3 of 5 installed", folder: "G:\\OmnexWork\\models", sub: "Ollama, LM Studio, llama.cpp, Qwen3 8B" },
  ];
  const stack = (ids, s = 26) => `<span class="ic-stack">${ids.map((id) => ico(id, s)).join("")}</span>`;
  const bundle = (b, o = {}) => `<div class="ic-bundle">
    <div class="x-row"><h4>${I(b.icon, 15, "t-acc")}${b.name}</h4><span class="sp"></span><span class="x-small">${b.have}</span></div>
    <div class="x-small">${b.sub}</div>
    <div class="x-row">${stack(b.ids.slice(0, o.maxIcons ?? 6))}<span class="sp"></span><span class="x-small">${b.n} items · ${b.size}</span></div>
    <div class="x-row">${btn("See list", { sm: true, icon: "listv" })}<span class="sp"></span>${btn("Install all", { sm: true, pri: o.pri !== false, icon: "imp" })}</div>
  </div>`;
  // The opened bundle list (untick items, sizes, folder, one progress bar).
  const BL = [
    ["voicelab", "Omnex voice lab servers", "1.9 GB", "inst"], ["orpheus-ft", "Orpheus 3B (built-in voices)", "2.3 GB", "inst"], ["orpheus-pt", "Orpheus 3B (voice copying)", "2.3 GB", "on"],
    ["llamacpp", "llama.cpp", "210 MB", "inst"], ["snac", "SNAC decoder/encoder", "80 MB", "inst"], ["sherpa", "sherpa-onnx + Kokoro", "384 MB", "inst"],
    ["whisper", "whisper.cpp + large-v3-turbo", "1.6 GB", "inst"], ["chatterbox", "Chatterbox", "3.4 GB", "off"], ["uv", "uv (Python tool runner)", "35 MB", "inst"],
  ];
  const blist = (rows = BL, o = {}) => `<div class="ic-blist">${rows.map(([id, n, s, k]) => `<div class="ic-bl ${k === "off" ? "off" : ""}">${k === "inst" ? `<span class="x-cb" style="border-color:#2f4038;background:#151c18;color:var(--ok)">${I("check", 11)}</span>` : window.K.cb(k === "on")}${ico(id, 22)}<span class="n">${n}</span>${k === "inst" ? `<small class="t-ok">Installed</small>` : k === "off" ? `<small>Skipped</small>` : `<small class="t-acc">Will install</small>`}<small class="sz">${s}</small></div>`).join("")}</div>`;

  // ---- downloads queue ----
  const QUEUE = [
    { id: "orpheus-pt", name: "Orpheus 3B (voice copying)", st: "ing", line: "1.4 of 2.3 GB · 24 MB/s · about 40 s left", pct: 61, acts: ["Pause", "Cancel"] },
    { id: "whisper", name: "whisper.cpp update", st: "wait", line: "Waiting · 18 MB", acts: ["Start now", "Cancel"] },
    { id: "kokoro-small", name: "Kokoro voices (smaller)", st: "paused", line: "Paused at 12% · 16 of 132 MB", pct: 12, acts: ["Resume", "Cancel"] },
    { id: "snac", name: "SNAC decoder/encoder", st: "done", line: "Done · Verified ✓ SHA-256 matches", acts: ["Show folder"] },
  ];
  const qrow = (q, o = {}) => `<div class="ic-q"><div class="ic-qh">${ico(q.id, 28)}<div><b>${q.name}</b><small class="${q.st === "done" ? "t-ok" : q.st === "paused" ? "t-warn" : ""}">${q.line}</small></div>${q.acts.map((a, i) => i === 0 ? btn(a, { sm: true, icon: a === "Pause" ? "pause" : a === "Resume" ? "play" : a === "Show folder" ? "folder" : null }) : `<span class="x-ib" style="width:28px;height:28px" title="${a}">${I("x", 14)}</span>`).join("")}</div>${q.pct != null ? `<span class="ic-tbar">${tbar(q.pct, o.n ?? 30)}<b style="color:var(--text)">${q.pct}%</b></span>` : ""}</div>`;
  const queuePanel = (o = {}) => `<div class="ic-panel" style="${o.style ?? ""}"><div class="ic-ph">${I("imp", 15, "t-acc")}Downloads<span class="x-b acc">1 active · 2 waiting</span><span class="sp"></span>${btn("Pause all", { sm: true, ghost: true })}</div>${QUEUE.slice(0, o.max ?? 4).map((q) => qrow(q, o)).join("")}</div>`;

  // ---- running services ----
  const SVC = [
    ["voicelab", "Orpheus clone API", "Voice", "8095", "1.2 GB", "run"],
    ["voicelab", "Orpheus speech API", "Voice", "8091", "640 MB", "run"],
    ["llamacpp", "llama-server · built-in voices", "Voice", "8090", "2.9 GB GPU", "run"],
    ["llamacpp", "llama-server · voice copying", "Voice", "8094", "2.8 GB GPU", "run"],
    ["whisper", "whisper.cpp server", "Voice", "8081", "1.1 GB", "run"],
    ["chatterbox", "Chatterbox", "Voice", "8092", "—", "stop"],
    ["lmstudio", "LM Studio server", "AI & models", "1234", "5.4 GB", "run"],
    ["ollama", "Ollama", "AI & models", "11434", "—", "stop"],
  ];
  const svcTable = (o = {}) => {
    const rows = SVC.filter((r) => !o.only || r[2] === o.only).slice(0, o.max ?? 99);
    return `<table class="ic-svt"><colgroup><col style="width:${o.w1 ?? 40}%"><col><col style="width:${o.wPort ?? 70}px"><col style="width:${o.wMem ?? 96}px">${o.up ? '<col style="width:110px">' : ""}<col style="width:${o.wAct ?? 88}px"></colgroup>
    <tr><th>Service</th><th>${o.colLabel ?? "Status"}</th><th>Port</th><th>Memory</th>${o.up ? "<th>Up</th>" : ""}<th class="r"></th></tr>
    ${rows.map(([id, n, cat, port, mem, st]) => `<tr><td><span class="x-row">${ico(id, 20)}<span class="x-ell">${n}</span></span></td><td>${st === "run" ? `<span class="ic-st run">${dot("ok")}Running</span>` : `<span class="ic-st stop">Stopped</span>`}</td><td class="mono">${port}</td><td>${mem}</td>${o.up ? `<td class="t-mut">${st === "run" ? "2 h 14 m" : "—"}</td>` : ""}<td class="r">${st === "run" ? btn("Stop", { sm: true }) : btn("Start", { sm: true })}</td></tr>`).join("")}</table>`;
  };

  const toast = (style, o = {}) => `<div class="ic-toast" style="${style}">${I("okc", 20, "t-ok")}<div><b>${o.t ?? "SNAC decoder/encoder installed"}</b><small>${o.s ?? "Verified ✓ SHA-256 matches · 80 MB"}</small></div>${btn(o.a ?? "Show folder", { sm: true })}<span class="x-ib" style="width:26px;height:26px">${I("x", 13)}</span></div>`;

  // ---- search + filters ----
  const filters = (o = {}) => `${input(o.ph ?? "Search all installs", { cls: "grow sm", kbd: "Ctrl F", value: o.value })}${seg(["All", "Installed", "Not installed"], o.inst ?? "All")}${chip("Free & open source only", { icon: "shield", on: o.foss })}${sel(o.size ?? "Any size", { cls: "sm", icon: "db" })}${o.sort ? sel("Recommended first", { cls: "sm", icon: "sort" }) : ""}`;

  window.IC = { ico, CATS, count, VOICE, V, stat, tbar, prog, meta, svcLine, models, actsFor, card, tile, SETUP, su, BUNDLES, bundle, stack, blist, BL, QUEUE, qrow, queuePanel, SVC, svcTable, toast, filters };
})();
