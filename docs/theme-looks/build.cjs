// Ten new Omnex themes built around the store design (hero banners, stat tiles, rows of cards).
// Mockups only, placeholder data. Each theme: Overview command center, AI Chat, Installs → AI models.
// Run: node docs/theme-looks/build.cjs   (optional filter: node build.cjs 03)
const fs = require("fs"), path = require("path"), { execFileSync } = require("child_process");
const dir = __dirname, work = path.join(require("os").tmpdir(), "omnex-theme-looks");
const edge = ["C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"].find(fs.existsSync);
const hex = (s, c = "currentColor", w = 3) => `<svg width="${s}" height="${s}" viewBox="0 0 32 32" style="flex:none"><path d="M16 3.5 26.8 9.75v12.5L16 28.5 5.2 22.25V9.75z" fill="none" stroke="${c}" stroke-width="${w}" stroke-linejoin="round"/></svg>`;

// ---------- the ten themes ----------
const T = [
  { id: "01", name: "Commons", tag: "Bright community-hub look: white pages, warm yellow accents, top bar with one big search.", shell: "top", font: "'Segoe UI Variable Text','Segoe UI',sans-serif", head: "'Segoe UI Variable Display','Segoe UI',sans-serif",
    v: { bg: "#fbfaf7", panel: "#ffffff", panel2: "#f3f1ec", line: "#e6e2d9", text: "#1d1b18", mut: "#6f6a60", acc: "#f2b705", acc2: "#ff7a3d", accText: "#1d1b18", ok: "#2f9e5b", warn: "#d97a00", heroA: "#fff4cc", heroB: "#ffffff", r: "12px", nav: "#ffffff" },
    extra: `.hero{box-shadow:0 1px 0 #e6e2d9}.card{box-shadow:0 1px 2px rgba(0,0,0,.04)}` },
  { id: "02", name: "Midnight Market", tag: "Deep navy store with electric-blue accents and glowing primary buttons.", shell: "side", font: "'Segoe UI Variable Text','Segoe UI',sans-serif", head: "'Segoe UI Variable Display','Segoe UI',sans-serif",
    v: { bg: "#0b1020", panel: "#121a30", panel2: "#18223d", line: "#243154", text: "#e8eeff", mut: "#8f9bbd", acc: "#4c8dff", acc2: "#22d3ee", accText: "#fff", ok: "#34d399", warn: "#fbbf24", heroA: "#1c3a7a", heroB: "#121a30", r: "12px", nav: "#0e1528" },
    extra: `.pri{box-shadow:0 6px 20px rgba(76,141,255,.45)}` },
  { id: "03", name: "Aurora Glass", tag: "Frosted glass panels floating over a slow aurora gradient, with a floating icon rail.", shell: "rail", font: "'Segoe UI Variable Text','Segoe UI',sans-serif", head: "'Segoe UI Variable Display','Segoe UI',sans-serif",
    v: { bg: "#0d0b1f", panel: "rgba(255,255,255,.07)", panel2: "rgba(255,255,255,.1)", line: "rgba(255,255,255,.14)", text: "#f4f2ff", mut: "#b7b1d6", acc: "#a78bfa", acc2: "#2dd4bf", accText: "#fff", ok: "#5eead4", warn: "#fcd34d", heroA: "rgba(167,139,250,.35)", heroB: "rgba(255,255,255,.05)", r: "18px", nav: "rgba(255,255,255,.08)" },
    bg: `radial-gradient(60% 70% at 15% 10%,rgba(124,58,237,.55),transparent 60%),radial-gradient(50% 60% at 85% 20%,rgba(20,184,166,.45),transparent 60%),radial-gradient(60% 60% at 60% 100%,rgba(236,72,153,.35),transparent 60%),#0d0b1f`,
    extra: `.card,.hero,.side,.rail,.cp,.chatlist,.panelR{backdrop-filter:blur(18px)}` },
  { id: "04", name: "Editorial", tag: "Paper and ink: cream pages, serif headlines, hairline rules and black buttons. Calm and readable.", shell: "top", font: "'Segoe UI',sans-serif", head: "Georgia,'Times New Roman',serif",
    v: { bg: "#f6f1e7", panel: "#fffdf8", panel2: "#efe8da", line: "#d8cfbd", text: "#1a1712", mut: "#6b6355", acc: "#1a1712", acc2: "#b4532a", accText: "#fffdf8", ok: "#3d7a4a", warn: "#b4532a", heroA: "#fffdf8", heroB: "#fffdf8", r: "4px", nav: "#f6f1e7" },
    extra: `.hero{border-width:0 0 2px 0;border-color:#1a1712;border-radius:0}.h1,.htitle,.rowt{font-weight:600;letter-spacing:-.01em}.card{box-shadow:none}.chip{border:1px solid #d8cfbd;background:transparent}` },
  { id: "05", name: "Terminal", tag: "For builders: monospace everything, green-on-black, boxed panes and keyboard hints.", shell: "side", font: "'Cascadia Mono',Consolas,monospace", head: "'Cascadia Mono',Consolas,monospace",
    v: { bg: "#070a08", panel: "#0c110e", panel2: "#111a14", line: "#1f3326", text: "#d6f5df", mut: "#6f9a7c", acc: "#3ddc84", acc2: "#f5c542", accText: "#04130a", ok: "#3ddc84", warn: "#f5c542", heroA: "#0f2417", heroB: "#0c110e", r: "2px", nav: "#090d0a" },
    extra: `body{font-size:12px}.card,.hero{border-style:solid}.h1:before{content:"~/ ";color:#3ddc84}.rowt:before{content:"## ";color:#3ddc84}` },
  { id: "06", name: "Bento", tag: "Soft gray canvas, big rounded tiles in pastel colors, pill navigation across the top.", shell: "pills", font: "'Segoe UI Variable Text','Segoe UI',sans-serif", head: "'Segoe UI Variable Display','Segoe UI',sans-serif",
    v: { bg: "#eceef3", panel: "#ffffff", panel2: "#f4f5f8", line: "#e1e4eb", text: "#16181d", mut: "#6b7080", acc: "#5b5bd6", acc2: "#ff8fab", accText: "#fff", ok: "#16a34a", warn: "#ea8a00", heroA: "#dcd8ff", heroB: "#ffe1ea", r: "22px", nav: "#ffffff" },
    extra: `.card{border:none;box-shadow:0 2px 10px rgba(20,20,40,.06)}.hero{border:none}.stat{background:rgba(255,255,255,.7)!important}` },
  { id: "07", name: "Ember", tag: "Warm dark: charcoal and copper, amber highlights, soft glow on what's live.", shell: "side", font: "'Segoe UI Variable Text','Segoe UI',sans-serif", head: "'Segoe UI Variable Display','Segoe UI',sans-serif",
    v: { bg: "#151210", panel: "#1e1a17", panel2: "#27211d", line: "#3a302a", text: "#f6ede4", mut: "#b3a393", acc: "#f08a4b", acc2: "#ffc46b", accText: "#1a0f08", ok: "#8fd694", warn: "#ffc46b", heroA: "#5a2c14", heroB: "#1e1a17", r: "14px", nav: "#120f0d" },
    extra: `.pri{box-shadow:0 0 0 1px #f08a4b,0 8px 24px rgba(240,138,75,.35)}` },
  { id: "08", name: "Neon Ops", tag: "Mission-control: black glass, cyan and magenta edges, live status everywhere, command bar on top.", shell: "rail", font: "'Segoe UI Variable Text','Segoe UI',sans-serif", head: "'Segoe UI Variable Display','Segoe UI',sans-serif",
    v: { bg: "#05060a", panel: "#0b0d14", panel2: "#10131d", line: "#1f2a3d", text: "#e9f1ff", mut: "#7e8aa6", acc: "#22d3ee", acc2: "#f472b6", accText: "#04121a", ok: "#4ade80", warn: "#facc15", heroA: "#0b2a3a", heroB: "#22102a", r: "10px", nav: "#080a10" },
    extra: `.card{box-shadow:inset 0 1px 0 rgba(34,211,238,.18)}.hero{box-shadow:0 0 0 1px rgba(34,211,238,.35),0 0 40px rgba(244,114,182,.12)}.cmdbar{display:flex!important}` },
  { id: "09", name: "Nordic", tag: "Airy and minimal: ice-white and slate, thin lines, lots of space, one calm blue.", shell: "top", font: "'Segoe UI Variable Text','Segoe UI',sans-serif", head: "'Segoe UI Variable Display','Segoe UI',sans-serif",
    v: { bg: "#f5f8fb", panel: "#ffffff", panel2: "#eef3f8", line: "#dde6ef", text: "#132131", mut: "#6a7b8e", acc: "#2f6fde", acc2: "#7aa8f0", accText: "#fff", ok: "#2f9e6e", warn: "#c98a1a", heroA: "#e7f0fc", heroB: "#ffffff", r: "8px", nav: "#ffffff" },
    extra: `.card{box-shadow:none}.hero{box-shadow:none}` },
  { id: "10", name: "Canopy", tag: "Deep forest greens with emerald and moss, rounded cards and leafy gradients.", shell: "side", font: "'Segoe UI Variable Text','Segoe UI',sans-serif", head: "'Segoe UI Variable Display','Segoe UI',sans-serif",
    v: { bg: "#0d1712", panel: "#13211a", panel2: "#1a2b22", line: "#27402f", text: "#e9f5ee", mut: "#93b3a1", acc: "#34d399", acc2: "#bef264", accText: "#05130c", ok: "#6ee7b7", warn: "#fcd34d", heroA: "#14532d", heroB: "#13211a", r: "16px", nav: "#0b140f" },
    extra: `` },
];

