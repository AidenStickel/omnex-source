// The 5 Voice page concepts, 2 screens each: a = home / Overview, b = Commands or Create.
// screen.html?s=v1a renders one inside the real Omnex shell (window.K.shell). All numbers are sample values.
(() => {
  const { I, btn, chip, badge, dot, tog, seg, input, sel, meter, ring, stat } = window.K;
  const V = window.VC;
  const { J } = V;
  const S = {};

  const vIcon = (s = 30) => `<span class="ic-ti" style="width:${s}px;height:${s}px">${I("voice", Math.round(s * .55))}</span>`;
  const SUB = "268 commands · 23 made by you · 26 made by Omnex · 3 waiting for your OK";
  const panel = (title, body, o = {}) => `<div class="vc-p ${o.hero ? "hero" : ""}" style="${o.style ?? ""}"><div class="vc-ph">${o.icon ? J(o.icon, 13) : ""}${title}${o.small ? ` <small>${o.small}</small>` : ""}<span class="r">${o.right ?? ""}${o.xp ? `<span class="vc-xp">${J("expand", 11)}</span>` : ""}</span></div><div class="vc-pb" style="${o.bstyle ?? ""}">${body}</div></div>`;
  const TABS = [["overview", "Overview"], ["voice", "Commands", "268"], ["plus", "Create"], ["wave", "Listening"], ["speaker", "Voices", "12"], ["brain", "Memory", "15"], ["activity", "Activity"], ["settings", "Settings"]];
  const tabs = (on, o = {}) => `<div class="x-tabs vc-tabs" style="${o.style ?? ""}">${TABS.map(([ic, t, n]) => `<span class="${t === on ? "on" : ""}">${o.icons === false ? "" : J(ic, 14)}${t}${n && o.counts !== false ? `<em>${n}</em>` : ""}</span>`).join("")}</div>`;
  const head = (o) => `<div class="ic-head" style="${o.style ?? ""}"><div class="x-grow">${o.crumb ?? ""}<h1>${o.title}</h1><p>${o.sub}</p></div><div class="x-acts">${o.right ?? ""}</div></div>`;

  // =============== Concept 1: Tabs + Status Strip ===============
  const strip = () => `<div class="vc-strip">${V.mic(36)}${V.wake()}<span class="vr"></span>${V.svcChips()}<span class="sp"></span>
    <span class="vc-kpi"><small>Today</small><b>47 commands</b></span><span class="vr"></span><span class="vc-kpi"><small>Understood</small><b class="t-ok">94%</b></span><span class="vr"></span><span class="vc-kpi"><small>Average</small><b>0.53 s</b></span></div>`;
  const head1 = () => head({ title: `${vIcon()}Voice`, sub: SUB, right: V.studioBtn() + btn("New command", { pri: true, icon: "plus" }) + V.micToggle() });

  S.v1a = () => `
    ${head1()}
    ${strip()}
    ${tabs("Overview", { style: "margin-top:12px" })}
    <div class="ic-body" style="padding-top:16px;gap:12px">
      <div style="display:grid;grid-template-columns:1.35fr 1fr;gap:12px">
        ${panel("Try a command", `${V.tryBox()}<div class="x-hr"></div><div class="x-small" style="font-weight:600;color:#a3a3a3;letter-spacing:.06em;text-transform:uppercase;font-size:10.5px">Last command</div>${V.lastCmd()}`, { icon: "play" })}
        ${panel("Waiting for your OK", `${V.SUGG.map((s) => V.suggRow(s)).join("")}<div class="x-row" style="margin-top:auto">${I("sparkle", 13, "t-acc")}<span class="x-small">Omnex made 4 commands this week. They're on and tested.</span><span class="sp"></span><span class="x-link">See them →</span></div>`, { icon: "sparkle", right: badge("3", "k-sug") })}
      </div>
      ${V.todayStats()}
      <div style="display:grid;grid-template-columns:1.35fr .9fr .9fr;gap:12px;flex:1;min-height:0">
        ${panel("Recent", V.histTable({ max: 5, wH: 38, wT: 60, wMs: 42 }), { icon: "history", right: `<span class="x-link">Activity →</span>` })}
        ${panel("Voice", `${V.voiceMini(V.VOICES[0])}${V.voiceMini(V.FAST)}<div class="x-small" style="margin-top:2px">Fast voice answers short replies. 10 more characters in the library.</div><span class="x-link" style="margin-top:auto">Open Voice Studio →</span>`, { icon: "speaker" })}
        ${panel("Remembered", `${V.FACTS.slice(0, 3).map(([a, d]) => `<div class="vc-li"><div class="t"><b>${a}</b></div><small>${d}</small></div>`).join("")}<span class="x-link" style="margin-top:auto">Memory →</span>`, { icon: "brain" })}
      </div>
    </div>`;

  S.v1b = () => `
    ${head1()}
    ${strip()}
    ${tabs("Commands", { style: "margin-top:12px" })}
    <div class="ic-tool" style="padding-top:14px">${input("Search 268 commands: phrase, app, what it does", { cls: "grow sm", kbd: "Ctrl F" })}${sel("Most used", { cls: "sm", icon: "sort" })}${btn("Update voice commands", { icon: "refresh" })}${btn("New command", { pri: true, icon: "plus" })}</div>
    <div class="ic-tool" style="padding-top:10px">${V.kindChips("all")}<span class="sp"></span>${chip("On only", { icon: "check" })}${chip("Asks first", { icon: "shield" })}</div>
    <div class="ic-body" style="flex-direction:row;padding-top:14px;gap:16px">
      <div style="width:196px;flex:none;display:flex;flex-direction:column;gap:6px">${V.groupList("Apps", { max: 8 })}${V.builtinList({ max: 5, more: true })}</div>
      <div class="x-grow" style="display:flex;flex-direction:column;gap:10px;min-height:0">
        <div class="x-note acc">${I("sparkle", 15)}<div class="x-grow"><b style="color:var(--text);font-weight:600">3 suggested commands</b> are waiting: “start voice lab” (you do it often), “open Blender” (new app), “what did Claude say” (failed 3× today).</div>${btn("Review", { sm: true })}</div>
        <div class="x-card" style="overflow:hidden">${V.cmdTable(V.CMDS.slice(0, 10), { sel: 0, w: { kind: 124, last: 150 } })}</div>
      </div>
    </div>`;

  // =============== Concept 2: Section Rail ===============
  const nav = (on) => {
    const it = (ic, t, n, acc) => `<div class="vc-ni ${t === on ? "on" : ""}">${J(ic, 15)}${t}${n ? `<em class="${acc ? "acc" : ""}">${n}</em>` : ""}</div>`;
    return `<div class="vc-nav"><h1>${vIcon(28)}Voice</h1>
      <div class="vc-ncap">Use</div>${it("overview", "Overview")}${it("voice", "Commands", "3 new", true)}${it("plus", "Create")}
      <div class="vc-ncap">Tune</div>${it("wave", "Listening")}${it("speaker", "Voices", "12")}
      <div class="vc-ncap">Learn</div>${it("brain", "Memory", "15")}${it("activity", "Activity", "3 fix", true)}
      <div class="vc-ncap">Rules</div>${it("settings", "Settings")}
      <div class="vc-nfoot"><div class="x-row" style="justify-content:space-between"><b style="font-size:12px;font-weight:650">Mic</b>${tog(true)}</div>
        ${V.SVCS.map((s) => `<span class="vc-sv">${dot("ok")}<b>${s.name}</b><span class="mono">${s.where.replace("127.0.0.1", "")}</span></span>`).join("")}
        <span class="vc-sv">${V.eq([4, 8, 11, 6, 9])}<span>Wake word on</span></span></div>
    </div>`;
  };
  const sHead = (t, sub, right = "") => `<div class="x-row" style="padding:22px 28px 0;flex:none;gap:12px"><div class="x-grow"><h2 style="font-size:20px;font-weight:650;letter-spacing:-.02em">${t}</h2><p class="x-small" style="font-size:12.5px;margin-top:4px">${sub}</p></div>${right}</div>`;

  S.v2a = () => `<div style="flex:1;min-height:0;display:flex">
    ${nav("Overview")}
    <div class="x-grow" style="display:flex;flex-direction:column;min-height:0">
      ${sHead("Overview", SUB, V.studioBtn() + V.micToggle())}
      <div style="flex:1;min-height:0;padding:16px 28px 20px;display:flex;flex-direction:column;gap:12px;overflow:hidden">
        <div class="vc-p hero" style="flex-direction:row;align-items:center;gap:18px;padding:16px 18px">${V.mic(60)}<div class="x-grow x-gap8" style="gap:10px">${V.wake({ tail: `<span class="t-mut" style="font-weight:400"> · or hold Ctrl Space to talk</span>` })}${V.tryBox()}${V.svcChips({ sub: false })}</div></div>
        <div style="display:grid;grid-template-columns:1.1fr 1fr;gap:12px">
          ${panel("Last command", `${V.lastCmd({ reply: false, timing: "line" })}${V.askCard({ maxWins: 3, compact: true })}`, { icon: "history", right: `<span class="x-small">heard 12 s ago</span>` })}
          <div class="x-gap12">
            ${panel("Today", `<div class="x-row" style="gap:14px;align-items:flex-end"><div class="x-gap8" style="gap:4px"><span class="x-small">Understood</span><b style="font-size:26px;font-weight:650;letter-spacing:-.02em">94%</b><span class="x-small t-ok">+2% this week</span></div><div class="x-grow">${V.chart(78)}</div></div>
              <div class="x-row" style="gap:16px;border-top:1px solid var(--line);padding-top:8px"><span class="vc-tline">Commands <b>47</b></span><span class="vc-tline">Average <b>0.53 s</b></span><span class="vc-tline">Mistakes <b class="t-warn">3</b></span></div>`, { icon: "activity" })}
            ${panel("Waiting for your OK", V.SUGG.slice(0, 3).map((s) => V.suggRow(s)).join(""), { icon: "sparkle", right: `<span class="x-link">Commands →</span>` })}
          </div>
        </div>
        <div style="display:grid;grid-template-columns:1.1fr 1fr;gap:12px;flex:1;min-height:0">
          ${panel("Mistakes to fix", `${V.mistake()}<div class="vc-li">${I("alert", 13, "t-warn")}<div class="t"><b>“tai pillow” → asked what you meant</b><small>8:40 · no match yet</small></div>${btn("Teach", { sm: true })}</div>`, { icon: "alert", right: badge("3", "warn") })}
          ${panel("Voice", `${V.voiceMini(V.VOICES[0])}${V.voiceMini(V.FAST)}`, { icon: "speaker", right: `<span class="x-link">Voices →</span>` })}
        </div>
      </div>
    </div></div>`;

  S.v2b = () => `<div style="flex:1;min-height:0;display:flex">
    ${nav("Create")}
    <div class="x-grow" style="display:flex;flex-direction:column;min-height:0">
      ${sHead("Create a command", "Say it, describe it in plain words, check the steps, test, save.", btn("Cancel", { ghost: true }) + btn("Save command", { pri: true, icon: "check" }))}
      <div style="flex:1;min-height:0;padding:16px 28px 20px;display:grid;grid-template-columns:1fr 340px;gap:16px;overflow:hidden">
        <div class="vc-ed">${V.sayBox()}${V.alts()}${V.doBox()}${V.steps()}${V.triggers({ cols: 1 })}${V.edMeta()}</div>
        <div class="x-gap12">
          ${panel("Test", `<div class="vc-try" style="height:36px">${I("voice", 14, "t-acc")}<span style="color:var(--text)">search youtube for lofi beats</span>${btn("Test", { sm: true, icon: "play" })}</div>${V.testResult({ short: true })}`, { icon: "play" })}
          ${panel("Find new commands", V.scanner({ n: 22, title: false }), { icon: "refresh", right: btn("Pause", { sm: true, icon: "pause" }) })}
          ${panel("Make commands by itself", V.selfCreate({ stack: true }), { icon: "sparkle" })}
        </div>
      </div>
    </div></div>`;

  // =============== Concept 3: Launcher ===============
  const TILES = [
    ["voice", "Commands", "268 · 3 waiting"], ["plus", "Create", "new command · scan"], ["wave", "Listening", "turbo on GPU · 62%"], ["speaker", "Voices", "12 · British Assistant"],
    ["brain", "Memory", "15 things"], ["activity", "Activity", "47 today · 94%"], ["target", "Test my voice", "last score 91"], ["settings", "Settings", "5 ask first"],
  ];
  const sq = ([ic, n, c], hov) => `<div class="ic-tile sq ${hov ? "hov" : ""}"><span class="ic-ti" style="width:44px;height:44px;border-radius:12px">${J(ic, 22)}</span><b>${n}</b><small>${c}</small>${n === "Commands" ? `<span class="ic-tn">${badge("3", "k-sug")}</span>` : ""}</div>`;
  S.v3a = () => `
    <div style="flex:1;min-height:0;display:flex;flex-direction:column;align-items:center;padding:26px 0 0">
      <div style="width:900px;display:flex;flex-direction:column;gap:20px">
        <div style="display:flex;flex-direction:column;align-items:center;gap:12px;text-align:center">${V.mic(64)}<div><h1 style="font-size:28px;font-weight:650;letter-spacing:-.025em">Voice</h1><p class="x-small" style="font-size:13px;margin-top:4px">${SUB}</p></div>${V.wake()}</div>
        <div style="display:flex;flex-direction:column;gap:10px;align-items:center">
          <div class="vc-try" style="height:50px;width:100%;font-size:14px;border-radius:12px">${I("search", 16)}<span style="font-size:14px">Say or type a command, or search voice: “close notepad”, “wake word”, “Luna”…</span><kbd>Ctrl F</kbd>${btn("Run", { sm: true, icon: "play" })}</div>
          ${V.svcChips()}
        </div>
        <div class="ic-tiles" style="grid-template-columns:repeat(4,1fr);gap:10px">${TILES.map((t, i) => sq(t, i === 0)).join("")}</div>
        <section><div class="ic-sec-h" style="justify-content:center">Last command</div>
          <div class="x-card" style="padding:12px 16px;display:flex;align-items:center;gap:14px">${I("voice", 15, "t-acc")}<b style="font-weight:650;font-size:14px;white-space:nowrap">“close notepad”</b>${I("fwd", 13, "t-dim")}<span class="x-small" style="white-space:nowrap">Asked: close all 3 Notepad windows?</span><span class="sp"></span>${V.tline()}${btn("Again", { sm: true, icon: "refresh" })}</div></section>
        <section><div class="ic-sec-h" style="justify-content:center">Waiting for your OK</div>
          <div class="x-card">${V.SUGG.slice(0, 3).map((s, i) => `<div class="x-row" style="gap:12px;padding:9px 14px;${i ? "border-top:1px solid var(--line)" : ""}">${J("sparkle", 14, "t-warn")}<span class="vc-say">${V.say(s.say)}</span><span class="x-small x-grow x-ell">${s.why}</span>${btn("OK", { sm: true, pri: true })}${btn("No", { sm: true, ghost: true })}</div>`).join("")}</div></section>
      </div>
    </div>`;

  // Commands sheet with one row opened.
  const openRow = () => `<div style="padding:12px 16px 14px;background:#161420;border-top:1px solid var(--line);border-bottom:1px solid var(--line);box-shadow:inset 2px 0 0 var(--accent-soft);display:grid;grid-template-columns:1.25fr 1fr;gap:16px">
    <div class="x-gap8">${V.steps({ add: false, edit: false })}</div>
    <div class="x-gap8" style="gap:10px">
      <div class="x-small" style="font-weight:600;color:#a3a3a3">Also say</div><div class="vc-alts">${["youtube {thing}", "look up {thing} on youtube"].map((a) => `<span class="vc-alt" style="padding-right:10px">${V.say(a)}</span>`).join("")}</div>
      <div class="x-row" style="gap:6px">${chip("Ctrl Alt Y", { icon: "key", on: true })}${chip("No schedule", { icon: "cal" })}${chip("No event", { icon: "bolt" })}</div>
      <div class="x-row">${btn("Test", { sm: true, icon: "play" })}${btn("Edit", { sm: true, icon: "edit" })}${btn("Copy", { sm: true, icon: "copy" })}<span class="sp"></span>${btn("Delete", { sm: true, danger: true })}</div>
    </div></div>`;
  S.v3b = () => `
    <div style="flex:1;min-height:0;padding:14px;display:flex">
    <div class="vc-p" style="flex:1;background:#161616;border-color:#2f2f2f;border-radius:16px;overflow:hidden">
      <div class="x-row" style="padding:16px 20px;gap:12px;border-bottom:1px solid var(--line);flex:none">${btn("Back", { icon: "back" })}<kbd>Esc</kbd>${vIcon(34)}<div class="x-grow"><h2 style="font-size:19px;font-weight:650;letter-spacing:-.02em">Commands</h2><p class="x-small">268 · 216 built-in · 23 yours · 26 by Omnex</p></div>${input("Search commands", { cls: "sm", w: 230 })}${btn("Update voice commands", { icon: "refresh" })}${btn("New command", { pri: true, icon: "plus" })}</div>
      <div class="x-row" style="padding:12px 20px 0;flex:none">${V.kindChips("all")}<span class="sp"></span>${sel("Most used", { cls: "sm", icon: "sort" })}</div>
      <div style="flex:1;min-height:0;display:flex;gap:14px;padding:12px 20px 16px">
        <div style="width:184px;flex:none">${V.groupList("Websites", { max: 10 })}</div>
        <div class="x-grow x-card" style="overflow:hidden;align-self:flex-start">
          ${V.cmdTable([V.CMDS[2]], { sel: 0, w: { kind: 124, last: 120 } })}
          ${openRow()}
          ${V.cmdTable([V.CMDS[1], V.CMDS[0], V.CMDS[4], V.CMDS[3], V.CMDS[6], V.CMDS[5], V.CMDS[7], V.CMDS[8], V.CMDS[9]], { w: { kind: 124, last: 120 } }).replace(/<tr><th[\s\S]*?<\/tr>/, "")}
        </div>
      </div>
    </div></div>`;

  // =============== Concept 4: Live Console split ===============
  const msg = (who, html, meta = "") => `<div class="vc-msg ${who}"><div class="bub">${html}</div>${meta ? `<small>${meta}</small>` : ""}</div>`;
  const consoleCol = (o = {}) => `<div class="vc-con">
    <div style="padding:20px 18px 12px;display:flex;flex-direction:column;gap:12px;flex:none">
      <div class="x-row" style="gap:12px">${V.mic(46)}<div class="x-grow"><h1 style="font-size:22px;font-weight:650;letter-spacing:-.02em">Voice</h1><span class="x-small">Live console</span></div>${V.micToggle()}</div>
      ${V.wake()}
      <div class="x-gap8" style="gap:4px">${V.SVCS.map((s) => `<div class="x-row" style="font-size:11.5px;color:var(--muted);gap:7px">${dot("ok")}<b style="color:var(--text);font-weight:600">${s.name}</b><span class="mono">${s.where}</span><span class="sp"></span><span class="t-dim">${s.sub}</span></div>`).join("")}</div>
    </div>
    <div style="border-top:1px solid var(--line);padding:10px 18px 8px;flex:none" class="x-row"><span class="ic-sec-h" style="margin:0">Conversation</span><span class="sp"></span><span class="x-small">today</span></div>
    <div class="vc-feed">${o.feed}</div>
    <div style="padding:12px 18px 16px;flex:none;border-top:1px solid var(--line)">${V.tryBox({ text: "Or type a command…", kbd: false })}</div>
  </div>`;
  const FEED_A = `
    ${msg("me", "open rove", "9:40 · 610 ms")}
    ${msg("ai", "Opened the RovePlay project in Godot (your usual for “Rove”).")}
    ${msg("me", "close notepad", "9:41 · heard 180 ms")}
    <div class="vc-msg ai" style="width:100%">${V.askCard({ maxWins: 3, compact: true })}<small>understood 40 ms · waiting for you</small></div>`;
  const FEED_B = `
    ${msg("me", "close notepad", "9:41")}
    ${msg("ai", "Closed 2 windows. Saved and closed “todo.txt”.", "done 310 ms")}
    <div class="x-row" style="justify-content:center;gap:8px;color:var(--dim);font-size:11px">${I("play", 11)}Test run from Create</div>
    ${msg("me", "search youtube for lofi beats", "typed · test")}
    <div class="vc-msg ai" style="width:100%"><div class="vc-reply" style="flex-direction:column;gap:6px"><span>${I("check", 13, "t-ok")} <span class="vc-slot">{thing}</span> = “lofi beats”</span><span class="t-mut" style="font-size:12px">1 Open website · 2 Use Edge · 3 Say “Searching YouTube for lofi beats”</span></div><small>3 steps · 0.9 s · nothing was really opened (test mode)</small></div>`;
  const rTabs = (on) => `<div class="x-tabs vc-tabs" style="padding:0 24px;gap:20px">${TABS.map(([ic, t]) => `<span class="${t === on ? "on" : ""}">${t}</span>`).join("")}</div>`;

  S.v4a = () => `<div style="flex:1;min-height:0;display:flex">
    ${consoleCol({ feed: FEED_A })}
    <div class="x-grow" style="display:flex;flex-direction:column;min-height:0">
      <div style="padding-top:12px">${rTabs("Overview")}</div>
      <div style="flex:1;min-height:0;padding:16px 24px 20px;display:flex;flex-direction:column;gap:12px;overflow:hidden">
        ${V.todayStats({ three: true })}
        <div style="display:grid;grid-template-columns:1.2fr 1fr;gap:12px">
          ${panel("Speed and accuracy", `${V.chart(92)}<div class="x-row" style="justify-content:space-between"><span class="vc-tline">Best <b>0.31 s</b></span><span class="vc-tline">Slowest <b>1.4 s</b></span><span class="vc-tline">Mistakes <b class="t-warn">3</b></span></div>`, { icon: "activity", small: "last 7 days" })}
          ${panel("Voice test", V.voiceTest(), { icon: "target" })}
        </div>
        <div style="display:grid;grid-template-columns:1.2fr 1fr;gap:12px">
          ${panel("Waiting for your OK", V.SUGG.map((s) => V.suggRow(s)).join(""), { icon: "sparkle", right: badge("3", "k-sug") })}
          ${panel("Remembered", `${V.FACTS.slice(0, 2).map(([a, d]) => V.memRow(a, "fact · " + d)).join("")}${V.memRow("game time", "routine · Godot, RovePlay, Discord")}${V.corrRow(V.CORR[0], { compact: true })}`, { icon: "brain", right: `<span class="x-link">Memory →</span>` })}
        </div>
        <div style="display:grid;grid-template-columns:1.2fr 1fr;gap:12px;flex:1;min-height:0">
          ${panel("Mistakes to fix", `${V.mistake()}<div class="vc-li">${I("alert", 13, "t-warn")}<div class="t"><b>“tai pillow” → asked what you meant</b><small>8:40 · no match yet</small></div>${btn("Teach", { sm: true })}</div><div class="x-row" style="margin-top:auto"><span class="x-small">1 more in Activity</span><span class="sp"></span><span class="x-link">Activity →</span></div>`, { icon: "alert", right: badge("3", "warn") })}
          ${panel("Voices", `${V.voiceMini(V.VOICES[0])}${V.voiceMini(V.FAST)}${V.voiceMini(V.VOICES[5])}<span class="x-link" style="margin-top:auto">Voice Studio →</span>`, { icon: "speaker" })}
        </div>
      </div>
    </div></div>`;

  S.v4b = () => `<div style="flex:1;min-height:0;display:flex">
    ${consoleCol({ feed: FEED_B })}
    <div class="x-grow" style="display:flex;flex-direction:column;min-height:0">
      <div style="padding-top:12px">${rTabs("Create")}</div>
      <div class="x-row" style="padding:16px 24px 0;flex:none;gap:10px"><div class="x-grow"><h2 style="font-size:18px;font-weight:650;letter-spacing:-.02em">New command</h2><p class="x-small">Tests run in the console on the left.</p></div>${btn("Test", { icon: "play" })}${btn("Save command", { pri: true, icon: "check" })}</div>
      <div style="flex:1;min-height:0;padding:14px 24px 18px;overflow:hidden" class="vc-ed">
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px">${V.sayBox()}${V.alts({ max: 2, suggest: false })}</div>
        ${V.doBox()}${V.steps({ add: false })}${V.triggers({ cols: 3, noIcon: true })}${V.edMeta()}
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">${panel("Find new commands", V.scanner({ n: 24, title: false }), { icon: "refresh", right: btn("Pause", { sm: true, icon: "pause" }) })}${panel("Make commands by itself", V.selfCreate({ stack: true }), { icon: "sparkle" })}</div>
      </div>
    </div></div>`;

  // =============== Concept 5: Control Room ===============
  const bar5 = () => `<div class="vc-bar">${V.mic(30)}<b style="font-size:17px;font-weight:650;letter-spacing:-.02em">Voice</b>${V.wake()}<span class="sp"></span>${V.svcChips()}${V.micToggle()}</div>`;
  S.v5a = () => `
    ${bar5()}
    <div class="vc-room" style="grid-template-columns:1fr 1fr 1fr 1fr;grid-template-rows:1fr 1fr 1fr">
      ${panel("Last command", `<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;min-height:0"><div class="x-gap8">${V.lastCmd({ reply: true, timing: false, badges: false })}<div class="x-small" style="font-weight:600;color:#a3a3a3;margin-top:2px">Before that</div><div class="vc-li" style="min-height:26px;padding:2px 0"><span class="t-mut">“open rove”</span>${I("fwd", 12, "vc-arrow")}<span class="x-grow x-ell">RovePlay (usual)</span><small>610 ms</small></div><div class="vc-li" style="min-height:26px;padding:2px 0"><span class="t-mut">“volume 30”</span>${I("fwd", 12, "vc-arrow")}<span class="x-grow x-ell">Volume 30%</span><small>390 ms</small></div></div>${V.askCard({ compact: true, hint: false, maxWins: 2 })}</div>`, { icon: "history", style: "grid-column:span 2", xp: true, right: V.tline() })}
      ${panel("Today", `<div class="x-row" style="gap:10px"><b style="font-size:24px;font-weight:650">94%</b><span class="x-small">understood<br>47 commands · 0.53 s</span></div>${V.chart(64)}<div class="x-row" style="margin-top:auto"><span class="vc-tline">Mistakes <b class="t-warn">3</b></span><span class="sp"></span>${btn("Test my voice", { sm: true, icon: "play" })}</div>`, { icon: "activity", xp: true })}
      ${panel("Listening", `<div class="vc-set" style="padding:3px 0"><div><b>whisper turbo · GPU</b><small>fallback base.en · CPU · voice learned 92%</small></div></div><div class="vc-set" style="padding:5px 0"><div><b>Sensitivity</b></div><span style="width:110px">${V.slider(62, "62%")}</span></div><div class="vc-set" style="padding:5px 0"><div><b>Follow-up</b></div><span style="width:110px">${V.slider(40, "8 s")}</span></div><div class="vc-set" style="padding:5px 0"><div><b>Interrupt any time</b></div>${tog(true)}</div><div class="vc-set" style="padding:5px 0"><div><b>Noise cleanup</b></div>${tog(true)}</div>`, { icon: "wave", xp: true })}
      ${panel("Commands", `<div class="x-row" style="gap:6px">${input("Search 268", { cls: "sm", w: 150 })}${chip("Built-in", { count: 216 })}${chip("Mine", { count: 23 })}${chip("Omnex", { count: 26 })}<span class="sp"></span>${btn("New", { sm: true, pri: true, icon: "plus" })}</div>${V.cmdTable(V.CMDS.slice(0, 4), { dense: true, sub: false, cols: ["say", "kind", "used", "last", "on"], w: { kind: 124, last: 96, used: 56 } })}`, { icon: "voice", style: "grid-column:span 2", xp: true })}
      ${panel("Waiting for OK", V.SUGG.slice(0, 3).map((s) => `<div class="vc-li"><div class="t"><b><span class="vc-say">${V.say(s.say)}</span></b><small>${s.why}</small></div>${btn("OK", { sm: true, pri: true })}</div>`).join(""), { icon: "sparkle", xp: true, right: badge("3", "k-sug") })}
      ${panel("Voices", `${V.voiceMini(V.VOICES[0])}${V.voiceMini(V.FAST)}${V.voiceMini(V.VOICES[1])}<span class="x-link">+9 characters · Voice Studio →</span>`, { icon: "speaker", xp: true })}
      ${panel("Memory", `${V.memRow(V.FACTS[0][0], "fact")}${V.memRow("game time", "routine")}${V.corrRow(V.CORR[0], { compact: true })}`, { icon: "brain", xp: true, right: `<span class="x-small">15</span>` })}
      ${panel("Activity", `${V.histTable({ max: 3, wT: 62, wMs: 44 })}${V.mistake({ line: true })}`, { icon: "activity", style: "grid-column:span 2", xp: true })}
      ${panel("Rules", `${V.riskRows({ max: 4, noToggle: true }).replace(/padding:7px 0/g, "padding:4px 0")}<div class="x-small" style="padding-top:2px">${I("lock", 11)} No EverBetter · no purchases · this PC only</div>`, { icon: "shield", xp: true })}
    </div>`;

  S.v5b = () => `
    ${bar5()}
    <div class="vc-room" style="grid-template-columns:1fr 1fr 372px;grid-template-rows:1fr auto">
      ${panel("Commands", `<div class="x-row" style="gap:6px">${input("Search 268 commands", { cls: "sm grow" })}${sel("Group: All", { cls: "sm", icon: "tag" })}${btn("New", { sm: true, pri: true, icon: "plus" })}</div><div class="x-row" style="gap:6px">${V.kindChips("all")}</div><div class="x-card" style="overflow:hidden">${V.cmdTable(V.CMDS.slice(0, 11), { sel: 2, dense: true, cols: ["say", "kind", "used", "last", "test", "on"], w: { kind: 124, last: 120, used: 56 } })}</div>`, { icon: "voice", style: "grid-column:span 2", xp: true, right: `<span class="x-small">sorted by most used</span>` })}
      <div class="vc-p" style="grid-row:span 2">
        <div class="vc-ph">${I("edit", 13)}Edit command<span class="r">${badge("Made by me", "k-me")}</span></div>
        <div class="vc-pb vc-ed" style="gap:10px">${V.sayBox()}${V.doBox()}${V.steps({ add: false, compact: true })}${V.alts({ max: 2, suggest: false })}
          <div class="vc-box"><label>Also run it by</label><div class="vc-trig">${[["kbd", "Shortcut · Ctrl Alt Y", true], ["cal", "Schedule · off", false], ["bolt", "Event · off", false]].map(([ic, t, on]) => `<div class="vc-tr ${on ? "on" : ""}" style="padding:6px 10px">${J(ic, 14)}<div><b>${t}</b></div>${tog(on)}</div>`).join("")}</div></div>
          ${V.edMeta()}${V.testResult({ short: true })}
          <div class="x-row" style="margin-top:auto">${btn("Test", { sm: true, icon: "play" })}<span class="sp"></span>${btn("Cancel", { sm: true, ghost: true })}${btn("Save", { sm: true, pri: true, icon: "check" })}</div>
        </div>
      </div>
      ${panel("Find new commands", V.scanner({ n: 30, title: false }), { icon: "refresh", xp: true })}
      ${panel("Make commands by itself", V.selfCreate({ stack: true }), { icon: "sparkle", xp: true })}
    </div>`;

  window.SCREENS = S;
})();
