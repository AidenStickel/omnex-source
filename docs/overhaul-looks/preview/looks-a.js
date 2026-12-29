// Omnex overhaul looks 1-5: each look's chrome (navigation), its Home and its layouts for the other hubs.
(() => {
  const OX = window.OX;
  const { I, PI, D, HUBS, logo, btn, ib, chip, tog, seg, meter, dot, av, kbd, panel, row, link, navA, simpleAdv, toggleHref, gear, tabs, tabsOf, argus, crt, hud, hudSet, dlBar, header } = OX;
  const main = HUBS.filter((h) => h.id !== "settings");
  const hubTabs = (ctx) => tabs(ctx);
  const brief = () => `<p class="brief">Three things finished while you were away. Hearing guards shipped, the Gesture doctor passed 41 tests, and Omnex 5.12.0 is on every device. One coding session needs you.</p>`;
  const inboxRows = (n = 4) => D.inbox.slice(0, n).map(([k, t, w]) => `<div class="ir"><span class="ir-k">${k}</span><span class="cv-t">${t}</span><small>${w}</small></div>`).join("");
  const schedRows = (n = 3) => D.schedule.slice(0, n).map(([t, n2, s]) => `<div class="sr"><span class="sr-t">${t}</span><div><b>${n2}</b><small>${s}</small></div></div>`).join("");
  const pcRows = () => D.pc.map(([k, v, s, pct]) => `<div class="pcr"><span>${k}</span>${meter(pct, pct > 90 ? "warn" : "")}<b>${v}</b></div>`).join("");
  OX.homeBits = { brief, inboxRows, schedRows, pcRows };

  // ---------------- Look 1: Argus HUD ----------------
  OX.addLook({
    n: 1, key: "hud", name: "Argus HUD", nav: "Slim icon rail", homeName: "Argus front and center", dir: "Clean JARVIS HUD: thin cyan lines, corner brackets", density: "Balanced", light: "camera",
    idea: "Argus sits at the center of everything, and thin cyan HUD lines frame each hub.",
    where: ["A slim icon rail on the left holds the 8 hubs, with Settings and your account at the bottom.", "Each hub's tabs sit under its title; the gear beside the title opens its Settings section.", "Simple / Advanced sits at the top right of every hub.", "The Downloads bar runs along the bottom."],
    best: "You want Omnex to feel like Argus's control room while staying calm and readable.",
    lay: { chat: "list", argus: "hero", camera: "split", code: "three", library: "list", ai: "table", system: "dash", settings: "side" },
    hdr: (ctx) => ({ sub: `HUB 0${OX.hub(ctx.h).key} · ${OX.hub(ctx.h).desc}` }),
    shell: (ctx, page) => `<div class="app"><nav class="rail"><a class="rail-logo" href="${OX.href(ctx, "home")}">${logo(30)}</a>
      ${main.map((h) => navA(ctx, h.id, `${I(h.icon, 19)}<span>${h.label}</span>`, "rail-i")).join("")}<span class="sp"></span>
      ${navA(ctx, "settings", `${I("gear", 19)}<span>Settings</span>`, "rail-i")}<span class="rail-av">${av("A")}</span></nav>${page}</div>${dlBar(ctx)}`,
    home: (ctx) => `<div class="h1-grid">
      <div class="h1-col">${panel("Briefing", brief() + `<div class="h1-acts">${btn("Play briefing", { icon: "play", kind: "pri" })}${btn("Open Inbox")}</div>`, { icon: "sparkle", right: `<small>7:30 AM · 9:00 PM</small>` })}${panel("Up next", schedRows(4), { icon: "clock" })}${panel("Continue", D.chats.slice(0, 3).map(([t, m, w, p]) => `<div class="ss">${PI(p, 16)}<span class="cv-t">${t}</span><small>${w}</small></div>`).join(""), { icon: "chat" })}</div>
      <div class="h1-core"><div class="h1-state">${dot("run")}LISTENING FOR “HEY ARGUS”</div>${argus(300, { seed: 7 })}<div class="h1-huds">${hud("Timer", ["Pasta · 07:42 left"], "sm")}${hud("Lesson 2 of 5", ["Chlorophyll absorbs red and blue light."], "sm")}</div><div class="h1-sub">Local · qwen4:35b-a3b · answers in about 1 s</div>
        <div class="h1-ask">${I("mic", 17)}<span>Say “Hey Argus” or type a command</span>${kbd("Ctrl Space")}</div></div>
      <div class="h1-col">${panel("PC status", pcRows(), { icon: "cpu", right: chip("Watching", { dot: "ok" }) })}${panel("Waiting for you", inboxRows(4), { icon: "inbox", count: "4" })}${panel("Coding sessions", D.sessions.slice(0, 3).map(([st, t, a, w]) => `<div class="ss"><i class="st ${st}"></i><span class="cv-t">${t}</span><small>${w}</small></div>`).join(""), { icon: "code" })}</div>
    </div>`,
  });

  // ---------------- Look 2: Command ----------------
  const palette = (ctx) => {
    const sugg = [["chat", "Continue: Why does it hear “hey August”?", "Chat · now"], ["code", "Review: Argus HUD panels fade on drop", "Code · needs you"], ["moon", "Run protocol: Night", "Argus"], ["hand", "Practice: Thumbs down", "Camera · 72% reliable"]];
    return `<div class="pal">
      <div class="pal-in">${I("search", 18)}<span class="pal-q">Ask Argus or type a command<i class="caret"></i></span>${kbd("Esc")}</div>
      <div class="pal-body"><div class="pal-list"><div class="grp">Suggestions</div>
        ${sugg.map(([ic, t, s], i) => `<div class="pr ${i === 0 ? "on" : ""}">${I(ic, 16)}<span class="cv-t">${t}</span><small>${s}</small>${i === 0 ? kbd("↵") : ""}</div>`).join("")}
        <div class="grp">Recent</div>${[["code", "Hearing guards for misheard words", "Code · 2 h"], ["book", "Omnex_Argus_Guide.pdf", "Library · page 21"]].map(([ic, t, s]) => `<div class="pr">${I(ic, 16)}<span class="cv-t">${t}</span><small>${s}</small></div>`).join("")}
        <div class="grp">Hubs</div><div class="pal-hubs">${HUBS.map((h) => `<a class="ph" href="${OX.href(ctx, h.id)}">${I(h.icon, 15)}<span>${h.label}</span>${kbd("Ctrl " + h.key)}</a>`).join("")}</div></div>
        <div class="pal-prev"><small class="mut">Chat · qwen4:35b-a3b · 4 messages</small><b>Why does it hear “hey August”?</b><div class="pal-u">${D.thread[0][1]}</div><p>${D.thread[3][1]}</p><div class="act-card">${I("check", 15)}<div><b>Changed 2 voice settings</b><small>Threshold 0.62 · near-misses: August, Angus</small></div></div>
          <div class="pal-acts">${btn("Open", { kind: "pri", kbd: "↵" })}${btn("Reply")}${btn("Read aloud")}</div>
          <div class="pal-meta">${[["Model", "qwen4:35b-a3b"], ["Where", "On this PC"], ["Started", "8:31 PM"]].map(([k, v]) => `<div class="kv"><span>${k}</span><b>${v}</b></div>`).join("")}</div></div></div>
      <div class="pal-foot">${logo(16)}<span>Omnex</span><span class="sp"></span><span>Open ${kbd("↵")}</span><span>Actions ${kbd("Ctrl K")}</span><span>Hubs ${kbd("Ctrl 1–9")}</span></div>
    </div>`;
  };
  OX.addLook({
    n: 2, key: "command", name: "Command", nav: "Command-first (Ctrl K), hub switcher", homeName: "Command palette with suggestions", dir: "Pro tool, Raycast-like: keyboard hints everywhere", density: "Balanced, slightly compact", light: "code",
    idea: "One command bar runs everything. Type, or press a key, and Omnex goes there.",
    where: ["The command bar is at the top center; Ctrl K opens it from anywhere.", "The hub switcher sits at the top left; Ctrl 1–9 jumps straight to a hub.", "An action bar at the bottom shows the keys for the screen you are on.", "Simple / Advanced and your account sit at the top right."],
    best: "You live on the keyboard and want the fewest clicks and the least chrome.",
    lay: { chat: "focus", argus: "side", camera: "split", code: "three", library: "list", ai: "table", system: "list", settings: "side" },
    hdr: () => ({ sa: false }),
    shell: (ctx, page) => {
      const h = OX.hub(ctx.h);
      return `<div class="app col"><header class="cbar"><a class="cb-brand" href="${OX.href(ctx, "home")}">${logo(22)}<b>Omnex</b></a>
        <span class="cb-hub">${I(h.icon, 15)}<b>${h.label}</b>${I("chevD", 13)}</span>
        <span class="cb-cmd">${I("search", 15)}<span>Search, ask Argus or jump to a hub…</span>${kbd("Ctrl K")}</span>
        <span class="sp"></span>${chip("Local · qwen4", { dot: "ok" })}${simpleAdv(ctx)}${av("A")}</header>${page}
        <div class="abar">${I(h.icon, 14)}<span>${h.label}</span><span class="mut">·</span><span class="mut">${(tabsOf(ctx)[0] || ["", "Today"])[1]}</span><span class="sp"></span><span>Open ${kbd("↵")}</span><span>Actions ${kbd("Ctrl K")}</span><span>Settings ${kbd("Ctrl ,")}</span></div></div>${dlBar(ctx)}`;
    },
    page: (ctx, body) => ctx.h === "home" ? `<main class="pg"><div class="pg-b home2">${body}</div></main>` : `<main class="pg">${header(ctx, { sub: OX.hub(ctx.h).desc, actions: OX.actions(ctx), sa: false })}<div class="pg-b">${body}</div></main>`,
    home: (ctx) => `<div class="h2"><div class="h2-tabs">${seg(["*Today", "Inbox 4", "Weekly report", "What's New"])}${gear(ctx)}</div>${palette(ctx)}<div class="h2-status">${dot("run")}<span>2 coding sessions running</span><span class="mut">·</span><span>qwen3.5:9b 62%</span><span class="mut">·</span><span>PC + Mac synced</span><span class="mut">·</span><span>Argus listening</span></div></div>`,
  });

  // ---------------- Look 3: Workbench ----------------
  const GROUPS3 = [["Talk", ["home", "chat", "argus"]], ["Make", ["code", "camera", "library"]], ["Run", ["ai", "system"]]];
  const BADGE = { home: "4", code: "1" };
  OX.addLook({
    n: 3, key: "workbench", name: "Workbench", nav: "Sectioned sidebar with hub tabs inside", homeName: "Status dashboard", dir: "Pro tool, Linear-like: flat, quiet, precise", density: "Balanced", light: "library",
    idea: "A quiet sidebar groups the hubs into Talk, Make and Run, and each hub's tabs open right inside it.",
    where: ["The sidebar groups hubs into Talk, Make and Run; the open hub shows its tabs underneath.", "Search or jump (Ctrl K) is at the top of the sidebar.", "Settings, your account and the Advanced switch sit at the bottom of the sidebar.", "The gear next to each hub title opens its Settings section."],
    best: "You want everything one click away, with a clear map of the app always in view.",
    lay: { chat: "list", argus: "hero", camera: "split", code: "two", library: "list", ai: "table", system: "dash", settings: "side" },
    hdr: (ctx) => ({ tabs: false, sa: false, title: `${OX.hub(ctx.h).label}${tabsOf(ctx)[0] ? `<span class="crumb"> / ${tabsOf(ctx)[0][1]}</span>` : ""}` }),
    shell: (ctx, page) => `<div class="app"><aside class="sb"><div class="sb-top">${logo(22)}<b>Omnex</b><span class="sp"></span>${ib("edit", { s: 15 })}</div>
      <div class="srch">${I("search", 14)}<span>Search or jump to…</span>${kbd("Ctrl K")}</div>
      ${GROUPS3.map(([g, ids]) => `<div class="grp">${g}</div>` + ids.map((id) => {
        const h = OX.hub(id);
        const sub = ctx.h === id ? `<div class="sb-sub">${tabsOf(ctx).map(([tid, l, a], i) => `<span class="${i === 0 ? "on" : ""} ${a ? "adv" : ""}">${l}</span>`).join("")}</div>` : "";
        return navA(ctx, id, `${I(h.icon, 16)}<span>${h.label}</span>${BADGE[id] ? `<em>${BADGE[id]}</em>` : ""}`, "sb-i") + sub;
      }).join("")).join("")}
      <span class="sp"></span>${navA(ctx, "settings", `${I("gear", 16)}<span>Settings</span>${kbd("Ctrl ,")}`, "sb-i")}
      <a class="sb-mode" href="${toggleHref(ctx, !ctx.adv)}"><span>Advanced mode</span>${tog(ctx.adv)}</a>
      <div class="sb-foot">${av("A")}<div><b>Alex</b><small>Main account · synced</small></div></div></aside>${page}</div>${dlBar(ctx)}`,
    home: (ctx) => `<div class="h3">
      <div class="kpis">${[["82%", "answered on this PC", "this week"], ["2", "coding sessions running", "1 needs you"], ["14.2", "tok/s smart model", "qwen4:35b-a3b"], ["62%", "qwen3.5:9b download", "3 min left"], ["2 / 2", "devices synced", "2 min ago"]].map(([v, l, s]) => `<div class="kpi"><b>${v}</b><span>${l}</span><small>${s}</small></div>`).join("")}</div>
      <div class="h3-grid"><div class="h3-l">${panel("Briefing", brief() + `<div class="h1-acts">${btn("Play briefing", { icon: "play", kind: "pri" })}${btn("Weekly report")}</div>`, { icon: "sparkle" })}
        ${panel("Continue", D.sessions.slice(0, 2).map(([st, t, a, w]) => `<div class="ss"><i class="st ${st}"></i><span class="cv-t">${t}</span><small>${a} · ${w}</small></div>`).join("") + D.chats.slice(0, 2).map(([t, m, w, p]) => `<div class="ss">${PI(p, 16)}<span class="cv-t">${t}</span><small>${m} · ${w}</small></div>`).join(""), { icon: "clock", right: link("All") })}${panel("Up next", schedRows(4), { icon: "bell" })}</div>
        <div class="h3-r">${panel("Your AIs", D.models.slice(0, 2).map(([m, j, sp, , , p]) => `<div class="cld">${PI(p, 20)}<div class="cld-t"><b>${m}</b><small>${j} · ${sp}</small></div>${chip("Ready", { dot: "ok" })}</div>`).join("") + OX.bits.clouds(), { icon: "ai", right: link("AI hub") })}
        ${panel("PC guardian", pcRows(), { icon: "shield" })}</div></div></div>`,
  });

  // ---------------- Look 4: Clean Slate ----------------
  OX.addLook({
    n: 4, key: "slate", name: "Clean Slate", nav: "Top bar with centered pill tabs", homeName: "Chat-first: one big ask box", dir: "Minimal, Apple-like: soft surfaces, no borders", density: "Balanced, airy", light: "home",
    idea: "A calm, minimal Omnex: one pill bar on top and one clear thing to do on each screen.",
    where: ["The 8 hubs sit in one centered pill bar at the top; Settings is the gear at the top right.", "Each hub's tabs are a segmented control under its title.", "Search, Simple / Advanced and your account sit at the top right.", "Home is a single ask box with four suggestions under it."],
    best: "You want the least clutter possible and mostly talk to Omnex.",
    lay: { chat: "focus", argus: "side", camera: "split", code: "two", library: "grid", ai: "cards", system: "dash", settings: "side" },
    hdr: () => ({ sa: false, icon: false, tabsCls: "segtabs" }),
    shell: (ctx, page) => `<div class="app col"><header class="tb"><a class="tb-brand" href="${OX.href(ctx, "home")}">${logo(24)}<b>Omnex</b></a>
      <nav class="pill">${main.map((h) => navA(ctx, h.id, `${I(h.icon, 15)}<span>${h.label}</span>`, "pl")).join("")}</nav>
      <span class="tb-r">${ib("search")}${simpleAdv(ctx)}${navA(ctx, "settings", I("gear", 17), "tb-g")}${av("A")}</span></header>${page}</div>${dlBar(ctx)}`,
    page: (ctx, body) => ctx.h === "home" ? `<main class="pg"><div class="pg-b home4">${body}</div></main>` : `<main class="pg">${header(ctx, { sub: OX.hub(ctx.h).desc, actions: OX.actions(ctx), sa: false, icon: false, tabsCls: "segtabs" })}<div class="pg-b">${body}</div></main>`,
    home: (ctx) => {
      const sugg = [["hand", "Practice Thumbs down", "Camera · 72% reliable"], ["code", "Review HUD panels fade", "Code · needs you"], ["moon", "Run the Night protocol", "Argus · lights and downloads"], ["cap", "Continue a lesson", "Photosynthesis · step 2 of 5"]];
      return `<div class="h4"><div class="h4-tabs">${seg(["*Today", "Inbox 4", "Weekly report", "What's New"])}${gear(ctx)}</div>
        ${argus(76, { seed: 2 })}<h1>Good evening, Alex</h1><p class="h4-sub">What can I do for you?</p>
        <div class="h4-ask"><div class="h4-ph">Ask anything, or say “Hey Argus”</div><div class="comp-row">${ib("attach")}${ib("mic")}<span class="chip model">${PI("ollama", 16)}qwen4:35b-a3b${I("chevD", 12)}</span><span class="sp"></span><span class="hint">Local first</span>${btn("", { icon: "send", kind: "pri", cls: "send" })}</div></div>
        <div class="h4-sugg">${sugg.map(([ic, t, s]) => `<div class="sg">${I(ic, 18)}<b>${t}</b><small>${s}</small></div>`).join("")}</div>
        <div class="h4-recent"><span class="mut">Pick up where you left off</span>${D.chats.slice(0, 3).map(([t, m, w, p]) => `<span class="rc">${PI(p, 16)}<span>${t}</span></span>`).join("")}</div>
        <div class="h4-status">${dot("run")}<span>Argus is listening</span><span>·</span><span>2 coding sessions running</span><span>·</span><span>PC + Mac synced</span></div></div>`;
    },
  });

  // ---------------- Look 5: Launcher ----------------
  const STATUS5 = { home: "4 waiting", chat: "8 chats today", argus: "Listening", camera: "Music profile", code: "1 needs you", library: "6 items", ai: "82% local", system: "Disk C: low", settings: "8 categories" };
  OX.addLook({
    n: 5, key: "launcher", name: "Launcher", nav: "Bottom dock of big hub tiles", homeName: "Launcher grid with Continue hero", dir: "Gaming launcher, calm: big tiles, soft glow", density: "Balanced, big targets", light: "argus",
    idea: "Omnex as a calm game launcher: a dock of big hub tiles and a Continue card up front.",
    where: ["The dock at the bottom holds all 9 hubs as big tiles, just above the Downloads bar.", "The top strip shows Argus and local AI status, the clock, Simple / Advanced and your account.", "Each hub's tabs are pills under its big title; the gear sits beside the title.", "Home leads with one Continue card, then a tile for every hub with its live status."],
    best: "You like big, easy targets and use Omnex from across the desk or with voice.",
    lay: { chat: "list", argus: "side", camera: "stack", code: "two", library: "grid", ai: "cards", system: "dash", settings: "grid" },
    hdr: () => ({ sa: false, tabsCls: "pills" }),
    shell: (ctx, page) => `<div class="app col"><header class="ls"><a class="ls-brand" href="${OX.href(ctx, "home")}">${logo(26)}<b>OMNEX</b></a>${chip("Argus listening", { dot: "run" })}${chip("Local AI ready", { dot: "ok" })}<span class="sp"></span><span class="ls-clock">8:40 PM</span>${simpleAdv(ctx)}${av("A")}</header>
      ${page}<nav class="dock">${HUBS.map((h) => navA(ctx, h.id, `<span class="dk-ic">${I(h.icon, 22)}</span><span>${h.label}</span>`, "dk")).join("")}</nav></div>${dlBar(ctx)}`,
    page: (ctx, body) => ctx.h === "home" ? `<main class="pg"><div class="pg-b home5">${body}</div></main>` : `<main class="pg">${header(ctx, { sub: OX.hub(ctx.h).desc, actions: OX.actions(ctx), sa: false, tabsCls: "pills" })}<div class="pg-b">${body}</div></main>`,
    home: (ctx) => `<div class="h5">
      <div class="h5-top"><div class="hero"><small class="hero-k">CONTINUE · CODE · NEEDS YOU</small><h2>Argus HUD panels fade on drop</h2><p>Claude Code wants to run git commit. 3 files changed and 41 tests passed.</p><div class="h1-acts">${btn("Resume", { icon: "play", kind: "pri" })}${btn("See changes")}</div>
        <div class="hero-next"><small>UP NEXT</small>${D.schedule.slice(0, 3).map(([t, n2]) => `<span><b>${t}</b>${n2}</span>`).join("")}</div><div class="hero-art">${D.steps.slice(1, 5).map(([v, f, r]) => `<div><span>${v}</span><code>${f}</code><small>${r}</small></div>`).join("")}</div></div>
        <div class="h5-argus">${argus(150, { seed: 5 })}<div><b>Argus</b><small>Listening for “Hey Argus”</small></div>${hud("Status report", D.hud[0][1], "sm")}</div></div>
      <div class="h5-head"><b>Your hubs</b>${gear(ctx)}<span class="sp"></span>${seg(["*Today", "Inbox 4", "Weekly report", "What's New"])}</div>
      <div class="h5-tiles">${HUBS.filter((h) => h.id !== "home").map((h) => `<a class="ht" href="${OX.href(ctx, h.id)}">${I(h.icon, 24)}<b>${h.label}</b><small>${STATUS5[h.id]}</small></a>`).join("")}</div></div>`,
  });
})();
