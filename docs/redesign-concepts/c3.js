// Concept 3 "Launcher": Steam-like. Big top tabs (Home, Chat, Build, Library, Store, Stats) + a sub-tab row for the
// tab's pages + a library side list showing what is inside the tab. Pages: hero art, a big action button with a
// stat bar, and shelves of media tiles. Settings, Profile, Accounts, Connections and Server sit under your name.
(() => {
  const X = window.RC;
  const { ic, btn, ib, chip, tag, tog, cb, rad, kbd, seg, av, pi, meter, dot, logo, pic, gif, MAPS, CHATS, SESSIONS, STEPS, AIS, VOICE, CHAT } = X;
  const PAL = {
    claude: ["#3b2119", "#d97757", "#160d0a"], gpt: ["#10241e", "#19a37f", "#08120f"], gemini: ["#162350", "#4a72e8", "#0b1230"], local: ["#22262d", "#7b8494", "#121418"],
    omnex: ["#221740", "#8b5cf6", "#100a20"], voice: ["#0f2f47", "#2aa9e0", "#08182a"], code: ["#18281a", "#6faa2a", "#0b140c"], docs: ["#36290f", "#e0a23a", "#191206"],
    rose: ["#3a1630", "#e0508e", "#1a0a16"], teal: ["#0f3333", "#2cc4b0", "#071a1a"], steel: ["#1c2738", "#4f6f9a", "#0e1420"], amber: ["#3b2a0c", "#f0a41c", "#1a1205"],
  };
  const art = (p, big = "", o = {}) => { const c = PAL[p] ?? PAL.steel; return `<div class="art ${o.cls ?? ""}" style="--a1:${c[0]};--a2:${c[1]};--a3:${c[2]};${o.style ?? ""}">${o.inner ?? ""}${big ? `<span class="big">${big}</span>` : ""}</div>`; };
  const TABS = ["Home", "Chat", "Build", "Library", "Store", "Stats"];
  const tabOf = (page) => MAPS[3].find((g) => g.p.includes(page));

  const shell = (page, side, content, o = {}) => {
    const g = tabOf(page);
    const subs = g.p;
    return `<div class="top"><span class="brand">${logo(26)}OMNEX</span>
        ${TABS.map((t) => `<span class="tt ${g.g === t ? "on" : ""}">${t}${t === "Home" ? "<small>3</small>" : ""}</span>`).join("")}
        <span class="sp"></span><span class="srch">${ic("search", 14)}<span>Search everything</span><span class="sp"></span>${kbd("Ctrl K")}</span>
        ${ib("bell", { s: 17 })}${ib("dl", { s: 17 })}<span class="me">${av("A", 28)}<span>Alex<small>● Online · Main account</small></span>${ic("chevD", 12, "dim")}</span></div>
      <div class="sub">${subs.map((p) => `<span class="st3 ${p === page ? "on" : ""}">${p}</span>`).join("")}${o.subRight ? `<span class="sp"></span>${o.subRight}` : ""}</div>
      <div class="body">${side ? `<aside class="lib">${side}</aside>` : ""}<div class="content">${content}</div></div>`;
  };
  const libSearch = (ph) => `<div class="lib-s"><span class="lib-in">${ic("search", 13)}<span>${ph}</span></span><span class="lib-f">${ic("filter", 13)}</span></div>`;
  const lr = (icon, t, o = {}) => `<div class="lib-r ${o.on ? "on" : ""} ${o.run ? "run" : ""}">${icon}<span class="t">${t}</span>${o.r ? `<small>${o.r}</small>` : ""}</div>`;
  const tile = (p, big, t, s, o = {}) => `<div class="tile3 ${o.on ? "on" : ""}">${art(p, big, { inner: o.badge ? `<span class="badge3 ${o.badgeCls ?? ""}">${o.badge}</span>` : "" })}<div class="tb"><b>${t}</b><small>${s}</small>${o.meter != null ? meter(o.meter, o.tone ?? "") : ""}</div></div>`;
  const S = {};

  // ---------- HOME ----------
  const homeSide = () => `${libSearch("Search recent")}
    <div class="lib-h">${ic("star", 11)} Favorites<em>3</em></div>
    ${lr(pi("anthropic", 22), "Local model for voice replies", { on: true })}${lr(`<span class="x-pi" style="width:22px;height:22px;background:#6faa2a">${ic("code", 13)}</span>`, "Omnex", { r: "3 sessions" })}${lr(`<span class="x-pi" style="width:22px;height:22px;background:#2aa9e0">${ic("voice", 13)}</span>`, "Voice", { r: "268" })}
    <div class="lib-h">Running now<em>3</em></div>
    ${lr(pi("claude-cli", 22), "Companion wake word setting", { run: true })}${lr(pi("anthropic", 22), "Summarize Slack #design", { run: true })}${lr(pi("ollama", 22), "qwen3.5:4b · 62%", { run: true })}
    <div class="lib-h">Needs you<em>2</em></div>
    ${lr(pi("codex-cli", 22), "Phone AI download screen", { r: "12 min" })}${lr(`<span class="x-pi" style="width:22px;height:22px;background:#f0a41c">${ic("voice", 13)}</span>`, "3 voice commands", { r: "1 h" })}
    <div class="lib-h">Recent<em>12</em></div>
    ${CHATS.slice(1, 6).map((c) => lr(pi(c.ai, 22), c.t, { r: c.when })).join("")}`;
  S.home = () => shell("Overview", homeSide(), `
    <div class="hero art" style="--a1:var(--h1);--a2:var(--h2);--a3:var(--h3);">
      <span class="big" style="right:5%"><img src="${gif("crt", "waving")}" width="250" height="240" style="mix-blend-mode:lighten;border-radius:8px"></span>
      <span class="kick">Good morning, Alex · Friday, December 26</span>
      <h1>3 tasks finished overnight</h1>
      <p>The weekly report is ready, Slack #design is summarized and Fix Arrange menu drag passed its tests. One coding session needs you.</p>
    </div>
    <div class="playbar"><span class="play">${ic("play", 18)}Resume</span>
      <div class="pstat"><small>Last session</small><b>Companion wake word setting</b></div>
      <div class="pstat"><small>AI requests</small><b>1.2k this month</b></div><div class="pstat"><small>Spent</small><b>$18.40 of $40</b></div><div class="pstat"><small>Local AI</small><b>46% of answers</b></div>
      <span class="sp"></span>${btn("Daily digest", { icon: "sparkle" })}</div>
    <div class="shelf-h">Your AIs <small>limits and resets</small><a>Stats →</a></div>
    <div class="shelf" style="grid-template-columns:repeat(4,1fr)">
      ${[["claude", "anthropic"], ["gpt", "openai"], ["gemini", "gemini"], ["local", "ollama"]].map(([p, id], i) => tile(p, pi(id, 64), AIS[i].n, `${AIS[i].plan} · ${AIS[i].note}`, { meter: AIS[i].pct, tone: AIS[i].tone, badge: `${AIS[i].pct}% used`, badgeCls: AIS[i].tone === "warn" ? "warn" : "" })).join("")}
    </div>
    <div class="shelf-h">Continue <a>All chats →</a></div>
    <div class="shelf" style="grid-template-columns:repeat(4,1fr)">
      ${tile("code", ic("code", 58), "Companion wake word setting", "Claude Code · Omnex · running", { badge: "Live", badgeCls: "live", on: true })}
      ${tile("docs", ic("docs", 58), "Omnex 6.0 plan", "Document · edited 2 h ago")}
      ${tile("claude", pi("anthropic", 58), "Weekly usage report", "Claude · 5 h ago")}
      ${tile("gpt", pi("openai", 58), "Godot for app development", "ChatGPT · 1 h ago")}
    </div>`);

  // ---------- CHAT ----------
  const chatSide = (on = 0) => `${libSearch("Search 812 chats")}
    <div class="lib-h">Today<em>4</em></div>${CHATS.slice(0, 4).map((c, i) => lr(pi(c.ai, 22), c.t, { on: i === on, r: c.when })).join("")}
    <div class="lib-h">Yesterday<em>2</em></div>${CHATS.slice(4, 6).map((c) => lr(pi(c.ai, 22), c.t)).join("")}
    <div class="lib-h">This week<em>3</em></div>${CHATS.slice(6, 9).map((c) => lr(pi(c.ai, 22), c.t, { r: c.when })).join("")}
    <div class="lib-h">Projects<em>5</em></div>${["Omnex 6.0 plan", "NestEgg Finance", "Spring trip"].map((p) => lr(`<span class="x-pi" style="width:22px;height:22px;background:#36290f;color:#e0a23a">${ic("projects", 12)}</span>`, p)).join("")}`;
  S.chat = () => shell("AI Chat", chatSide(), `
    <div class="cbanner art" style="--a1:#3b2119;--a2:#d97757;--a3:#160d0a;">
      <div class="grow"><h1>${CHAT.title}</h1><p>Claude · Opus 5.5 · Main account · started 10:58 AM</p></div>${btn("Compare in Multi-AI", { icon: "split" })}</div>
    <div class="cgrid">
      <div class="thread3">
        <div class="m3 u">${av("A", 30)}<div class="bub">${CHAT.u1}</div></div>
        <div class="m3">${pi("anthropic", 30)}<div class="bub"><span class="nm">Claude</span>${CHAT.a1}${X.chatTable()}${CHAT.a1b}<div style="margin-top:8px">${X.toolLine()}</div></div></div>
        <div class="m3 u">${av("A", 30)}<div class="bub">${CHAT.u2}</div></div>
        <div class="m3">${pi("anthropic", 30)}<div class="bub"><span class="nm">Claude</span>${CHAT.a2}</div></div>
        <div class="comp3">${ic("plus", 16, "dim")}<span class="ph2">Message Claude…</span>${btn("Smart pick · Opus 5.5", { sm: true, caret: true })}${ib("voice")}<span class="b pri" style="height:36px">${ic("send", 15)}Send</span></div>
      </div>
      <div class="col" style="gap:12px">
        ${art("claude", pi("anthropic", 54), { style: "height:110px", inner: `<span class="badge3">Claude Max</span>` })}
        <div class="pnl"><div class="pnl-h">This chat</div><div class="ach"><div><b>4</b><small>messages</small></div><div><b>18.4k</b><small>tokens</small></div><div><b>$0</b><small>in your plan</small></div><div><b>2.1 s</b><small>avg reply</small></div></div></div>
        <div class="pnl"><div class="pnl-h">Claude limits<a>Stats →</a></div>
          <div class="rw"><span class="grow">5 h window</span><small>38%</small></div>${meter(38)}
          <div class="rw" style="margin-top:6px"><span class="grow">Week</span><small>61%</small></div>${meter(61)}</div>
        <div class="pnl"><div class="pnl-h">Memory</div><div class="rw">${ic("accounts", 14, "dim")}<span class="grow">About you</span>${tog(true)}</div><div class="rw">${ic("brain", 14, "dim")}<span class="grow">Shared memory</span>${tog(true)}</div></div>
      </div>
    </div>`);

  // ---------- BUILD / Code ----------
  const buildSide = () => `${libSearch("Search sessions")}
    ${X.ENVS.map(([n, c]) => `<div class="lib-h">${ic(n === "Omnex" ? "chevD" : "chevR", 11)} ${n}<em>${c}</em></div>${n === "Omnex" ? SESSIONS.filter((s) => s.env === "Omnex").map((s, i) => lr(pi(s.agent === "Codex" ? "codex-cli" : "claude-cli", 22), s.t, { on: i === 0, run: s.tone === "run", r: s.when })).join("") + lr(`<span class="x-pi" style="width:22px;height:22px;background:rgba(255,255,255,.08)">${ic("plus", 12)}</span>`, "New session") : ""}`).join("")}
    <div class="lib-h">Automation<em>3</em></div>${X.TASKS.map((t) => lr(`<span class="x-pi" style="width:22px;height:22px;background:#1c2738">${ic("auto", 12)}</span>`, t.t, { run: t.tone === "run" })).join("")}`;
  S.code = () => shell("Code", buildSide(), `
    <div class="hero art" style="height:184px;padding-top:18px;padding-bottom:20px;--a1:#18281a;--a2:#6faa2a;--a3:#0b140c;">
      <span class="big" style="right:6%;opacity:.95">${logo(120)}</span>
      <span class="kick">Environment · N:\\CodingStuff\\Omnex · Claude Code</span>
      <h1>Omnex</h1><p>Tauri + React + Rust · 3 sessions · branch companion-part1d-chat</p>
    </div>
    <div class="playbar"><span class="play">${ic("play", 18)}New session</span>
      <div class="pstat"><small>Running</small><b>Companion wake word setting · 6 min</b></div><div class="pstat"><small>Changes</small><b><span style="color:var(--ok)">+65</span> −11 · 3 files</b></div><div class="pstat"><small>Tests</small><b style="color:var(--ok)">321 passed</b></div>
      <span class="sp"></span>${btn("Terminal", { icon: "terminal" })}${btn("Open pull request", { icon: "branch" })}</div>
    <div class="cols3">
      <div class="feed">
        <div class="shelf-h" style="margin:4px 0 2px">Now running <small>Claude Code · Smart pick · Opus 5.5 · Ask</small></div>
        ${STEPS.map(([i, a, f, d]) => `<div class="ev">${ic(i, 14)}<span>${a}</span><code>${f}</code><span class="d ${d.includes("passed") ? "ok" : ""}">${d}</span></div>`).join("")}
        <div class="perm3">${ic("terminal", 18)}<div class="grow"><b>Claude Code wants to run a command</b><code>git commit -m "Companion: Always listen for my wake word"</code></div>${btn("Deny", { sm: true })}<span class="b go sm">Allow</span></div>
        <div class="comp3" style="margin-top:2px">${ic("code", 15, "dim")}<span class="ph2">Ask Claude Code to change something… @ for files</span>${btn("Ask", { sm: true, caret: true })}<span class="b pri" style="height:36px">${ic("send", 15)}</span></div>
      </div>
      <div class="col" style="gap:12px">
        <div class="pnl"><div class="pnl-h">Sessions in Omnex<a>All 5</a></div>${SESSIONS.filter((s) => s.env === "Omnex").concat(SESSIONS.slice(1, 2)).map((s) => `<div class="rw">${dot(s.tone)}<span class="grow ell">${s.t}</span><small>${s.st}</small></div>`).join("")}</div>
        <div class="pnl"><div class="pnl-h">Changed files</div>${[["HomeParts.tsx", "+38 −4"], ["listen.ts", "+21 −7"], ["settings.ts", "+6"]].map(([f, d]) => `<div class="rw">${ic("page", 13, "dim")}<span class="grow mono" style="font-size:12px">${f}</span><small style="color:var(--ok)">${d}</small></div>`).join("")}</div>
        <div class="pnl"><div class="pnl-h">Pull requests</div><div class="rw">${ic("branch", 13, "dim")}<span class="grow">#412 Arrange menu drag</span><small style="color:var(--ok)">merged</small></div><div class="rw">${ic("branch", 13, "dim")}<span class="grow">#413 Phone downloads</span><small>draft</small></div></div>
      </div>
    </div>`);

  // ---------- CHAT / Voice ----------
  const voiceSide = () => `${libSearch("Search 268 commands")}
    <div class="lib-h">Waiting for your OK<em>3</em></div>${VOICE.waiting.map(([c]) => lr(`<span class="x-pi" style="width:22px;height:22px;background:#f0a41c;color:#1b1305">${ic("voice", 12)}</span>`, `“${c}”`)).join("")}
    <div class="lib-h">Made by you<em>23</em></div>${["morning brief", "game mode", "mute the companion", "start my stream"].map((c) => lr(`<span class="x-pi" style="width:22px;height:22px;background:#2aa9e0">${ic("voice", 12)}</span>`, `“${c}”`)).join("")}
    <div class="lib-h">Built in<em>219</em></div>${["open {app}", "close notepad", "new chat with {ai}", "read that again", "show my downloads"].map((c) => lr(`<span class="x-pi" style="width:22px;height:22px;background:#1c2738">${ic("voice", 12)}</span>`, `“${c}”`)).join("")}`;
  S.voice = () => shell("Voice", voiceSide(), `
    <div class="hero art" style="height:230px;--a1:#0f2f47;--a2:#2aa9e0;--a3:#08182a;">
      <div class="wave">${[30, 54, 80, 110, 70, 96, 120, 84, 60, 100, 76, 48, 90, 64, 36, 22].map((h) => `<i style="height:${h}px"></i>`).join("")}</div>
      <span class="kick">Voice · listening on GPU</span><h1>Listening for “Hey Omnex”</h1><p>${VOICE.sub}</p>
    </div>
    <div class="playbar"><span class="play blue">${ic("target", 18)}Test my voice</span>
      <div class="pstat"><small>Last command</small><b>“close notepad” · asked first</b></div><div class="pstat"><small>Heard</small><b>180 ms</b></div><div class="pstat"><small>Understood</small><b>40 ms</b></div><div class="pstat"><small>Today</small><b>47 · 94% right</b></div>
      <span class="sp"></span>${VOICE.servers.map(([n]) => chip(n, { dot: "ok" })).join("")}</div>
    <div class="shelf-h">Voice <small>everything about voice control</small></div>
    <div class="shelf" style="grid-template-columns:repeat(4,1fr)">${VOICE.tiles.slice(0, 4).map(([i, t, s], k) => tile(["voice", "teal", "steel", "rose"][k], ic(i, 50), t, s, { on: k === 0, badge: k === 0 ? "3 waiting" : "", badgeCls: "warn" })).join("")}</div>
    <div class="shelf" style="grid-template-columns:repeat(4,1fr);margin-top:12px">${VOICE.tiles.slice(4).map(([i, t, s], k) => `<div class="pnl row" style="gap:12px;padding:12px 14px"><span class="x-pi" style="width:36px;height:36px;background:${["#3a1630", "#0f3333", "#1c2738", "#3b2a0c"][k]};color:#fff">${ic(i, 18)}</span><div><b style="display:block;font-size:13.5px">${t}</b><small class="mut" style="font-size:12px">${s}</small></div></div>`).join("")}</div>
    <div style="display:grid;grid-template-columns:1.25fr 1fr;gap:12px;margin:12px 22px 0">
      <div class="pnl" style="padding:10px 16px"><div class="pnl-h" style="margin-bottom:4px">Waiting for your OK<a>All 3</a></div>${VOICE.waiting.map(([c, w]) => `<div class="rw" style="min-height:34px">${ic("sparkle", 13, "acc")}<b>“${c}”</b><small class="grow">${w}</small><span class="b go sm">OK</span>${btn("No", { sm: true })}</div>`).join("")}</div>
      <div class="pnl" style="padding:10px 16px"><div class="pnl-h" style="margin-bottom:4px">Recent activity<a>History →</a></div>${[["“close notepad”", "asked first · 310 ms", "8:41"], ["“what's my usage”", "read aloud · 290 ms", "8:20"], ["“morning brief”", "done · 310 ms", "8:02"]].map(([c, d, w]) => `<div class="rw" style="min-height:34px">${ic("voice", 13, "dim")}<b>${c}</b><small class="grow">${d}</small><small>${w}</small></div>`).join("")}</div>
    </div>`);

  // ---------- CHAT / Companion ----------
  S.companion = () => shell("Companion", chatSide(-1), `
    <div class="cphead art" style="--a1:#3b2a0c;--a2:#ffa53c;--a3:#1a1205;"><span class="big" style="right:20px"><img src="${gif("crt", "waving")}" width="62" height="60" style="mix-blend-mode:lighten;box-shadow:none"></span>
      <div class="grow"><h1>Companion</h1><p>${X.CP_SUB}</p></div>
      <span class="b" style="background:rgba(0,0,0,.35)">${tog(true)}<span>Companion on</span></span>${btn("What's new")}<span class="b go">${ic("play", 14)}<span>Test it</span></span><span style="width:70px"></span></div>
    <div class="cptabs">${X.CP_TABS.map(([t, n], i) => `<span class="st3 ${i === 0 ? "on" : ""}">${t}${n ? ` · ${n}` : ""}</span>`).join("")}</div>
    <div style="margin:0 22px;--cp-gap:12px">${X.companionGrid()}</div>`, { subRight: "" });

  // ---------- Settings (under your name) ----------
  const setSide = () => `${libSearch("Find a setting")}
    <div class="lib-h">Settings<em>10</em></div>${X.SETTINGS_GROUPS.map(([i, t, s]) => lr(`<span class="x-pi" style="width:22px;height:22px;background:${t === "Appearance" ? "var(--acc)" : "rgba(255,255,255,.07)"};color:${t === "Appearance" ? "var(--acc-fg)" : "var(--muted)"}">${ic(i, 12)}</span>`, t, { on: t === "Appearance" })).join("")}`;
  S.settings = () => shell("Settings", setSide(), `
    <div style="padding:20px 22px 0"><div class="shelf-h" style="margin:0 0 4px;font-size:22px;letter-spacing:.06em">Appearance</div><p class="mut">Pick a theme. Each one changes the art, the buttons and the Downloads bar.</p></div>
    <div class="thg" style="margin:16px 22px 0">
      ${[["night", "Steam Night", "Navy and sky blue · default", ["#1b2838", "#66c0f4", "#171a21"]], ["ember", "Ember", "Warm charcoal and orange", ["#1d1815", "#ff8a3d", "#120f0d"]], ["arcade", "Neon Arcade", "Deep purple, pink and cyan", ["#150f26", "#ff4fd8", "#0d0919"]]].map(([k, n, d, c], i) => `<div class="tile3 ${i === 0 ? "on" : ""}"><div class="art" style="--a1:${c[0]};--a2:${c[1]};--a3:${c[2]};height:120px"><span class="badge3 ${i === 0 ? "live" : ""}">${i === 0 ? "In use" : "Theme"}</span><span style="position:absolute;left:14px;bottom:12px;right:14px;display:flex;gap:6px">${[c[2], c[0], c[1]].map((x) => `<i style="flex:1;height:8px;border-radius:2px;background:${x};box-shadow:0 0 0 1px rgba(255,255,255,.15)"></i>`).join("")}</span></div><div class="tb"><b>${n}</b><small>${d}</small></div></div>`).join("")}
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin:16px 22px 0">
      <div class="pnl"><div class="pnl-h">Menu</div>
        <div class="srow3"><div class="grow"><b>Library list</b><small>The list on the left of every tab</small></div>${seg(["Show", "Auto-hide", "Hide"], "Show")}</div>
        <div class="srow3"><div class="grow"><b>Tile size</b><small>Shelves on Home, Store and Stats</small></div>${seg(["Small", "Medium", "Large"], "Medium")}</div>
        <div class="srow3"><div class="grow"><b>Hero art</b><small>The big banner at the top of pages</small></div>${tog(true)}</div></div>
      <div class="pnl"><div class="pnl-h">Motion and sound</div>
        <div class="srow3"><div class="grow"><b>Animated art</b><small>Companion and voice art move</small></div>${tog(true)}</div>
        <div class="srow3"><div class="grow"><b>Play the intro when Omnex starts</b><small>With sound at 40% volume</small></div>${tog(true)}</div>
        <div class="srow3"><div class="grow"><b>Click sounds</b><small>On big buttons only</small></div>${tog(false)}</div></div>
      <div class="pnl"><div class="pnl-h">Downloads bar</div>
        <div class="srow3"><div class="grow"><b>Always show the bar</b><small>At the bottom of every page</small></div>${tog(true)}</div>
        <div class="srow3"><div class="grow"><b>Show speed and time left</b><small>24.6 MB/s · 55 s left</small></div>${tog(true)}</div>
        <div class="srow3"><div class="grow"><b>Voice says when it's done</b><small>Also in Voice settings</small></div>${tog(true)}</div></div>
      <div class="pnl"><div class="pnl-h">Text</div>
        <div class="srow3"><div class="grow"><b>Text size</b><small>All pages</small></div>${seg(["Small", "Normal", "Large"], "Normal")}</div>
        <div class="srow3"><div class="grow"><b>Uppercase tab names</b><small>HOME, CHAT, BUILD…</small></div>${tog(true)}</div>
        <div class="srow3"><div class="grow"><b>Follow Windows light and dark</b><small>Picks Steam Night at night</small></div>${tog(false)}</div></div>
    </div>`, { subRight: `<span class="dim" style="font-size:12px">Open from your name, top right</span>` });

  // ---------- Map: every tab's pages in one mega menu ----------
  S.map = () => {
    const P2 = { Home: "omnex", Chat: "claude", Build: "code", Library: "docs", Store: "teal", Stats: "steel", "Profile menu": "rose" };
    const BIG = { Home: "home", Chat: "chat", Build: "code", Library: "book", Store: "installs", Stats: "usage", "Profile menu": "accounts" };
    const h = S.home();
    const cut = h.indexOf('<div class="sub">');
    return `${h.slice(0, cut).replace('<span class="tt on">Home<small>3</small></span>', '<span class="tt">Home<small>3</small></span>').replace('<span class="tt ">Chat</span>', '<span class="tt on">Chat</span>')}<div class="dimmed" style="flex:1;display:flex;flex-direction:column;min-height:0">${h.slice(cut)}</div>
      <div class="mega">${MAPS[3].map((g) => `<div class="mc">${art(P2[g.g], ic(BIG[g.g], 40), { inner: `<b>${g.g === "Profile menu" ? "Alex ▾" : g.g}</b>` })}<p>${g.d}</p>${g.p.map((p) => `<div class="mi ${p === "Voice" ? "on" : ""}">${pic(p, 14)}<span>${p}</span></div>`).join("")}</div>`).join("")}</div>`;
  };

  window.CONCEPTS = window.CONCEPTS || {};
  window.CONCEPTS[3] = { cls: "k3", themes: ["night", "ember", "arcade"], screens: S, get: "Store" };
})();