// ---------- shared CSS (uses the theme variables) ----------
const css = (t) => `*{box-sizing:border-box;margin:0;padding:0}
:root{${Object.entries(t.v).map(([k, v]) => `--${k}:${v}`).join(";")}}
body{width:1440px;height:900px;overflow:hidden;font-family:${t.font};font-size:13px;color:var(--text);background:${t.bg ?? "var(--bg)"}}
.h1,.htitle,.rowt,.wt,.brand{font-family:${t.head}}
.app{display:flex;height:900px}.col{flex:1;min-width:0;display:flex;flex-direction:column}
.side{width:212px;flex:none;padding:16px 12px;display:flex;flex-direction:column;gap:3px;background:var(--nav);border-right:1px solid var(--line)}
.rail{width:64px;flex:none;margin:14px 0 14px 14px;padding:14px 0;border-radius:22px;display:flex;flex-direction:column;align-items:center;gap:6px;background:var(--nav);border:1px solid var(--line)}
.rail .ri{width:40px;height:40px;border-radius:12px;display:grid;place-items:center;color:var(--mut);font-size:15px}.rail .ri.on{background:linear-gradient(135deg,var(--acc),var(--acc2));color:var(--accText)}
.top{height:58px;flex:none;display:flex;align-items:center;gap:18px;padding:0 24px;background:var(--nav);border-bottom:1px solid var(--line)}
.top .tn{color:var(--mut);font-size:13px}.top .tn.on{color:var(--text);font-weight:600;box-shadow:inset 0 -2px 0 var(--acc);padding:19px 0}
.pills{display:flex;gap:6px;padding:14px 24px 0;align-items:center}.pills .pl{padding:8px 15px;border-radius:999px;background:var(--panel);color:var(--mut);font-size:12.5px}.pills .pl.on{background:var(--text);color:var(--bg)}
.brand{display:flex;align-items:center;gap:9px;font-weight:700;font-size:16px;color:var(--text)}
.nv{display:flex;gap:10px;align-items:center;padding:8px 10px;border-radius:calc(var(--r) * .6);color:var(--mut)}.nv i{font-style:normal;width:16px;text-align:center}.nv.on{background:color-mix(in srgb,var(--acc) 16%,transparent);color:var(--text);font-weight:600}
.main{flex:1;min-height:0;padding:18px 24px;display:flex;flex-direction:column;gap:12px;overflow:hidden}
.card{background:var(--panel);border:1px solid var(--line);border-radius:var(--r)}
.mut{color:var(--mut)}.sm{font-size:11.5px}.xs{font-size:10.5px}.mono{font-family:'Cascadia Mono',Consolas,monospace}.row{display:flex;align-items:center;gap:8px}.grow{flex:1;min-width:0}
.ell{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.chip{display:inline-flex;align-items:center;gap:5px;padding:3px 10px;border-radius:999px;background:var(--panel2);color:var(--text);font-size:11.5px;white-space:nowrap}
.btn{display:inline-flex;align-items:center;gap:6px;padding:7px 13px;border-radius:calc(var(--r) * .6);background:var(--panel2);border:1px solid var(--line);font-size:12px;color:var(--text);white-space:nowrap}
.pri{background:var(--acc);border-color:var(--acc);color:var(--accText);font-weight:600}
.in{padding:9px 13px;border-radius:calc(var(--r) * .7);background:var(--panel);border:1px solid var(--line);color:var(--mut)}
.hero{display:flex;gap:22px;padding:20px 22px;border-radius:var(--r);border:1px solid var(--line);background:linear-gradient(120deg,var(--heroA),var(--heroB) 72%)}
.htitle{font-size:25px;font-weight:700;line-height:1.2}.h1{font-size:23px;font-weight:700}
.stats{width:270px;flex:none;display:grid;grid-template-columns:1fr 1fr;gap:8px;align-content:start}
.stat{padding:10px 12px;border-radius:calc(var(--r) * .7);background:color-mix(in srgb,var(--panel) 70%,transparent);border:1px solid var(--line)}.stat b{display:block;font-size:18px}
.tile{flex:none;display:grid;place-items:center;font-weight:800;color:#fff;border-radius:calc(var(--r) * .55)}
.grid{display:grid;gap:12px}.rowt{font-size:15px;font-weight:700}
.bar{height:6px;border-radius:9px;background:var(--panel2);overflow:hidden}.bar i{display:block;height:100%;border-radius:9px;background:linear-gradient(90deg,var(--acc),var(--acc2))}
.st{font-size:11.5px;font-weight:600;white-space:nowrap}.ok{color:var(--ok)}.warn{color:var(--warn)}.acc{color:var(--acc)}
.line{display:flex;gap:10px;align-items:center;padding:7px 0;border-top:1px solid var(--line);font-size:12.5px}
.cmdbar{display:none;align-items:center;gap:10px;padding:9px 14px;border-radius:var(--r);border:1px solid var(--line);background:var(--panel)}
.chatlist{width:256px;flex:none;padding:14px 10px;display:flex;flex-direction:column;gap:3px;border-right:1px solid var(--line);background:color-mix(in srgb,var(--panel) 60%,transparent)}
.cli{display:flex;align-items:center;gap:9px;padding:7px 9px;border-radius:calc(var(--r) * .6);color:var(--mut)}.cli.on{background:color-mix(in srgb,var(--acc) 15%,transparent);color:var(--text);font-weight:600}
.lbl{font-size:10.5px;font-weight:700;letter-spacing:.13em;color:var(--mut);margin:12px 9px 3px}
.cp{border-radius:calc(var(--r) + 6px);border:1px solid var(--line);background:var(--panel);padding:12px 14px;box-shadow:0 12px 36px rgba(0,0,0,.18)}
.panelR{width:286px;flex:none;border-left:1px solid var(--line);padding:16px;display:flex;flex-direction:column;gap:14px;background:color-mix(in srgb,var(--panel) 50%,transparent)}
.bubble{align-self:flex-end;max-width:560px;padding:11px 15px;border-radius:16px 16px 4px 16px;background:color-mix(in srgb,var(--acc) 20%,var(--panel));line-height:1.5}
.code{border-radius:calc(var(--r) * .6);border:1px solid var(--line);background:color-mix(in srgb,var(--bg) 70%,#000 10%);overflow:hidden}
${t.extra ?? ""}`;

