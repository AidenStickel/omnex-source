// Menus and Companion concepts (M1-M5, P1-P5), drawn in Linear Pro (k=2) and Notion Workspace (k=4).
// Menus group all 42 pages by the Seven places (src/lib/places.ts). Page bodies for Overview and AI Chat are the
// real concept pages from c2.js / c4.js with their own sidebar removed. Companion content comes from
// src/pages/CompanionPage.tsx, CompanionChatPage.tsx and src/components/companion/*. CRT Bot frames are cut from
// docs/companion-gifs/crt/*.gif into crt/*.png. "Alex" and every number are mock values.
(() => {
  const X = window.RC;
  const { ic, btn, ib, chip, tog, cb, rad, kbd, seg, av, pi, meter, dot, logo, pic, CHATS, AIS } = X;
  X.ICON["Camera"] = "camera";

  // ---------- the Seven places: all 42 pages (Developer only shows in Advanced mode) ----------
  const PLACES = [
    { k: "home", n: "Home", icon: "home", d: "Your day, the Inbox and the weekly report", p: ["Overview", "Inbox", "Weekly report"] },
    { k: "chat", n: "Chat", icon: "chat", d: "Talk to any AI, with pictures and voices", p: ["AI Chat", "Multi-AI", "Images", "Voice", "Companion", "Camera", "Voice Studio", "History"] },
    { k: "build", n: "Build", icon: "code", d: "Coding agents, GitHub, queue, workflows", p: ["Code", "Developer", "GitHub", "Queue & autopilot", "Workflows", "Schedules"] },
    { k: "know", n: "Know", icon: "book", d: "Projects, notes, documents, Library", p: ["Projects", "Notes", "Documents", "PDF reader", "Library"] },
    { k: "browse", n: "Browse", icon: "globe", d: "AI tasks in your browser, and Slack", p: ["Browser tasks", "Slack"] },
    { k: "myai", n: "My AI", icon: "brain", d: "Connections, models, Improve, usage", p: ["Connections", "Local models", "AI models", "AI skills", "Improve", "Build itself", "Limits & resets", "Spending & charts", "AI status", "Accounts"] },
    { k: "settings", n: "Settings", icon: "settings", d: "Server, storage, apps, profile, news", p: ["Settings", "Server", "Storage", "Apps", "Downloads", "Profile", "What's New", "Roadmap"] },
  ];
  const placeOf = (page) => PLACES.find((g) => g.p.includes(page));
  const KEYS = { "Overview": "G O", "Inbox": "G I", "AI Chat": "G C", "Voice": "G V", "Companion": "G A", "Camera": "G M", "History": "G H", "Code": "G D", "Projects": "G P", "Notes": "G N", "Settings": "G S", "Downloads": "G L" };
  const BADGE = { "Inbox": "3", "Code": "1" };
  const k2 = (k) => k === "2";

  // A real page of the theme (c2.js / c4.js) without its sidebar; the crumb names the place.
  const body = (k, s, place, o = {}) => {
    const d = document.createElement("div");
    d.innerHTML = window.CONCEPTS[k].screens[s]();
    d.querySelectorAll("aside").forEach((a) => a.remove());
    const m = d.querySelector("main");
    const cr = m.querySelector(".bar .crumb");
    if (cr && place) cr.innerHTML = cr.innerHTML.replace(/^Work/, place);
    if (o.compact) m.querySelectorAll(".picon").forEach((e) => e.remove());
    return m.outerHTML.replace(/, @ for files/g, "");
  };

  const it = (k, p, o = {}) => `<div class="mx-it ${o.on ? "on" : ""} ${o.cls ?? ""}" style="${o.pad ? `padding-left:${o.pad}px` : ""}">${o.tw != null ? `<span class="mx-tw">${o.tw ? ic(o.tw, 10) : ""}</span>` : ""}${o.icon ? ic(o.icon, 15) : pic(p, 15)}<span class="mx-lb">${o.label ?? p}</span>${o.adv ? `<span class="mx-adv">Advanced</span>` : ""}${o.right ?? (BADGE[p] ? `<em class="n">${BADGE[p]}</em>` : k2(k) && o.keys && KEYS[p] ? kbd(KEYS[p]) : "")}</div>`;

  // ---------- M1 · icon rail + flyout ----------
  const rail = (k, cur, o = {}) => `<nav class="mx-rail">
      <div class="mx-rl-logo">${logo(24)}</div>
      <div class="mx-rl-b">${ic("search", 18)}<small>Search</small></div>
      <div class="mx-rl-sep"></div>
      ${PLACES.map((g) => `<div class="mx-rl-b ${g.k === cur ? "on" : ""} ${o.open === g.k ? "open" : ""}">${ic(g.icon, 18)}<small>${g.n}</small>${g.k === "home" ? `<i class="mx-bdg">3</i>` : g.k === "build" ? `<i class="mx-bdg dot"></i>` : ""}</div>`).join("")}
      <span class="sp"></span>
      <div class="mx-rl-b">${ic("panel", 18)}<small>Pin</small></div>
      <div class="mx-rl-av">${av("A", 28)}</div>
    </nav>`;
  const m1 = (k) => {
    const g = PLACES[1];
    return `${rail(k, "chat", { open: "chat" })}
    ${body(k, "chat", "Chat")}
    <div class="mx-veil soft" style="left:68px"></div>
    <div class="mx-fly">
      <div class="mx-fly-h">${ic(g.icon, 16)}<b>${g.n}</b><span class="sp"></span>${ib("pin", { s: 15, t: "Keep open" })}</div>
      <p class="mx-fly-d">${g.d}</p>
      ${g.p.map((p) => it(k, p, { on: p === "AI Chat", keys: true })).join("")}
      <div class="mx-fly-sec">Recent chats<span class="sp"></span><span class="mx-link">All 812</span></div>
      ${CHATS.slice(0, 4).map((c, i) => `<div class="mx-it">${pi(c.ai, 15)}<span class="mx-lb">${c.t}</span><em>${c.when}</em></div>`).join("")}
      <div class="mx-fly-sec">Also in Chat</div>
      <div class="mx-it">${ic("plus", 15)}<span class="mx-lb">New chat</span>${k2(k) ? kbd("C") : ""}</div>
      <div class="mx-it">${ic("split", 15)}<span class="mx-lb">Compare in Multi-AI</span></div>
      <div class="mx-fly-f">Point at a place to peek. Click to keep it open.</div>
    </div>`;
  };

  // ---------- M2 · sectioned sidebar ----------
  const m2side = (k, page) => {
    const cur = placeOf(page);
    const meta = { home: `<em class="n">3</em>`, build: `<span class="mx-st warn">1 needs you</span>`, myai: `<span class="mx-st">Gemini 64%</span>` };
    return `<aside class="mx-side">
      <div class="mx-ws">${logo(20)}<b>Omnex</b><span class="sp"></span>${ib("panel", { s: 15, t: "Fold to icons (Ctrl B)" })}</div>
      <div class="mx-search">${ic("search", 14)}<span>Search or jump to</span><span class="sp"></span>${kbd("Ctrl K")}</div>
      <div class="mx-sec">Pinned</div>
      ${["AI Chat", "Code", "Voice", "Companion"].map((p) => it(k, p, { keys: true })).join("")}
      <div class="mx-sec">Places</div>
      ${PLACES.map((g) => g === cur
        ? `<div class="mx-grp open">${ic(g.icon, 16)}<div class="grow"><b>${g.n}</b></div>${ic("chevD", 12, "dim")}</div>${g.p.map((p) => it(k, p, { on: p === page, pad: 34, keys: true })).join("")}`
        : `<div class="mx-grp">${ic(g.icon, 16)}<div class="grow"><div class="mx-gt"><b>${g.n}</b>${meta[g.k] ?? ""}</div><small>${g.p.slice(0, 2).join(", ")}${g.p.length > 2 ? ` +${g.p.length - 2}` : ""}</small></div>${ic("chevR", 12, "dim")}</div>`).join("")}
      <div class="mx-sec">Recent</div>
      ${it(k, "", { icon: "chat", label: "Local model for voice replies", right: "" })}
      ${it(k, "", { icon: "code", label: "Companion wake word setting", right: "" })}
      ${it(k, "", { icon: "docs", label: "Omnex 6.0 plan", right: "" })}
      <div class="mx-bot"><div class="mx-it">${av("A", 20)}<span class="mx-lb">Alex · Main account</span>${ic("bell", 14, "dim")}</div></div>
    </aside>`;
  };
  const m2 = (k) => `${m2side(k, "Overview")}${body(k, "home", "Home")}`;

  // ---------- M3 · top bar + mega-menu ----------
  const m3 = (k) => {
    const cur = PLACES[1];
    return `<div class="mx-col">
      <header class="mx-top">
        <span class="mx-brand">${logo(22)}<b>Omnex</b></span>
        <span class="mx-menu on">${ic("menu", 16)}<span>Menu</span>${ic("chevU", 12)}</span>
        <nav class="mx-pl">${PLACES.slice(0, 6).map((g) => `<span class="${g === cur ? "on" : ""}">${g.n}</span>`).join("")}</nav>
        <span class="sp"></span>
        <span class="mx-q">${ic("search", 14)}<span>Search pages, chats, settings</span>${kbd("Ctrl K")}</span>
        <span class="mx-ibb">${ib("inbox", { s: 17, t: "Inbox" })}<i class="mx-bdg">3</i></span>${ib("settings", { s: 17, t: "Settings" })}${av("A", 26)}
      </header>
      <div class="mx-sub">${cur.p.map((p) => `<span class="${p === "AI Chat" ? "on" : ""}">${pic(p, 14)}${p}</span>`).join("")}<span class="sp"></span><small>Chat · 8 pages</small></div>
      ${body(k, "chat", "Chat", { compact: true })}
      <div class="mx-veil" style="top:86px"></div>
      <div class="mx-mega">
        <div class="mx-mg-l">
          <div class="mx-mg-s">${ic("search", 14)}<span>Find a page</span>${kbd("Ctrl K")}</div>
          <div class="mx-mg-h">Pinned</div>
          ${["AI Chat", "Code", "Voice", "Companion"].map((p) => it(k, p, { on: p === "AI Chat" })).join("")}
          <div class="mx-mg-h">Recent</div>
          ${["Overview", "Settings", "Camera"].map((p) => it(k, p)).join("")}
        </div>
        <div class="mx-mg-c">${PLACES.map((g) => `<div class="mx-mg-col ${g === cur ? "cur" : ""}">
            <div class="mx-mg-t">${ic(g.icon, 15)}<b>${g.n}</b></div><small>${g.d}</small>
            ${g.p.map((p) => `<div class="mx-mg-it ${p === "AI Chat" ? "on" : ""}">${p}${p === "Developer" ? `<span class="mx-adv">Adv.</span>` : BADGE[p] ? `<em class="n">${BADGE[p]}</em>` : ""}</div>`).join("")}
          </div>`).join("")}</div>
        <div class="mx-mg-f">${ic("info", 13)}<span>All 42 pages in 7 places. Point at a place name in the bar to open just its column. Esc closes.</span><span class="sp"></span><span class="mx-link">Customize menu</span></div>
      </div>
    </div>`;
  };

  // ---------- M4 · Ctrl K first, minimal rail ----------
  const m4 = (k) => {
    const pin = ["Overview", "AI Chat", "Code", "Voice", "Companion"];
    const row = (icon, t, meta, key, on) => `<div class="mx-pr ${on ? "on" : ""}">${icon}<span class="mx-lb">${t}</span><small>${meta}</small><span class="sp"></span>${key ? kbd(key) : ""}</div>`;
    return `<nav class="mx-mini">
        <div class="mx-rl-logo">${logo(22)}</div>
        <div class="mx-mini-k">${ic("search", 17)}</div>
        <div class="mx-rl-sep"></div>
        ${pin.map((p) => `<div class="mx-mini-b ${p === "Overview" ? "on" : ""}" title="${p}">${pic(p, 18)}</div>`).join("")}
        <div class="mx-mini-b add">${ic("plus", 16)}</div>
        <span class="sp"></span>
        <div class="mx-mini-b">${ic("grid", 18)}</div>
        <div class="mx-mini-b">${ic("settings", 18)}</div>
        <div class="mx-rl-av">${av("A", 26)}</div>
      </nav>
      ${body(k, "home", "Home")}
      <div class="mx-veil" style="left:54px"></div>
      <div class="mx-pal">
        <div class="mx-pal-in">${ic("search", 17, "dim")}<i class="mx-caret"></i><span class="dim">Type a page, chat, code session, setting or command</span><span class="sp"></span>${kbd("Esc")}</div>
        <div class="mx-pal-tabs">${["All", "Pages", "Chats", "Code sessions", "Settings", "Commands"].map((t, i) => `<span class="${i === 0 ? "on" : ""}">${t}</span>`).join("")}</div>
        <div class="mx-pal-b">
          <div class="mx-pal-sec">Recent</div>
          ${row(pi("anthropic", 16), "Local model for voice replies", "Chat · Claude · now", "", true)}
          ${row(pi("claude-cli", 16), "Companion wake word setting", "Code session · Omnex · running", "")}
          ${row(pic("Camera", 16), "Camera", "Page · Chat", "G M")}
          ${row(ic("palette", 16), "Appearance", "Settings · theme, menu, density", "")}
          <div class="mx-pal-sec">Go to a place<span class="sp"></span><small>Ctrl 1 to Ctrl 7</small></div>
          <div class="mx-pal-pl">${PLACES.map((g, i) => `<div>${ic(g.icon, 16)}<span><b>${g.n}</b><small>${g.p.length} pages</small></span>${kbd(`Ctrl ${i + 1}`)}</div>`).join("")}<div class="all">${ic("grid", 16)}<span><b>All pages</b><small>42 in 7 places</small></span></div></div>
          <div class="mx-pal-sec">Commands</div>
          ${row(ic("plus", 16), "New chat", "Chat", "C")}
          ${row(ic("code", 16), "New code session", "Build", "")}
          ${row(ic("mic", 16), "Start dictation", "Voice", "Ctrl Space")}
          ${row(ic("pause", 16), "Pause downloads", "Downloads bar", "")}
        </div>
        <div class="mx-pal-f"><span>${kbd("↑")}${kbd("↓")} move</span><span>${kbd("Enter")} open</span><span>${kbd("Tab")} next filter</span><span>${kbd("G")} then a letter jumps to a page</span></div>
      </div>`;
  };

  // ---------- M5 · workspace tree with favorites ----------
  const m5 = (k) => {
    const tw = (o) => (o ? "chevD" : "chevR");
    return `<aside class="mx-tree">
        <div class="mx-ws">${logo(20)}<b>Alex's Omnex</b>${ic("chevsUD", 12, "dim")}<span class="sp"></span>${ib("edit", { s: 15, t: "New" })}</div>
        ${it(k, "", { icon: "search", label: "Search", right: kbd("Ctrl K") })}
        ${it(k, "Overview", { icon: "home", label: "Home" })}
        ${it(k, "Inbox")}
        <div class="mx-sec">Favorites</div>
        ${it(k, "", { icon: "star", label: "Code · omnex-source", right: `<em>2 running</em>`, cls: "fav" })}
        ${it(k, "", { icon: "star", label: "Omnex 6.0 plan", right: `<em>Notes</em>`, cls: "fav" })}
        ${it(k, "", { icon: "star", label: "Weekly report", cls: "fav" })}
        <div class="mx-sec">Places<span class="sp"></span>${ic("plus", 13)}</div>
        ${it(k, "", { icon: "home", label: "Home", tw: tw(0) })}
        ${it(k, "", { icon: "chat", label: "Chat", tw: tw(1) })}
        ${it(k, "AI Chat", { tw: tw(1), pad: 24 })}
        ${CHATS.slice(0, 3).map((c, i) => it(k, "", { icon: "page", label: c.t, tw: "", pad: 36, on: i === 0, right: "" })).join("")}
        ${["Multi-AI", "Images", "Voice", "Companion", "Camera", "Voice Studio", "History"].map((p) => it(k, p, { tw: tw(0), pad: 24 })).join("")}
        ${PLACES.slice(2).map((g) => it(k, "", { icon: g.icon, label: g.n, tw: tw(0), right: `<em>${g.p.length}</em>` })).join("")}
        <div class="mx-bot">${it(k, "", { icon: "plus", label: "New chat, note or project" })}</div>
      </aside>
      ${body(k, "chat", "Chat")}`;
  };

  // ======================================================================================================
  // Companion page concepts
  // ======================================================================================================
  const crt = (state = "talking") => `crt/${state}.png`;
  const SUB = "CRT Bot · follows your mouse · listening for “Hey Omnex” or “Hey CRT” · local only · Windows + Mac";
  const TABS = ["Home", "Lessons", "Knowledge", "Skills", "Memory", "Chat"];
  const head = (k, tab = "Home", o = {}) => {
    const right = `<span class="b">${tog(true)}<span>Companion on</span></span>${btn("What's new")}${btn("Test it", { pri: true, icon: "play", kbd: k2(k) ? "T" : "" })}`;
    const tabs = o.noTabs ? "" : TABS.map((t) => `<span class="${t === tab ? "on" : ""}">${t}</span>`).join("");
    if (k2(k)) return `<div class="bar"><span class="crumb">Chat${ic("chevR", 11)}<b>Companion</b></span><span class="sp"></span>${right}</div>
      ${o.noTabs ? "" : `<div class="tabs2">${tabs}<span class="sp"></span><span class="dim" style="font-size:12px">${SUB}</span></div>`}`;
    return `<div class="px-h4"><div class="picon flat">${ic("bot", 28)}</div><div class="grow"><h1 class="pt">Companion</h1><div class="mut px-sub4">${SUB}</div></div>${right}</div>
      ${o.noTabs ? "" : `<div class="vt px-vt4">${tabs}</div>`}`;
  };
  const stage = (o = {}) => `<div class="px-stage" style="${o.flex ? "flex:1;min-height:0" : `height:${o.h ?? 230}px`}">
      <i class="px-w1"></i><i class="px-w2"></i>${o.taskbar ? `<i class="px-tb"></i>` : ""}
      <span class="cp-badge">${ic("eye", 11)} CRT Bot · ${o.state ?? "talking"}</span>
      <img class="px-bot" src="${crt(o.state ?? "talking")}" alt="" style="height:${o.bot ?? 132}px;left:${o.bx ?? 28}px;bottom:${o.by ?? 14}px">
      ${o.bubble === false ? "" : `<div class="px-bub" style="left:${o.ux ?? 180}px;${o.ub != null ? `bottom:${o.ub}px` : `top:${o.uy ?? 34}px`};width:${o.uw ?? 250}px">${X.neon()}</div>`}
      ${o.extra ?? ""}
    </div>`;
  const states = (list = ["Auto", "Idle", "Listening", "Thinking", "Talking"], o = {}) => `<div class="px-states">${seg(list, "Talking", "sm")}<span class="sel px-sel">Every animation… ${ic("chevD", 11)}</span><span class="sp"></span>${o.size === false ? "" : `<span class="cp-size">Size <span class="rng sm"><i style="width:55%"></i></span></span>`}</div>`;
  const ask = () => `<div class="px-ask">${ic("chat", 15, "dim")}<span>Ask CRT Bot anything…</span><span class="sp"></span>${ib("mic", { s: 15 })}<span class="px-send">${ic("send", 13)}</span></div>`;
  const panel = (icon, title, inner, right = "") => `<section class="cp-p">${title ? `<div class="cp-ph">${ic(icon, 14)}<span>${title}</span><span class="sp"></span>${right}</div>` : ""}${inner}</section>`;
  const opt = (label, on, sub = "") => `<div class="cp-opt ${on ? "on" : ""}">${rad(on)}<span>${label}</span>${sub ? `<small class="dim">${sub}</small>` : ""}</div>`;
  const chk = (label, on = true, sub = "") => `<div class="px-chk">${cb(on)}<span>${label}</span>${sub ? `<small class="dim">${sub}</small>` : ""}</div>`;
  const row = (label, ctl, sub = "") => `<div class="cp-row"><div class="grow"><b>${label}</b>${sub ? `<small>${sub}</small>` : ""}</div>${ctl}</div>`;
  const fold = (icon, title, sum, open = false) => `<div class="px-fold ${open ? "open" : ""}">${ic(open ? "chevD" : "chevR", 12, "dim")}${ic(icon, 14)}<b>${title}</b><span class="sp"></span><small>${sum}</small></div>`;
  const charTile = () => `<div class="px-char"><div class="px-char-a"><img src="${crt("idle")}" alt=""></div><div><b>CRT Bot</b><small>Walks, waves, dances, and has 30 extra moves. More characters may come later.</small></div></div>`;
  const pers = () => `<div class="cp-pills">${["Friendly buddy", "Calm assistant", "Playful", "Custom"].map((p, i) => `<span class="${i === 0 ? "on" : ""}">${p}</span>`).join("")}</div>`;
  const where = () => `<div class="cp-where">${[["Follow the mouse", "fm", 1], ["Wander the screen", "wc", 0], ["Sit on window edges", "tb", 0], ["Stay put", "co", 0]].map(([l, c, on]) => `<div class="cp-w ${on ? "on" : ""}"><span class="cp-mini ${c}"><i></i></span><span class="cp-wl">${rad(on)}${l}</span></div>`).join("")}</div>`;
  const whenOpts = () => opt("Always, hide in games", true) + opt("Only while voice is on", false) + opt("Only after the wake word", false) + opt("Always", false);
  const callIt = () => chk("Wake word", true, "“Hey Omnex”, “Hey CRT”") + chk("Push-to-talk key", true, "Ctrl Shift Space") + chk("Click on it") + chk("Type to it (double-click it)") + row("Always listen for my wake word", tog(true), "Mic stays on; only Mic off pauses it");
  const bubble = () => chk("Show what I said") + chk("Show its answer") + chk("Show “thinking…” dots") + chk("Show lesson captions", false);
  const visionSeg = () => seg(["Off", "Ask each time", "When I say “look”", "Always allowed"], "When I say “look”", "sm");
  const WHEN = ["Off", "While I use it", "Whenever Omnex runs"];
  const camera = (o = {}) => `${row("Sees you", seg(WHEN, "While I use it", "sm"), o.subs === false ? "" : "Greets you, looks at you, mirrors you")}
      <div class="px-ind">${chk("Say hi when I sit down")}${chk("Mirror me (wave back, tilt, smile back)")}${o.short ? "" : chk("Read my expression (smiles)", false)}</div>
      ${row("Gestures", seg(WHEN, "Off", "sm"), o.subs === false ? "" : "Wave, thumbs up/down, open palm, point and swipe")}
      ${row("Show-and-ask", seg(WHEN, "While I use it", "sm"), o.subs === false ? "" : "“What is this?”, “read this”")}
      ${o.short ? "" : chk("Notice when I hold something up")}`;
  const sel = (t) => `<span class="sel">${t} ${ic("chevD", 12)}</span>`;
  const camOff = `<span class="px-camoff">${dot("mut")}camera off</span>`;
  const voiceBrain = () => row("Voice", `<span class="sel">Omnex voice ${ic("chevD", 12)}</span>`, "Empty = the Voice page's voice") + row("Speak as it writes", tog(true)) + row("Speed", `<span class="rng sm"><i style="width:35%"></i></span><b class="num">1.0×</b>`) + row("Brain", seg(["Auto by task", "Faster", "Smarter"], "Auto by task", "sm"));
  const page = (k, inner, cur = "chat") => `${rail(k, cur)}<main class="main px-main">${inner}</main>`;

  // P1 · Live Stage, tidied: today's 3 columns, fewer and folded panels, a status strip
  const p1 = (k) => page(k, `${head(k)}
    <div class="px-strip">${chip("On", { dot: "ok" })}${chip("Follows the mouse", { icon: "pin" })}${chip("Listening for “Hey Omnex”", { icon: "mic" })}${chip("Brain: home AI · qwen3.5:4b", { icon: "brain" })}${chip("Camera: while I use it", { icon: "camera" })}${chip("2 jobs running", { icon: "auto" })}<span class="sp"></span>${btn("Show status", { sm: true, icon: "activity" })}</div>
    <div class="px-g3">
      <div class="px-c">
        ${panel("eye", "Live preview", stage({ h: 236 }) + states() + ask(), `<small class="dim">drag it anywhere</small>`)}
        ${panel("bot", "Character and personality", charTile() + pers())}
      </div>
      <div class="px-c">
        ${panel("pin", "Where it lives", where())}
        ${panel("eye2", "When it shows", whenOpts())}
        ${panel("mic", "How to call it", callIt())}
      </div>
      <div class="px-c">
        ${panel("chat", "Speech bubble", bubble(), seg(["5 s", "10 s", "Stay"], "10 s", "sm"))}
        ${panel("camera", "Seeing", row("Screen vision", sel("When I say “look”")) + row("Camera sees you", sel("While I use it")) + row("Gestures", sel("Off")) + row("Show-and-ask", sel("While I use it")), camOff)}
        ${panel("sliders", "More settings", fold("brain", "Voice and brain", "Omnex voice · 1.0× · Auto") + fold("cmd", "Commands", "Its name: CRT") + fold("heart", "Behavior", "Normal · reacts to Omnex events") + fold("activity", "Status card", "Next to it · 20 s") + fold("star", "Play", "Comments: sometimes") + fold("film", "Animation", "24 fps · sleeps after 10 min"))}
      </div>
    </div>`);

  // P2 · Stage hero + cards: a wide stage with a Right now card, then one card per settings group
  const card = (icon, title, inner, more = "All settings") => `<section class="px-card"><div class="px-card-h">${ic(icon, 15)}<b>${title}</b><span class="sp"></span><span class="mx-link">${more} ${ic("chevR", 11)}</span></div>${inner}</section>`;
  const p2 = (k) => page(k, `${head(k)}
    <div class="px-hero">
      <div class="px-hero-l">${stage({ h: 262, bot: 160, bx: 70, by: 16, ux: 300, uy: 46, uw: 290, taskbar: true })}${states(["Auto", "Idle", "Listening", "Thinking", "Talking", "Waving", "Pointing", "Sleeping"])}${ask()}</div>
      <section class="px-now">
        <div class="px-card-h">${ic("activity", 15)}<b>Right now</b><span class="sp"></span>${btn("Show status", { sm: true })}</div>
        <div class="px-now-r">${dot("ok")}<span>Listening for “Hey Omnex”</span><span class="sp"></span><small>mic on</small></div>
        <div class="px-now-r">${ic("brain", 14, "dim")}<span>Home AI · qwen3.5:4b</span><span class="sp"></span><small>82 tok/s</small></div>
        <div class="px-sec">AI usage</div>
        ${AIS.slice(0, 3).map((a) => `<div class="px-now-m">${pi(a.id, 15)}<span>${a.n}</span>${meter(a.pct, a.tone)}<small class="num">${a.pct}%</small></div>`).join("")}
        <div class="px-sec">Jobs<span class="sp"></span><span class="mx-link">Clear finished</span></div>
        <div class="px-job">${dot("run")}<span>Summarize Slack #design</span><small>running · 2 min</small></div>
        <div class="px-job">${dot("warn")}<span>Phone AI download screen</span><small>needs you</small></div>
        <div class="px-job">${dot("ok")}<span>Weekly report export</span><small>done · 8:02</small></div>
      </section>
    </div>
    <div class="px-cards">
      ${card("bot", "Character", charTile().replace("Walks, waves, dances, and has 30 extra moves. More characters may come later.", "30 extra moves") + pers())}
      ${card("pin", "Where and when", row("Where it lives", `<span class="sel">Follow the mouse ${ic("chevD", 12)}</span>`) + row("When it shows", `<span class="sel">Always, hide in games ${ic("chevD", 12)}</span>`) + row("Several screens", `<span class="sel">Wander and follow me ${ic("chevD", 12)}</span>`))}
      ${card("mic", "Calling it", chk("Wake word", true, "“Hey CRT”") + chk("Push-to-talk", true, "Ctrl Shift Space") + chk("Click or double-click it") + row("Always listen", tog(true)))}
      ${card("chat", "Speech bubble", chk("Show what I said") + chk("Show its answer") + chk("Show “thinking…” dots") + row("Hide after", seg(["5 s", "10 s", "Stay"], "10 s", "sm")))}
      ${card("camera", "Seeing", row("Screen vision", `<span class="sel">When I say “look” ${ic("chevD", 12)}</span>`) + row("Camera sees you", `<span class="sel">While I use it ${ic("chevD", 12)}</span>`) + row("Gestures", `<span class="sel">Off ${ic("chevD", 12)}</span>`) + `<div class="px-note">${camOff}</div>`)}
      ${card("brain", "Voice and brain", row("Voice", `<span class="sel">Omnex voice ${ic("chevD", 12)}</span>`) + row("Speak as it writes", tog(true)) + row("Brain", seg(["Auto", "Faster", "Smarter"], "Auto", "sm")))}
      ${card("star", "Play", row("Comments", seg(["Rarely", "Sometimes", "Often"], "Sometimes", "sm")) + row("When fed up", `<span class="sel">Sulks ${ic("chevD", 12)}</span>`) + row("Play with windows", tog(true)))}
      ${card("activity", "Status and check-ins", row("Status card", `<span class="sel">Next to the companion ${ic("chevD", 12)}</span>`) + row("Check-ins", `<span class="sel">When I come back ${ic("chevD", 12)}</span>`) + row("Daily recap", `<span class="sel">On “good night” ${ic("chevD", 12)}</span>`))}
    </div>`);

  // P3 · Settings list + live preview: in-page list on the left, one group's form, the stage pinned on the right
  const p3 = (k) => {
    const nav = [["Companion", [["home", "Home"], ["chat", "Chat"], ["book", "Lessons"], ["db", "Knowledge"], ["bolt", "Skills"], ["brain", "Memory"]]],
      ["Settings", [["bot", "Character and personality"], ["pin", "Where and when"], ["mic", "Calling it"], ["chat", "Speech bubble"], ["camera", "Vision and camera"], ["wave", "Voice and brain"], ["heart", "Behavior"], ["star", "Play"], ["activity", "Status card"], ["film", "Animation"], ["cmd", "Commands"]]]];
    return page(k, `${head(k, "Home", { noTabs: true })}
      <div class="px-p3">
        <nav class="px-nav">${nav.map(([g, items]) => `<div class="mx-sec">${g}</div>${items.map(([i, t]) => `<div class="mx-it ${t === "Vision and camera" ? "on" : ""}">${ic(i, 15)}<span class="mx-lb">${t}</span>${t === "Camera" ? "" : ""}</div>`).join("")}`).join("")}</nav>
        <div class="px-form">
          <h2>Vision and camera</h2><p class="mut">What CRT Bot may see: your screen, and you through the webcam.</p>
          <div class="px-grp-t">Screen vision</div>
          <div class="px-grp">${[["Off", "It never looks at your screen", 0], ["Ask each time", "It asks before each look", 0], ["When I say “look”", "“Look at this”, “what's on my screen?”", 1], ["Always allowed", "It looks whenever a question needs it", 0]].map(([t, s, on]) => `<div class="px-r">${rad(on)}<div class="grow"><b>${t}</b><small>${s}</small></div></div>`).join("")}</div>
          <div class="px-grp-t">Camera<span class="sp"></span>${camOff}</div>
          <div class="px-grp">${camera()}</div>
          <div class="px-grp px-link">${ic("camera", 16)}<div class="grow"><b>Camera page</b><small>Scanning, recording and calls use the same webcam</small></div><span class="mx-link">Open ${ic("chevR", 11)}</span></div>
        </div>
        <aside class="px-pin">
          ${panel("eye", "Live preview", stage({ h: 226, bot: 104, bx: 8, by: 12, ux: 118, uy: 34, uw: 212 }) + states(["Idle", "Listening", "Talking"], { size: false }) + ask(), `<small class="dim">drag it anywhere</small>`)}
          ${panel("activity", "Status", `<div class="px-now-r">${dot("ok")}<span>On · follows the mouse</span></div><div class="px-now-r">${ic("mic", 14, "dim")}<span>Listening for “Hey Omnex”</span></div><div class="px-now-r">${ic("brain", 14, "dim")}<span>Home AI · qwen3.5:4b</span></div><div class="px-now-r">${ic("camera", 14, "dim")}<span>Camera off · starts when you use it</span></div>`, btn("Show status", { sm: true }))}
        </aside>
      </div>`);
  };

  // P4 · Chat first: the Chat tab as AI Chat, CRT Bot's live card beside it
  const p4 = (k) => {
    const me = (t, when) => (k2(k)
      ? `<div class="msg">${av("A", 26)}<div class="who">Alex<small>${when}</small></div><div class="tx">${t}</div></div>`
      : `<div class="ub">${av("A", 22)}<span>${t}</span></div>`);
    const bot = (t, line) => (k2(k)
      ? `<div class="msg"><span class="px-av"><img src="${crt("idle")}" alt=""></span><div class="who">CRT Bot<small>${line}</small></div><div class="tx">${t}</div></div>`
      : `<div class="who4"><span class="px-av sm"><img src="${crt("idle")}" alt=""></span>CRT Bot · ${line}</div><div class="ab">${t}</div>`);
    return page(k, `${head(k, "Chat")}
      <div class="px-p4">
        <div class="px-thread">
          <div class="px-cchead"><b>Chat with CRT Bot</b> · one chat for everything you type or say to CRT Bot · /commands run saved prompts</div>
          <div class="px-msgs">
            ${me("What's running?", "11:02 AM")}
            ${bot("Two things. Claude Code is on <b>Companion wake word setting</b> (6 min), and Autopilot is summarizing Slack #design. Codex is waiting for you on <b>Phone AI download screen</b>.", "Home AI · qwen3.5:4b · 0.5 s")}
            ${me("Hey CRT, is my download done yet?", "11:04 AM")}
            ${bot("Almost. <b>qwen3.5:4b</b> is at 62%, about a minute left. I'll tell you when it's ready.", "Home AI · qwen3.5:4b · 0.4 s")}
            ${me("Then continue the save system in RovePlay.", "11:05 AM")}
            ${bot("I'll pick up the Code session <b>Save system for levels</b> in RovePlay with Codex. It works in its own worktree and asks before anything risky.", "Home AI · 0.6 s")}
          </div>
          <section class="px-steps">
            <div class="px-step">· Found the project: RovePlay</div>
            <div class="px-step">▸ Resuming Codex on branch save-system</div>
            <div class="px-plan"><span class="mt" style="width:160px"><i style="width:60%"></i></span><span>Going in 6 s · risky steps still ask first</span><span class="sp"></span>${btn("Go now", { sm: true, pri: true })}${btn("Change", { sm: true })}</div>
          </section>
          <div class="px-chips">${["What's running?", "Summarize my screen", "How's my usage?", "Continue the last task"].map((t) => chip(t)).join("")}</div>
          <div class="px-comp"><div class="ph2">Message CRT Bot…  / for saved prompts</div><div class="row">${btn("Home AI · qwen3.5:4b", { sm: true, caret: true, icon: "cpu" })}${btn("Web", { sm: true, icon: "globe" })}${ib("attach", { s: 15 })}<span class="sp"></span>${ib("mic", { s: 15 })}<span class="px-send big">${ic("send", 14)}</span></div></div>
        </div>
        <div class="px-side">
          <section class="cp-p px-who">
            ${stage({ h: k2(k) ? 150 : 128, bot: k2(k) ? 104 : 92, bx: 12, by: 8, bubble: false, state: "talking", extra: `<div class="px-mood">${dot("run")}Answering</div>` })}
            <div class="px-who-n"><b>CRT Bot</b><span class="mut">Hi Alex! What are we doing today?</span></div>
            <div class="px-who-ai">${pi("ollama", 15)}Home AI · qwen3.5:4b · 82 tok/s</div>
            <div class="px-btns">${btn("Stop", { sm: true, icon: "stop" })}${btn("Talk", { sm: true, icon: "mic" })}${btn("Use my screen", { sm: true, icon: "monitor" })}${btn("Private", { sm: true, icon: "lock" })}${btn("Compare with Claude", { sm: true, icon: "split" })}</div>
          </section>
          ${panel("auto", "Jobs", `<div class="px-job">${dot("run")}<span>Save system for levels</span><small>starting</small></div><div class="px-job">${dot("run")}<span>Summarize Slack #design</span><small>2 min</small></div><div class="px-job">${dot("ok")}<span>Download check</span><small>done</small></div>`, `<span class="mx-link">Clear finished</span>`)}
          ${panel("db", "Offline knowledge", `<p class="px-p">Answers check your offline library first and show the passages used.</p>${row("Learn from", `<span class="sel">All offline knowledge ${ic("chevD", 12)}</span>`)}`)}
          ${panel("cmd", "Saved prompts", `<div class="px-cmds">${["/brief", "/standup", "/explain", "/fixit"].map((t) => `<code>${t}</code>`).join("")}</div>`, `<span class="mx-link">${ic("plus", 11)} New</span>`)}
        </div>
      </div>`);
  };

  // P5 · Stage studio + inspector: a big stage you arrange directly, settings in a folding inspector
  const p5 = (k) => page(k, `${head(k)}
    <div class="px-p5">
      <div class="px-studio">
        <div class="px-tools">${seg(["Follow the mouse", "Wander the screen", "Sit on window edges", "Stay put"], "Follow the mouse", "sm")}<span class="sp"></span>${chk("Show why", false)}<span class="cp-size">Size <span class="rng sm"><i style="width:55%"></i></span></span></div>
        ${stage({ flex: true, bot: 150, bx: 380, by: 96, ux: 524, ub: 150, uw: 300, taskbar: true, extra: `<span class="px-ptr" style="left:520px;bottom:92px"></span><span class="px-hint">Pick a spot above, or drag the real CRT Bot anywhere on your screen.</span>` })}
        <div class="px-anim"><span class="dim">Preview</span>${seg(["Auto", "Idle", "Listening", "Thinking", "Talking", "Waving", "Pointing", "Sleeping"], "Talking", "sm")}<span class="sel px-sel">Every animation… ${ic("chevD", 11)}</span></div>
        ${ask()}
      </div>
      <aside class="px-insp">
        <div class="px-insp-h"><b>Settings</b><span class="sp"></span><span class="sel" style="height:26px">${ic("search", 12, "dim")}<span class="dim">Find</span></span></div>
        ${fold("bot", "Character and personality", "", true)}
        <div class="px-open">${charTile()}${pers()}</div>
        ${fold("chat", "Speech bubble", "", true)}
        <div class="px-open">${bubble()}${row("Hide after", seg(["5 s", "10 s", "Stay"], "10 s", "sm"))}</div>
        ${fold("eye2", "When it shows", "Always, hide in games")}
        ${fold("mic", "How to call it", "Wake word, keys, click")}
        ${fold("wave", "Voice and brain", "Omnex voice · Auto")}
        ${fold("eye", "Screen vision", "When I say “look”")}
        ${fold("camera", "Camera", "While I use it")}
        ${fold("heart", "Behavior", "Normal")}
        ${fold("star", "Play", "Comments: sometimes")}
        ${fold("activity", "Status card", "Next to it")}
        ${fold("film", "Animation", "24 fps")}
        ${fold("cmd", "Commands", "Its name: CRT")}
      </aside>
    </div>`);

  window.MC = { m1, m2, m3, m4, m5, p1, p2, p3, p4, p5, PLACES };
})();
