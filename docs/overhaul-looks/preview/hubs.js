// Omnex overhaul looks: the body of every hub except Home (each look draws its own Home in looks-*.js).
// OX.body[hub](ctx, layout) returns HTML. Layouts let looks organize a hub differently; Simple mode is the default.
(() => {
  const OX = window.OX;
  const { I, PI, D, btn, ib, chip, tog, seg, meter, dot, av, row, panel, link, kbd, argus, crt, stage, ctl, sel } = OX;

  // ---------------- Chat ----------------
  const msgs = (n = 4) => D.thread.slice(0, n).map(([r, t], i) => r === "u"
    ? `<div class="msg u"><div class="bb">${t}</div></div>`
    : i === 1 ? `<div class="msg a"><div class="msg-av">${PI("ollama", 26)}</div><div class="msg-w"><div class="meta">qwen4:35b-a3b · local · 14 tok/s</div><div class="bb">${t}</div></div></div>`
    : `<div class="msg a"><div class="msg-av">${PI("ollama", 26)}</div><div class="msg-w"><div class="meta">qwen4:35b-a3b · local · 14 tok/s</div><div class="bb">${t}</div>${i === 3 ? `<div class="act-card">${I("check", 15)}<div><b>Changed 2 voice settings</b><small>Wake threshold 0.55 → 0.62 · near-misses: August, Angus</small></div><span class="sp"></span>${btn("Undo", { kind: "ghost" })}</div><div class="msg-acts">${btn("Copy", { icon: "page", kind: "ghost" })}${btn("Read aloud", { icon: "wave", kind: "ghost" })}</div>` : ""}</div></div>`).join("");
  const composer = (ctx, o = {}) => `<div class="comp ${o.cls || ""}">
    <div class="comp-ta">Message qwen4:35b-a3b… type / for templates</div>
    <div class="comp-row">${ib("attach")}${ib("mic")}<span class="chip model">${PI("ollama", 16)}qwen4:35b-a3b${I("chevD", 12)}</span>${ctx.adv ? chip("Thinking: collapsed", { icon: "brain" }) + chip("Templates", { icon: "docs" }) : ""}<span class="sp"></span><span class="hint">Local first</span>${btn("", { icon: "send", kind: "pri", cls: "send" })}</div>
  </div>`;
  const convList = (n = 7) => {
    const g = [["Today", 0, 4], ["Earlier", 4, n]];
    return g.map(([t, a, b]) => `<div class="grp">${t}</div>` + D.chats.slice(a, b).map(([title, m, w, p], i) => `<div class="cv ${a + i === 0 ? "on" : ""}">${PI(p, 18)}<span class="cv-t">${title}</span><small>${w}</small></div>`).join("")).join("");
  };
  const chat = (ctx, lay = "list") => {
    const head = `<div class="th-h"><div><b>${D.chats[0][0]}</b><small>Chat · started 8:31 PM</small></div><span class="sp"></span>${chip("On this PC", { dot: "ok" })}${ctx.adv ? btn("Branch", { icon: "split", kind: "ghost" }) + btn("Share", { icon: "external", kind: "ghost" }) : ""}</div>`;
    const thread = `<div class="thread">${msgs()}</div>`;
    if (lay === "focus") return `<div class="b-chat focus">
      <div class="th-bar">${btn("History", { icon: "clock", kind: "ghost" })}${btn("New chat", { icon: "plus", kbd: "Ctrl N" })}<span class="sp"></span>${chip("8 chats today")}</div>
      <div class="th-col">${head}${thread}${composer(ctx)}</div></div>`;
    return `<div class="b-chat list">
      <aside class="cl">${btn("New chat", { icon: "plus", kind: "pri", kbd: "Ctrl N", cls: "wide" })}<div class="srch">${I("search", 14)}<span>Search chats</span></div>${convList(lay === "compact" ? 6 : 7)}</aside>
      <div class="th-col">${head}${thread}${composer(ctx)}</div></div>`;
  };

  // ---------------- Argus ----------------
  const calling = () => row("Wake word", "Say it, then talk", `<span class="val">“Hey Argus”</span>`) + row("Push-to-talk", "", kbd("Ctrl Shift Space")) + row("Always listen", "Mic stays on; Mic off pauses it", tog(true));
  const personality = () => `<div class="vstk">${seg(["*Adapts to me", "British butler", "Professional"])}<small class="mut">Argus picks a tone from how you talk to it.</small></div>`;
  const speaks = () => `<div class="vstk">${seg(["*When it matters", "Often", "Only when asked"])}<small class="mut">Briefings at 7:30 AM and 9:00 PM.</small></div>`;
  const protocols = (n = 4) => `<div class="protos">${D.protocols.slice(0, n).map(([n2, d, ic]) => `<div class="proto">${I(ic, 18)}<div><b>${n2}</b><small>${d}</small></div>${btn("Run", { kind: "ghost" })}</div>`).join("")}</div>`;
  const argusHub = (ctx, lay = "hero") => {
    const cards = [
      panel("Calling it", calling(), { icon: "mic" }),
      panel("How Argus acts", `<div class="vstk"><small class="mut">Personality</small>${seg(["*Adapts to me", "British butler", "Professional"])}<small class="mut">Speaks up</small>${seg(["*When it matters", "Often", "Only when asked"])}</div>`, { icon: "user" }),
      panel("HUD panels", row("Show HUD panels", "Timers, stats and lesson steps · fade after 12 s", tog(true)), { icon: "layers" }),
    ];
    if (ctx.adv) cards.splice(2, 0, panel("Tune everything", row("Voice", "char:atlas", sel("char:atlas")) + row("Brain", "", sel("Auto by task")), { icon: "sliders" }));
    if (lay === "side") return `<div class="b-argus side">
      <div class="ag-l">${panel("Live stage", stage({ size: 200, huds: 2 }), { icon: "eye", right: link("Use CRT Bot"), cls: "pn-stage" })}${panel("Protocols", protocols(4), { icon: "bolt", right: link("New by voice") })}</div>
      <div class="ag-r">${cards.join("")}</div></div>`;
    return `<div class="b-argus hero">
      <div class="ag-top">${panel("Live stage", stage({ size: 230, huds: 2, chips: 6 }), { icon: "eye", right: link("Use CRT Bot"), cls: "pn-stage" })}<div class="ag-r">${cards.join("")}</div></div>
      ${panel("Protocols", protocols(4), { icon: "bolt", right: link("New by voice") })}</div>`;
  };

  // ---------------- Camera ----------------
  const camView = (o = {}) => `<div class="cam-view ${o.cls || ""}">
    <svg viewBox="0 0 400 260" class="cam-svg" preserveAspectRatio="xMidYMax meet">
      <path d="M130 260 C135 190 165 160 200 158 C235 160 265 190 270 260 Z" fill="#26323d"/><circle cx="200" cy="112" r="40" fill="#2c3a46"/>
      <g stroke="var(--acc)" stroke-width="2" fill="none" stroke-linecap="round"><path d="M292 176 L300 140 M300 140 L296 112 M300 140 L312 118 L316 96 M306 150 L322 132 L330 114 M304 162 L322 154 L334 142 M292 176 L278 152 L270 134"/></g>
      <g fill="var(--acc)">${[[292, 176], [300, 140], [296, 112], [312, 118], [316, 96], [322, 132], [330, 114], [322, 154], [334, 142], [278, 152], [270, 134]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3"/>`).join("")}</g>
      <rect x="254" y="84" width="96" height="104" fill="none" stroke="var(--acc)" stroke-width="1" stroke-dasharray="4 4"/>
    </svg>
    <span class="cam-tag">${dot("ok")}Camera on · 30 fps</span><span class="cam-hit">Thumbs up · 94%</span>
  </div>`;
  const gRow = ([n, d, r]) => `<div class="g-row"><span class="g-ic">${I("hand", 16)}</span><div class="g-t"><b>${n}</b><small>${d}</small></div><span class="rel ${r < 80 ? "warn" : ""}">${r}%</span>${r < 80 ? btn("Practice", { kind: "ghost" }) : `<span class="g-sp"></span>`}${tog(true)}</div>`;
  const groups = () => `<div class="g-grps">${D.groups.map(([id, l, ic], i) => `<span class="g-grp ${i === 0 ? "on" : ""}">${I(ic, 14)}${l}</span>`).join("")}</div>`;
  const camera = (ctx, lay = "split") => {
    const guide = panel("What can I do?", `<div class="g-prof"><span class="mut">Profile</span>${seg(["*Music", "Gaming", "Lessons", "Presenting"])}<span class="sp"></span>${chip("Switches by context", { icon: "auto" })}</div>${groups()}<div class="g-list">${D.gestures.slice(0, lay === "stack" ? 4 : 5).map(gRow).join("")}</div>`, { icon: "hand", right: link("Open the full manager") });
    const practice = panel("Practice", `<div class="prac"><div class="prac-big"><b>Thumbs down</b><small>Guided drill · 5 tries · score per try</small></div><div class="tries">${[88, 64, 71, 0, 0].map((v) => `<i class="${v ? (v < 70 ? "warn" : "ok") : ""}">${v ? v : "–"}</i>`).join("")}</div>${btn("Start drill", { kind: "pri", icon: "play" })}</div>`, { icon: "target" });
    const ask = panel("Show and ask", `<div class="ask">${I("eye", 16)}<span>Hold something up and ask Argus about it.</span><span class="sp"></span>${btn("Ask", { icon: "mic" })}</div>`, { icon: "scan" });
    if (lay === "stack") return `<div class="b-cam stack"><div class="cam-top">${camView({ k: 1 })}<div class="cam-side">${practice}${ask}</div></div>${guide}</div>`;
    return `<div class="b-cam split"><div class="cam-l">${camView()}${ask}</div><div class="cam-r">${guide}${practice}</div></div>`;
  };

  // ---------------- Code ----------------
  const SESS = { run: ["Running", "run"], need: ["Needs you", "need"], done: ["Done", "done"], pause: ["Paused", "pause"] };
  const sessList = () => ["run", "need", "done"].map((k) => `<div class="grp">${SESS[k][0]}</div>` + D.sessions.filter((s) => s[0] === k).map(([st, t, a, w], i) => `<div class="ss ${st === "run" ? "on" : ""}"><i class="st ${st}"></i><span class="cv-t">${t}</span><small>${w}</small></div>`).join("")).join("");
  const transcript = (ctx) => `<div class="tr">
    <div class="tr-h"><div><small class="mut">Omnex · Claude Code · worktree</small><b>Gesture doctor: why-overlay</b></div><span class="sp"></span>${seg(["*Transcript", "Changes 3", "Terminal"])}</div>
    <div class="tr-u">${OX.av("A")}<span>Show why a gesture missed: draw the hand points and the closest match over the camera.</span></div>
    <div class="steps">${D.steps.map(([v, f, r]) => `<div class="step">${I(v === "Ran" ? "terminal" : v === "Read" ? "eye" : "edit", 14)}<span class="mut">${v}</span><code>${f}</code><span class="sp"></span><small class="${r.includes("passed") ? "okt" : ""}">${r}</small></div>`).join("")}</div>
    <div class="diff"><div class="diff-h">${I("page", 13)}<code>src/companion/HudPanels.tsx</code><span class="sp"></span><small><span class="okt">+24</span> <span class="badt">−6</span></small></div>${[["41", " ", "  const age = now - p.at;"], ["42", "-", "  const op = 1;"], ["42", "+", "  const op = dropped ? fade(age, FADE_MS) : 1;"], ["43", "+", "  if (op <= 0) return null;"], ["44", " ", "  return <div className=\"hud\" style={{ opacity: op }}>"]].map(([n, k, t]) => `<div class="dl ${k === "+" ? "add" : k === "-" ? "del" : ""}"><span>${n}</span><code>${k} ${t.replace(/</g, "&lt;")}</code></div>`).join("")}</div>
    <div class="perm">${I("terminal", 16)}<div><b>Claude Code wants to run a command</b><code>git commit -m "Gesture doctor: why-overlay"</code></div><span class="sp"></span>${btn("Deny", { kbd: "D" })}${btn("Allow", { kind: "pri", kbd: "A" })}</div>
    <div class="comp sm"><div class="comp-row"><span class="comp-ph">Ask Claude Code to change something…</span><span class="sp"></span>${chip("Ask")}${btn("", { icon: "send", kind: "pri", cls: "send" })}</div></div>
  </div>`;
  const details = () => `<aside class="det">${[["Status", `${dot("run")} Running · 6 min`], ["Agent", "Claude Code"], ["Model", "Opus 5.5 · High"], ["Mode", "Ask"], ["Branch", "<code>gesture-doctor</code>"], ["Worktree", "Yes"], ["Changes", `<span class="okt">+65</span> <span class="badt">−11</span> · 3 files`], ["Tests", `<span class="okt">41 passed</span>`]].map(([k, v]) => `<div class="kv"><span>${k}</span><b>${v}</b></div>`).join("")}</aside>`;
  const code = (ctx, lay = "three") => `<div class="b-code ${lay}">
    <aside class="cl">${btn("New session", { icon: "plus", kind: "pri", cls: "wide" })}${sessList()}${ctx.adv ? `<div class="grp">Environments</div><div class="ss">${I("folder", 14)}<span class="cv-t">Omnex</span><small>3</small></div><div class="ss">${I("folder", 14)}<span class="cv-t">omnex-mobile</span><small>1</small></div>` : ""}</aside>
    ${transcript(ctx)}${lay === "three" ? details() : ""}</div>`;

  // ---------------- Library ----------------
  const libRow = ([t, s, ic], i) => `<div class="lr ${i === 2 ? "on" : ""}">${I(ic, 16)}<div class="lr-t"><b>${t}</b><small>${s}</small></div></div>`;
  const note = () => `<article class="doc">
    <div class="doc-h"><small class="mut">Note · Omnex 6.0 plan · synced to Mac</small><h2>Wake word fixes</h2></div>
    <p>Argus misheard the wake word 4 times today. Whisper base.en hears “hey August” and “hey Angus”.</p>
    <ul><li>Near-misses need a second check.</li><li>Wake threshold 0.62 (was 0.55).</li><li>Run the 2-minute calibration after a mic change.</li></ul>
    <p class="mut">Next: test with music playing and the window fan on.</p>
    <div class="doc-ask">${I("sparkle", 15)}<span>Ask about this note…</span><span class="sp"></span>${kbd("Ctrl J")}</div>
  </article>`;
  const LIBX = ["Argus Control comes first: protocols, SignalRGB by voice and the PC guardian.", "Gaming, Work, Night and Movie protocols, plus your own made by voice.", "Near-misses need a second check. The wake threshold is now 0.62.", "Night dims the lights at 11 PM and resumes downloads. Movie turns the lights off.", "Chapter 4: HUD panels, briefings and the morning routine.", "Any article can become a 5-step lesson with a quiz at the end."];
  const LIBF = ["Synced to Mac · 2 min ago", "Updated today", "Edited 20 min ago", "Edited yesterday", "", "Offline · 112 GB"];
  const library = (ctx, lay = "list") => {
    const filters = `<div class="fl">${["All", "Projects", "Notes", "Documents", "PDFs", "Offline"].map((f, i) => `<span class="${i === 0 ? "on" : ""}">${f}</span>`).join("")}</div>`;
    if (lay === "grid") return `<div class="b-lib grid"><div class="lib-top"><div class="srch big">${I("search", 16)}<span>Search projects, notes, documents and the offline Library</span>${kbd("Ctrl F")}</div>${filters}</div>
      <div class="lib-cards">${D.library.map(([t, s, ic], i) => `<div class="lc"><div class="lc-h">${I(ic, 20)}<b>${t}</b></div><small>${s}</small><p>${LIBX[i]}</p><div class="lc-prev">${[92, 78, 85, 60, 88, 70].map((w) => `<i style="width:${w}%"></i>`).join("")}</div>${i === 4 ? `<span class="lc-m">${meter(35)}<small>Page 21 of 60</small></span>` : `<span class="lc-m"><small>${LIBF[i]}</small></span>`}</div>`).join("")}</div></div>`;
    return `<div class="b-lib list"><aside class="cl"><div class="srch">${I("search", 14)}<span>Search everything</span></div>${filters}${D.library.map(libRow).join("")}</aside>${note()}</div>`;
  };

  // ---------------- AI ----------------
  const modelTable = (n = 5) => `<div class="tbl"><div class="tr0"><span>Model</span><span>Job</span><span>Speed</span><span>Logic</span><span></span></div>${D.models.slice(0, n).map(([m, job, sp, lg, where, p], i) => `<div class="trr">${PI(p, 20)}<span><b>${m}</b><small>${where}</small></span><span>${i === 2 ? `<small>Downloading 62%</small>${meter(62)}` : job}</span><span>${sp}</span><span>${lg}</span>${i === 0 ? chip("Default", { cls: "acc" }) : `<span></span>`}</div>`).join("")}</div>`;
  const clouds = () => D.clouds.map(([p, n, plan, pct, reset]) => `<div class="cld">${PI(p, 22)}<div class="cld-t"><b>${n}</b><small>${plan} · ${reset}</small>${meter(pct)}</div><span class="pct">${pct}%</span></div>`).join("");
  const ai = (ctx, lay = "table") => {
    const router = panel("Who answers", `<div class="big2"><b>82%</b><span>answered on this PC this week</span></div>${seg(["*Local first", "Smart pick", "Cloud"])}<small class="mut">Cloud was asked 14 times. Argus said so each time.</small>`, { icon: "auto" });
    const improve = panel("Improve", `<div class="imp">${dot("run")}<div><b>Running overnight</b><small>3 tune runs · big changes wait for your OK</small></div><span class="sp"></span>${btn("Stop")}</div>`, { icon: "trend" });
    const bench = `<div class="bench"><div class="grp">Last test · today · logic and speed</div>${[["qwen3:1.7b", 131.8], ["qwen4:35b-a3b", 14.2], ["qwen3.5:9b", 8.1], ["qwen3:8b", 5.2]].map(([m, v]) => `<div class="bn"><span>${m}</span><span class="bn-bar"><i style="width:${Math.max(4, (v / 131.8) * 100)}%"></i></span><b>${v} tok/s</b></div>`).join("")}</div>`;
    const local = panel("Local models", modelTable() + bench, { icon: "cpu", right: link("Test and tune") });
    const spend = panel("Spending", `<div class="big2"><b>$6.20</b><span>of $40 this month</span></div>${meter(16)}<div class="mini-bars">${[3, 8, 2, 12, 5, 0, 9].map((v, i) => `<i style="height:${8 + v * 4}px" title="${["M", "T", "W", "T", "F", "S", "S"][i]}"></i>`).join("")}</div>`, { icon: "usage", right: link("Usage") });
    const cloud = panel("Cloud AI", clouds(), { icon: "cloud", right: link("Connections") });
    if (lay === "cards") return `<div class="b-ai cards"><div class="ai-top">${router}${cloud}${improve}</div><div class="ai-bot">${panel("Local models", modelTable(), { icon: "cpu", right: link("Test and tune") })}${panel("Last test", bench.replace('<div class="grp">Last test · today · logic and speed</div>', ""), { icon: "gauge", right: `<small>today</small>` })}</div></div>`;
    return `<div class="b-ai table"><div class="ai-l">${local}${improve}</div><div class="ai-r">${router}${cloud}${spend}</div></div>`;
  };

  // ---------------- System ----------------
  const pcTiles = () => `<div class="tiles">${D.pc.map(([k, v, s, pct, ic]) => `<div class="tile ${pct > 90 ? "warn" : ""}">${I(ic, 16)}<span class="mut">${k}</span><b>${v}</b>${meter(pct, pct > 90 ? "warn" : "")}<small>${s}</small></div>`).join("")}</div>`;
  const spark = () => `<svg class="spark" viewBox="0 0 300 60" preserveAspectRatio="none"><path d="M0 50 L20 44 L40 46 L60 30 L80 34 L100 22 L120 26 L140 18 L160 24 L180 14 L200 20 L220 16 L240 22 L260 12 L280 18 L300 15 L300 60 L0 60Z" class="spark-f"/><path d="M0 50 L20 44 L40 46 L60 30 L80 34 L100 22 L120 26 L140 18 L160 24 L180 14 L200 20 L220 16 L240 22 L260 12 L280 18 L300 15" class="spark-l"/></svg>`;
  const system = (ctx, lay = "dash") => {
    const server = panel("Your server", `${row("Sync server", "Self-hosted over Tailscale", chip("Healthy", { dot: "ok" }))}${row("Devices", "This PC · MacBook · Android phone", `<span class="val">Synced 2 min ago</span>`)}${row("Backups", "Nightly at 2:00 AM to G:", tog(true))}`, { icon: "server", right: link("Open Server") });
    const dl = panel("Downloads", `<div class="dl-now">${PI("ollama", 22)}<div><b>qwen3.5:9b</b><small>24.6 MB/s · 3 min left</small>${meter(62)}</div><span class="pct">62%</span></div>${spark()}<div class="grp">Up next</div>${D.queue.map(([n, s, k]) => `<div class="q">${I("dl", 14)}<span>${n}</span><span class="sp"></span><small>${s} · ${k}</small></div>`).join("")}`, { icon: "dl", right: link("Downloads page") });
    const guard = panel("PC guardian", pcTiles() + `<div class="warnline">${I("disk", 15)}<span>Disk C: has 8 GB free. Move caches to G: to free 41 GB.</span><span class="sp"></span>${btn("Clean up", { kind: "pri" })}</div>`, { icon: "shield", right: chip("Watching", { dot: "ok" }) });
    const drives = panel("Storage", [["C:", "System", 8, 476], ["G:", "Work and caches", 412, 1863], ["N:", "Projects", 1210, 1863]].map(([d, n, free, tot]) => `<div class="drv"><b>${d}</b><div><small>${n} · ${free} GB free of ${tot} GB</small>${meter(Math.round((1 - free / tot) * 100), free < 20 ? "warn" : "")}</div></div>`).join(""), { icon: "disk", right: link("Storage") });
    if (lay === "list") return `<div class="b-sys list"><div class="sys-l">${guard}${server}</div><div class="sys-r">${dl}${drives}</div></div>`;
    return `<div class="b-sys dash">${guard}<div class="sys-row">${server}${dl}${drives}</div></div>`;
  };

  // ---------------- Settings ----------------
  const LOOKS_SHORT = () => (OX.LOOKS || []).map((l) => l.name);
  const appearance = (ctx) => `<div class="set-sec"><h3>Theme</h3><div class="themes">${[["Dark", "near-black + Argus cyan", 1], ["Light", "white + deep cyan", 0], ["Follow Windows", "switches at sunset", 0]].map(([n, s, on]) => `<div class="th ${on ? "on" : ""} ${n === "Light" ? "t-light" : n === "Dark" ? "t-dark" : "t-fw"}"><i></i><b>${n}</b><small>${s}</small></div>`).join("")}</div></div>
    <div class="set-sec"><h3>Motion</h3><div class="motion">${[["Subtle", "Soft fades and slides. Default.", 1], ["Rich", "JARVIS-style: rings draw in, panels glide.", 0], ["None", "Almost no movement.", 0]].map(([n, s, on]) => `<div class="mo ${on ? "on" : ""}"><b>${n}${on ? " ✓" : ""}</b><small>${s}</small></div>`).join("")}</div></div>
    <div class="set-sec rows">${row("Look", ctx.v ? "9 finalist versions; this one is shown" : "10 looks; this one is shown", sel(ctx.look.label || `${ctx.look.n} · ${ctx.look.name}`))}${row("Accent", "Argus cyan #2fe6ff", `<span class="sw"></span>`)}${row("Density", "Space between rows and cards", seg(["Compact", "*Balanced", "Roomy"]))}${row("Mode", "Simple hides advanced buttons", seg(ctx.adv ? ["Simple", "*Advanced"] : ["*Simple", "Advanced"]))}${row("Text size", "All hubs", `<span class="val">14 px</span>`)}</div>`;
  const catRows = (ctx, cat) => cat.id === "appearance" ? appearance(ctx) : `<div class="set-sec rows">${cat.rows.filter((r) => ctx.adv || !r[3]).map(([l, s, c]) => row(l, s, ctl(c))).join("")}</div>`;
  const settings = (ctx, lay = "side") => {
    const cats = OX.SET;
    const cur = cats.find((c) => c.id === (ctx.c || "appearance")) || cats[1];
    const cHref = (id) => OX.href(ctx, "settings", window.OX_PDF ? {} : { c: id });
    const search = `<div class="srch big set-srch">${I("search", 16)}<span>Find a setting: try “wake word”, “motion” or “backups”</span>${kbd("Ctrl F")}</div>`;
    if (lay === "rail") return `<div class="b-set rail"><div class="set-body ${cur.id === "appearance" ? "app" : ""}">${search}<h2>${cur.label}</h2>${catRows(ctx, cur)}</div></div>`;
    if (lay === "grid") return `<div class="b-set grid">${search}<div class="cats">${cats.map((c) => `<a class="cat ${c.id === cur.id ? "on" : ""}" href="${cHref(c.id)}">${I(c.icon, 18)}<b>${c.label}</b><small>${c.id === "appearance" ? 7 : c.rows.length} settings</small></a>`).join("")}</div><div class="set-body ${cur.id === "appearance" ? "app" : ""}"><h2>${cur.label}</h2>${catRows(ctx, cur)}</div></div>`;
    return `<div class="b-set side"><aside class="cats">${cats.map((c) => `<a class="cat ${c.id === cur.id ? "on" : ""}" href="${cHref(c.id)}">${I(c.icon, 16)}<span>${c.label}</span></a>`).join("")}<div class="cats-foot">${I("gear", 13)}<small>Each hub's gear opens its own category.</small></div></aside><div class="set-body">${search}<h2>${cur.label}</h2>${catRows(ctx, cur)}</div></div>`;
  };

  OX.body = { chat, argus: argusHub, camera, code, library, ai, system, settings };
  OX.bits = { msgs, composer, convList, protocols, camView, gRow, groups, sessList, transcript, details, modelTable, clouds, pcTiles, spark, calling, LOOKS_SHORT, appearance, catRows, note };
})();