const palette = ["#d97757", "#6f7cf6", "#2bb6a8", "#e5a50a", "#e0607e", "#4c9be8", "#8a63d2", "#3fa66b"];
const tile = (ch, i = 0, s = 34) => `<div class="tile" style="width:${s}px;height:${s}px;font-size:${Math.round(s * (ch.length > 1 ? 0.36 : 0.46))}px;background:linear-gradient(135deg,${palette[i % 8]},${palette[(i + 3) % 8]})">${ch}</div>`;
const NAV = [["◈", "Overview"], ["✦", "AI Chat"], ["▤", "Projects"], ["✎", "Documents"], ["⟳", "Automation"], ["▥", "Usage"], ["⇄", "AI & Setup"], ["⤓", "Installs"], ["⚙", "Settings"]];

function shell(t, on, body, opts = {}) {
  const brand = `<div class="brand">${hex(22, "var(--acc)")} Omnex</div>`;
  if (t.shell === "top" || t.shell === "pills") {
    const nav = t.shell === "top"
      ? `<div class="top">${brand}<div class="row" style="gap:20px;margin-left:12px">${NAV.slice(0, 8).map(([, n]) => `<span class="tn ${n === on ? "on" : ""}">${n}</span>`).join("")}</div><span class="grow"></span><div class="in" style="width:300px">⌕  Search models, skills, chats…  <span class="xs mono" style="float:right">Ctrl K</span></div><span class="chip"><span class="ok">●</span> 4 devices</span></div>`
      : `<div class="pills">${brand}<span style="width:14px"></span>${NAV.slice(0, 8).map(([i, n]) => `<span class="pl ${n === on ? "on" : ""}">${i} ${n}</span>`).join("")}<span class="grow"></span><div class="in" style="width:260px;border-radius:999px">⌕  Search everything</div></div>`;
    return `<div class="col" style="height:900px">${nav}${opts.full ? body : `<div class="main">${body}</div>`}</div>`;
  }
  const left = t.shell === "rail" || opts.rail
    ? `<div class="rail"><div style="margin-bottom:8px;color:var(--acc)">${hex(24, "var(--acc)")}</div>${NAV.map(([i, n]) => `<div class="ri ${n === on ? "on" : ""}">${i}</div>`).join("")}<span class="grow"></span><div class="ri">✸</div></div>`
    : `<div class="side">${brand}<div style="height:12px"></div>${NAV.map(([i, n]) => `<div class="nv ${n === on ? "on" : ""}"><i>${i}</i>${n}</div>`).join("")}<span class="grow"></span><div class="card row xs" style="padding:9px 10px"><span class="ok">●</span><span class="mut">Server healthy · 4 devices</span></div></div>`;
  return `<div class="app">${left}<div class="col">${t.shell === "rail" && !opts.full ? `<div style="padding:14px 24px 0"><div class="cmdbar"><span class="acc">⌘</span><span class="mut grow">Type a command or ask Omnex…</span><span class="chip"><span class="ok">●</span> 3 AIs ready</span><span class="chip"><span class="warn">●</span> Claude resets 2h 14m</span></div></div>` : ""}${opts.full ? body : `<div class="main">${body}</div>`}</div></div>`;
}

