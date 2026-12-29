// Round 2 · Clean Slate B: Ask Bar. The ask box is the whole idea: Home is the greeting and one ask box, and every hub
// opens with its own ask box and one centered column of soft sections. Hub names in the pill bar are text only.
(() => {
  const OX = window.OX, A = OX.A, D = OX.D, D2 = OX.D2;
  const { I, PI, HUBS, logo, btn, ib, chip, seg, meter, dot, av, panel, row, link, navA, simpleAdv, gear, argus, dlBar, tog, kbd } = OX;
  const main = HUBS.filter((h) => h.id !== "settings");
  const ASK = {
    chat: "Search your chats or start a new one",
    argus: "Tell Argus what to do: “run the Night protocol”",
    camera: "Ask about gestures: “why did Thumbs down miss?”",
    code: "Start a coding task: “fix the HUD fade on drop”",
    library: "wake word",
    ai: "Ask about models: “fastest one for voice?”",
    system: "Ask about this PC: “why is Disk C: almost full?”",
    settings: "Find a setting: “wake word”, “motion”…",
  };

  const header = (ctx) => {
    const h = OX.hub(ctx.h), typed = ctx.h === "library";
    return `<header class="hb"><div class="hb-t"><h1>${h.label}</h1>${ctx.h === "settings" ? "" : gear(ctx)}</div>
      <div class="hb-ask ${typed ? "typed" : ""}">${I(ctx.h === "settings" || ctx.h === "chat" || typed ? "search" : "sparkle", 17)}<span>${ASK[ctx.h]}</span>${typed ? `<small>14 results</small>` : ""}${ib("mic")}${kbd("/")}</div>
      <div class="hb-r">${A.acts(ctx)}</div></header>${A.tabs(ctx, "txt2")}`;
  };
  const sec = (title, body, o = {}) => `<section class="sec ${o.cls || ""}">${title ? `<h4>${o.icon ? I(o.icon, 14) : ""}<span>${title}</span>${o.right ? `<span class="sp"></span>${o.right}` : ""}</h4>` : ""}${body}</section>`;

  const hubs = {
    home: (ctx) => `<div class="csb-home">
      <div class="csb-hg">${argus(56, { seed: 4 })}<div><small class="mut">${D.date} · ${D.time}</small><h1>${A.greet()}</h1></div><span class="sp"></span>${A.homeSeg("soft")}${gear(ctx)}</div>
      ${A.askBox("Ask anything, or say “Hey Argus”", "xl")}
      <div class="csb-chips">${["Practice Thumbs down", "Review the HUD fade session", "Run the Night protocol", "Continue the photosynthesis lesson"].map((t) => `<span>${t}</span>`).join("")}</div>
      <div class="csb-ans">
        ${sec("While you were away", `${A.brief()}<div class="h1-acts">${btn("Play briefing", { icon: "play", kind: "pri" })}${btn("Weekly report")}</div>`, { icon: "sparkle" })}
        ${sec("Waiting for you", A.inbox(4), { icon: "inbox", right: `<em>4</em>` })}
        ${sec("Tonight", A.sched(4), { icon: "clock" })}
      </div></div>`,
    chat: (ctx) => `<div class="csb-col csb-chat ck">
      <div class="csb-recent">${btn("History", { icon: "clock" })}${D.chats.slice(1, 4).map(([t, m, w, p]) => `<span class="rc">${PI(p, 16)}<span>${t}</span><small>${w}</small></span>`).join("")}</div>
      <div class="csb-thread">${A.chatHead(ctx)}<div class="thread">${A.msgs(4)}</div></div>${A.composer(ctx, "big")}</div>`,
    argus: (ctx) => `<div class="csb-col csb-argus ck">
      ${sec("", A.stage({ size: 190, huds: 3, chips: 6 }), { cls: "csb-stage" })}
      <div class="csb-3">${sec("Calling it", `<b class="csb-big">“Hey Argus”</b><small>or ${kbd("Ctrl Shift Space")} · always listening</small>`, { icon: "mic" })}${sec("Personality", `${A.persona()}<small>Picks a tone from how you talk.</small>`, { icon: "user" })}${sec("Speaks up", `${A.speaks()}<small>Briefings at 7:30 AM and 9:00 PM.</small>`, { icon: "bell" })}</div>
      <div class="csb-protos"><span class="mut">Protocols</span>${D.protocols.map(([n, d, ic]) => `<span class="pr">${I(ic, 15)}${n}</span>`).join("")}<span class="pr add">${I("plus", 14)}New by voice</span>${ctx.adv ? `<span class="sp"></span>${link("Tune everything")}` : ""}</div></div>`,
    camera: (ctx) => `<div class="csb-col csb-cam ck">
      ${A.camView("wide")}
      <div class="csb-2">${sec("Gestures for Music", `<div class="g-list">${A.gRows(4)}</div>`, { icon: "hand", right: `${A.profile()}` })}
        <div class="csb-stack">${sec("Practice Thumbs down", `<div class="prac"><div class="prac-big"><small>72% reliable · 5 guided tries</small></div>${A.tries()}</div>${btn("Start drill", { kind: "pri", icon: "play" })}`, { icon: "target" })}${sec("Show and ask", `<p class="mut">Hold something up and ask Argus about it.</p>${btn("Ask", { icon: "mic" })}`, { icon: "scan" })}</div></div></div>`,
    code: (ctx) => `<div class="csb-col csb-code ck">
      ${sec("Needs you · Argus HUD panels fade on drop", `<p>Claude Code finished the fade and wants to commit. ${chip("3 files")} ${chip("+65 −11")} ${chip("41 tests passed", { dot: "ok" })}</p>${A.steps(3)}${A.diff(5)}${A.perm()}`, { icon: "alert", cls: "need", right: `<small>Claude Code · Opus 5.5 · 12 min</small>` })}
      ${sec("Other sessions", D.sessions.filter((s) => s[0] !== "need").map(([st, t, a, w]) => `<div class="csb-sr"><i class="st ${st}"></i><b>${t}</b><small>${A.SESS[st]} · ${a}</small><span class="sp"></span><small>${w}</small>${st === "run" ? btn("Open", { kind: "ghost" }) : ""}</div>`).join(""), { icon: "code", right: link("Queue & autopilot") })}</div>`,
    library: (ctx) => {
      const res = [
        ["Notes", "note", [["Wake word fixes", "Near-misses need a second check. The <mark>wake word</mark> threshold is now 0.62.", "Omnex 6.0 plan · 20 min ago"], ["Protocol ideas", "Say the <mark>wake word</mark>, then “Night” to dim the lights at 11 PM.", "Argus Control · yesterday"]]],
        ["PDFs", "pdf", [["Omnex_Argus_Guide.pdf · page 34", "Change the <mark>wake word</mark> in Settings → Argus & voice.", "12 highlights"]]],
        ["Chats", "chat", [["Why does it hear “hey August”?", "Add near-misses so the <mark>wake word</mark> needs a second check.", "qwen4:35b-a3b · now"]]],
        ["Offline Library", "book", [["Wake word (Wikipedia)", "A <mark>wake word</mark> is a phrase that makes a voice assistant start listening.", "Offline · can become a lesson"]]],
      ];
      return `<div class="csb-col csb-lib ck"><div class="csb-lf">${A.libFilters()}<span class="sp"></span><small class="mut">Sorted by best match</small></div>
        ${res.map(([g, ic, items]) => `<div class="csb-rg"><h5>${I(ic, 14)}${g}<em>${items.length}</em></h5>${items.map(([t, x, m]) => `<div class="csb-res"><b>${t}</b><p>${x}</p><small>${m}</small></div>`).join("")}</div>`).join("")}</div>`;
    },
    ai: (ctx) => `<div class="csb-col csb-ai ck">
      ${sec("Best models for this PC", `<div class="csb-bh">${A.flow(5)}<span class="sp"></span>${A.specs()}</div>${A.bestRows(5)}<div class="h1-acts">${A.bestBtn("Set up all 5")}${btn("Change drive or budget")}<span class="sp"></span>${A.bestNote()}</div>`, { icon: "sparkle", cls: "best" })}
      <div class="csb-cloud"><span class="mut">Cloud AI</span>${D.clouds.map(([p, n, plan, pct, r]) => `<span class="cu">${PI(p, 18)}<b>${n}</b>${meter(pct)}<small>${pct}% · ${r}</small></span>`).join("")}<span class="cu who"><b>82%</b><small>answered on this PC</small></span></div></div>`,
    system: (ctx) => `<div class="csb-col csb-sys ck">
      <div class="csb-sum">${dot("warn")}<div><b>Everything is healthy except Disk C:.</b><small>8 GB free. Moving caches to G: frees 41 GB.</small></div><span class="sp"></span>${btn("Clean up", { kind: "pri" })}</div>
      ${sec("", [["gpu", "GPU", "RX 6600 · 58 °C", 58, ""], ["memory", "VRAM", "6.4 of 8 GB · Ollama + voice", 80, ""], ["layers", "RAM", "21 of 64 GB", 33, ""], ["disk", "Disk C:", "8 GB free of 476 GB", 96, "warn"], ["server", "Sync server", "Your server over Tailscale · healthy", 100, "ok"], ["dl", "Downloads", "qwen3.5:9b · 62% · 3 min left", 62, ""], ["shield", "Backups", "Nightly at 2:00 AM to G:\\Backups", 100, "ok"]].map(([ic, k, v, p, c]) => `<div class="hr2 ${c}">${I(ic, 17)}<b>${k}</b><span>${v}</span>${meter(p, c === "warn" ? "warn" : "")}</div>`).join(""), { cls: "rows2" })}</div>`,
    settings: (ctx) => `<div class="csb-col csb-set ck">${A.cats(ctx, "csb-cats", { is: 14 })}
      <div class="set-body"><h2>${A.curCat(ctx).label}</h2>${A.setRows(ctx)}</div></div>`,
  };

  OX.addVar({
    id: "CS-B", fam: "cs", key: "csb", letter: "B", sub: "Ask Bar", name: "Clean Slate B: Ask Bar",
    nav: "Centered text-only pill bar; every hub opens with its own ask box", homeName: "Big greeting with a large ask box and three answer cards",
    hubIdea: "One centered column per hub, started by that hub's own ask box",
    idea: "Ask first, everywhere: every hub starts with one ask box, and its content sits in one calm centered column.",
    where: ["The 8 hubs sit in a centered, text-only pill bar. Settings is the gear at the top right.", "Each hub starts with its own ask box: “Ask about gestures…”, “Start a coding task…”, “Find a setting…”.", "The hub's tabs are small text tabs under the ask box. Its gear sits next to its name.", "Home is a big greeting, one large ask box, 4 quick asks and three answer cards."],
    best: "You mostly type or say what you want, and like one thing at a time.",
    improved: ["The one ask box idea now works on every hub, not only Home.", "Library becomes search-first, with results grouped by type and the match highlighted.", "Code leads with the one session that needs you.", "System reads as one sentence, then plain rows with meters.", "Hubs use one centered column, so the eye never jumps across the screen."],
    light: "chat",
    bestAt: { home: "Biggest ask box, answers ready below", chat: "No sidebar: the most focused chat", argus: "Wide stage with three plain choices", camera: "Wide camera view", code: "Leads with the session that needs you", library: "Search results with highlights", ai: "Full best-models list with pros and cons", system: "One-sentence health summary", settings: "Find a setting by asking" },
    shell: (ctx, body) => `<div class="app col"><header class="tb"><a class="tb-brand" href="${OX.href(ctx, "home")}">${logo(24)}<b>Omnex</b></a>
      <nav class="pill">${main.map((h) => navA(ctx, h.id, h.label, "pl")).join("")}</nav>
      <span class="tb-r">${simpleAdv(ctx)}${navA(ctx, "settings", I("gear", 17), "tb-g")}${av("A")}</span></header>
      <main class="pg">${ctx.h === "home" ? "" : header(ctx)}<div class="pg-b">${body}</div></main></div>${dlBar(ctx, "line")}`,
    hubs,
  });
})();
