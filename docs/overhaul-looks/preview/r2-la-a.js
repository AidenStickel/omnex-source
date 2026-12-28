// Round 2 · Launcher A: Dock & Hero. The refined round-1 Launcher: big dock tiles with live status, and every hub
// opens with one hero card (the thing to continue) above a grid of big tiles.
(() => {
  const OX = window.OX, A = OX.A, D = OX.D, D2 = OX.D2;
  const { I, PI, HUBS, logo, btn, ib, chip, seg, meter, dot, av, panel, row, link, navA, simpleAdv, gear, argus, dlBar, tog, kbd, hud } = OX;
  const ST = { home: "4 waiting", chat: "8 today", argus: "Listening", camera: "Music", code: "1 needs you", library: "6 items", ai: "82% local", system: "Disk C: low", settings: "8 groups" };
  const tile = (ic, t, s, o = {}) => `<${o.href ? `a href="${o.href}"` : "div"} class="tl ${o.cls || ""}">${o.art || `<span class="tl-ic">${I(ic, 22)}</span>`}<b>${t}</b><small>${s}</small>${o.extra || ""}</${o.href ? "a" : "div"}>`;
  const hero = (kick, title, body, o = {}) => `<section class="hero2 ${o.cls || ""}"><small class="hero-k">${kick}</small><h2>${title}</h2>${body}</section>`;

  const header = (ctx) => {
    const h = OX.hub(ctx.h);
    return `<header class="lha"><span class="lha-ic">${I(h.icon, 22)}</span><div class="lha-t"><h1>${h.label}</h1><p>${h.desc}</p></div>${ctx.h === "settings" ? "" : gear(ctx)}${A.tabs(ctx, "pills")}<span class="sp"></span>${A.acts(ctx)}</header>`;
  };

  const hubs = {
    home: (ctx) => `<div class="laa-home ck">
      <div class="laa-top">${hero("Continue · Code · needs you", "Argus HUD panels fade on drop", `<p>Claude Code wants to run git commit. 3 files changed and 41 tests passed.</p><div class="h1-acts">${btn("Resume", { icon: "play", kind: "pri" })}${btn("See changes")}</div><div class="hero-art">${D.steps.slice(1, 5).map(([v, f, r]) => `<div><span>${v}</span><code>${f}</code><small>${r}</small></div>`).join("")}</div>`, { cls: "home" })}
        <section class="laa-ag">${argus(132, { seed: 5 })}<div><b>Argus</b><small>Listening for “Hey Argus”</small></div>${hud("Status report", D.hud[0][1], "sm")}</section></div>
      <div class="laa-hh"><b>Your hubs</b>${gear(ctx)}<span class="sp"></span>${A.homeSeg()}</div>
      <div class="laa-tiles">${[["chat", "Chat", "8 chats today", "Last: Why does it hear “hey August”?"], ["argus", "Argus", "Listening", "Night protocol at 11:00 PM"], ["camera", "Camera", "Music profile", "Thumbs down needs practice"], ["code", "Code", "1 needs you", "2 running · 1 done today"], ["library", "Library", "6 items", "Argus Guide · page 21 of 60"], ["ai", "AI", "82% local", "New: Best models for this PC"], ["system", "System", "Disk C: low", "Clean up frees 41 GB"], ["settings", "Settings", "8 groups", "Motion: Subtle"]].map(([id, t, s, x]) => tile(OX.hub(id).icon, t, s, { href: OX.href(ctx, id), extra: `<em>${x}</em>`, cls: id === "code" ? "hot" : id === "system" ? "warn" : "" })).join("")}</div></div>`,
    chat: (ctx) => `<div class="laa-chat ck">
      <section class="hero2 chatp">${A.chatHead(ctx)}<div class="thread">${A.msgs(4)}</div>${A.composer(ctx)}</section>
      <div class="laa-rt"><div class="laa-rh"><b>Recent chats</b><span class="sp"></span>${btn("New chat", { icon: "plus", kind: "pri", kbd: "Ctrl N" })}</div>
        <div class="laa-ct">${D.chats.slice(1, 7).map(([t, m, w, p]) => `<div class="tl chat">${PI(p, 30)}<b>${t}</b><small>${m} · ${w}</small></div>`).join("")}</div></div></div>`,
    argus: (ctx) => `<div class="laa-argus ck">
      <div class="laa-ar">${hero("Live stage", "Argus is talking", A.stage({ size: 200, huds: 2, chips: 6 }), { cls: "stage" })}
        <div class="laa-q">${tile("mic", "Calling it", "“Hey Argus” · Ctrl Shift Space")}${tile("user", "Personality", "Adapts to me")}${tile("cap", "Lesson 2 of 5", "Photosynthesis · continue")}${tile("layers", "HUD panels", "On · fade after 12 s", { extra: tog(true) })}</div></div>
      <div class="laa-pt">${D.protocols.map(([n, d, ic]) => tile(ic, n, d, { extra: btn("Run", { kind: "pri", icon: "play" }), cls: "proto2" })).join("")}</div></div>`,
    camera: (ctx) => `<div class="laa-cam ck">
      <section class="hero2 cam">${A.camView()}<div class="laa-cb">${A.profile()}<span class="sp"></span>${btn("Show and ask", { icon: "scan" })}</div></section>
      <div class="laa-gt">${D.gestures.map(([n, d, r]) => tile("hand", n, d, { cls: r < 80 ? "warn" : "", extra: `<span class="tl-r ${r < 80 ? "warn" : ""}">${r}%${r < 80 ? " · Practice" : ""}</span>` })).join("")}</div></div>`,
    code: (ctx) => `<div class="laa-code ck">
      ${hero("Needs you · Claude Code · 12 min", "Argus HUD panels fade on drop", `<div class="laa-cc"><div class="laa-cl"><p>The fade is done and 41 tests passed. Claude Code wants to commit.</p>${A.trU()}${A.steps(5)}</div><div class="laa-cr">${A.diff(5)}${A.perm()}</div></div>`, { cls: "code" })}
      <div class="laa-st">${D.sessions.filter((s) => s[0] !== "need").map(([st, t, a, w]) => tile("code", t, `${A.SESS[st]} · ${a} · ${w}`, { cls: "sess " + st, art: `<span class="tl-ic"><i class="st ${st}"></i></span>` })).join("")}${tile("plus", "New session", "Claude Code or Codex", { cls: "add" })}</div></div>`,
    library: (ctx) => `<div class="laa-lib ck">
      <div class="laa-lt">${hero("Continue reading", "Omnex_Argus_Guide.pdf", `<p>Chapter 4: HUD panels, briefings and the morning routine.</p><div class="laa-pdf"><div class="pg1">${[90, 76, 84, 62, 88, 70, 80].map((w) => `<i style="width:${w}%"></i>`).join("")}</div><div class="laa-pm"><b>Page 21 of 60</b>${meter(35)}<small>12 highlights · 3 notes</small>${btn("Open", { icon: "play", kind: "pri" })}</div></div>`, { cls: "lib" })}
        <section class="hero2 note"><small class="hero-k">Continue · note</small><h3>Wake word fixes</h3><p>${A.LIBX[2]}</p><small>Edited 20 min ago · synced to Mac</small>${btn("Open note")}</section></div>
      <div class="laa-lb"><div class="srch big">${I("search", 16)}<span>Search everything</span>${kbd("Ctrl F")}</div>${btn("New note", { icon: "plus" })}</div>
      <div class="laa-lg">${[["folder", "Omnex 6.0 plan", "Project · 14 notes · 6 docs"], ["folder", "Argus Control", "Project · protocols, guardian"], ["note", "Protocol ideas", "Note · yesterday"], ["book", "Wikipedia (English)", "Offline · 6.9 million articles"]].map(([ic, t, s]) => tile(ic, t, s)).join("")}</div></div>`,
    ai: (ctx) => `<div class="laa-ai ck">
      ${hero("One press · local AI", "Best models for this PC", `<div class="laa-bh"><div><p>Finds the smartest and fastest models that fit, tests them for real, then sets up chat, voice, hearing, lessons and code help.</p>${A.specs()}</div><div class="laa-bb">${A.bestBtn("Find and set up")}${A.flow(5)}${A.bestNote()}</div></div>`, { cls: "ai" })}
      <div class="laa-mt">${D2.best.slice(0, 4).map(([m, p, role, sp, lg, fit, fp, plus, minus, st]) => `<div class="tl model">${PI(p, 30)}<b>${m}</b><small>${role}</small><span class="laa-sp">${sp}</span><span class="laa-fit"><small>${fit}</small>${meter(fp, fp > 90 ? "warn" : "")}</span><small class="okt">+ ${plus}</small><small>− ${minus}</small>${st === "Installed" ? chip("Installed", { dot: "ok" }) : st === "New" ? chip("Install", { cls: "acc" }) : chip(st, { dot: "run" })}</div>`).join("")}</div></div>`,
    system: (ctx) => `<div class="laa-sys ck">
      ${hero("PC guardian · needs you", "Disk C: has 8 GB free", `<div class="laa-sh"><p>Moving the model and build caches to G: frees 41 GB. Nothing else needs you.</p><div class="h1-acts">${btn("Clean up 41 GB", { kind: "pri", icon: "sparkle" })}${btn("See what moves")}</div></div>${meter(96, "warn")}`, { cls: "sys" })}
      <div class="laa-yt">${[["gpu", "GPU", "58 °C", "RX 6600 · fine", 58], ["memory", "VRAM", "6.4 / 8 GB", "Ollama + voice", 80], ["layers", "RAM", "21 / 64 GB", "fine", 33], ["server", "Your server", "Healthy", "Synced 2 min ago", 100], ["shield", "Backups", "2:00 AM", "Nightly to G:", 100], ["dl", "Downloads", "62%", "qwen3.5:9b · 3 min", 62]].map(([ic, t, v, s, p]) => tile(ic, t, s, { extra: `<span class="laa-v">${v}</span>${meter(p)}` })).join("")}</div></div>`,
    settings: (ctx) => {
      const cur = A.curCat(ctx);
      return `<div class="laa-set ck"><div class="laa-sc">${OX.SET.map((c) => `<a class="tl cat ${c.id === cur.id ? "on" : ""}" href="${A.catHref(ctx, c.id)}"><span class="tl-ic">${I(c.icon, 20)}</span><b>${c.label}</b><small>${c.id === "appearance" ? 7 : c.rows.length} settings</small></a>`).join("")}</div>
        <div class="laa-sb"><div class="laa-sbh"><h2>${cur.label}</h2><span class="sp"></span>${A.setSearch()}</div><div class="laa-rows ${cur.id === "appearance" ? "apg" : ""}">${A.setRows(ctx)}</div></div></div>`;
    },
  };

  OX.addVar({
    id: "LA-A", fam: "la", key: "laa", letter: "A", sub: "Dock & Hero", name: "Launcher A: Dock & Hero",
    nav: "Bottom dock of 9 big hub tiles with live status", homeName: "Continue hero, Argus card and 8 hub tiles with live details",
    hubIdea: "One hero card (the thing to continue) above a grid of big tiles",
    idea: "The calm game launcher, sharpened: every hub opens with one hero card, then big tiles for everything else.",
    where: ["The dock at the bottom holds all 9 hubs as big tiles, each with a live status line.", "The top strip shows Argus and local AI status, the clock, Simple / Advanced and your account.", "Each hub's tabs are pills beside its big title; the gear sits next to the title.", "Home leads with one Continue card and Argus, then a tile for every hub."],
    best: "You like big, easy targets and use Omnex from across the desk or with voice.",
    improved: ["Dock tiles show live status (“1 needs you”, “Disk C: low”).", "Every hub has a hero card: the open chat, the stage, the session that needs you, the PDF you were reading.", "Hub tiles on Home show a second line of real detail.", "AI shows the best models as tiles with speed, fit, pros and cons.", "System opens with the one problem to fix."],
    light: "argus",
    bestAt: { home: "Continue card plus live hub tiles", chat: "Recent chats as big tiles", argus: "Protocols as big Run tiles", camera: "Gestures as tiles with reliability", code: "Needs-you hero with the diff", library: "Continue reading hero", ai: "Model tiles with speed and fit", system: "One problem first, then six tiles", settings: "Category tiles, easy to hit" },
    shell: (ctx, body) => `<div class="app col"><header class="ls"><a class="ls-brand" href="${OX.href(ctx, "home")}">${logo(26)}<b>OMNEX</b></a>${chip("Argus listening", { dot: "run" })}${chip("Local AI ready", { dot: "ok" })}<span class="sp"></span><span class="ls-clock">${D.time}</span>${simpleAdv(ctx)}${av("A")}</header>
      <main class="pg">${ctx.h === "home" ? "" : header(ctx)}<div class="pg-b">${body}</div></main>
      <nav class="dock">${HUBS.map((h) => navA(ctx, h.id, `<span class="dk-ic">${I(h.icon, 22)}</span><span>${h.label}</span><small>${ST[h.id]}</small>`, `dk ${h.id === "code" ? "hot" : h.id === "system" ? "warn" : ""}`)).join("")}</nav></div>${dlBar(ctx, "la")}`,
    hubs,
  });
})();