// ---------- pages ----------
const strip = () => `<div class="grid" style="grid-template-columns:repeat(6,1fr)">${[["1,286", "AI requests this month", "+12%", "ok"], ["$12.40", "spent this month", "of $20 budget", "ok"], ["61%", "answered by local AI", "free and private", "acc"], ["7", "tasks done today", "2 waiting", "warn"], ["4 / 4", "devices online", "synced", "ok"], ["128", "conversations", "2,940 messages", "mut"]].map(([a, b, c, k]) => `<div class="card" style="padding:12px 13px"><b style="font-size:20px">${a}</b><div class="mut sm">${b}</div><div class="st ${k}" style="margin-top:3px">${c}</div></div>`).join("")}</div>`;
const widget = (title, body, more = "") => `<div class="card" style="padding:14px;display:flex;flex-direction:column;gap:8px;min-width:0"><div class="row"><b class="wt grow" style="font-size:14px">${title}</b>${more ? `<span class="sm acc">${more}</span>` : ""}</div>${body}</div>`;
const line = (l, r, k = "mut") => `<div class="line"><span class="grow ell">${l}</span><span class="st ${k}">${r}</span></div>`;
const bars = [30, 42, 38, 55, 48, 70, 64];
function overview(t) {
  return shell(t, "Overview", `<div class="row"><div class="grow"><div class="h1">Command center</div><span class="mut sm">Monday, November 30 · everything Omnex is doing, at a glance</span></div><span class="btn">▥ Usage</span><span class="btn pri">＋ New chat</span></div>
${strip()}
<div class="grid" style="grid-template-columns:1.3fr 1fr 1fr;align-items:start">
<div style="display:flex;flex-direction:column;gap:12px">
<div class="hero" style="flex-direction:column;gap:8px"><span class="chip" style="align-self:flex-start">☀ Briefing</span><div class="htitle" style="font-size:20px">3 tasks finished overnight</div><div class="mut" style="line-height:1.5">Docs cleanup and two research runs are done. Claude resets in 2 h 14 m. 2 AI edits wait in Q1 plan.</div><div class="row"><span class="btn pri">✦ Daily digest</span><span class="btn">↺ Continue: Pricing rewrite</span></div></div>
${widget("Usage this week", `<div style="display:flex;align-items:flex-end;gap:6px;height:62px">${bars.map((b, i) => `<i style="flex:1;height:${b}%;border-radius:5px 5px 0 0;background:${i === 6 ? "var(--acc)" : "color-mix(in srgb,var(--acc) 35%,transparent)"}"></i>`).join("")}</div><div class="row xs mut" style="justify-content:space-between">${["Tue", "Wed", "Thu", "Fri", "Sat", "Sun", "Mon"].map((d) => `<span>${d}</span>`).join("")}</div>`, "Charts →")}
${widget("Continue", line("✦ Pricing page rewrite · Claude", "12 min") + line("✎ Q1 plan · 2 edits to review", "Review", "acc") + line("↺ Fix flaky login test · from Codex", "Pick up", "acc"), "All →")}
</div>
<div style="display:flex;flex-direction:column;gap:12px">
${widget("Your AIs", [["C", "Claude", "91% · 2h 14m", "warn", 91], ["G", "ChatGPT", "34%", "ok", 34], ["✦", "Gemini API", "$1.80 / $10", "ok", 18], ["Q", "Qwen3 8B · local", "loaded", "ok", 100]].map(([g, n, s, k, p], i) => `<div class="row" style="gap:10px;padding:4px 0">${tile(g, i, 28)}<div class="grow"><div class="row sm"><b class="grow">${n}</b><span class="st ${k}">${s}</span></div><div class="bar" style="margin-top:5px"><i style="width:${p}%;${k === "warn" ? "background:var(--warn)" : ""}"></i></div></div></div>`).join(""), "Limits →")}
${widget("Automation", line("● Add CSV export · step 4 of 9", "Running", "ok") + line("⏳ Refactor settings · Claude", "11:40", "warn") + line("📱 Summarize research · phone", "Queued", "warn") + line("⧉ Weekly research", "Fri 9:00", "acc"), "Queue →")}
</div>
<div style="display:flex;flex-direction:column;gap:12px">
${widget("Devices & server", line("💻 Desktop PC · this one", "● Live", "ok") + line("💻 MacBook", "● Live", "ok") + line("📱 Pixel phone", "● 4 min", "ok") + line("🛡 Server · backup 02:30", "Healthy", "ok"), "Manage →")}
${widget("Recent outputs", `<div class="grid" style="grid-template-columns:1fr 1fr;gap:8px">${["linear-gradient(135deg,#355c7d,#c06c84)", "linear-gradient(135deg,#134e5e,#71b280)"].map((g) => `<div style="height:62px;border-radius:calc(var(--r) * .6);background:${g}"></div>`).join("")}</div>` + line("📄 Research brief: AI laws", "Open", "acc"), "All →")}
${widget("What's new", `<div class="row">${tile("✸", 6, 30)}<div class="grow"><b>5.6.5 · New look</b><div class="mut sm">Continue from Claude Code…</div></div><span class="btn">Read</span></div>`)}
</div></div>`);
}

