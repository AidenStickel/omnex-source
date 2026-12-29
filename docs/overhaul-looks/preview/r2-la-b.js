// Round 2 · Launcher B: Shelves. Every hub is a stack of horizontal shelves (a row title, then a row of cards), like a
// console home screen. A compact floating dock sits at the bottom with a Continue card beside it.
(() => {
  const OX = window.OX, A = OX.A, D = OX.D, D2 = OX.D2;
  const { I, PI, HUBS, logo, btn, ib, chip, seg, meter, dot, av, panel, row, link, navA, simpleAdv, gear, argus, dlBar, tog, kbd, hud } = OX;
  const shelf = (title, cards, o = {}) => `<section class="shelf ${o.cls || ""}"><div class="sh-h"><b>${title}</b>${o.count ? `<small>${o.count}</small>` : ""}<span class="sp"></span>${o.right ?? link("See all")}</div><div class="sh-row" style="--n:${o.n || 4}">${cards}</div></section>`;
  const card = (ic, t, s, o = {}) => `<div class="sc2 ${o.cls || ""}">${o.art ?? `<span class="sc2-art">${I(ic, 20)}</span>`}<div class="sc2-t"><b>${t}</b><small>${s}</small>${o.extra || ""}</div>${o.tail || ""}</div>`;

  const hubs = {
    home: (ctx) => `<div class="lab-col ck">
      <section class="lab-ban"><div class="lab-bt"><small class="hero-k">Continue where you left off</small><h2>Argus HUD panels fade on drop</h2><p>Claude Code finished. 41 tests passed. It waits for your OK to commit.</p><div class="h1-acts">${btn("Resume", { icon: "play", kind: "pri" })}${btn("See changes")}</div></div>
        <div class="lab-bc">${[["cap", "Photosynthesis lesson", "Step 2 of 5"], ["pdf", "Omnex_Argus_Guide.pdf", "Page 21 of 60"], ["chat", "Why does it hear “hey August”?", "Chat · now"]].map(([ic, t, s]) => card(ic, t, s)).join("")}</div>
        <div class="lab-tabs">${A.homeSeg()}${gear(ctx)}</div></section>
      ${shelf("Waiting for you", D.inbox.map(([k, t, w]) => card(k === "Code" ? "code" : k === "Argus" ? "ring" : k === "Mail" ? "inbox" : "cam", t, `${k} · ${w}`, { cls: k === "Code" ? "hot" : "" })).join(""), { count: "4", right: link("Open Inbox") })}
      ${shelf("Your hubs", HUBS.filter((h) => h.id !== "home").map((h) => `<a class="sc2 hubc" href="${OX.href(ctx, h.id)}"><span class="sc2-art">${I(h.icon, 20)}</span><b>${h.label}</b></a>`).join(""), { n: 8, right: "" })}
      ${shelf("Tonight", D.schedule.map(([t, n, s]) => card("clock", n, s, { art: `<span class="sc2-time">${t}</span>` })).join(""), { right: link("Schedules") })}</div>`,
    chat: (ctx) => `<div class="lab-col ck">
      ${shelf("Recent chats", `<div class="sc2 add">${I("plus", 20)}<b>New chat</b>${kbd("Ctrl N")}</div>` + D.chats.slice(1, 5).map(([t, m, w, p]) => card("", t, `${m} · ${w}`, { art: `<span class="sc2-art pv">${PI(p, 22)}</span>` })).join(""), { n: 5, count: "8 today", right: link("History") })}
      <section class="lab-open"><div class="lab-oh">${A.chatHead(ctx)}</div><div class="thread">${A.msgs(4)}</div>${A.composer(ctx)}</section></div>`,
    argus: (ctx) => `<div class="lab-col ck">
      <div class="lab-row"><section class="lab-big">${A.stage({ size: 190, huds: 2, chips: 6 })}</section>
        <section class="lab-side"><div class="sh-h"><b>Calling it</b></div>${A.calling()}<div class="sh-h"><b>How Argus acts</b></div>${A.persona()}${A.speaks()}</section></div>
      ${shelf("Protocols", D.protocols.map(([n, d, ic]) => card(ic, n, d, { tail: btn("", { icon: "play", kind: "pri", cls: "send" }) })).join("") + `<div class="sc2 add">${I("mic", 20)}<b>New by voice</b></div>`, { n: 5, right: link("Edit") })}
      ${shelf("Lessons", D.lessons.map(([t, s, st]) => card("cap", t, s, { extra: st ? `${meter(st * 20)}` : "" })).join("") + card("book", "From the offline wiki", "Any article → 5 steps + quiz"), { right: link("All lessons") })}</div>`,
    camera: (ctx) => `<div class="lab-col ck">
      <div class="lab-row cam"><section class="lab-big">${A.camView()}</section>
        <section class="lab-side"><div class="sh-h"><b>Right now</b></div>${row("Profile", "Music is playing", A.profile())}${row("Hands-free mouse", "Move with a finger", seg(["Off", "*Finger", "Head"]))}${row("Stays on this PC", "No frames leave the computer", chip("On", { dot: "ok" }))}<div class="h1-acts">${btn("Show and ask", { icon: "scan" })}${btn("Practice", { icon: "target" })}</div></section></div>
      ${shelf("Gestures in Music", D.gestures.map(([n, d, r]) => card("hand", n, d, { cls: r < 80 ? "warn" : "", tail: `<span class="sc2-r">${r}%</span>` })).join(""), { n: 6, right: link("Gesture manager") })}
      ${shelf("Activities", D.groups.map(([id, l, ic], i) => card(ic, l, ["6 gestures", "5 gestures", "4 gestures", "5 gestures", "3 gestures", "2 gestures"][i], { cls: i === 0 ? "on" : "" })).join(""), { n: 6, right: "" })}</div>`,
    code: (ctx) => `<div class="lab-col ck">
      ${shelf("Needs you", `<div class="sc2 wide hot"><div class="lab-n1"><small class="hero-k">Claude Code · 12 min</small><b>Argus HUD panels fade on drop</b><p class="mut">The fade is done and 41 tests passed. ${chip("3 files")} ${chip("+65 −11")}</p>${A.steps(3)}${A.perm()}</div><div class="lab-n2">${A.diff(5)}</div></div>`, { n: 1, count: "1", right: "" })}
      ${shelf("Sessions", D.sessions.filter((s) => s[0] !== "need").map(([st, t, a, w]) => card("", t, `${A.SESS[st]} · ${a} · ${w}`, { art: `<span class="sc2-art"><i class="st ${st}"></i></span>`, cls: st === "run" ? "on" : "" })).join("") + `<div class="sc2 add">${I("plus", 20)}<b>New session</b></div>`, { n: 5, right: link("Queue & autopilot") })}
      ${shelf("Workflows", [["bolt", "Nightly backup check", "2:00 AM · 4 steps"], ["page", "Release notes draft", "On a new tag · 6 steps"], ["inbox", "Inbox to tasks", "Every hour · 3 steps"], ["branch", "Merge ready branches", "Asks first · 5 steps"]].map(([ic, t, s]) => card(ic, t, s, { tail: tog(true) })).join(""), { right: link("Workflows") })}</div>`,
    library: (ctx) => `<div class="lab-col ck">
      <div class="lab-lt"><div class="srch big">${I("search", 16)}<span>Search projects, notes, documents and the offline Library</span>${kbd("Ctrl F")}</div>${btn("New note", { icon: "plus", kind: "pri" })}</div>
      ${shelf("Projects", D.library.slice(0, 2).map(([t, s, ic], i) => card(ic, t, s, { extra: `<p>${A.LIBX[i]}</p>` })).join("") + `<div class="sc2 add">${I("plus", 20)}<b>New project</b></div>`, { n: 3, count: "2" })}
      ${shelf("Notes", [["Wake word fixes", "Edited 20 min ago"], ["Protocol ideas", "Edited yesterday"], ["Lesson: how GPUs share VRAM", "Dec 18"], ["Voice Studio plan", "Dec 16"]].map(([t, s]) => card("note", t, s)).join(""), { count: "14" })}
      ${shelf("PDFs and documents", [["Omnex_Argus_Guide.pdf", "Page 21 of 60", 35], ["Omnex_Camera_Guide.pdf", "Page 3 of 44", 7], ["Omnex_Build_Roadmap.pdf", "Read", 100], ["Server setup.docx", "Document · Fri", 0]].map(([t, s, p]) => card(t.endsWith("docx") ? "docs" : "pdf", t, s, { extra: p ? meter(p) : "" })).join(""), { count: "9" })}
      ${shelf("Offline Library", D2.offline.map(([t, s, ic]) => card(ic, t, s)).join(""), { n: 3, right: link("Get more") })}</div>`,
    ai: (ctx) => `<div class="lab-col ck">
      ${shelf("Best models for this PC", D2.best.map(([m, p, role, sp, lg, fit, fp, plus, minus, st]) => `<div class="sc2 model"><div class="lab-mh">${PI(p, 26)}${st === "Installed" ? chip("Installed", { dot: "ok" }) : st === "New" ? chip("Install", { cls: "acc" }) : chip(st, { dot: "run" })}</div><b>${m}</b><small>${role} · ${sp}</small><span class="lab-fit">${meter(fp, fp > 90 ? "warn" : "")}<small>${fit}</small></span><small class="okt">+ ${plus}</small><small>− ${minus}</small></div>`).join(""), { n: 5, right: `${A.specs()}${A.bestBtn("Set up all")}` })}
      ${shelf("Cloud AI", D.clouds.map(([p, n, plan, pct, r]) => card("", n, `${plan} · ${r}`, { art: `<span class="sc2-art pv">${PI(p, 22)}</span>`, extra: meter(pct), tail: `<span class="sc2-r">${pct}%</span>` })).join("") + card("auto", "82% on this PC", "Local first · cloud asked 14 times", { cls: "on" }), { right: link("Connections") })}
      ${shelf("Local AI features after setup", [["chat", "Chat", "qwen4:35b-a3b"], ["ring", "Argus voice", "Orpheus char:atlas"], ["mic", "Hearing", "Whisper small.en"], ["cap", "Lessons", "qwen4:35b-a3b"], ["code", "Code help", "qwen4:35b-a3b"], ["wave", "Quick replies", "qwen3:1.7b"]].map(([ic, t, s2]) => card(ic, t, s2, { tail: dot("ok") })).join(""), { n: 6, right: link("Change a pick") })}
      ${shelf("Tests and Improve", `<div class="sc2 wide"><div class="bench">${A.bench()}</div></div>` + card("trend", "Improve is running overnight", "3 tune runs · big changes wait for your OK", { tail: btn("Stop") }), { n: 2, right: link("Usage") })}</div>`,
    system: (ctx) => `<div class="lab-col ck">
      ${shelf("This PC", D.pc.map(([k, v, s, pct, ic]) => card(ic, v, `${k}${s ? " · " + s : ""}`, { cls: pct > 90 ? "warn" : "", extra: meter(pct, pct > 90 ? "warn" : "") })).join("") + `<div class="sc2 act">${I("sparkle", 20)}<b>Clean up 41 GB</b><small>Move caches to G:</small></div>`, { n: 5, right: chip("Guardian watching", { dot: "ok" }) })}
      ${shelf("Your server and devices", card("server", "Sync server", "Healthy · Tailscale", { tail: dot("ok") }) + D2.devices.map(([n, s, ic, w]) => card(ic, n, `${s} · ${w === "Now" ? "now" : w + " ago"}`)).join(""), { right: btn("Update all", { icon: "dl" }) })}
      ${shelf("Downloads", `<div class="sc2">${A.dlNow()}</div>` + D.queue.map(([n, s, k]) => card("dl", n, `${s} · ${k} · up next`)).join("") + card("check", "3 finished", "Omnex 5.12.0, SignalRGB 2.4, qwen3:1.7b"), { right: link("Downloads") })}
      ${shelf("Apps", D2.apps.map(([n, s]) => card("pkg", n, s)).join("") + `<div class="sc2 add">${I("plus", 20)}<b>Get more apps</b></div>`, { right: link("Apps") })}
      ${shelf("Storage", [["C:", "System", 8, 476], ["G:", "Work and caches", 412, 1863], ["N:", "Projects", 1210, 1863]].map(([d, n, f, t]) => card("disk", `${d} ${n}`, `${f} GB free of ${t} GB`, { cls: f < 20 ? "warn" : "", extra: meter(Math.round((1 - f / t) * 100), f < 20 ? "warn" : "") })).join(""), { n: 3, right: link("Storage") })}</div>`,
    settings: (ctx) => {
      const cur = A.curCat(ctx);
      return `<div class="lab-col ck">${A.setSearch()}
        ${shelf("Categories", OX.SET.map((c) => `<a class="sc2 cat hubc ${c.id === cur.id ? "on" : ""}" href="${A.catHref(ctx, c.id)}"><span class="sc2-art">${I(c.icon, 18)}</span><b>${c.label}</b></a>`).join(""), { n: 8, right: "" })}
        <section class="lab-rows ${cur.id === "appearance" ? "apg" : ""}"><div class="sh-h"><b>${cur.label}</b></div>${A.setRows(ctx)}</section></div>`;
    },
  };

  OX.addVar({
    id: "LA-B", fam: "la", key: "lab", letter: "B", sub: "Shelves", name: "Launcher B: Shelves",
    nav: "Compact floating dock with a Continue card beside it", homeName: "Continue banner, then shelves: Waiting for you, Your hubs, Tonight",
    hubIdea: "Every hub is a stack of horizontal shelves of cards",
    idea: "A console home screen for Omnex: each hub is a few shelves of cards you scan left to right.",
    where: ["A compact dock floats at the bottom, with a Continue card on its left.", "The top bar shows the hub you are in, its tabs and its gear. Simple / Advanced and the clock sit at the bottom right.", "Inside a hub, each shelf is one group (Projects, Notes, PDFs…), and “See all” opens that tab.", "Home is a Continue banner, then shelves for what waits, your hubs and tonight."],
    best: "You like scanning rows of cards and want every group in a hub visible at once.",
    improved: ["Each hub shows all its groups at once as shelves.", "The dock is smaller, so the content gets more room.", "A Continue card sits next to the dock on every screen.", "Library, Code and System show every group without switching tabs.", "Best models are a shelf you can set up with one button."],
    light: "library",
    bestAt: { home: "Waiting, hubs and tonight in three rows", chat: "Recent chats as a shelf above the chat", argus: "Protocols and lessons as shelves", camera: "Activities shelf under the gestures", code: "Workflows next to sessions", library: "Every group of the Library at once", ai: "Best models as a row of cards", system: "Server, devices and apps as shelves", settings: "All 8 categories in one row" },
    shell: (ctx, body) => {
      const h = OX.hub(ctx.h);
      return `<div class="app col"><header class="lb"><a class="lb-brand" href="${OX.href(ctx, "home")}">${logo(24)}<b>OMNEX</b></a><span class="lb-div"></span><span class="lb-hub">${I(h.icon, 18)}<b>${h.label}</b></span>${ctx.h === "home" ? `<span class="lb-date">${D.date}</span>` : A.tabs(ctx, "pills")}
        <span class="sp"></span>${A.acts(ctx)}${ctx.h === "settings" || ctx.h === "home" ? "" : gear(ctx)}${av("A")}</header>
        <main class="pg"><div class="pg-b">${body}</div></main>
        <div class="lb-foot"><a class="lb-cont" href="${OX.href(ctx, "code")}"><span>${I("play", 14)}</span><div><small>Continue</small><b>HUD panels fade · Code</b></div></a>
          <nav class="dock">${HUBS.map((x) => navA(ctx, x.id, `<span class="dk-ic">${I(x.icon, 20)}</span><span>${x.label}</span>`, "dk")).join("")}</nav><span class="lb-clock">${simpleAdv(ctx)}<b>${D.time}</b></span></div></div>${dlBar(ctx, "la thin")}`;
    },
    hubs,
  });
})();
