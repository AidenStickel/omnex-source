// Omnex overhaul looks 6-10: each look's chrome (navigation), its Home and its layouts for the other hubs.
(() => {
  const OX = window.OX;
  const { I, PI, D, HUBS, logo, btn, ib, chip, tog, seg, meter, dot, av, kbd, panel, row, link, navA, simpleAdv, toggleHref, gear, tabs, tabsOf, argus, hud, dlBar, header } = OX;
  const { brief, inboxRows, schedRows, pcRows } = OX.homeBits;
  const main = HUBS.filter((h) => h.id !== "settings");
  const homeSeg = () => seg(["*Today", "Inbox 4", "Weekly report", "What's New"]);

  // ---------------- Look 6: Briefing (editorial) ----------------
  OX.addLook({
    n: 6, key: "briefing", name: "Briefing", nav: "Masthead plus a numbered text index", homeName: "Today's briefing, laid out like a front page", dir: "Editorial: serif headlines, thin rules, cyan used sparingly", density: "Balanced, text-first", light: "chat",
    idea: "Omnex reads like a calm morning paper: headlines first, numbered hubs, thin rules and no boxes.",
    where: ["A masthead runs across the top with the date, search, Simple / Advanced and your account.", "A numbered index (01–09) on the left lists the hubs, with Settings last.", "Each hub opens with a serif headline; its tabs sit under it as a text line.", "The gear beside each headline opens that hub's Settings section."],
    best: "You read more than you click, and you want a quiet screen with clear headlines.",
    lay: { chat: "focus", argus: "side", camera: "split", code: "two", library: "list", ai: "table", system: "list", settings: "side" },
    hdr: () => ({ sa: false, icon: false, tabsCls: "txt" }),
    shell: (ctx, page) => `<div class="app col"><header class="mast"><a class="mast-brand" href="${OX.href(ctx, "home")}">${logo(26)}<b>Omnex</b></a><span class="mast-date">Sunday, December 27 · 8:40 PM · Evening edition</span><span class="sp"></span>
        <span class="srch mast-s">${I("search", 14)}<span>Search Omnex</span>${kbd("Ctrl K")}</span>${simpleAdv(ctx)}${av("A")}</header>
      <div class="app-in"><nav class="idx">${HUBS.map((h, i) => navA(ctx, h.id, `<span class="idx-n">0${i + 1}</span><span>${h.label}</span>`, "idx-i")).join("")}
        <div class="idx-foot">${dot("run")}<small>Argus is listening for “Hey Argus”</small></div></nav>${page}</div></div>${dlBar(ctx)}`,
    home: (ctx) => `<div class="h6">
      <article class="h6-lead"><small class="kick">While you were away</small><h2>Three things finished, and one needs you</h2>
        <p class="deck">Hearing guards shipped, the Gesture doctor passed 41 tests, and Omnex 5.12.0 reached every device.</p>
        <div class="h6-cols"><p><b>Code.</b> Claude Code finished “Argus HUD panels fade on drop” and wants to commit. Three files changed and 41 tests passed. It waits for your OK.</p>
          <p><b>Argus.</b> Self-improve ran overnight and found two changes. Both are small, and both wait for your approval before they go in.</p></div>
        <div class="h1-acts">${btn("Play briefing", { icon: "play", kind: "pri" })}${btn("Review the session")}</div></article>
      <aside class="h6-side">${panel("Your evening", schedRows(4), {})}${panel("By the numbers", `<div class="nums">${[["82%", "answered on this PC"], ["14.2", "tok/s, smart model"], ["62%", "qwen3.5:9b download"]].map(([v, l]) => `<div><b>${v}</b><small>${l}</small></div>`).join("")}</div>`, {})}</aside>
      <section class="h6-bot">${panel("Waiting for you", `<div class="two">${inboxRows(4)}</div>`, { count: "4" })}<div class="h6-argus">${argus(96, { seed: 4 })}<div><small class="kick">Argus says</small><p>“Disk C: has 8 GB left. Shall I move the model caches to G: tonight?”</p></div></div></section>
    </div>`,
  });

  // ---------------- Look 7: Orbit (Argus ring launcher) ----------------
  const ST7 = { home: "4 waiting", chat: "8 today", argus: "Listening", camera: "Music", code: "1 needs you", library: "6 items", ai: "82% local", system: "Disk C: low", settings: "8 groups" };
  const orbit = (ctx) => {
    const ring = HUBS.filter((h) => h.id !== "home");
    const R = 262, C = 320;
    return `<div class="orbit"><svg class="orbit-l" viewBox="0 0 640 640"><circle cx="320" cy="320" r="262" /><circle cx="320" cy="320" r="190" class="d"/><circle cx="320" cy="320" r="300" class="d"/></svg>
      <div class="orbit-core">${argus(190, { seed: 9 })}<b>Argus</b><small>Listening for “Hey Argus”</small></div>
      ${ring.map((h, i) => { const a = -Math.PI / 2 + (i / ring.length) * Math.PI * 2; const x = C + Math.cos(a) * R, y = C + Math.sin(a) * R;
        return `<a class="onode" href="${OX.href(ctx, h.id)}" style="left:${x.toFixed(0)}px;top:${y.toFixed(0)}px"><span>${I(h.icon, 22)}</span><b>${h.label}</b><small>${ST7[h.id]}</small></a>`; }).join("")}</div>`;
  };
  OX.addLook({
    n: 7, key: "orbit", name: "Orbit", nav: "Argus ring launcher (hubs around Argus)", homeName: "Argus with the hubs in a ring", dir: "Calm sci-fi: soft glows, round shapes, no glass", density: "Balanced, spacious center", light: "system",
    idea: "Argus is the menu: press the ring and every hub sits around it, one jump away.",
    where: ["The Argus ring button at the top left opens the ring of hubs; Space or the wake word opens it too.", "The top bar shows the hub you are in and its tabs as pills.", "Simple / Advanced, status and your account sit at the top right.", "Home is the open ring itself, with a Now column on the right."],
    best: "You talk to Argus a lot and want navigation that feels like part of it.",
    lay: { chat: "list", argus: "hero", camera: "split", code: "three", library: "grid", ai: "cards", system: "dash", settings: "grid" },
    hdr: () => ({ sa: false, tabs: false }),
    shell: (ctx, page) => {
      const h = OX.hub(ctx.h);
      return `<div class="app col"><header class="ob"><a class="ob-ring" href="${OX.href(ctx, "home")}" title="Open the ring">${argus(40, { seed: 1 })}<span>Hubs</span>${kbd("Space")}</a>
        <span class="ob-hub">${I(h.icon, 16)}<b>${h.label}</b></span>${ctx.h === "home" ? "" : `<span class="ob-tabs">${tabsOf(ctx).map(([id, l, a], i) => `<span class="${i === 0 ? "on" : ""} ${a ? "adv" : ""}">${l}</span>`).join("")}</span>`}
        <span class="sp"></span>${chip("Local · qwen4", { dot: "ok" })}${simpleAdv(ctx)}${av("A")}</header>${page}</div>${dlBar(ctx)}`;
    },
    page: (ctx, body) => ctx.h === "home" ? `<main class="pg"><div class="pg-b home7">${body}</div></main>` : `<main class="pg">${header(ctx, { sub: OX.hub(ctx.h).desc, actions: OX.actions(ctx), sa: false, tabs: false })}<div class="pg-b">${body}</div></main>`,
    home: (ctx) => `<div class="h7">${orbit(ctx)}<aside class="h7-side"><div class="h7-tabs">${homeSeg()}${gear(ctx)}</div>${panel("Now", brief(), { icon: "sparkle" })}${panel("Up next", schedRows(3), { icon: "clock" })}<div class="h7-huds">${hud("Status report", D.hud[0][1])}${hud("Timer", D.hud[1][1])}</div></aside></div>`,
  });

  // ---------------- Look 8: Split (Argus beside every hub) ----------------
  const ASK8 = {
    home: ["Brief me", "What needs me?", "Is the download done?"], chat: ["Summarize this chat", "Ask Claude too", "Read it aloud"], argus: ["Run the Night protocol", "Keep HUD panels 20 s", "Switch to CRT Bot"],
    camera: ["Make thumbs up pause the music", "Start a thumbs down drill"], code: ["Explain this diff", "Run the tests again", "Allow and commit"], library: ["Summarize this note", "Find “Tailscale” in my notes"],
    ai: ["Which model for lessons?", "Test qwen3.5:9b when it lands"], system: ["Free up space on C:", "Is the server healthy?"], settings: ["Turn on rich motion", "Where is the wake word?"],
  };
  const CHAT8 = {
    home: ["What needs me tonight?", "One thing: the HUD panels session wants to commit. Everything else is done."], code: ["Is this safe to commit?", "Yes. It only touches the HUD fade, and all 41 tests passed."],
    camera: ["Why does thumbs down miss?", "Your thumb points sideways in 3 of 5 tries. A short drill should fix it."], system: ["Why is C: so full?", "Model caches use 41 GB. I can move them to G: tonight."],
  };
  const argusPane = (ctx) => {
    const h = OX.hub(ctx.h), t = tabsOf(ctx)[0];
    const [q, a] = CHAT8[ctx.h] || ["What can you do here?", `I can run anything in ${h.label}. Try one of the ideas above, or just ask.`];
    return `<aside class="ap"><div class="ap-h">${argus(34, { seed: 6 })}<div><b>Argus</b><small>Looking at ${h.label}${t ? " · " + t[1] : ""}</small></div><span class="sp"></span>${ib("dots")}</div>
      <div class="ap-sugg">${(ASK8[ctx.h] || []).map((s) => `<span>${I("sparkle", 13)}${s}</span>`).join("")}</div>
      <div class="ap-th"><div class="msg u"><div class="bb">${q}</div></div><div class="ap-a">${a}</div>${ctx.h === "home" || ctx.h === "system" ? hud("Status report", D.hud[0][1]) : ""}</div>
      <div class="ap-in">${I("mic", 16)}<span>Ask Argus about this page…</span>${kbd("Ctrl J")}</div></aside>`;
  };
  OX.addLook({
    n: 8, key: "split", name: "Split", nav: "Top hub tabs plus an Argus pane on every screen", homeName: "Today timeline next to Argus", dir: "Pro tool, IDE-like panes: Argus always beside you", density: "Balanced, two panes", light: "ai",
    idea: "Every hub has Argus in a side pane that knows what you are looking at.",
    where: ["The hubs are compact tabs in the top bar; Settings is the last one.", "The Argus pane on the right stays on every screen, with ideas for that page.", "Each hub's tabs sit under its title; the gear beside the title opens its Settings section.", "Simple / Advanced and your account sit at the top right."],
    best: "You want help in context: ask about the screen in front of you without leaving it.",
    lay: { chat: "focus", argus: "side", camera: "stack", code: "two", library: "list", ai: "cards", system: "list", settings: "side" },
    hdr: () => ({ sa: false }),
    shell: (ctx, page) => `<div class="app col"><header class="top8"><a class="t8-brand" href="${OX.href(ctx, "home")}">${logo(22)}<b>Omnex</b></a>
      <nav class="t8-tabs">${HUBS.map((h) => navA(ctx, h.id, `${I(h.icon, 14)}<span>${h.label}</span>`, "t8")).join("")}</nav><span class="sp"></span>${simpleAdv(ctx)}${av("A")}</header>
      <div class="app-in">${page}${argusPane(ctx)}</div></div>${dlBar(ctx)}`,
    home: (ctx) => {
      const tl = [["7:30 AM", "Morning briefing played", "Weather, calendar, 2 sessions", "done"], ["10:12 AM", "Hearing guards shipped", "Near-misses need a second check", "done"], ["2:05 PM", "Gesture doctor passed 41 tests", "Personal models for all 8 gestures", "done"], ["6:00 PM", "Omnex 5.12.0 on every device", "PC, MacBook and phone", "done"], ["8:28 PM", "HUD panels session needs you", "Claude Code wants to commit", "need"], ["9:00 PM", "Evening wrap-up", "Argus briefing", "next"], ["11:00 PM", "Night protocol", "Lights dim, downloads resume", "next"]];
      return `<div class="h8"><div class="h8-l"><div class="tl">${tl.map(([t, n2, s, k]) => `<div class="tl-r ${k}"><span class="tl-t">${t}</span><i></i><div><b>${n2}</b><small>${s}</small></div>${k === "need" ? btn("Review", { kind: "pri" }) : ""}</div>`).join("")}</div></div>
        <div class="h8-r">${panel("Your AIs", D.models.slice(0, 2).map(([m, j, sp, , , p]) => `<div class="cld">${PI(p, 20)}<div class="cld-t"><b>${m}</b><small>${j} · ${sp}</small></div>${chip("Ready", { dot: "ok" })}</div>`).join(""), { icon: "ai" })}${panel("PC", pcRows(), { icon: "cpu" })}${panel("Waiting for you", inboxRows(4), { icon: "inbox", count: "4" })}</div></div>`;
    },
  });

  // ---------------- Look 9: Blocks (flat, bold) ----------------
  OX.addLook({
    n: 9, key: "blocks", name: "Blocks", nav: "Top hub bar plus a vertical tab rail", homeName: "Bento board of flat tiles", dir: "Glass-free flat: solid blocks, square corners, bold type", density: "Balanced, bold", light: "settings",
    idea: "Flat, solid blocks and bold type: every hub is a clear grid with nothing floating.",
    where: ["The hubs run across the top bar; the open hub is a solid cyan block.", "The open hub's tabs are a vertical rail on the left, with its Settings at the bottom of the rail.", "Simple / Advanced and your account sit at the top right.", "Home is a board of flat tiles you can scan in a second."],
    best: "You like strong contrast and big, square, easy-to-scan blocks.",
    lay: { chat: "list", argus: "hero", camera: "split", code: "three", library: "grid", ai: "table", system: "dash", settings: "rail" },
    hdr: () => ({ sa: false, tabs: false, icon: false, gearHere: false }),
    shell: (ctx, page) => {
      const h = OX.hub(ctx.h);
      const t = tabsOf(ctx);
      return `<div class="app col"><header class="bk"><a class="bk-brand" href="${OX.href(ctx, "home")}">${logo(22)}<b>OMNEX</b></a>
        <nav class="bk-nav">${HUBS.map((x) => navA(ctx, x.id, x.label, "bk-i")).join("")}</nav><span class="sp"></span>${simpleAdv(ctx)}${av("A")}</header>
        <div class="app-in"><nav class="r9"><div class="r9-h">${I(h.icon, 18)}<b>${h.label}</b></div>${ctx.h === "settings" ? OX.SET.map((c) => `<a class="r9-i ${c.id === (ctx.c || "appearance") ? "on" : ""}" href="${OX.href(ctx, "settings", window.OX_PDF ? {} : { c: c.id })}">${c.label}</a>`).join("") : t.map(([id, l, a], i) => `<span class="r9-i ${i === 0 ? "on" : ""} ${a ? "adv" : ""}">${l}</span>`).join("")}
          <span class="sp"></span>${ctx.h === "settings" ? "" : `<a class="r9-g" href="${OX.href(ctx, "settings", window.OX_PDF ? {} : { c: h.set })}">${I("gear", 15)}<span>${h.label} settings</span></a>`}</nav>${page}</div></div>${dlBar(ctx)}`;
    },
    home: (ctx) => `<div class="h9">
      <a class="bt b-argus9" href="${OX.href(ctx, "argus")}"><small>ARGUS</small><b>Listening for “Hey Argus”</b><span>Local · qwen4:35b-a3b · about 1 s</span>${argus(180, { seed: 8, cls: "dark" })}<div class="h1-acts">${btn("Talk", { icon: "mic" })}${btn("Brief me")}</div></a>
      <div class="bt"><small>ANSWERED ON THIS PC</small><b class="big">82%</b><span>this week</span></div>
      <div class="bt"><small>CODE</small><b class="big">2</b><span>sessions running · 1 needs you</span></div>
      <div class="bt wide"><small>CONTINUE</small><b>Why does it hear “hey August”?</b><span>${D.thread[3][1]}</span></div>
      <div class="bt"><small>DOWNLOADS</small><b class="big">62%</b><span>qwen3.5:9b · 3 min left</span>${meter(62)}</div>
      <div class="bt warn"><small>DISK C:</small><b class="big">8 GB</b><span>free · move caches to G:</span></div>
      <div class="bt"><small>UP NEXT · 9:00 PM</small><b>Evening wrap-up</b><span>then Night protocol at 11:00 PM</span></div>
      <div class="bt"><small>INBOX</small><b class="big">4</b><span>things wait for you</span></div>
    </div>`,
  });

  // ---------------- Look 10: Focus (Menu button + mega menu) ----------------
  const mega = (ctx) => `<div class="mm-dim"></div><div class="mm"><div class="mm-h">${I("search", 15)}<span>Search hubs and pages</span>${kbd("Ctrl M")}</div><div class="mm-grid">${HUBS.map((h) => `<div class="mm-hub"><a href="${OX.href(ctx, h.id)}">${I(h.icon, 16)}<b>${h.label}</b></a>${(h.tabs || []).filter((t) => ctx.adv || !t[2]).slice(0, 5).map((t) => `<span>${t[1]}</span>`).join("")}${h.id === "settings" ? OX.SET.slice(0, 4).map((c) => `<span>${c.label}</span>`).join("") : ""}</div>`).join("")}</div>
    <div class="mm-f"><small>Recent</small>${D.chats.slice(0, 2).map(([t, , , p]) => `<span>${PI(p, 14)}${t}</span>`).join("")}</div></div>`;
  OX.addLook({
    n: 10, key: "focus", name: "Focus", nav: "One big Menu button with a mega menu", homeName: "Continue card and an activity feed", dir: "Soft focus: warm near-black, large type, one centered column", density: "Balanced, large type", light: "home", lightQ: { menu: "1" },
    idea: "No sidebar at all: one big Menu button, and each hub gets the whole width in a calm centered column.",
    where: ["The big Menu button (Ctrl M) at the top left opens a mega menu with every hub and its main tabs.", "The top bar shows where you are, with search, Simple / Advanced and your account on the right.", "Each hub is one centered column; its tabs sit under the title and the gear sits beside it.", "Home leads with one Continue card, then a short activity feed."],
    best: "You want the biggest, calmest reading area and don't mind one extra click to switch hubs.",
    lay: { chat: "focus", argus: "side", camera: "split", code: "two", library: "list", ai: "table", system: "dash", settings: "side" },
    hdr: () => ({ sa: false, icon: false }),
    shell: (ctx, page) => {
      const h = OX.hub(ctx.h);
      const menuHref = window.OX_PDF ? `#l10-${ctx.h}` : `look.html?${new URLSearchParams({ l: 10, h: ctx.h, ...(ctx.t === "light" ? { t: "light" } : {}), ...(ctx.adv ? { m: "adv" } : {}), ...(ctx.menu ? {} : { menu: "1" }) })}`;
      return `<div class="app col"><header class="fo"><a class="fo-menu ${ctx.menu ? "on" : ""}" href="${menuHref}">${I("menu", 18)}<b>Menu</b>${kbd("Ctrl M")}</a><a class="fo-brand" href="${OX.href(ctx, "home")}">${logo(22)}</a><span class="fo-crumb">${h.label}</span>
        <span class="sp"></span>${ib("search")}${simpleAdv(ctx)}${av("A")}</header><div class="fo-wrap">${page}</div>${ctx.menu ? mega(ctx) : ""}</div>${dlBar(ctx)}`;
    },
    page: (ctx, body) => ctx.h === "home" ? `<main class="pg"><div class="pg-b home10">${body}</div></main>` : `<main class="pg">${header(ctx, { sub: OX.hub(ctx.h).desc, actions: OX.actions(ctx), sa: false, icon: false })}<div class="pg-b">${body}</div></main>`,
    home: (ctx) => {
      const act = [["10:12 AM", "code", "Hearing guards for misheard words shipped", "Code"], ["2:05 PM", "hand", "Gesture doctor passed 41 tests", "Camera"], ["6:00 PM", "refresh", "Omnex 5.12.0 is on every device", "System"], ["8:28 PM", "terminal", "HUD panels session wants to commit", "Code · needs you"]];
      return `<div class="h10"><div class="h10-head"><div><h1>Good evening, Alex</h1><p>Sunday, December 27 · 8:40 PM</p></div><span class="sp"></span>${gear(ctx)}</div>${tabs({ ...ctx, h: "home" })}
        <div class="h10-row"><div class="h10-cont"><small class="kick">Continue</small><b>Why does it hear “hey August”?</b><div class="msg u"><div class="bb">${D.thread[0][1]}</div></div><p>${D.thread[3][1]}</p><div class="h1-acts">${btn("Open chat", { kind: "pri" })}${btn("Say “Hey Argus” three times")}</div></div>
          <div class="h10-argus">${argus(120, { seed: 10 })}<b>Argus</b><small>Listening · local</small>${hud("Timer", D.hud[1][1], "sm")}</div></div>
        <div class="h10-bot"><div class="h10-act"><small class="kick">Today</small>${act.map(([t, ic, n2, w]) => `<div class="ac">${I(ic, 15)}<span class="ac-t">${t}</span><span class="cv-t">${n2}</span><small>${w}</small></div>`).join("")}</div><div class="h10-act"><small class="kick">Up next</small>${D.schedule.map(([t, n2, s]) => `<div class="ac">${I("clock", 15)}<span class="ac-t">${t}</span><span class="cv-t">${n2}</span><small>${s}</small></div>`).join("")}</div></div></div>`;
    },
  });
})();