function chat(t) {
  const list = `<div class="chatlist"><div class="cli on">✎ <span class="grow">New chat</span><span class="xs mono mut">Ctrl N</span></div><div class="cli" style="color:var(--acc)">↺ Continue where you left off</div><div class="cli">⌕ <span class="grow">Search chats</span><span class="xs mono">Ctrl K</span></div><div class="cli">⇉ Multi-AI compare</div><div class="cli">🖼 Images</div>
<div class="lbl">PINNED</div><div class="cli">📌 Cover letter draft</div><div class="lbl">PROJECTS</div><div class="cli">▸ <span class="grow">Website refresh</span><span class="xs">3</span></div><div class="cli">▸ <span class="grow">Grant application</span><span class="xs">7</span></div>
<div class="lbl">TODAY</div><div class="cli" style="background:color-mix(in srgb,var(--text) 7%,transparent);color:var(--text)">Pricing page rewrite</div><div class="cli">Explain this SQL error</div><div class="lbl">YESTERDAY</div><div class="cli">Trip plan for Lisbon</div><div class="cli">Regex for postcodes</div>
<span class="grow"></span><div class="card row sm" style="padding:9px 11px"><span class="warn">●</span><span class="grow">Claude 91% used</span><span class="mut xs">2h 14m</span></div></div>`;
  const conv = `<div class="col" style="min-width:0"><div class="row" style="padding:12px 18px;border-bottom:1px solid var(--line)"><b>Pricing page rewrite</b><span class="chip">▤ Website refresh</span><span class="chip">${tile("C", 0, 14)} Claude Sonnet</span><span class="grow"></span><span class="btn">⇉ Ask another AI</span><span class="btn">Compare AIs</span><span class="btn">◧</span></div>
<div style="flex:1;display:flex;flex-direction:column;gap:14px;padding:18px max(22px,calc((100% - 780px)/2));overflow:hidden">
<div class="bubble">Rewrite the pricing section so it's shorter and friendlier. Keep the three plans and make the free plan stand out.</div>
<div class="row" style="align-items:flex-start;gap:12px">${tile("C", 0, 28)}<div class="grow" style="display:flex;flex-direction:column;gap:9px;line-height:1.6">
<div class="row sm" style="gap:6px"><span class="chip">✧ Thought for 6 s</span><span class="chip">📄 pricing.html</span><span class="chip ok">✓ 2 project files</span></div>
<div>Here's a tighter version. I cut it from 210 to 96 words and moved the free plan first with a highlight:</div>
<div class="code"><div class="row xs mut" style="padding:7px 12px;border-bottom:1px solid var(--line)"><span class="mono grow">pricing.html</span><span>⧉ Copy</span><span>⤓ Apply</span></div><pre class="mono" style="padding:10px 12px;font-size:12px;line-height:1.55">&lt;article class="plan featured"&gt;
  &lt;h3&gt;Free&lt;/h3&gt; &lt;p&gt;Everything you need to start.&lt;/p&gt;
&lt;/article&gt;</pre></div>
<div class="row xs mut" style="gap:12px"><span>⧉ Copy</span><span>↻ Retry</span><span>👍</span><span>👎</span><span>⑂</span><span>✚ memory</span><span class="grow"></span><span>1,240 tokens · 4.1 s</span></div></div></div>
</div>
<div style="padding:0 max(22px,calc((100% - 780px)/2)) 16px"><div class="cp"><div class="mut" style="padding:3px 2px 14px;font-size:14px">Ask anything…</div><div class="row"><span class="btn" style="border-radius:999px;padding:5px 10px">＋</span><span class="chip">🌐 Web</span><span class="chip">▤ Website refresh</span><span class="grow"></span><span class="chip" style="background:color-mix(in srgb,var(--acc) 22%,transparent)">${tile("C", 0, 14)} Claude Sonnet · Auto ▾</span><span class="btn" style="border-radius:999px;padding:5px 10px">🎙</span><span class="btn pri" style="border-radius:999px;padding:6px 11px">↑</span></div></div></div></div>`;
  const panel = `<div class="panelR"><div><div class="lbl" style="margin:0 0 6px">THIS CHAT</div>${line("AI", "Claude Sonnet")}${line("Project", "Website refresh")}${line("Web research", "Off")}</div>
<div><div class="row"><span class="lbl grow" style="margin:0">CONTEXT</span><span class="sm mut">40% used</span></div><div class="bar" style="margin:8px 0;height:7px"><i style="width:40%"></i></div>${line("Messages included", "18")}${line("Project files", "2")}</div>
<div><div class="lbl" style="margin:0 0 6px">USAGE</div><div class="row sm"><span class="grow">Claude 5-hour window</span><span class="st warn">91%</span></div><div class="bar" style="margin-top:6px"><i style="width:91%;background:var(--warn)"></i></div></div>
<div><div class="lbl" style="margin:0 0 6px">FILES IN THIS CHAT</div>${line("📄 pricing.html", "8 KB")}${line("📄 brand-guide.md", "3 KB")}</div></div>`;
  const inner = `<div style="display:flex;flex:1;min-height:0">${list}${conv}${panel}</div>`;
  if (t.shell === "top" || t.shell === "pills") return shell(t, "AI Chat", inner, { full: true });
  return shell({ ...t, shell: "rail" }, "AI Chat", inner, { full: true, rail: true });
}

