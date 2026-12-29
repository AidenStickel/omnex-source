// Round 2 · Clean Slate A: Pill Tabs. The refined round-1 Clean Slate: centered hub pills, title and tabs on one row,
// one main area plus one soft side column in every hub.
(() => {
  const OX = window.OX, A = OX.A, D = OX.D, D2 = OX.D2;
  const { I, PI, HUBS, logo, btn, ib, chip, seg, meter, dot, av, panel, row, link, navA, simpleAdv, gear, argus, dlBar, tog, kbd } = OX;
  const main = HUBS.filter((h) => h.id !== "settings");

  const header = (ctx) => {
    const h = OX.hub(ctx.h);
    return `<header class="ha"><div class="ha-t"><h1>${h.label}</h1><p>${h.desc}</p></div>${ctx.h === "settings" ? "" : gear(ctx)}<span class="sp"></span>${A.tabs(ctx, "seg2")}<span class="sp"></span>${A.acts(ctx)}</header>`;
  };

  const hubs = {
    home: (ctx) => {
      const sugg = [["hand", "Practice Thumbs down", "Camera · 72% reliable"], ["code", "Review HUD panels fade", "Code · needs you"], ["moon", "Run the Night protocol", "Argus · lights and downloads"], ["cap", "Continue a lesson", "Photosynthesis · step 2 of 5"]];
      return `<div class="csa-home">
        <div class="csa-ht">${A.homeSeg("soft")}${gear(ctx)}</div>
        ${argus(64, { seed: 2 })}<h1>${A.greet()}</h1><p class="csa-sub">What can I do for you?</p>
        ${A.askBox()}
        <div class="csa-sugg">${sugg.map(([ic, t, s]) => `<div class="sg">${I(ic, 18)}<b>${t}</b><small>${s}</small></div>`).join("")}</div>
        <div class="csa-today">
          <div class="soft"><h4>${I("clock", 14)}Tonight</h4>${A.sched(3)}</div>
          <div class="soft"><h4>${I("inbox", 14)}Waiting for you <em>4</em></h4>${A.inbox(3)}</div>
          <div class="soft"><h4>${I("cpu", 14)}This PC</h4>${A.pcRows()}</div>
        </div></div>`;
    },
    chat: (ctx) => `<div class="csa-chat ck">
      <aside class="soft csa-list">${btn("New chat", { icon: "plus", kind: "pri", kbd: "Ctrl N", cls: "wide" })}<div class="srch">${I("search", 14)}<span>Search chats</span></div><div class="grp">Today</div>${A.chatRows(4)}<div class="grp">Earlier</div>${A.chatRows(3, 4)}</aside>
      <section class="csa-th">${A.chatHead(ctx)}<div class="thread">${A.msgs(4)}</div>${A.composer(ctx, "big")}</section></div>`,
    argus: (ctx) => `<div class="csa-argus ck">
      <div class="csa-col">${panel("Live stage", A.stage({ size: 210, huds: 2, chips: 6 }), { icon: "eye", right: link("Use CRT Bot"), cls: "pn-stage" })}
        <div class="csa-protos">${D.protocols.map(([n, d, ic]) => `<span class="pp2">${I(ic, 16)}<b>${n}</b><small>${d}</small></span>`).join("")}<span class="pp2 add">${I("mic", 16)}<b>New by voice</b><small>Say “make a protocol”</small></span></div></div>
      <div class="csa-col">${panel("Calling it", A.calling(), { icon: "mic" })}${panel("How Argus acts", `<div class="vstk"><small class="mut">Personality</small>${A.persona()}<small class="mut">Speaks up</small>${A.speaks()}</div>`, { icon: "user" })}${ctx.adv ? panel("Tune everything", row("Voice", "char:atlas", OX.sel("char:atlas")) + row("Brain", "", OX.sel("Auto by task")) + row("HUD panels", "Fade after 12 s", tog(true)), { icon: "sliders" }) : panel("HUD panels", row("Show HUD panels", "Timers, stats and lesson steps · fade after 12 s", tog(true)), { icon: "layers" })}</div></div>`,
    camera: (ctx) => `<div class="csa-cam ck">
      <div class="csa-col">${A.camView()}<div class="csa-facts">${[["auto", "Profile: Music", "switches by context"], ["mouse", "Hands-free mouse", "Finger"], ["lock", "Stays on this PC", "no frames leave"]].map(([ic, b, s]) => `<span class="soft fact">${I(ic, 16)}<b>${b}</b><small>${s}</small></span>`).join("")}</div></div>
      <div class="csa-col">${panel("What can I do?", `<div class="g-prof">${A.profile()}</div>${A.groups()}<div class="g-list">${A.gRows(5)}</div>`, { icon: "hand", right: link("Full manager") })}
        ${panel("Practice", `<div class="prac"><div class="prac-big"><b>Thumbs down</b><small>Guided drill · 5 tries</small></div>${A.tries()}${btn("Start", { kind: "pri", icon: "play" })}</div>`, { icon: "target" })}</div></div>`,
    code: (ctx) => `<div class="csa-code ck">
      <aside class="csa-sess">${btn("New session", { icon: "plus", kind: "pri", cls: "wide" })}${["run", "need", "done", "pause"].map((k) => `<div class="grp">${A.SESS[k]}</div>` + D.sessions.filter((s) => s[0] === k).map(([st, t, a, w]) => `<div class="soft sc ${st === "run" ? "on" : ""}"><i class="st ${st}"></i><div><b>${t}</b><small>${a} · ${w}</small></div></div>`).join("")).join("")}</aside>
      <section class="soft csa-tr"><div class="tr-h"><div><b>Gesture doctor: why-overlay</b><small class="mut">${dot("run")} Running · Claude Code · Opus 5.5 · worktree <code>gesture-doctor</code></small></div><span class="sp"></span>${seg(["*Transcript", "Changes 3", "Terminal"])}</div>
        ${A.trU()}${A.steps()}${A.diff()}<div class="csa-sum">${chip("3 files changed")}${chip("+65 −11")}${chip("41 tests passed", { dot: "ok" })}${chip("Ready to commit", { cls: "acc" })}</div>${A.perm()}${A.codeAsk()}</section></div>`,
    library: (ctx) => `<div class="csa-lib ck">
      <div class="csa-lt"><div class="srch big">${I("search", 16)}<span>Search projects, notes, documents and the offline Library</span>${kbd("Ctrl F")}</div>${A.libFilters()}</div>
      <div class="csa-cont">${[["note", "Wake word fixes", "Note · edited 20 min ago", A.LIBX[2], 0], ["pdf", "Omnex_Argus_Guide.pdf", "PDF · page 21 of 60", "Chapter 4: HUD panels, briefings and the morning routine.", 35], ["folder", "Omnex 6.0 plan", "Project · 14 notes · 6 docs", A.LIBX[0], 0]].map(([ic, t, s, x, p]) => `<div class="soft cc"><small class="mut">Continue</small><div class="lc-h">${I(ic, 18)}<b>${t}</b></div><small>${s}</small><p>${x}</p>${p ? meter(p) : ""}</div>`).join("")}</div>
      <div class="soft csa-tbl"><div class="tr0x"><span>Name</span><span>Type</span><span>Where</span><span>Edited</span></div>${[["folder", "Argus Control", "Project", "Synced to Mac", "Today"], ["note", "Protocol ideas", "Note", "Argus Control", "Yesterday"], ["docs", "Voice Studio plan", "Document", "Omnex 6.0 plan", "Fri"], ["book", "Wikipedia (English)", "Offline Library", "G:\\Library", "Dec 20"], ["pdf", "Omnex_Camera_Guide.pdf", "PDF", "Documents", "Dec 19"], ["note", "Lesson: how GPUs share VRAM", "Note", "Lessons", "Dec 18"]].map(([ic, n, t, w, e]) => `<div class="trx">${I(ic, 15)}<b>${n}</b><span>${t}</span><span>${w}</span><small>${e}</small></div>`).join("")}</div></div>`,
    ai: (ctx) => `<div class="csa-ai ck">
      <section class="soft csa-best"><div class="csa-bl"><small class="kick">One press · local AI</small><h3>Best models for this PC</h3><p>One press checks this PC, picks the smartest and fastest models that fit, tests them and sets up every local AI feature.</p>${A.specs()}<div class="h1-acts">${A.bestBtn()}${btn("Drive and budget")}</div>${A.bestNote()}</div>
        <div class="csa-br">${A.flow(5)}${A.bestRows(3, { notes: false })}</div></section>
      <div class="csa-ai2">${panel("Your models", A.modelTable(5), { icon: "cpu", right: link("Test and tune") })}
        <div class="csa-col">${panel("Who answers", `<div class="csa-who"><div class="big2"><b>82%</b><span>on this PC</span></div>${seg(["*Local first", "Smart pick", "Cloud"])}</div>`, { icon: "auto" })}${panel("Cloud AI", A.clouds(), { icon: "cloud", right: link("Connections") })}</div></div></div>`,
    system: (ctx) => `<div class="csa-sys ck">
      <div class="csa-stats">${D.pc.map(([k, v, s, pct, ic]) => `<div class="soft st2 ${pct > 90 ? "warn" : ""}">${I(ic, 18)}<small>${k}</small><b>${v}</b>${meter(pct, pct > 90 ? "warn" : "")}<small>${s || (pct > 90 ? "" : "fine")}</small></div>`).join("")}</div>
      ${A.cleanUp()}
      <div class="csa-sys2">${panel("Your server", A.server(), { icon: "server", right: link("Open") })}${panel("Downloads", A.dlNow() + A.spark() + `<div class="grp">Up next</div>` + A.queue(), { icon: "dl" })}${panel("Storage", A.drives(), { icon: "disk", right: link("Storage") })}</div></div>`,
    settings: (ctx) => `<div class="csa-set ck"><aside class="csa-sl"><div class="srch">${I("search", 14)}<span>Find a setting</span>${kbd("Ctrl F")}</div>${A.cats(ctx, "vlist")}${A.setFoot()}</aside>
      <section class="set-body"><h2>${A.curCat(ctx).label}</h2>${A.setRows(ctx)}</section></div>`,
  };

  OX.addVar({
    id: "CS-A", fam: "cs", key: "csa", letter: "A", sub: "Pill Tabs", name: "Clean Slate A: Pill Tabs",
    nav: "Centered pill bar with the 8 hubs; Settings is the gear at the top right", homeName: "Greeting, one ask box, 4 suggestions and a Tonight row",
    hubIdea: "One main area plus one soft side column; the hub's tabs sit on the title row",
    idea: "The Clean Slate the owner liked, made a little denser and more useful: same pill bar, same ask box, more on each screen.",
    where: ["The 8 hubs sit in one centered pill bar at the top. Settings is the gear at the top right.", "Each hub puts its title, its gear and its tabs on one row, which saves about 50 px.", "Search, Simple / Advanced and your account sit at the top right.", "Home is the greeting and one ask box, then 4 suggestions and a Tonight row."],
    best: "You want Clean Slate almost as it was, with a little more on each screen.",
    improved: ["Home gains a Tonight row (schedule, waiting items, PC), so density is balanced.", "Hub title and tabs share one row.", "Every hub has its own layout: Code uses soft session cards, Library a Continue row and a table.", "AI opens with the one-press “Best models for this PC” card.", "The Downloads bar is a soft floating strip."],
    light: "home",
    bestAt: { home: "Fastest start: greeting, ask box and suggestions", chat: "Familiar list + thread", argus: "Stage with protocols as big pills", camera: "Camera plus three plain facts", code: "Soft session cards", library: "Continue row + clean table", ai: "Best-models card with the steps", system: "Four big soft stats", settings: "Short vertical category list" },
    shell: (ctx, body) => `<div class="app col"><header class="tb"><a class="tb-brand" href="${OX.href(ctx, "home")}">${logo(24)}<b>Omnex</b></a>
      <nav class="pill">${main.map((h) => navA(ctx, h.id, `${I(h.icon, 15)}<span>${h.label}</span>`, "pl")).join("")}</nav>
      <span class="tb-r">${ib("search")}${simpleAdv(ctx)}${navA(ctx, "settings", I("gear", 17), "tb-g")}${av("A")}</span></header>
      <main class="pg">${ctx.h === "home" ? "" : header(ctx)}<div class="pg-b">${body}</div></main></div>${dlBar(ctx, "soft")}`,
    hubs,
  });
})();
