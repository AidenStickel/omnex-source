// Round 2 · Orbit B: Argus Rail. Argus sits at the top of a curved rail and the 9 hubs orbit down it, always visible.
// Every hub keeps a HUD rail on the right: Argus's live panels about that hub (the kept HUD panels, used everywhere).
(() => {
  const OX = window.OX, A = OX.A, D = OX.D, D2 = OX.D2;
  const { I, PI, HUBS, logo, btn, ib, chip, seg, meter, dot, av, panel, row, link, navA, simpleAdv, gear, argus, dlBar, tog, kbd, hud } = OX;
  const box = (title, body, o = {}) => `<section class="bx ${o.cls || ""}">${title ? `<h4>${o.icon ? I(o.icon, 14) : ""}<span>${title}</span>${o.right ? `<span class="sp"></span>${o.right}` : ""}</h4>` : ""}${body}</section>`;
  const rail = (ctx, panels, foot = "") => `<aside class="hudr"><div class="hudr-h">${argus(30, { seed: 7 })}<div><b>Argus on ${OX.hub(ctx.h).label}</b><small>Live panels · fade after 12 s</small></div></div>${panels.map(([t, l]) => hud(t, l)).join("")}<div class="hudr-f">${foot || `<div class="hudr-ask">${I("mic", 14)}<span>Ask Argus about ${OX.hub(ctx.h).label.toLowerCase()}…</span></div>`}</div></aside>`;
  const wrap = (body, r, cls = "") => `<div class="orb-w ${cls}"><div class="orb-c ck">${body}</div>${r}</div>`;

  const hubs = {
    home: (ctx) => wrap(`<div class="orb-home">
        <div class="orb-sun"><svg class="sun-r" viewBox="0 0 460 460"><circle cx="230" cy="230" r="150"/><circle cx="230" cy="230" r="205" class="d"/><circle cx="230" cy="230" r="100" class="d"/></svg>${argus(190, { seed: 9 })}
          ${[["code", "2 sessions running", 50, 70], ["dl", "qwen3.5:9b · 62%", 330, 110], ["moon", "Night protocol · 11 PM", 0, 250], ["hand", "Thumbs down · practice", 300, 330]].map(([ic, t, x, y]) => `<span class="moon2" style="left:${x}px;top:${y}px">${I(ic, 13)}${t}</span>`).join("")}
          <div class="orb-sun-t"><b>Argus</b><small>Listening for “Hey Argus”</small></div></div>
        <div class="orb-hc"><div class="orb-ht">${A.homeSeg()}${gear(ctx)}</div>${box("Now", `${A.brief()}<div class="h1-acts">${btn("Play briefing", { icon: "play", kind: "pri" })}${btn("Weekly report")}</div>`, { icon: "sparkle" })}${box("Waiting for you", A.inbox(4), { icon: "inbox", right: "<em>4</em>" })}${box("Up next", A.sched(3), { icon: "clock" })}</div></div>`,
      rail(ctx, D.hud.map(([t, l]) => [t, l]))),
    chat: (ctx) => wrap(`<div class="orb-chips">${btn("New chat", { icon: "plus", kind: "pri", kbd: "Ctrl N" })}${D.chats.slice(0, 3).map(([t, m, w, p], i) => `<span class="oc ${i ? "" : "on"}">${PI(p, 16)}<span>${t}</span></span>`).join("")}${btn("History", { icon: "clock", kind: "ghost" })}</div>
        ${box("", `${A.chatHead(ctx)}<div class="thread">${A.msgs(4)}</div>${A.composer(ctx)}`, { cls: "grow" })}`,
      rail(ctx, [["Changed", ["Wake threshold 0.55 → 0.62", "Near-misses: August, Angus"]], ["Answer", ["qwen4:35b-a3b · on this PC", "14 tok/s · first word 1.8 s"]], ["Remembered", ["Wake word fixes (note)", "Mic: USB headset"]]])),
    argus: (ctx) => wrap(`${box("", A.stage({ size: 210, huds: 0, chips: 6 }), { cls: "grow stage" })}
        <div class="orb-3">${box("Calling it", `<b class="orb-big">“Hey Argus”</b><small>${kbd("Ctrl Shift Space")} push-to-talk · always listening</small>`, { icon: "mic" })}${box("Personality", A.persona(), { icon: "user" })}${box("Speaks up", A.speaks(), { icon: "bell" })}</div>
        <div class="orb-protos">${D.protocols.map(([n, d, ic]) => `<div class="op"><span>${I(ic, 18)}</span><b>${n}</b><small>${d}</small></div>`).join("")}<div class="op add"><span>${I("mic", 18)}</span><b>New by voice</b><small>Say “make a protocol”</small></div></div>`,
      rail(ctx, D.hud.map(([t, l]) => [t, l]), `${row("Show HUD panels", "Up to 3 at once", tog(true))}`)),
    camera: (ctx) => wrap(`<div class="orb-2">${box("", A.camView(), { cls: "grow cam" })}
        ${box("Gestures", `<div class="g-prof">${A.profile()}</div><div class="g-list">${A.gRows(6)}</div>`, { icon: "hand", right: link("Manager") })}</div>`,
      rail(ctx, [["Gesture doctor", ["Thumbs down missed 2 times", "Thumb angle off by 18°"]], ["Practice", ["Thumbs down · 72% reliable", "5 guided tries · 2 min"]], ["Context", ["Music is playing", "Profile switched to Music"]]], `${btn("Start drill", { icon: "play", kind: "pri" })}${btn("Show and ask", { icon: "scan" })}`)),
    code: (ctx) => wrap(`<div class="orb-chips">${btn("New session", { icon: "plus", kind: "pri" })}${D.sessions.slice(0, 3).map(([st, t, a, w], i) => `<span class="oc ${i ? "" : "on"}"><i class="st ${st}"></i><span>${t}</span></span>`).join("")}<span class="oc">+2 more</span></div>
        ${box("", `<div class="tr-h"><div><b>Gesture doctor: why-overlay</b><small class="mut">Claude Code · Opus 5.5 · worktree</small></div><span class="sp"></span>${seg(["*Transcript", "Changes 3", "Terminal"])}</div>${A.trU()}<div class="orb-2c">${A.steps()}${A.diff()}</div><div class="term">${["$ node --test tests/ui/argusTalk.test.mjs", "✔ HUD panel fades after a drop (12 ms)", "✔ faded panels leave the stack (4 ms)", "✔ three panels at most (3 ms)", "ℹ tests 41 · pass 41 · fail 0"].map((t, i) => `<code class="${i === 4 ? "okt" : ""}">${t}</code>`).join("")}</div>${A.codeAsk()}`, { cls: "grow code" })}`,
      rail(ctx, [["Needs you", ["Argus HUD panels fade on drop", "wants to run git commit", `<span class="hud-b">${btn("Deny")}${btn("Allow", { kind: "pri" })}</span>`]], ["Tests", ["41 passed · build 38 s"]], ["Branch", ["gesture-doctor · worktree", "+65 −11 · 3 files"]]])),
    library: (ctx) => wrap(`<div class="orb-lt"><div class="srch big">${I("search", 16)}<span>Search projects, notes, documents and the offline Library</span>${kbd("Ctrl F")}</div>${A.libFilters()}</div>
        <div class="orb-lg">${D.library.map(([t, s, ic], i) => `<div class="ol"><span class="ol-ic">${I(ic, 20)}</span><b>${t}</b><small>${s}</small><p>${A.LIBX[i]}</p></div>`).join("")}</div>`,
      rail(ctx, [["Reading", ["Omnex_Argus_Guide.pdf", "Page 21 of 60 · 12 highlights"]], ["Lesson ready", ["“Wake word” (offline article)", "5 steps + a quiz"]], ["Synced", ["MacBook · 2 min ago", "Android phone · 6 min ago"]]])),
    ai: (ctx) => wrap(box("Best models for this PC", `<p class="mut">One press checks this PC, finds the smartest and fastest models that fit your budget, tests them for real, then sets up chat, voice, hearing, lessons and code help.</p><div class="orb-bh">${A.specs()}<span class="sp"></span>${A.flow(5)}</div>${A.bestRows(5)}<div class="h1-acts">${A.bestBtn("Set up all 5")}${btn("Drive and budget")}<span class="sp"></span>${A.bestNote()}</div>`, { icon: "sparkle", cls: "grow best" }) + `<div class="orb-cl">${D.clouds.map(([p, n, plan, pct, r]) => `<span>${A.gauge(pct, `${pct}%`, "", { s: 46 })}<span><b>${n}</b><small>${r}</small></span></span>`).join("")}</div>`,
      rail(ctx, [["Who answers", ["82% on this PC this week", "Cloud asked 14 times, said so"]], ["Claude", ["38% of the 5 h window", "Resets in 2 h 14 m"]], ["Improve", ["3 tune runs overnight", "Asks before big changes"]]])),
    system: (ctx) => wrap(`<div class="orb-sg">${box("PC guardian", A.pcTiles(), { icon: "shield", right: chip("Watching", { dot: "ok" }) })}${box("Your server", A.server(), { icon: "server" })}${box("Downloads", A.dlNow() + A.spark() + A.queue(), { icon: "dl" })}${box("Storage", A.drives(), { icon: "disk" })}</div>`,
      rail(ctx, [["Guardian", ["Disk C: has 8 GB free", "Clean up frees 41 GB"]], ["Download", ["qwen3.5:9b · 62%", "24.6 MB/s · 3 min left"]], ["Backup", ["Tonight at 2:00 AM", "to G:\\Backups"]]], `${btn("Clean up 41 GB", { kind: "pri", icon: "sparkle" })}`)),
    settings: (ctx) => {
      const cur = A.curCat(ctx);
      return wrap(`<div class="orb-cats">${OX.SET.map((c) => `<a class="${c.id === cur.id ? "on" : ""}" href="${A.catHref(ctx, c.id)}"><span>${I(c.icon, 18)}</span><b>${c.label}</b></a>`).join("")}</div>
        ${box(cur.label, `<div class="orb-rows ${cur.id === "appearance" ? "apg" : ""}">${A.setRows(ctx)}</div>`, { cls: "grow" })}`,
        rail(ctx, [["Changed today", ["Wake threshold 0.55 → 0.62", "Gesture profile: Music"]], ["Tip", ["Each hub's gear opens its", "own category here"]]], A.setSearch()));
    },
  };

  OX.addVar({
    id: "OR-B", fam: "or", key: "orb", letter: "B", sub: "Argus Rail", name: "Orbit B: Argus Rail",
    nav: "Argus at the top of a curved rail; the 9 hubs orbit down it", homeName: "Argus large in its rings, with what is happening on the rings, beside Now",
    hubIdea: "Main content plus a HUD rail where Argus shows live panels about that hub",
    idea: "Argus is always on screen: it tops the hub rail, and its HUD panels comment on whatever hub you open.",
    where: ["A curved rail on the left holds Argus at the top and the 9 hubs below it, always visible.", "Each hub's title, tabs, gear and Simple / Advanced sit in a slim bar above the content.", "A HUD rail on the right shows Argus's live panels about that hub, with an ask line at the bottom.", "Home shows Argus large in its rings, with what is happening placed on the rings."],
    best: "You want Argus present on every screen, telling you what matters right now.",
    improved: ["Hubs never hide: the rail keeps all 9 one click away without opening a ring.", "The kept HUD panels now appear on every hub, not only on the Argus hub.", "Each HUD rail has an “Ask Argus about …” line.", "Code puts Allow and Deny in a HUD panel, where Argus asks.", "Home shows live items on Argus's rings."],
    light: "ai",
    bestAt: { home: "Live items on Argus's rings", chat: "HUD shows what changed", argus: "Live HUD panels beside the stage", camera: "Gesture doctor explains misses", code: "Approve right in the HUD", library: "Lesson-ready hint", ai: "Claude limits in the HUD", system: "Guardian HUD with one Clean up", settings: "Changed-today panel" },
    shell: (ctx, body) => {
      const h = OX.hub(ctx.h), N = HUBS.length, y0 = 150, gap = 76, x = (i) => 16 + 30 * (1 - ((i - (N - 1) / 2) / ((N - 1) / 2)) ** 2);
      const pts = HUBS.map((_, i) => [x(i) + 22, y0 + i * gap + 22]);
      return `<div class="app"><nav class="orl"><a class="orl-ag" href="${OX.href(ctx, "argus")}">${argus(68, { seed: 3 })}<small>${dot("run")}Listening</small></a>
        <svg class="orl-arc" width="104" height="860"><path d="M${pts[0][0]} ${pts[0][1]} Q ${2 * pts[4][0] - (pts[0][0] + pts[8][0]) / 2} ${pts[4][1]} ${pts[8][0]} ${pts[8][1]}"/></svg>
        ${HUBS.map((x2, i) => navA(ctx, x2.id, `<span>${I(x2.icon, 19)}</span><small>${x2.label}</small>`, "orn") .replace('class="orn', `style="left:${x(i).toFixed(0)}px;top:${y0 + i * gap}px" class="orn`)).join("")}</nav>
        <div class="orb-m"><header class="orh"><h1>${h.label}</h1>${ctx.h === "settings" ? "" : gear(ctx)}${ctx.h === "home" ? `<span class="mut">${D.date} · ${D.time}</span>` : A.tabs(ctx, "rp")}<span class="sp"></span>${A.acts(ctx)}${simpleAdv(ctx)}${av("A")}</header>
        <main class="pg"><div class="pg-b">${body}</div></main></div></div>${dlBar(ctx, "orb")}`;
    },
    hubs,
  });
})();
