// Round 2 · Clean Slate C: Side Tabs. Hubs stay in the centered pill bar; each hub's own tabs, gear and the
// Simple / Advanced switch move into a soft list on the left, and the content is a calm board of soft cards.
(() => {
  const OX = window.OX, A = OX.A, D = OX.D, D2 = OX.D2;
  const { I, PI, HUBS, logo, btn, ib, chip, seg, meter, dot, av, panel, row, link, navA, simpleAdv, gear, argus, dlBar, tog, kbd, hud } = OX;
  const main = HUBS.filter((h) => h.id !== "settings");
  const card = (title, body, o = {}) => `<section class="cd ${o.cls || ""}" ${o.style ? `style="${o.style}"` : ""}>${title ? `<h4>${o.icon ? I(o.icon, 15) : ""}<span>${title}</span>${o.right ? `<span class="sp"></span>${o.right}` : ""}</h4>` : ""}${body}</section>`;

  const side = (ctx) => {
    const h = OX.hub(ctx.h);
    const list = ctx.h === "settings" ? A.cats(ctx, "vlist")
      : ctx.h === "home" ? `<nav class="t2 vt">${["Today", "Inbox", "Weekly report", "What's New", ...(ctx.adv ? ["Roadmap"] : [])].map((t, i) => `<span class="${i ? "" : "on"} ${t === "Roadmap" ? "adv" : ""}">${t}${t === "Inbox" ? "<em>4</em>" : ""}</span>`).join("")}</nav>`
      : A.tabs(ctx, "vt");
    return `<aside class="cc-side"><div class="cc-hd"><span class="cc-ic">${I(h.icon, 18)}</span><div><h1>${h.label}</h1><small>${h.desc}</small></div></div>
      ${ctx.h === "settings" ? `<div class="srch">${I("search", 14)}<span>Find a setting</span></div>` : ""}${list}${OX.actions(ctx).length ? `<div class="cc-acts">${A.acts(ctx)}</div>` : ""}
      <div class="cc-foot">${ctx.h === "settings" ? A.setFoot() : `<a class="cc-gear" href="${OX.href(ctx, "settings", window.OX_PDF ? {} : { c: h.set })}">${I("gear", 15)}<span>${h.label} settings</span></a>`}${simpleAdv(ctx)}</div></aside>`;
  };

  const hubs = {
    home: (ctx) => `<div class="cc-home ck">
      <div class="cc-hello"><div><small class="mut">${D.date}</small><h2>${A.greet()}</h2></div>${argus(58, { seed: 6 })}</div>
      ${A.askBox("Ask anything, or say “Hey Argus”", "wide")}
      <div class="cc-board cb-home">
        ${card("While you were away", `${A.brief()}<div class="h1-acts">${btn("Play briefing", { icon: "play", kind: "pri" })}${btn("Open Inbox")}</div>`, { icon: "sparkle", cls: "c2" })}
        ${card("Argus", `<div class="cc-ag">${hud("Status report", D.hud[0][1], "sm")}${hud("Timer", D.hud[1][1], "sm")}</div>`, { icon: "ring", right: chip("Listening", { dot: "run" }) })}
        ${card("Waiting for you", A.inbox(3), { icon: "inbox", right: "<em>4</em>" })}
        ${card("Tonight", A.sched(3), { icon: "clock" })}
        ${card("Continue", D.chats.slice(0, 2).map(([t, m, w, p]) => `<div class="cv">${PI(p, 16)}<span class="cv-t">${t}</span><small>${w}</small></div>`).join("") + D.sessions.slice(1, 2).map(([st, t, a, w]) => `<div class="cv"><i class="st ${st}"></i><span class="cv-t">${t}</span><small>${w}</small></div>`).join(""), { icon: "play" })}
      </div></div>`,
    chat: (ctx) => `<div class="cc-chat ck">
      ${card("", `${btn("New chat", { icon: "plus", kind: "pri", kbd: "Ctrl N", cls: "wide" })}<div class="srch">${I("search", 14)}<span>Search chats</span></div>${A.chatRows(7)}`, { cls: "cc-cl" })}
      ${card("", `${A.chatHead(ctx)}<div class="thread">${A.msgs(4)}</div>${A.composer(ctx)}`, { cls: "cc-th" })}
      ${card("This chat", `${A.kv([["Model", `${PI("ollama", 14)} qwen4:35b-a3b`], ["Runs on", "This PC"], ["Speed", "14 tok/s"], ["Thinking", "Collapsed"]])}<div class="grp">Argus remembered</div><div class="cc-mem">${I("note", 14)}<span>Wake word fixes (note)</span></div><div class="cc-mem">${I("mic", 14)}<span>Mic: USB headset</span></div><div class="grp">Done in this chat</div><div class="cc-mem ok">${I("check", 14)}<span>Wake threshold 0.55 → 0.62</span></div><div class="cc-mem ok">${I("check", 14)}<span>Near-misses: August, Angus</span></div>`, { icon: "info", cls: "cc-ctx" })}</div>`,
    argus: (ctx) => `<div class="cc-board cb-ag ck">
      ${card("Live stage", A.stage({ size: 200, huds: 2, chips: 5 }), { icon: "eye", cls: "stage", right: link("Use CRT Bot") })}
      ${card("Calling it", A.calling(), { icon: "mic" })}
      ${card("How Argus acts", `<div class="vstk"><small class="mut">Personality</small>${A.persona()}<small class="mut">Speaks up</small>${A.speaks()}</div>`, { icon: "user" })}
      ${card("Protocols", A.protocols(4), { icon: "bolt", cls: "c2", right: link("New by voice") })}
      ${card(ctx.adv ? "Tune everything" : "HUD panels", ctx.adv ? row("Voice", "", OX.sel("char:atlas")) + row("Brain", "", OX.sel("Auto by task")) : row("Show HUD panels", "Fade after 12 s", tog(true)) + row("At most", "3 panels at once", `<span class="val">3</span>`), { icon: ctx.adv ? "sliders" : "layers" })}</div>`,
    camera: (ctx) => `<div class="cc-board cb-cam ck">
      ${card("", A.camView(), { cls: "view" })}
      ${card("Reliability", D.gestures.slice().sort((a, b) => a[2] - b[2]).map(([n, d, r]) => `<div class="rl ${r < 80 ? "warn" : ""}"><span>${n}</span>${meter(r, r < 80 ? "warn" : "")}<b>${r}%</b></div>`).join("") + `<small class="mut">Under 80% is worth practicing.</small>`, { icon: "gauge", cls: "tall", right: link("Gesture doctor") })}
      ${card("Profile and context", `${A.profile()}<small class="mut">Music is playing, so Music is on.</small>${A.groups()}`, { icon: "auto" })}
      ${card("Practice", `<div class="prac"><div class="prac-big"><b>Thumbs down</b><small>5 tries</small></div>${A.tries()}</div>${btn("Start drill", { kind: "pri", icon: "play" })}`, { icon: "target" })}</div>`,
    code: (ctx) => `<div class="cc-code ck">
      ${card("", `<div class="tr-h"><div><b>Gesture doctor: why-overlay</b><small class="mut">Claude Code · worktree gesture-doctor</small></div><span class="sp"></span>${seg(["*Transcript", "Changes 3", "Terminal"])}</div>${A.trU()}${A.steps()}${A.diff()}${A.codeAsk()}`, { cls: "cc-tr" })}
      <div class="cc-rc">${card("Needs you", `<b>Commit the HUD fade?</b><code class="mut">git commit -m "Gesture doctor: why-overlay"</code><div class="h1-acts">${btn("Deny", { kbd: "D" })}${btn("Allow", { kind: "pri", kbd: "A" })}</div>`, { icon: "alert", cls: "need" })}
        ${card("Details", A.kv([["Model", "Opus 5.5 · High"], ["Mode", "Ask"], ["Changes", `<span class="okt">+65</span> <span class="badt">−11</span>`], ["Tests", `<span class="okt">41 passed</span>`]]), { icon: "info" })}
        ${card("Sessions", A.sessRows(5), { icon: "code", right: btn("", { icon: "plus", cls: "send" }) })}</div></div>`,
    library: (ctx) => `<div class="cc-lib ck">
      ${card("", `<div class="srch">${I("search", 14)}<span>Search everything</span>${kbd("Ctrl F")}</div>${A.libRows(6)}<div class="grp">Recent PDFs</div><div class="lr">${I("pdf", 16)}<div class="lr-t"><b>Omnex_Camera_Guide.pdf</b><small>PDF · 44 pages</small></div></div>`, { cls: "cc-ll" })}
      ${card("", A.note(), { cls: "cc-doc" })}
      ${card("Linked", [["folder", "Omnex 6.0 plan", "Project"], ["pdf", "Omnex_Argus_Guide.pdf", "p. 34 · wake word"], ["chat", "Why does it hear “hey August”?", "Chat · now"], ["book", "Wake word", "Offline Library"]].map(([ic, t, s]) => `<div class="cc-mem">${I(ic, 14)}<span><b>${t}</b><small>${s}</small></span></div>`).join(""), { icon: "link", cls: "cc-ln" })}</div>`,
    ai: (ctx) => `<div class="cc-board cb-ai ck">
      ${card("Best models for this PC", `<p class="mut">One press checks this PC, finds the smartest and fastest models that fit, tests them and sets up every local AI feature.</p>${A.specs()}${A.bestRows(3)}<div class="h1-acts">${A.bestBtn("Find and set up")}${btn("Drive and budget")}</div>`, { icon: "sparkle", cls: "c2 best" })}
      ${card("Who answers", `<div class="cc-big"><b>82%</b><small>answered on this PC this week</small></div>${seg(["*Local first", "Smart pick", "Cloud"])}<div class="grp">Speed test · today</div><div class="bench">${A.bench()}</div>`, { icon: "auto" })}
      ${card("Your models", A.modelTable(5), { icon: "cpu", cls: "c2", right: link("Test and tune") })}
      ${card("Cloud AI", A.clouds(), { icon: "cloud" })}</div>`,
    system: (ctx) => `<div class="cc-board cb-sys ck">
      ${card("PC guardian", A.pcTiles() + A.cleanUp(), { icon: "shield", cls: "c2", right: chip("Watching", { dot: "ok" }) })}
      ${card("Your server", A.server(), { icon: "server" })}
      ${card("Downloads", A.dlNow() + A.spark() + A.queue(), { icon: "dl" })}
      ${card("Storage", A.drives(), { icon: "disk" })}
      ${card("Apps", D2.apps.map(([n, s]) => `<div class="cc-mem">${I("pkg", 14)}<span><b>${n}</b><small>${s}</small></span></div>`).join(""), { icon: "installs", right: link("Apps") })}
      ${card("Devices", `<div class="cc-dev">${D2.devices.map(([n, s, ic, w]) => `<div>${I(ic, 20)}<span><b>${n}</b><small>${s} · synced ${w === "Now" ? "now" : w + " ago"}</small></span></div>`).join("")}${btn("Update all", { icon: "dl" })}</div>`, { icon: "refresh", cls: "c3" })}</div>`,
    settings: (ctx) => {
      const cur = A.curCat(ctx);
      if (cur.id !== "appearance") return `<div class="cc-set ck">${card(cur.label, A.setRows(ctx), { cls: "rowsc" })}</div>`;
      const ap = OX.bits.appearance(ctx).split('<div class="set-sec');
      return `<div class="cc-set apg ck">${card("Theme", '<div class="set-sec' + ap[1], {})}${card("Motion", '<div class="set-sec' + ap[2], {})}${card("Look and layout", '<div class="set-sec' + ap[3], { cls: "rowsc" })}</div>`;
    },
  };

  OX.addVar({
    id: "CS-C", fam: "cs", key: "csc", letter: "C", sub: "Side Tabs", name: "Clean Slate C: Side Tabs",
    nav: "Centered pill bar for hubs; each hub's tabs in a soft list on the left", homeName: "Greeting and a wide ask box over a calm board of cards",
    hubIdea: "Soft side list for the hub's tabs, gear and Simple / Advanced; content as a board of soft cards",
    idea: "Clean Slate with a place for everything: hubs on top, the hub's own tabs on the left, and calm cards in the middle.",
    where: ["The 8 hubs sit in the centered pill bar. Search sits at the top right.", "Each hub's tabs are a soft vertical list on the left, under the hub's name.", "The gear (“Camera settings”) and Simple / Advanced sit at the bottom of that list.", "Home is a greeting and a wide ask box, then a board of five soft cards."],
    best: "You like Clean Slate's softness but want more on screen and fixed places for things.",
    improved: ["The hub's tabs, gear and Simple / Advanced always sit in the same spot.", "Chat gains a “This chat” card: model, what Argus remembered and what it changed.", "Camera sorts gestures by reliability, so weak ones stand out.", "Library shows linked items next to the open note.", "Settings → Appearance splits into Theme, Motion and Look cards."],
    light: "settings",
    bestAt: { home: "Most on one screen, still calm", chat: "Shows what the chat used and changed", argus: "Every Argus choice visible at once", camera: "Reliability sorted, weak ones flagged", code: "Approve, details and sessions side by side", library: "Linked items beside the note", ai: "Best models plus the speed test", system: "Every part of the PC in one board", settings: "Categories always visible on the left" },
    shell: (ctx, body) => `<div class="app col"><header class="tb"><a class="tb-brand" href="${OX.href(ctx, "home")}">${logo(24)}<b>Omnex</b></a>
      <nav class="pill">${main.map((h) => navA(ctx, h.id, `${I(h.icon, 15)}<span>${h.label}</span>`, "pl")).join("")}</nav>
      <span class="tb-r"><span class="srch">${I("search", 14)}<span>Search Omnex</span>${kbd("Ctrl K")}</span>${navA(ctx, "settings", I("gear", 17), "tb-g")}${av("A")}</span></header>
      <div class="cc-main">${side(ctx)}<main class="pg"><div class="pg-b">${body}</div></main></div></div>${dlBar(ctx, "card")}`,
    hubs,
  });
})();
