// Round 2 · Orbit A: Ring Menu. The refined round-1 Orbit: the Argus ring button opens the ring of hubs, Home is the
// open ring, and every hub puts its main thing in the center with round satellite cards on both sides.
(() => {
  const OX = window.OX, A = OX.A, D = OX.D, D2 = OX.D2;
  const { I, PI, HUBS, logo, btn, ib, chip, seg, meter, dot, av, panel, row, link, navA, simpleAdv, gear, argus, dlBar, tog, kbd, hud } = OX;
  const ST = { chat: ["8 today", 40], argus: ["Listening", 100], camera: ["Music", 70], code: ["1 needs you", 33, "warn"], library: ["6 items", 60], ai: ["82% local", 82], system: ["Disk C: low", 96, "warn"], settings: ["8 groups", 0] };
  const sat = (title, body, o = {}) => `<section class="st3 ${o.cls || ""}">${title ? `<h4>${o.icon ? I(o.icon, 14) : ""}<span>${title}</span>${o.right ? `<span class="sp"></span>${o.right}` : ""}</h4>` : ""}${body}</section>`;
  const three = (l, c, r, cls = "") => `<div class="ora ${cls} ck"><div class="ora-s">${l}</div><div class="ora-c">${c}</div><div class="ora-s">${r}</div></div>`;

  const ring = (ctx) => {
    const nodes = HUBS.filter((h) => h.id !== "home"), R = 250, C = 300, c = 2 * Math.PI * 34;
    return `<div class="ring3"><svg class="ring3-l" viewBox="0 0 600 600"><circle cx="300" cy="300" r="250"/><circle cx="300" cy="300" r="178" class="d"/><circle cx="300" cy="300" r="290" class="d"/></svg>
      <div class="ring3-core">${argus(170, { seed: 9 })}<b>Argus</b><small>Listening for “Hey Argus”</small></div>
      ${nodes.map((h, i) => { const a = -Math.PI / 2 + (i / nodes.length) * Math.PI * 2, x = C + Math.cos(a) * R, y = C + Math.sin(a) * R, [s, p, w] = ST[h.id];
        return `<a class="rn ${w || ""}" href="${OX.href(ctx, h.id)}" style="left:${x.toFixed(0)}px;top:${y.toFixed(0)}px"><span><svg viewBox="0 0 76 76"><circle cx="38" cy="38" r="34" class="rn-bg"/><circle cx="38" cy="38" r="34" class="rn-fg" stroke-dasharray="${(c * p / 100).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 38 38)"/></svg>${I(h.icon, 22)}</span><b>${h.label}</b><small>${s}</small></a>`; }).join("")}</div>`;
  };

  const hubs = {
    home: (ctx) => `<div class="ora-home ck">${ring(ctx)}
      <aside class="ora-now"><div class="ora-nt">${A.homeSeg()}${gear(ctx)}</div>
        ${sat("Now", `${A.brief()}<div class="h1-acts">${btn("Play briefing", { icon: "play", kind: "pri" })}${btn("Open Inbox")}</div>`, { icon: "sparkle" })}
        ${sat("Waiting for you", A.inbox(3), { icon: "inbox", right: "<em>4</em>" })}
        ${sat("Up next", A.sched(3), { icon: "clock" })}
        <div class="ora-huds">${hud("Status report", D.hud[0][1], "sm")}${hud("Timer", D.hud[1][1], "sm")}</div></aside></div>`,
    chat: (ctx) => three(
      `${btn("New chat", { icon: "plus", kind: "pri", kbd: "Ctrl N", cls: "wide" })}<div class="srch">${I("search", 14)}<span>Search chats</span></div>${sat("", `<div class="grp">Today</div>${A.chatRows(4)}<div class="grp">Earlier</div>${A.chatRows(3, 4)}`, { cls: "list" })}`,
      `<section class="ora-main">${A.chatHead(ctx)}<div class="thread">${A.msgs(4)}</div>${A.composer(ctx)}</section>`,
      `${sat("This answer", `<div class="ora-g">${A.gauge(64, "14", "tok/s", { s: 86 })}<div><b>qwen4:35b-a3b</b><small>On this PC · first word 1.8 s</small></div></div>`, { icon: "cpu" })}${sat("Argus remembered", `<div class="ora-m">${I("note", 14)}Wake word fixes (note)</div><div class="ora-m">${I("mic", 14)}Mic: USB headset</div>`, { icon: "brain" })}${sat("Changed", `<div class="ora-m ok">${I("check", 14)}Wake threshold 0.62</div><div class="ora-m ok">${I("check", 14)}Near-misses added</div>${btn("Undo both", { kind: "ghost" })}`, { icon: "check" })}`),
    argus: (ctx) => three(
      `${sat("Calling it", A.calling(), { icon: "mic" })}${sat("Protocols", D.protocols.map(([n, d, ic]) => `<div class="ora-p"><span>${I(ic, 16)}</span><div><b>${n}</b><small>${d}</small></div>${btn("", { icon: "play", cls: "send" })}</div>`).join(""), { icon: "bolt", right: link("New") })}`,
      `<section class="ora-main stage">${A.stage({ size: 220, huds: 2, chips: 5 })}</section>`,
      `${sat("How Argus acts", `<small class="mut">Personality</small>${A.persona()}<small class="mut">Speaks up</small>${A.speaks()}`, { icon: "user" })}${sat(ctx.adv ? "Tune everything" : "HUD panels", ctx.adv ? row("Voice", "", OX.sel("char:atlas")) + row("Brain", "", OX.sel("Auto")) : `${row("Show HUD panels", "Fade after 12 s", tog(true))}${hud("Lesson 2 of 5", D.hud[2][1], "sm")}`, { icon: "layers" })}`, "ag"),
    camera: (ctx) => three(
      `${sat("Profile", `${A.profile()}<small class="mut">Switches by context: music is playing.</small>`, { icon: "auto" })}${sat("Activities", D.groups.map(([id, l, ic], i) => `<div class="ora-m ${i === 0 ? "on" : ""}">${I(ic, 15)}${l}</div>`).join(""), { icon: "grid" })}`,
      `<section class="ora-main cam">${A.camView()}<div class="ora-cb">${btn("Show and ask", { icon: "scan" })}${btn("Practice Thumbs down", { icon: "target", kind: "pri" })}</div></section>`,
      sat("Gestures", D.gestures.map(([n, d, r]) => `<div class="ora-gr">${A.gauge(r, `${r}`, "", { s: 44, cls: r < 80 ? "w" : "" })}<div><b>${n}</b><small>${d}</small></div></div>`).join(""), { icon: "hand", cls: "fill", right: link("Manager") }), "cam"),
    code: (ctx) => three(
      `${btn("New session", { icon: "plus", kind: "pri", cls: "wide" })}${sat("", ["run", "need", "done", "pause"].map((k) => `<div class="grp">${A.SESS[k]}</div>` + D.sessions.filter((s) => s[0] === k).map(([st, t, a, w], i) => `<div class="ss ${st === "run" ? "on" : ""}"><i class="st ${st}"></i><span class="cv-t">${t}</span><small>${w}</small></div>`).join("")).join(""), { cls: "list" })}`,
      `<section class="ora-main code"><div class="tr-h"><div><b>Gesture doctor: why-overlay</b><small class="mut">Claude Code · worktree</small></div><span class="sp"></span>${seg(["*Transcript", "Changes 3", "Terminal"])}</div>${A.trU()}${A.steps()}${A.diff()}${A.perm()}${A.codeAsk()}</section>`,
      `${sat("Tests", `<div class="ora-g">${A.gauge(100, "41", "passed", { s: 86 })}<div><b>All tests pass</b><small>node --test · 12 s</small></div></div>`, { icon: "check" })}${sat("Details", A.kv([["Agent", "Claude Code"], ["Model", "Opus 5.5 · High"], ["Mode", "Ask"], ["Branch", "<code>gesture-doctor</code>"], ["Changes", `<span class="okt">+65</span> <span class="badt">−11</span>`]]), { icon: "info" })}`),
    library: (ctx) => three(
      `<div class="srch">${I("search", 14)}<span>Search everything</span></div>${sat("", A.libRows(6), { cls: "list" })}`,
      `<section class="ora-main doc2">${A.note()}</section>`,
      `${sat("Linked", [["folder", "Omnex 6.0 plan"], ["pdf", "Argus Guide · p. 34"], ["chat", "Why does it hear “hey August”?"], ["book", "Wake word (offline)"]].map(([ic, t]) => `<div class="ora-m">${I(ic, 14)}${t}</div>`).join(""), { icon: "link" })}${sat("Make it a lesson", `<p class="mut">Turn this note into 5 steps and a quiz.</p>${btn("Make lesson", { icon: "cap" })}`, { icon: "cap" })}${sat("Synced", `<div class="ora-m ok">${I("check", 14)}MacBook · 2 min ago</div><div class="ora-m ok">${I("check", 14)}Android phone · 6 min ago</div>`, { icon: "laptop" })}`),
    ai: (ctx) => three(
      sat("Your models", D.models.map(([m, j, sp, lg, w, p]) => `<div class="ora-mm">${PI(p, 18)}<div><b>${m}</b><small>${j} · ${sp}</small></div></div>`).join(""), { icon: "cpu", cls: "fill", right: link("Tune") }),
      `<section class="ora-main ai"><div class="ora-ai1">${A.gauge(82, "82%", "on this PC", { s: 150, cls: "big" })}<div><small class="kick">One press · local AI</small><h3>Best models for this PC</h3><p class="mut">Checks this PC, finds the smartest and fastest models that fit, tests them, then sets up every local AI feature.</p>${A.specs()}<div class="h1-acts">${A.bestBtn("Find and set up")}${btn("Drive and budget")}</div></div></div>${A.flow(5)}${A.bestRows(4)}</section>`,
      `${sat("Cloud AI", D.clouds.map(([p, n, plan, pct, r]) => `<div class="ora-gr">${A.gauge(pct, `${pct}%`, "", { s: 48 })}<div><b>${PI(p, 14)} ${n}</b><small>${r}</small></div></div>`).join(""), { icon: "cloud" })}${sat("Who answers", `${seg(["*Local first", "Smart pick", "Cloud"])}<small class="mut">Cloud was asked 14 times. Argus said so each time.</small>`, { icon: "auto" })}`),
    system: (ctx) => three(
      `${sat("Your server", A.server(), { icon: "server" })}${sat("Devices", D2.devices.map(([n, s, ic, w]) => `<div class="ora-m">${I(ic, 15)}<span><b>${n}</b><small>${w === "Now" ? "now" : w + " ago"}</small></span></div>`).join(""), { icon: "laptop" })}`,
      `<section class="ora-main sys"><div class="ora-gg">${D.pc.map(([k, v, s, pct]) => `<div>${A.gauge(pct, v.split(" ")[0] + (k === "GPU" ? " °C" : ""), k, { s: 132, cls: pct > 90 ? "w" : "" })}<small>${k === "Disk C:" ? "8 GB free" : v}</small></div>`).join("")}</div>${A.cleanUp()}</section>`,
      `${sat("Downloads", A.dlNow() + A.queue(), { icon: "dl" })}${sat("Storage", A.drives(), { icon: "disk" })}`, "sys"),
    settings: (ctx) => three(
      `<div class="srch">${I("search", 14)}<span>Find a setting</span>${kbd("Ctrl F")}</div>${A.cats(ctx, "vlist ora-cats", { is: 15 })}`,
      `<section class="ora-main set"><h2>${A.curCat(ctx).label}</h2><div class="ora-rows ${A.curCat(ctx).id === "appearance" ? "apg" : ""}">${A.setRows(ctx)}</div></section>`,
      `${sat("Changed lately", [["Wake threshold", "0.55 → 0.62 · today"], ["Motion", "Subtle · default"], ["Gesture profile", "Music · by context"]].map(([a, b]) => `<div class="ora-m"><span><b>${a}</b><small>${b}</small></span></div>`).join(""), { icon: "clock" })}${sat("Tip", `<p class="mut">Each hub's gear opens its own category here.</p>`, { icon: "gear" })}`),
  };

  OX.addVar({
    id: "OR-A", fam: "or", key: "ora", letter: "A", sub: "Ring Menu", name: "Orbit A: Ring Menu",
    nav: "Argus ring button opens the ring of hubs (Space or the wake word too)", homeName: "The open ring of hubs around Argus, with live status rings, and a Now column",
    hubIdea: "The main thing in the center, round satellite cards on both sides",
    idea: "Argus is the menu: Home is the ring of hubs around Argus, and each hub orbits its main thing.",
    where: ["The Argus button at the top left opens the ring of hubs. Space or “Hey Argus, open Camera” works too.", "The top bar shows the hub you are in and its tabs as round pills.", "Simple / Advanced, local AI status and your account sit at the top right.", "Inside a hub, the main thing sits in the center, with round satellite cards on each side."],
    best: "You talk to Argus a lot and want navigation that feels like part of it.",
    improved: ["Each hub node on the ring shows a live status ring (Code is orange: 1 needs you).", "Hubs use one clear center with satellites, so related things sit beside the main thing.", "Round gauges show speed, test results, reliability and PC load.", "Home adds Waiting for you to the Now column.", "The Downloads bar is rounded to match."],
    light: "system",
    bestAt: { home: "Hub ring with live status", chat: "Shows what Argus remembered and changed", argus: "Stage between calling and acting", camera: "Reliability as round gauges", code: "Test ring beside the transcript", library: "Make a lesson from any note", ai: "82% gauge next to Best models", system: "Four round PC gauges", settings: "Recently changed settings" },
    shell: (ctx, body) => {
      const h = OX.hub(ctx.h);
      return `<div class="app col"><header class="ob3"><a class="ob3-ring" href="${OX.href(ctx, "home")}" title="Open the ring">${argus(38, { seed: 1 })}<span>Hubs</span>${kbd("Space")}</a>
        <span class="ob3-hub">${I(h.icon, 17)}<b>${h.label}</b></span>${ctx.h === "home" ? `<span class="mut">${D.date}</span>` : A.tabs(ctx, "rp")}
        <span class="sp"></span>${A.acts(ctx)}${ctx.h === "home" || ctx.h === "settings" ? "" : gear(ctx)}${ctx.adv ? "" : chip("Local · qwen4", { dot: "ok" })}${simpleAdv(ctx)}${av("A")}</header>
        <main class="pg"><div class="pg-b">${body}</div></main></div>${dlBar(ctx, "orb")}`;
    },
    hubs,
  });
})();