function models(t) {
  const card = (n, sub, fit, k, i, inst) => `<div class="card" style="padding:12px;display:flex;flex-direction:column;gap:10px"><div class="row">${tile(n[0], i)}<div class="grow"><b class="ell">${n}</b><span class="mut sm ell">${sub}</span></div></div><div class="row"><span class="st ${k} grow">● ${fit}</span>${inst ? `<span class="st ok">✓ Installed</span>` : `<span class="btn ${i % 3 === 0 ? "pri" : ""}">Get</span>`}</div></div>`;
  return shell(t, "Installs", `<div class="row" style="gap:6px">${["⤓ Apps", "⬢ AI models", "✦ AI skills"].map((x, i) => `<span class="chip" style="${i === 1 ? "background:var(--acc);color:var(--accText)" : ""};padding:6px 13px">${x}</span>`).join("")}<span class="grow"></span><span class="mut sm">Download to</span><span class="btn">Ollama ▾</span><span class="mut sm">24 GB free memory</span></div>
<div class="row"><div class="in grow">⌕  Search Hugging Face, e.g. qwen3 coder</div><span class="btn">Trending ▾</span><span class="btn">All tasks ▾</span><span class="chip" style="background:var(--acc);color:var(--accText)">✓ Fits my PC</span><span class="btn">Open huggingface.co ↗</span></div>
<div class="hero"><div class="grow" style="display:flex;flex-direction:column;gap:9px"><span class="chip" style="align-self:flex-start">🔥 #1 trending this week</span><div class="row" style="gap:13px">${tile("T", 6, 48)}<div><div class="htitle">Ternary-Bonsai-2.5-27B</div><span class="mut sm">prism-ml · GGUF · apache-2.0 · updated 5 days ago</span></div></div><div class="mut" style="max-width:580px;line-height:1.5">A 27B model squeezed to 2-bit that runs on a gaming laptop. Tool calling, long context and fast speculative decoding.</div><div class="row"><span class="btn pri">↓ Download 7.2 GB</span><span class="btn">See sizes</span><span class="chip"><span class="ok">●</span> Fits your PC</span></div></div><div class="stats">${[["↓ 554k", "downloads"], ["♥ 892", "likes"], ["27B", "parameters"], ["128k", "context"]].map(([a, b]) => `<div class="stat"><b>${a}</b><span class="mut sm">${b}</span></div>`).join("")}</div></div>
<div><div class="row" style="margin-bottom:8px"><span class="rowt grow">Runs great on your PC</span><span class="sm acc">See all →</span></div><div class="grid" style="grid-template-columns:repeat(4,1fr)">${card("Qwen3-8B-GGUF", "unsloth · ↓ 4.1M · ♥ 2.3k", "Fits your PC", "ok", 0, true)}${card("Ministral-3-8B", "mistralai · ↓ 410k", "Fits your PC", "ok", 3)}${card("Inkling-2-Mini", "14B MoE · vision", "Tight fit", "warn", 4)}${card("whisper-large-v3", "0.8B · speech", "Fits your PC", "ok", 2)}</div></div>
<div><div class="row" style="margin-bottom:8px"><span class="rowt grow">Popular for Ollama</span><span class="sm acc">See all →</span></div><div class="grid" style="grid-template-columns:repeat(4,1fr)">${card("qwen3", "Alibaba · 0.6b–32b", "8b fits", "ok", 1)}${card("gemma3", "Google · vision", "12b fits", "ok", 5)}${card("deepseek-r1", "DeepSeek · reasoning", "14b tight", "warn", 7)}${card("llama3.3", "Meta · 70b", "Too big", "warn", 6)}</div></div>`);
}

