// Round 2 · Orbit C: Top Halo. Argus sits top center and the hubs hang on an arc (a halo) on both sides of it.
// Every hub opens with a ring strip (round gauges that sum up the hub), then two calm columns.
(() => {
  const OX = window.OX, A = OX.A, D = OX.D, D2 = OX.D2;
  const { I, PI, HUBS, logo, btn, ib, chip, seg, meter, dot, av, panel, row, link, navA, simpleAdv, gear, argus, dlBar, tog, kbd, hud } = OX;
  const pane = (title, body, o = {}) => `<section class="pa ${o.cls || ""}">${title ? `<h4>${o.icon ? I(o.icon, 14) : ""}<span>${title}</span>${o.right ? `<span class="sp"></span>${o.right}` : ""}</h4>` : ""}${body}</section>`;
  // ring strip: [pct, big, label, sub, warn]
  const strip = (title, items, o = {}) => `<div class="rs"><div class="rs-t"><small class="kick">${title}</small>${o.note ? `<small>${o.note}</small>` : ""}</div>${items.map(([p, b, l, s, w]) => `<div class="rs-i">${A.gauge(p, b, "", { s: 62, cls: w ? "w" : "" })}<div><b>${l}</b><small>${s}</small></div></div>`).join("")}</div>`;
  const two = (l, r, cls = "") => `<div class="orc2 ${cls}">${l}${r}</div>`;
  const col = (inner) => `<div class="orc-col">${inner}</div>`;

  const dial = () => {
    // A 12-hour clock dial: tonight's schedule placed at its hour, "now" hand at 8:40.
    const at = (h, r) => { const a = (h / 12) * Math.PI * 2 - Math.PI / 2; return [250 + Math.cos(a) * r, 250 + Math.sin(a) * r]; };
    const ev = [[9, "9:00 PM", "Evening wrap-up"], [11, "11:00 PM", "Night protocol"], [2, "2:00 AM", "Nightly backup"], [7.5, "7:30 AM", "Morning briefing"]];
    const ticks = Array.from({ length: 48 }, (_, i) => { const [x1, y1] = at(i / 4, i % 4 ? 196 : 188), [x2, y2] = at(i / 4, 202); return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" class="${i % 4 ? "" : "h"}"/>`; }).join("");
    const [hx, hy] = at(8 + 40 / 60, 202);
    return `<div class="dial"><svg viewBox="0 0 500 500"><circle cx="250" cy="250" r="202" class="o"/><circle cx="250" cy="250" r="230" class="d"/>${ticks}
      ${[12, 3, 6, 9].map((h) => { const [x, y] = at(h, 170); return `<text x="${x.toFixed(0)}" y="${(y + 5).toFixed(0)}">${h}</text>`; }).join("")}
      <circle cx="${hx.toFixed(1)}" cy="${hy.toFixed(1)}" r="9" class="nowd"/><text x="${(hx - 16).toFixed(0)}" y="${(hy + 4).toFixed(0)}" class="nowt">now</text>
      ${ev.map(([h]) => { const [x, y] = at(h, 202); return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="7" class="ev"/>`; }).join("")}</svg>
      <div class="dial-c">${argus(150, { seed: 11 })}</div>
      ${ev.map(([h, t, n]) => { const [x, y] = at(h, 132); return `<span class="dl3" style="left:${x.toFixed(0)}px;top:${y.toFixed(0)}px"><b>${t}</b><small>${n}</small></span>`; }).join("")}
      <span class="dial-now">Now · 8:40 PM</span></div>`;
  };

  const hubs = {
    home: (ctx) => `<div class="orc-home ck">
      ${col(`${pane("Now", `${A.brief()}<div class="h1-acts">${btn("Play briefing", { icon: "play", kind: "pri" })}${btn("Weekly report")}</div>`, { icon: "sparkle" })}${pane("Argus", `${hud("Status report", D.hud[0][1])}${hud("Timer", D.hud[1][1])}`, { icon: "ring", right: chip("Listening", { dot: "run" }) })}`)}
      ${dial()}
      ${col(`${pane("Waiting for you", A.inbox(4), { icon: "inbox", right: "<em>4</em>" })}${pane("Continue", D.chats.slice(0, 2).map(([t, m, w, p]) => `<div class="cv">${PI(p, 16)}<span class="cv-t">${t}</span><small>${w}</small></div>`).join("") + D.sessions.slice(1, 3).map(([st, t, a, w]) => `<div class="cv"><i class="st ${st}"></i><span class="cv-t">${t}</span><small>${w}</small></div>`).join(""), { icon: "play" })}`)}</div>`,
    chat: (ctx) => `<div class="orc ck">${strip("Who answered this week", [[82, "82%", "On this PC", "qwen4:35b-a3b"], [38, "38%", "Claude", "5 h window"], [22, "22%", "ChatGPT", "weekly"], [64, "64%", "Gemini", "daily"], [100, "8", "Chats today", "4 this evening"]])}
      ${two(pane("", `${A.chatHead(ctx)}<div class="thread">${A.msgs(4)}</div>${A.composer(ctx)}`, { cls: "grow" }), pane("History", `${btn("New chat", { icon: "plus", kind: "pri", kbd: "Ctrl N", cls: "wide" })}<div class="srch">${I("search", 14)}<span>Search chats</span></div>${A.chatRows(7)}`, { icon: "clock", cls: "list" }), "r")}</div>`,
    argus: (ctx) => `<div class="orc ck">${strip("Argus right now", [[96, "96%", "Wake word", "hit rate today"], [80, "0.5 s", "Hearing", "Whisper base.en"], [60, "0.6×", "Voice", "char:atlas, real time"], [100, "On", "Mic", "always listening"], [70, "3", "HUD panels", "showing now"]])}
      ${two(pane("Live stage", A.stage({ size: 200, huds: 2, chips: 6 }), { icon: "eye", cls: "grow", right: link("Use CRT Bot") }), col(`${pane("Protocols", `<div class="orc-pr">${D.protocols.map(([n, d, ic]) => `<div><span>${I(ic, 20)}</span><b>${n}</b><small>${d}</small></div>`).join("")}</div>`, { icon: "bolt", right: link("New by voice") })}${pane("How Argus acts", `${A.persona()}${A.speaks()}`, { icon: "user" })}`), "l")}</div>`,
    camera: (ctx) => `<div class="orc ck">${strip("Gesture reliability", D.gestures.map(([n, d, r], i) => [r, `${r}`, n, ["Like", "Pause / play", "Next song", "Previous", "Wake Argus", "Dislike"][i], r < 80]), { note: "Under 80% is worth practicing" })}
      ${two(pane("", A.camView(), { cls: "grow cam" }), col(`${pane("Profile and activities", `${A.profile()}<small class="mut">Music is playing, so Music is on.</small>${A.groups()}`, { icon: "auto" })}${pane("Practice Thumbs down", `<div class="prac"><div class="prac-big"><small>5 guided tries · score per try</small></div>${A.tries()}</div>${btn("Start drill", { kind: "pri", icon: "play" })}`, { icon: "target" })}${pane("Show and ask", `<div class="ask">${I("eye", 16)}<span>Hold something up and ask Argus.</span><span class="sp"></span>${btn("Ask", { icon: "mic" })}</div>`, { icon: "scan" })}`), "h")}</div>`,
    code: (ctx) => `<div class="orc ck">${strip("Sessions", D.sessions.map(([st, t, a, w], i) => [st === "pause" ? 30 : 100, st === "run" ? "▶" : st === "need" ? "!" : st === "done" ? "✓" : "II", ["Why-overlay", "HUD fade", "Hearing guards", "Game mode pause", "Wiki lessons"][i], `${A.SESS[st]} · ${w}`, st === "need"]))}
      ${two(pane("", `<div class="tr-h"><div><b>Gesture doctor: why-overlay</b><small class="mut">Claude Code · Opus 5.5 · worktree</small></div><span class="sp"></span>${seg(["*Transcript", "Changes 3", "Terminal"])}</div>${A.trU()}${A.steps()}${A.diff()}${A.codeAsk()}`, { cls: "grow code" }), col(`${pane("Needs you", `<b>Argus HUD panels fade on drop</b><small class="mut">Claude Code wants to run git commit.</small><div class="h1-acts">${btn("Deny", { kbd: "D" })}${btn("Allow", { kind: "pri", kbd: "A" })}</div>`, { icon: "alert", cls: "need" })}${pane("Details", A.codeKV(), { icon: "info" })}`), "l")}</div>`,
    library: (ctx) => `<div class="orc ck">${strip("Your Library", [[40, "2", "Projects", "Omnex 6.0, Argus Control"], [70, "14", "Notes", "1 edited today"], [50, "9", "PDFs", "Argus Guide p. 21"], [30, "6", "Documents", "synced to Mac"], [100, "6.9M", "Offline", "Wikipedia articles"]])}
      ${two(pane("", `<div class="srch">${I("search", 14)}<span>Search everything</span>${kbd("Ctrl F")}</div>${A.libFilters()}${A.libRows(6)}`, { cls: "list" }), pane("", A.note(), { cls: "grow doc3" }), "lib")}</div>`,
    ai: (ctx) => `<div class="orc ck">${strip("Local model speed today", [[100, "132", "qwen3:1.7b", "tok/s · quick replies"], [42, "14.2", "qwen4:35b-a3b", "tok/s · smart default"], [30, "8.1", "qwen3.5:9b", "tok/s · downloading"], [80, "0.5 s", "Whisper", "to hear you"], [60, "0.6×", "Orpheus", "Argus's voice"]])}
      ${two(pane("Best models for this PC", `<div class="orc-bh">${A.specs()}<span class="sp"></span>${A.flow(5)}</div>${A.bestRows(5)}<div class="h1-acts">${A.bestBtn("Set up all 5")}${btn("Drive and budget")}<span class="sp"></span>${A.bestNote()}</div>`, { icon: "sparkle", cls: "grow best" }), col(`${pane("Who answers", `<div class="big2"><b>82%</b><span>on this PC</span></div>${seg(["*Local first", "Smart pick", "Cloud"])}`, { icon: "auto" })}${pane("Cloud AI", A.clouds(), { icon: "cloud", right: link("Connections") })}`), "l")}</div>`,
    system: (ctx) => `<div class="orc ck">${strip("This PC", [[58, "58°", "GPU", "RX 6600"], [80, "80%", "VRAM", "6.4 of 8 GB"], [33, "33%", "RAM", "21 of 64 GB"], [96, "96%", "Disk C:", "8 GB free", 1], [100, "OK", "Server", "synced 2 min ago"], [62, "62%", "Download", "3 min left"]], { note: "Guardian is watching" })}
      ${A.cleanUp()}<div class="orc3">${pane("Your server", A.server(), { icon: "server" })}${pane("Downloads", A.dlNow() + A.spark() + A.queue(), { icon: "dl" })}${pane("Storage", A.drives(), { icon: "disk" })}</div></div>`,
    settings: (ctx) => {
      const cur = A.curCat(ctx);
      return `<div class="orc ck"><div class="rs cats3"><div class="rs-t"><small class="kick">8 categories</small><small>Each hub's gear opens its own</small></div>${OX.SET.map((c) => `<a class="rs-c ${c.id === cur.id ? "on" : ""}" href="${A.catHref(ctx, c.id)}"><span>${I(c.icon, 20)}</span><b>${c.label}</b></a>`).join("")}</div>
        ${pane(cur.label, `<div class="orc-rows ${cur.id === "appearance" ? "apg" : ""}">${A.setRows(ctx)}</div>`, { cls: "grow", right: `<span class="srch">${I("search", 14)}<span>Find a setting</span>${kbd("Ctrl F")}</span>` })}</div>`;
    },
  };

  OX.addVar({
    id: "OR-C", fam: "or", key: "orc", letter: "C", sub: "Top Halo", name: "Orbit C: Top Halo",
    nav: "Argus top center with the hubs on a halo arc on both sides", homeName: "Tonight on a clock dial around Argus, with Now and Waiting on either side",
    hubIdea: "A ring strip of round gauges sums up the hub, then two calm columns",
    idea: "A symmetric, calm Orbit: Argus crowns the screen, the hubs hang on its halo, and each hub opens with a strip of round gauges.",
    where: ["Argus sits top center. The 8 hubs hang on an arc on both sides; Settings is the gear at the top right.", "Under the halo, the hub's tabs are centered round pills; its buttons, gear and Simple / Advanced sit on the right.", "Each hub opens with a ring strip of round gauges that sums it up (speed, reliability, load, sessions).", "Home shows tonight on a clock dial around Argus, with Now and Waiting on either side."],
    best: "You like a symmetric, calm screen and want each hub's status at a glance before the details.",
    improved: ["Every hub starts with a ring strip, so you see its state before reading anything.", "Home turns tonight's schedule into a clock dial around Argus.", "Settings categories are round nodes in the ring strip.", "Camera shows every gesture's reliability as a ring.", "AI shows each local model's speed as a ring next to Best models."],
    light: "home",
    bestAt: { home: "Tonight on a clock dial", chat: "Who answered, as rings", argus: "Wake hit rate, hearing and voice speed at a glance", camera: "Every gesture's reliability as a ring", code: "All sessions as status rings", library: "Library counts at a glance", ai: "Model speeds as rings", system: "Six PC rings in one row", settings: "Categories as round nodes" },
    shell: (ctx, body) => {
      const L = ["home", "chat", "argus", "camera"], R = ["code", "library", "ai", "system"];
      const node = (id, dx) => { const x = 720 + dx, y = 12 + Math.pow(Math.abs(dx) / 520, 2) * 30, h = OX.hub(id); return navA(ctx, id, `<span>${I(h.icon, 18)}</span><small>${h.label}</small>`, "hn").replace('class="hn', `style="left:${x.toFixed(0)}px;top:${y.toFixed(0)}px" class="hn`); };
      const pts = [-520, -400, -280, -160, 160, 280, 400, 520].map((dx) => [720 + dx, 30 + Math.pow(Math.abs(dx) / 520, 2) * 30]);
      return `<div class="app col"><header class="halo"><a class="halo-b" href="${OX.href(ctx, "home")}">${logo(24)}<b>Omnex</b></a>
        <svg class="halo-arc" width="1440" height="96"><path d="M ${pts[0][0]} ${pts[0][1]} Q 720 -12 ${pts[7][0]} ${pts[7][1]}"/></svg>
        <a class="halo-ag" href="${OX.href(ctx, "argus")}">${argus(58, { seed: 2 })}<small>Argus</small></a>
        ${L.map((id, i) => node(id, -160 - (3 - i) * 120)).join("")}${R.map((id, i) => node(id, 160 + i * 120)).join("")}
        <span class="halo-r">${navA(ctx, "settings", I("gear", 17), "halo-g")}${av("A")}</span></header>
        <div class="halo-sub"><span class="halo-hub">${I(OX.hub(ctx.h).icon, 15)}<b>${OX.hub(ctx.h).label}</b></span>${ctx.h === "home" ? `<span class="mut">${D.date} · ${D.time}</span>` : A.tabs(ctx, "rp")}<span class="halo-sr">${A.acts(ctx)}${ctx.h === "settings" ? "" : gear(ctx)}${simpleAdv(ctx)}</span></div>
        <main class="pg"><div class="pg-b">${body}</div></main></div>${dlBar(ctx, "orb")}`;
    },
    hubs,
  });
})();
