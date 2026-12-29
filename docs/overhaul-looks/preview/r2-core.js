// Omnex overhaul, round 2: three finalists (Clean Slate, Launcher, Orbit), three variations each.
// OX.vscreen({ v, h, t, m, c }) returns one 1440 x 900 screen: v = variation id (CS-A ... OR-C), h = hub id,
// t = "light", m = "adv", c = Settings category. Each variation (r2-*.js) draws its own shell, Home and all 8 hub bodies;
// only small atoms (message bubbles, gesture rows, the kept Live Stage / Downloads bar / HUD panels) are shared.
// Spec: docs/superpowers/specs/2026-12-27-full-overhaul-looks.md ("Round 2").
(() => {
  const OX = window.OX;
  const { I, PI, D, btn, ib, chip, tog, seg, meter, dot, row, panel, link, kbd, sel, ctl } = OX;

  OX.V = [];
  OX.addVar = (v) => { OX.V.push(v); };
  OX.varOf = (id) => OX.V.find((v) => v.id === id) || OX.V[0];
  OX.FAMS = [
    { id: "cs", name: "Clean Slate", round1: 4, keeps: "Big greeting with one ask box, centered pill tabs on top, and the soft, minimal look (the owner's picks).", fav: true },
    { id: "la", name: "Launcher", round1: 5, keeps: "Bottom dock, big hub tiles and the Continue card (assumed: the owner skipped this question)." },
    { id: "or", name: "Orbit", round1: 7, keeps: "The ring around Argus and the calm sci-fi glow (assumed: the owner skipped this question)." },
  ];

  OX.vctx = (q) => {
    const V = OX.varOf(q.v);
    const h = OX.hub(q.h) ? q.h : "home";
    return { v: V.id, V, h, t: q.t === "light" ? "light" : "dark", adv: q.m === "adv", c: q.c || "",
      look: { n: V.id, name: V.name, label: `${V.fam === "cs" ? "Clean Slate" : V.fam === "la" ? "Launcher" : "Orbit"} ${V.letter} · ${V.sub}` } };
  };
  OX.vscreen = (q) => {
    const ctx = OX.vctx(q);
    const V = ctx.V;
    const body = V.hubs[ctx.h](ctx);
    return `<div class="scr r2 fam-${V.fam} v-${V.key} ${ctx.t === "light" ? "light" : ""} hub-${ctx.h} ${ctx.adv ? "adv" : ""}">${V.shell(ctx, body)}</div>`;
  };

  // ---------- extra sample data for round 2 (realistic examples, not live values) ----------
  const D2 = {
    specs: [["GPU", "RX 6600 · 8 GB", "gpu"], ["RAM", "64 GB", "memory"], ["Models drive", "G: · 412 GB free", "disk"], ["Budget", "60 GB on G:", "sliders"]],
    // name, provider, role, speed, logic, fit, fit %, strength, weakness, state
    best: [
      ["qwen4:35b-a3b", "ollama", "Smartest that fits", "14.2 tok/s", "10/10", "2.5 GB GPU + RAM", 74, "Best answers, lessons and code help", "First word takes about 2 s", "Installed"],
      ["qwen3:1.7b", "ollama", "Fastest", "131.8 tok/s", "8/10", "Fits on the GPU", 22, "Instant voice replies", "Weak on hard questions", "Installed"],
      ["qwen3.5:9b", "ollama", "Balanced", "8.1 tok/s", "10/10", "Fills the GPU", 92, "Strong logic, all on the GPU", "Voice has to share the GPU", "62%"],
      ["Whisper small.en", "local-openai", "Hearing", "0.3–0.6 s", "—", "466 MB · CPU", 8, "Fewer misheard wake words", "English only", "New"],
      ["Orpheus char:atlas", "local-openai", "Argus's voice", "0.6× real time", "—", "GPU while talking", 30, "Natural British voice", "Uses the GPU while it talks", "Installed"],
    ],
    flow: ["Detect this PC", "Find the best models", "Estimate the fit", "Real speed test", "Set up every feature"],
    feats: ["Chat", "Argus voice", "Hearing", "Lessons", "Code help", "Camera: Show and ask"],
    offline: [["Wikipedia (English)", "6.9 million articles · 112 GB", "book"], ["Lessons from articles", "Any article → 5 steps + quiz", "cap"], ["Saved articles", "18 saved · 2 read today", "note"]],
    devices: [["This PC", "Windows · server host", "monitor", "Now"], ["MacBook", "macOS · synced", "laptop", "2 min"], ["Android phone", "Omnex Mobile", "phone", "6 min"]],
    apps: [["SignalRGB", "2.4 · up to date"], ["Ollama", "0.9 · update ready"], ["Docker Desktop", "running · 3 containers"]],
  };
  OX.D2 = D2;

  // ---------- atoms ----------
  const A = {};
  A.tabs = (ctx, cls = "") => {
    const t = OX.tabsOf(ctx);
    return t.length ? `<nav class="t2 ${cls}">${t.map(([id, l, a], i) => `<span class="${i === 0 ? "on" : ""} ${a ? "adv" : ""}">${l}</span>`).join("")}</nav>` : "";
  };
  A.acts = (ctx) => OX.actions(ctx).join("");
  A.homeSeg = (cls = "") => seg(["*Today", "Inbox 4", "Weekly report", "What's New"], { cls });
  A.brief = () => OX.homeBits.brief();
  A.inbox = (n = 4) => OX.homeBits.inboxRows(n);
  A.sched = (n = 3) => OX.homeBits.schedRows(n);
  A.pcRows = () => OX.homeBits.pcRows();
  A.greet = () => `Good evening, ${D.user}`;
  A.askBox = (ph = "Ask anything, or say “Hey Argus”", cls = "") => `<div class="askb ${cls}"><div class="askb-ph">${ph}</div><div class="comp-row">${ib("attach")}${ib("mic")}<span class="chip model">${PI("ollama", 16)}qwen4:35b-a3b${I("chevD", 12)}</span><span class="sp"></span><span class="hint">Local first</span>${btn("", { icon: "send", kind: "pri", cls: "send" })}</div></div>`;
  A.msgs = (n) => OX.bits.msgs(n);
  A.composer = (ctx, cls = "") => OX.bits.composer(ctx, { cls });
  A.chatRows = (n = 6, a = 0) => D.chats.slice(a, a + n).map(([t, m, w, p], i) => `<div class="cv ${a + i === 0 ? "on" : ""}">${PI(p, 18)}<span class="cv-t">${t}</span><small>${w}</small></div>`).join("");
  A.chatHead = (ctx) => `<div class="th-h"><div><b>${D.chats[0][0]}</b><small>Chat · started 8:31 PM · qwen4:35b-a3b on this PC</small></div><span class="sp"></span>${ctx.adv ? btn("Branch", { icon: "split", kind: "ghost" }) + btn("Share", { icon: "external", kind: "ghost" }) : ""}${chip("On this PC", { dot: "ok" })}</div>`;
  A.stage = (o) => OX.stage(o);
  A.hud = (i, cls = "") => OX.hud(D.hud[i][0], D.hud[i][1], cls);
  A.huds = (n, cls) => OX.hudSet(n, cls);
  A.protocols = (n = 4) => OX.bits.protocols(n);
  A.calling = () => OX.bits.calling();
  A.persona = () => seg(["*Adapts to me", "British butler", "Professional"]);
  A.speaks = () => seg(["*When it matters", "Often", "Only when asked"]);
  A.camView = (cls = "") => OX.bits.camView({ cls });
  A.gRow = (g) => OX.bits.gRow(g);
  A.gRows = (n = 6) => D.gestures.slice(0, n).map(OX.bits.gRow).join("");
  A.groups = () => OX.bits.groups();
  A.profile = () => seg(["*Music", "Gaming", "Lessons", "Presenting"]);
  A.tries = () => `<div class="tries">${[88, 64, 71, 0, 0].map((v) => `<i class="${v ? (v < 70 ? "warn" : "ok") : ""}">${v || "–"}</i>`).join("")}</div>`;
  A.SESS = { run: "Running", need: "Needs you", done: "Done", pause: "Paused" };
  A.sessRows = (n = 5) => D.sessions.slice(0, n).map(([st, t, a, w], i) => `<div class="ss ${i === 0 ? "on" : ""}"><i class="st ${st}"></i><span class="cv-t">${t}</span><small>${w}</small></div>`).join("");
  A.trU = () => `<div class="tr-u">${OX.av("A")}<span>Show why a gesture missed: draw the hand points and the closest match over the camera.</span></div>`;
  A.steps = (n = 5) => `<div class="steps">${D.steps.slice(0, n).map(([v, f, r]) => `<div class="step">${I(v === "Ran" ? "terminal" : v === "Read" ? "eye" : "edit", 14)}<span class="mut">${v}</span><code>${f}</code><span class="sp"></span><small class="${r.includes("passed") ? "okt" : ""}">${r}</small></div>`).join("")}</div>`;
  A.diff = (n = 5) => `<div class="diff"><div class="diff-h">${I("page", 13)}<code>src/companion/HudPanels.tsx</code><span class="sp"></span><small><span class="okt">+24</span> <span class="badt">−6</span></small></div>${[["41", " ", "  const age = now - p.at;"], ["42", "-", "  const op = 1;"], ["42", "+", "  const op = dropped ? fade(age, FADE_MS) : 1;"], ["43", "+", "  if (op <= 0) return null;"], ["44", " ", "  return <div className=\"hud\" style={{ opacity: op }}>"]].slice(0, n).map(([nn, k, t]) => `<div class="dl ${k === "+" ? "add" : k === "-" ? "del" : ""}"><span>${nn}</span><code>${k} ${t.replace(/</g, "&lt;")}</code></div>`).join("")}</div>`;
  A.perm = (cls = "") => `<div class="perm ${cls}">${I("terminal", 16)}<div><b>Claude Code wants to run a command</b><code>git commit -m "Gesture doctor: why-overlay"</code></div><span class="sp"></span>${btn("Deny", { kbd: "D" })}${btn("Allow", { kind: "pri", kbd: "A" })}</div>`;
  A.codeAsk = () => `<div class="comp sm"><div class="comp-row"><span class="comp-ph">Ask Claude Code to change something…</span><span class="sp"></span>${chip("Ask")}${btn("", { icon: "send", kind: "pri", cls: "send" })}</div></div>`;
  A.kv = (pairs) => pairs.map(([k, v]) => `<div class="kv"><span>${k}</span><b>${v}</b></div>`).join("");
  A.codeKV = () => A.kv([["Status", `${dot("run")} Running · 6 min`], ["Agent", "Claude Code"], ["Model", "Opus 5.5 · High"], ["Mode", "Ask"], ["Branch", "<code>gesture-doctor</code>"], ["Worktree", "Yes"], ["Changes", `<span class="okt">+65</span> <span class="badt">−11</span> · 3 files`], ["Tests", `<span class="okt">41 passed</span>`]]);
  A.note = () => OX.bits.note();
  A.libRows = (n = 6) => D.library.slice(0, n).map(([t, s, ic], i) => `<div class="lr ${i === 2 ? "on" : ""}">${I(ic, 16)}<div class="lr-t"><b>${t}</b><small>${s}</small></div></div>`).join("");
  A.libFilters = () => `<div class="fl">${["All", "Projects", "Notes", "Documents", "PDFs", "Offline"].map((f, i) => `<span class="${i === 0 ? "on" : ""}">${f}</span>`).join("")}</div>`;
  A.LIBX = ["Argus Control comes first: protocols, SignalRGB by voice and the PC guardian.", "Gaming, Work, Night and Movie protocols, plus your own made by voice.", "Near-misses need a second check. The wake threshold is now 0.62.", "Night dims the lights at 11 PM and resumes downloads. Movie turns the lights off.", "Chapter 4: HUD panels, briefings and the morning routine.", "Any article can become a 5-step lesson with a quiz at the end."];
  A.modelTable = (n) => OX.bits.modelTable(n);
  A.clouds = () => OX.bits.clouds();
  A.bench = () => [["qwen3:1.7b", 131.8], ["qwen4:35b-a3b", 14.2], ["qwen3.5:9b", 8.1], ["qwen3:8b", 5.2]].map(([m, v]) => `<div class="bn"><span>${m}</span><span class="bn-bar"><i style="width:${Math.max(4, (v / 131.8) * 100)}%"></i></span><b>${v} tok/s</b></div>`).join("");
  A.pcTiles = () => OX.bits.pcTiles();
  A.spark = () => OX.bits.spark();
  A.drives = () => [["C:", "System", 8, 476], ["G:", "Work and caches", 412, 1863], ["N:", "Projects", 1210, 1863]].map(([d, n, free, tot]) => `<div class="drv"><b>${d}</b><div><small>${n} · ${free} GB free of ${tot} GB</small>${meter(Math.round((1 - free / tot) * 100), free < 20 ? "warn" : "")}</div></div>`).join("");
  A.server = () => `${row("Sync server", "Self-hosted over Tailscale", chip("Healthy", { dot: "ok" }))}${row("Devices", "This PC · MacBook · Android phone", `<span class="val">Synced 2 min ago</span>`)}${row("Backups", "Nightly at 2:00 AM to G:", tog(true))}`;
  A.dlNow = () => `<div class="dl-now">${PI("ollama", 22)}<div><b>qwen3.5:9b</b><small>24.6 MB/s · 3 min left</small>${meter(62)}</div><span class="pct">62%</span></div>`;
  A.queue = () => D.queue.map(([n, s, k]) => `<div class="q">${I("dl", 14)}<span>${n}</span><span class="sp"></span><small>${s} · ${k}</small></div>`).join("");
  A.cleanUp = () => `<div class="warnline">${I("disk", 15)}<span>Disk C: has 8 GB free. Move caches to G: to free 41 GB.</span><span class="sp"></span>${btn("Clean up", { kind: "pri" })}</div>`;
  A.lessons = (n = 3) => D.lessons.slice(0, n).map(([t, s, st]) => `<div class="ls2"><span class="g-ic">${I("cap", 15)}</span><div class="g-t"><b>${t}</b><small>${s}${st ? ` · step ${st} of 5` : ""}</small></div>${st && st < 5 ? btn("Continue", { kind: "ghost" }) : st === 5 ? chip("Done", { dot: "ok" }) : btn("Start", { kind: "ghost" })}</div>`).join("");

  // One-press local AI: "Best models for this PC" (owner's answers: built-in list + online check, estimate then real test,
  // chat/voice/hearing/lessons/code features, a budget on a picked drive, monthly check that asks first).
  A.specs = (cls = "") => `<div class="specs ${cls}">${D2.specs.map(([k, v, ic]) => `<span class="spec">${I(ic, 14)}<small>${k}</small><b>${v}</b></span>`).join("")}</div>`;
  A.bestBtn = (label = "Find the best models for this PC") => btn(label, { icon: "sparkle", kind: "pri", cls: "best-btn" });
  A.flow = (at = 5, cls = "") => `<div class="flow ${cls}">${D2.flow.map((s, i) => `<span class="${i < at ? "done" : i === at ? "now" : ""}"><i>${i < at ? I("check", 11) : i + 1}</i>${s}</span>`).join("")}</div>`;
  A.bestRows = (n = 5, o = {}) => D2.best.slice(0, n).map(([m, p, role, sp, lg, fit, fp, plus, minus, st]) => `<div class="bm">${PI(p, 22)}<div class="bm-t"><b>${m}</b><small>${role} · ${sp}${lg !== "—" ? ` · logic ${lg}` : ""}</small></div>${o.notes === false ? "" : `<div class="bm-n"><small class="okt">+ ${plus}</small><small class="mut">− ${minus}</small></div>`}<div class="bm-f"><small>${fit}</small>${meter(fp, fp > 90 ? "warn" : "")}</div>${st === "Installed" ? chip("Installed", { dot: "ok" }) : st === "New" ? chip("New", { cls: "acc" }) : chip(st, { dot: "run" })}</div>`).join("");
  A.bestNote = () => `<small class="mut">Checks once a month and asks before it changes anything. Last check Dec 1.</small>`;

  // A round gauge (Orbit variations).
  A.gauge = (pct, big, small = "", o = {}) => {
    const s = o.s || 92, r = 40, c = 2 * Math.PI * r;
    return `<div class="gauge ${o.cls || ""}" style="width:${s}px"><svg width="${s}" height="${s}" viewBox="0 0 100 100"><circle cx="50" cy="50" r="${r}" class="g-bg"/><circle cx="50" cy="50" r="${r}" class="g-fg ${o.warn ? "warn" : ""}" stroke-dasharray="${(c * pct / 100).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 50 50)"/></svg><span class="g-v"><b>${big}</b>${small ? `<small>${small}</small>` : ""}</span></div>`;
  };

  // Settings: search, the 8 categories (links), the open category's rows.
  A.curCat = (ctx) => OX.SET.find((c) => c.id === (ctx.c || "appearance")) || OX.SET[1];
  A.catHref = (ctx, id) => OX.href(ctx, "settings", window.OX_PDF ? {} : { c: id });
  A.cats = (ctx, cls = "", o = {}) => { const cur = A.curCat(ctx); return `<nav class="cats2 ${cls}">${OX.SET.map((c) => `<a class="${c.id === cur.id ? "on" : ""}" href="${A.catHref(ctx, c.id)}">${o.icon === false ? "" : I(c.icon, o.is || 16)}<span>${c.label}</span>${o.count ? `<small>${c.id === "appearance" ? 7 : c.rows.length}</small>` : ""}</a>`).join("")}</nav>`; };
  A.setSearch = (cls = "") => `<div class="srch big ${cls}">${I("search", 16)}<span>Find a setting: try “wake word”, “motion” or “backups”</span>${kbd("Ctrl F")}</div>`;
  A.setRows = (ctx) => OX.bits.catRows(ctx, A.curCat(ctx));
  A.setFoot = () => `<small class="mut set-tip">${I("gear", 12)} Each hub's gear opens its own category here.</small>`;

  OX.A = A;
})();