// ---------- render ----------
fs.mkdirSync(work, { recursive: true });
const only = process.argv[2];
const shot = (file, html, w = 1440, h = 900) => {
  const f = path.join(work, path.basename(file, ".png") + ".html");
  fs.writeFileSync(f, html);
  try { execFileSync(edge, ["--headless", "--disable-gpu", "--hide-scrollbars", "--allow-file-access-from-files", "--force-device-scale-factor=1", `--user-data-dir=${path.join(work, "p-" + path.basename(file, ".png"))}`, `--window-size=${w},${h}`, `--screenshot=${file}`, "file:///" + f.replace(/\\/g, "/")], { stdio: "ignore" }); } catch {}
};
for (const t of T) {
  if (only && t.id !== only) continue;
  const slug = `${t.id}-${t.name.toLowerCase().replace(/[^a-z]+/g, "-")}`;
  for (const [page, fn] of [["overview", overview], ["chat", chat], ["models", models]]) {
    shot(path.join(dir, `${slug}-${page}.png`), `<!doctype html><html><head><meta charset="utf-8"><style>${css(t)}</style></head><body>${fn(t)}</body></html>`);
  }
  // Theme board: the three pages side by side with the name and description.
  const u = (p) => `file:///${dir.replace(/\\/g, "/")}/${slug}-${p}.png`;
  shot(path.join(dir, `${slug}-board.png`), `<!doctype html><meta charset="utf-8"><style>body{margin:0;width:2400px;height:640px;background:#111;font-family:Segoe UI;color:#eee;padding:24px;box-sizing:border-box}h1{margin:0;font-size:30px}p{margin:4px 0 16px;color:#aaa;font-size:16px}.g{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}img{width:100%;border-radius:8px;border:1px solid #333}span{font-size:14px;color:#999}</style><h1>${t.id} · ${t.name}</h1><p>${t.tag} Menu: ${t.shell === "top" ? "top bar" : t.shell === "pills" ? "pill bar" : t.shell === "rail" ? "floating icon rail" : "sidebar"}.</p><div class="g"><div><img src="${u("overview")}"><span>Overview</span></div><div><img src="${u("chat")}"><span>AI Chat</span></div><div><img src="${u("models")}"><span>Installs → AI models</span></div></div>`, 2400, 640);
}
if (!only) {
  const cells = T.map((t) => { const slug = `${t.id}-${t.name.toLowerCase().replace(/[^a-z]+/g, "-")}`; return `<figure><img src="file:///${dir.replace(/\\/g, "/")}/${slug}-overview.png"><figcaption><b>${t.id} · ${t.name}</b><br><span>${t.tag}</span></figcaption></figure>`; }).join("");
  shot(path.join(dir, "00-all-themes.png"), `<!doctype html><meta charset="utf-8"><style>body{margin:0;width:2600px;background:#111;font-family:Segoe UI;color:#eee;padding:26px;box-sizing:border-box}h1{margin:0 0 16px;font-size:32px}.g{display:grid;grid-template-columns:repeat(5,1fr);gap:18px}img{width:100%;border-radius:8px;border:1px solid #333}figure{margin:0}figcaption{margin-top:6px;font-size:15px;line-height:1.35}span{color:#aaa;font-size:13px}</style><h1>Omnex · 10 new themes (store look)</h1><div class="g">${cells}</div>`, 2600, 1000);
}
console.log("ok");
