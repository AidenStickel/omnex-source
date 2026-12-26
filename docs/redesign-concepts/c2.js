// Concept 2 "Linear Pro": compact sidebar (Inbox, Favorites, collapsible sections) + a thin breadcrumb bar +
// master-detail pages: list | detail | properties. Every page and action has a shortcut (G then a letter, Ctrl K).
(() => {
  const X = window.RC;
  const { ic, btn, ib, chip, tag, tog, cb, rad, kbd, seg, av, pi, meter, dot, logo, pic, MAPS, CHATS, SESSIONS, STEPS, DIFF, AIS, VOICE, SETTINGS_GROUPS, CHAT } = X;
  const SECS = MAPS[2].filter((g) => !["Top", "Bottom"].includes(g.g));
  const FAV = ["AI Chat", "Code", "Voice", "Weekly report"];
  const st = (tone) => `<span class="st ${tone}"></span>`;

  const side = (page) => {
    const cur = SECS.find((g) => g.p.includes(page));
    const it = (p, extra = "") => `<div class="s2-it ${p === page ? "on" : ""}">${pic(p, 15)}<span>${p}</span>${extra}</div>`;
    return `<aside class="s2">
      <div class="s2-ws">${logo(18)}<span>Omnex</span>${ic("chevD", 12, "dim")}<span class="sp"></span>${ib("search", { s: 15 })}${ib("edit", { s: 15 })}</div>
      <div style="height:6px"></div>
      ${it("Inbox", `<em class="n">3</em>`)}
      <div class="s2-sec">${ic("chevD", 11)}Favorites</div>
      ${FAV.map((p) => it(p)).join("")}
      <div class="s2-sec">${ic("chevD", 11)}Workspace</div>
      ${SECS.map((g) => (g === cur ? `<div class="s2-sec c" style="color:var(--muted)">${ic("chevD", 11)}${g.g}</div>${g.p.map((p) => it(p)).join("")}` : `<div class="s2-sec c">${ic("chevR", 11)}${g.g}<span class="sp"></span><em style="font-style:normal;font-weight:400">${g.p.length}</em></div>`)).join("")}
      <div class="s2-bot">
        <div class="s2-it ${page === "Settings" ? "on" : ""}">${ic("settings", 15)}<span>Settings</span><em>G S</em></div>
        <div class="s2-it">${av("A", 18)}<span>Alex · Main account</span><em>${ic("bell", 13)}</em></div>
      </div>
    </aside>`;
  };
  const bar = (crumbs, views = "", right = "") => `<div class="bar"><span class="crumb">${crumbs.map((c, i) => (i === crumbs.length - 1 ? `<b>${c}</b>` : `${c}${ic("chevR", 11)}`)).join("")}</span>${views ? `<span class="views">${views}</span>` : ""}<span class="sp"></span>${right}</div>`;
  const views = (arr, on = 0) => arr.map(([t, n], i) => `<span class="${i === on ? "on" : ""}">${t}${n ? `<em>${n}</em>` : ""}</span>`).join("");
  const filt = () => btn("Filter", { icon: "filter", ghost: true }) + btn("Display", { icon: "sliders", ghost: true });
  const prop = (k, v) => `<div class="pr"><span>${k}</span><span>${v}</span></div>`;
  const page = (s, m) => `${s}<main class="main">${m}</main>`;
  const S = {};

  // ---- Overview: everything as one triage list ----
  const ITEMS = [
    { g: "Needs you", n: 4, rows: [
      ["warn", "CODE-38", "Phone AI download screen", "Code", "12 min", "codex-cli", true],
      ["warn", "AUTO-12", "Usage meter refactor plan", "Queue", "40 min", "claude-cli"],
      ["warn", "VOIC-03", "3 voice commands waiting for your OK", "Voice", "1 h", null],
      ["warn", "LIM-02", "Gemini daily limit at 64%", "Limits", "2 h", "gemini"]] },
    { g: "Running", n: 3, rows: [
      ["run", "CODE-41", "Companion wake word setting", "Code", "6 min", "claude-cli"],
      ["run", "AUTO-14", "Summarize Slack #design", "Autopilot", "2 min", "anthropic"],
      ["run", "DL-09", "qwen3.5:4b · 62% · 55 s left", "Downloads", "now", "ollama"]] },
    { g: "Done today", n: 7, rows: [
      ["ok", "CODE-37", "Fix Arrange menu drag", "Code", "3 h", "claude-cli"],
      ["ok", "REP-52", "Weekly report is ready", "Report", "6 h", null],
      ["ok", "AUTO-11", "Nightly backup to the server", "Schedule", "3:00 AM", null],
      ["ok", "DL-08", "nomic-embed-text ready", "Downloads", "10:31 AM", "ollama"]] },
  ];
  S.home = () => page(side("Overview"), `
    ${bar(["Work", "Overview"], views([["Needs you", 4], ["Running", 3], ["Done today", 7], ["All"]]), filt() + btn("New chat", { pri: true, icon: "plus", kbd: "C" }))}
    <div class="md">
      <div class="list">${ITEMS.map((g) => `<div class="lh">${g.g}<em>${g.n}</em></div>${g.rows.map(([tone, key, t, where, when, ai, on]) => `<div class="lr ${on ? "on" : ""}">${st(tone)}<span class="key">${key}</span><span class="t">${t}</span>${ai ? pi(ai, 16) : ""}<small>${when}</small></div>`).join("")}`).join("")}</div>
      <div class="det">
        <div class="det-h"><span class="key">CODE-38 · Code · omnex-source</span><h1>Phone AI download screen</h1><p>Codex finished the screen and asks before it changes the phone's build settings.</p></div>
        <div class="det-b">
          <div class="box perm">${ic("alert", 16)}<div class="grow"><b>Codex wants to edit a file outside the worktree</b><code>mobile/android/app/build.gradle · +3 −1</code></div>${btn("Deny", { sm: true })}${btn("Allow once", { sm: true, pri: true })}</div>
          <div class="sec2">Summary</div>
          <div style="font-size:13.5px;line-height:1.6">Added a Downloads screen to Omnex Mobile: current item with a progress line, Up next, and a Pause all button. It reads the same queue as the desktop bar through the sync server.</div>
          <div class="sec2">Activity</div>
          ${[["edit", "Edited", "mobile/src/screens/Downloads.tsx", "+168"], ["edit", "Edited", "mobile/src/lib/queue.ts", "+44 −40"], ["terminal", "Ran", "npm test -- downloads", "18 passed"], ["alert", "Asked", "build.gradle change", "waiting 12 min"]].map(([i, a, f, d]) => `<div class="act">${ic(i, 13)}<span>${a}</span><code>${f}</code><span class="d ${d.includes("passed") ? "ok" : ""}">${d}</span></div>`).join("")}
          <div class="sec2">Today in Omnex</div>
          <div class="vstat"><div><b>1.2k</b><small>AI requests this month</small></div><div><b>$18.40</b><small>of $40 budget</small></div><div><b>46%</b><small>answered by local AI</small></div></div>
        </div>
        <div class="comp"><div class="ph2">Reply to Codex…  It reads this before it goes on</div><div class="row">${btn("Ask", { sm: true, caret: true })}${btn("Codex", { sm: true, caret: true, icon: "code" })}<span class="sp"></span><span class="dim" style="font-size:11.5px">Ctrl Enter to send</span><span class="send">${ic("send", 14)}</span></div></div>
      </div>
      <div class="props">
        <div class="pr-h">Properties</div>
        ${prop("Status", `${st("warn")} Needs you`)}${prop("Agent", `${pi("codex-cli", 15)} Codex`)}${prop("Model", "GPT-5.5 · high")}${prop("Place", "omnex-source")}${prop("Branch", `<span class="mono" style="font-size:11.5px">phone-dl-screen</span>`)}${prop("Mode", "Ask before edits")}${prop("Changes", `<span style="color:var(--ok)">+212</span> <span style="color:var(--bad)">−40</span>`)}
        <div class="pr-h">Your AIs</div>
        ${AIS.map((a) => `<div class="pr"><span>${a.n.replace("Local · ", "")}</span><span style="gap:8px">${meter(a.pct, a.tone).replace('class="mt', 'style="flex:1" class="mt')}<small class="dim num">${a.pct}%</small></span></div>`).join("")}
        <div class="pr-h">Shortcuts</div>
        ${[["Open", "Enter"], ["Allow", "A"], ["Next item", "J"], ["Previous", "K"], ["Go to Code", "G D"]].map(([a, k]) => `<div class="sc"><span>${a}</span>${kbd(k)}</div>`).join("")}
      </div>
    </div>`);

  S.chat = () => page(side("AI Chat"), `
    ${bar(["Work", "AI Chat"], views([["All chats", 812], ["Claude"], ["ChatGPT"], ["Gemini"], ["Local"]]), filt() + btn("New chat", { pri: true, icon: "plus", kbd: "C" }))}
    <div class="md">
      <div class="list">
        <div class="lh">Today<em>4</em></div>${CHATS.slice(0, 4).map((c, i) => `<div class="lr ${i === 0 ? "on" : ""}">${pi(c.ai, 16)}<span class="t">${c.t}</span><small>${c.when}</small></div>`).join("")}
        <div class="lh">Yesterday<em>2</em></div>${CHATS.slice(4, 6).map((c) => `<div class="lr">${pi(c.ai, 16)}<span class="t">${c.t}</span><small>${c.m}</small></div>`).join("")}
        <div class="lh">This week<em>3</em></div>${CHATS.slice(6, 9).map((c) => `<div class="lr">${pi(c.ai, 16)}<span class="t">${c.t}</span><small>${c.when}</small></div>`).join("")}
        <div class="lh">Projects<em>5</em></div>${["Omnex 6.0 plan", "NestEgg Finance", "Spring trip"].map((p) => `<div class="lr">${ic("projects", 14, "dim")}<span class="t">${p}</span></div>`).join("")}
      </div>
      <div class="det">
        <div class="det-h" style="padding-bottom:4px"><span class="key">CHAT-812 · Claude · Opus 5.5</span><h1>${CHAT.title}</h1></div>
        <div class="det-b" style="gap:0">
          <div class="msg">${av("A", 26)}<div class="who">Alex<small>10:58 AM</small></div><div class="tx">${CHAT.u1}</div></div>
          <div class="msg">${pi("anthropic", 26)}<div class="who">Claude<small>Opus 5.5 · 2.1 s</small></div><div class="tx">${CHAT.a1}${X.chatTable()}${CHAT.a1b}<div style="margin-top:8px">${X.toolLine()}</div></div></div>
          <div class="msg">${av("A", 26)}<div class="who">Alex<small>11:01 AM</small></div><div class="tx">${CHAT.u2}</div></div>
          <div class="msg" style="border:0">${pi("anthropic", 26)}<div class="who">Claude<small>Opus 5.5 · 0.9 s</small></div><div class="tx">${CHAT.a2}</div></div>
        </div>
        <div class="comp"><div class="ph2">Reply…  Type / for commands, @ for files</div><div class="row">${btn("Smart pick · Opus 5.5", { sm: true, caret: true, icon: "star" })}${btn("Web", { sm: true, icon: "globe" })}${ib("attach", { s: 15 })}<span class="sp"></span><span class="dim" style="font-size:11.5px">Enter to send</span><span class="send">${ic("send", 14)}</span></div></div>
      </div>
      <div class="props">
        <div class="pr-h">Chat</div>
        ${prop("AI", `${pi("anthropic", 15)} Claude`)}${prop("Model", "Opus 5.5")}${prop("Account", "Main account")}${prop("Project", "None")}${prop("Started", "Today 10:58 AM")}
        <div class="pr-h">This chat</div>
        ${prop("Tokens", "18.4k")}${prop("Cost", "$0.00 · in plan")}${prop("Memory", "About you · on")}${prop("Files", "None")}
        <div class="pr-h">Claude limits</div>
        <div class="pr"><span>5 h window</span><span style="gap:8px">${meter(38).replace('class="mt', 'style="flex:1" class="mt')}<small class="dim">38%</small></span></div>
        <div class="pr"><span>Week</span><span style="gap:8px">${meter(61).replace('class="mt', 'style="flex:1" class="mt')}<small class="dim">61%</small></span></div>
        <div class="pr-h">Shortcuts</div>
        ${[["New chat", "C"], ["Switch AI", "Ctrl M"], ["Search chats", "/"], ["Compare in Multi-AI", "Ctrl Shift M"]].map(([a, k]) => `<div class="sc"><span>${a}</span>${kbd(k)}</div>`).join("")}
      </div>
    </div>`);

  S.code = () => page(side("Code"), `
    ${bar(["Work", "Code", "Omnex"], views([["Sessions", 5], ["Environments", 4], ["Pull requests", 2]]), filt() + btn("New session", { pri: true, icon: "plus", kbd: "C" }))}
    <div class="md">
      <div class="list">
        ${[["Running", ["run"]], ["Needs you", ["warn"]], ["Done", ["ok"]], ["Paused", ["mut"]]].map(([g, tones]) => { const rows = SESSIONS.filter((s) => tones.includes(s.tone)); return `<div class="lh">${g}<em>${rows.length}</em></div>${rows.map((s, i) => `<div class="lr ${s.tone === "run" ? "on" : ""}">${st(s.tone)}<span class="key">OMX-${214 - SESSIONS.indexOf(s)}</span><span class="t">${s.t}</span>${pi(s.agent === "Codex" ? "codex-cli" : "claude-cli", 16)}<small>${s.when}</small></div>`).join("")}`; }).join("")}
        <div class="lh">Environments<em>4</em></div>
        ${X.ENVS.map(([n, c]) => `<div class="lr">${ic("laptop", 14, "dim")}<span class="t">${n}</span><small>${c} session${c > 1 ? "s" : ""}</small></div>`).join("")}
      </div>
      <div class="det">
        <div class="det-h" style="padding-bottom:8px"><span class="key">OMX-214 · Claude Code · Omnex</span><h1>Companion wake word setting</h1></div>
        <div class="tabs2" style="padding:0 30px">${["Transcript", "Changes 4", "Terminal", "Run", "Files"].map((t, i) => `<span class="${i === 0 ? "on" : ""}">${t.replace(/ (\d)/, " <em>$1</em>")}</span>`).join("")}</div>
        <div class="det-b" style="padding-top:12px">
          <div class="msg" style="padding-top:0">${av("A", 26)}<div class="who">Alex<small>6 min ago</small></div><div class="tx">Add a setting so the mic stays on for the companion wake word.</div></div>
          <div style="font-size:13.5px">I'll add an <code>alwaysListen</code> setting, wire it into the listener, and show it under How to call it.</div>
          <div>${STEPS.map(([i, a, f, d]) => `<div class="act">${ic(i, 13)}<span>${a}</span><code>${f}</code><span class="d ${d.includes("passed") ? "ok" : ""}">${d}</span></div>`).join("")}</div>
          <div class="diff"><div class="fh">${ic("page", 12)}src/components/companion/HomeParts.tsx<span class="sp"></span><span style="color:var(--ok)">+38</span><span style="color:var(--bad)">−4</span></div>${DIFF.slice(0, 7).map(([k, n, t]) => `<div class="dl ${k}"><i>${n}</i>${t.replace(/</g, "&lt;")}</div>`).join("")}</div>
          <div class="box perm">${ic("terminal", 16)}<div class="grow"><b>Claude Code wants to run a command</b><code>git commit -m "Companion: Always listen for my wake word"</code></div>${btn("Deny", { sm: true, kbd: "D" })}${btn("Allow", { sm: true, pri: true, kbd: "A" })}</div>
        </div>
        <div class="comp"><div class="ph2">Ask Claude Code to change something… @ for files</div><div class="row">${btn("Ask", { sm: true, caret: true })}${btn("Smart pick · Opus 5.5", { sm: true, caret: true, icon: "star" })}${btn("High", { sm: true })}<span class="sp"></span><span class="send">${ic("send", 14)}</span></div></div>
      </div>
      <div class="props">
        <div class="pr-h">Session</div>
        ${prop("Status", `${st("run")} Running · 6 min`)}${prop("Agent", `${pi("claude-cli", 15)} Claude Code`)}${prop("Model", "Smart · Opus 5.5")}${prop("Effort", "High")}${prop("Mode", "Ask")}${prop("Account", "Main account")}
        <div class="pr-h">Git</div>
        ${prop("Branch", `<span class="mono" style="font-size:11px">companion-part1d-chat</span>`)}${prop("Worktree", "Yes · .omnex/worktrees")}${prop("Changes", `<span style="color:var(--ok)">+65</span> <span style="color:var(--bad)">−11</span> · 3 files`)}${prop("Tests", `<span style="color:var(--ok)">321 passed</span>`)}
        <div class="pr-h">Shortcuts</div>
        ${[["Allow", "A"], ["Deny", "D"], ["Terminal", "Ctrl `"], ["Changes", "G C"], ["Stop turn", "Esc"]].map(([a, k]) => `<div class="sc"><span>${a}</span>${kbd(k)}</div>`).join("")}
      </div>
    </div>`);

  S.voice = () => page(side("Voice"), `
    ${bar(["Voice", "Voice"], views([["Commands", 268], ["Waiting", 3], ["Activity", 47], ["Voices", 12], ["Listening"]]), `${chip("Listening for “Hey Omnex”", { dot: "ok" })}` + filt() + btn("New command", { pri: true, icon: "plus", kbd: "C" }))}
    <div class="md">
      <div class="list">
        <div class="lh">Waiting for your OK<em>3</em></div>
        ${VOICE.waiting.map(([c, w]) => `<div class="lr">${st("warn")}<span class="t">“${c}”</span><small>${w}</small></div>`).join("")}
        <div class="lh">Most used<em>265</em></div>
        ${VOICE.cmds.filter((r) => r[2] !== "Waiting").map(([c, d, by, n], i) => `<div class="lr ${c === "morning brief" ? "on" : ""}">${ic("voice", 14, "dim")}<span class="t">“${c}”</span>${tag(by, by === "You" ? "acc" : "")}<small class="num" style="width:40px;text-align:right">${n}</small></div>`).join("")}
        ${[["show my downloads", "Built in", "24"], ["mute the companion", "You", "19"], ["start dictation", "Built in", "17"]].map(([c, by, n]) => `<div class="lr">${ic("voice", 14, "dim")}<span class="t">“${c}”</span>${tag(by, by === "You" ? "acc" : "")}<small class="num" style="width:40px;text-align:right">${n}</small></div>`).join("")}
      </div>
      <div class="det">
        <div class="det-h"><span class="key">VOIC-118 · made by you</span><h1>“morning brief”</h1><p>Reads the briefing, today's calendar and the weather, then asks what to start with.</p></div>
        <div class="det-b">
          <div class="row">${btn("Test it", { icon: "play", pri: true, kbd: "T" })}${btn("Edit steps", { icon: "edit" })}${btn("Duplicate", { icon: "copy", ghost: true })}</div>
          <div class="sec2">Also answers to</div>
          <div class="row" style="flex-wrap:wrap">${["good morning", "brief me", "what's today look like", "start my day"].map((p) => chip(`“${p}”`)).join("")}</div>
          <div class="sec2">Steps</div>
          <div class="box" style="padding:4px 14px">${[["sparkle", "Read the Overview briefing aloud"], ["cal", "Read today's calendar"], ["sun", "Say the weather for your city"], ["chat", "Ask: “What should I start with?” and keep listening 8 s"]].map(([i, t], k) => `<div class="act" style="${k === 3 ? "border:0" : ""}"><span class="dim num" style="width:14px">${k + 1}</span>${ic(i, 13)}<span style="color:var(--text)">${t}</span></div>`).join("")}</div>
          <div class="sec2">Last 5 runs</div>
          <div class="vstat"><div><b>180 ms</b><small>heard</small></div><div><b>40 ms</b><small>understood</small></div><div><b>97%</b><small>success · 40 runs</small></div></div>
          <div>${[["Today 8:02 AM", "Done · 310 ms", "ok"], ["Yesterday 7:55 AM", "Done · 298 ms", "ok"], ["Wed 8:10 AM", "Asked again: “brief or full?”", "warn"], ["Tue 7:48 AM", "Done · 344 ms", "ok"]].map(([w, r, t]) => `<div class="act">${dot(t)}<span style="width:130px">${w}</span><span style="color:var(--text)">${r}</span></div>`).join("")}</div>
        </div>
      </div>
      <div class="props">
        <div class="pr-h">Command</div>
        ${prop("Made by", "You")}${prop("Uses", "40 this week")}${prop("Last run", "Today 8:02 AM")}${prop("Ask first", "No")}${prop("Works in", "Everywhere")}${prop("Voice", "British Assistant")}
        <div class="pr-h">Listening</div>
        ${prop("Wake word", "“Hey Omnex”")}${prop("Speech", `${dot("ok")} :8081 · GPU`)}${prop("Home AI", `${dot("ok")} :1234`)}
        <div class="pr-h">Shortcuts</div>
        ${[["Test", "T"], ["Approve waiting", "A"], ["Push to talk", "Ctrl Space"], ["Go to Voice", "G V"]].map(([a, k]) => `<div class="sc"><span>${a}</span>${kbd(k)}</div>`).join("")}
      </div>
    </div>`);

  S.companion = () => page(side("Companion"), `
    ${bar(["Voice", "Companion"], "", `<span class="b">${tog(true)}<span>Companion on</span></span>` + btn("What's new", { ghost: true }) + btn("Test it", { pri: true, icon: "play", kbd: "T" }))}
    <div class="tabs2">${X.CP_TABS.map(([t, n], i) => `<span class="${i === 0 ? "on" : ""}">${t}${n ? `<em>${n}</em>` : ""}</span>`).join("")}<span class="sp"></span><span class="dim" style="font-size:12px">${X.CP_SUB}</span></div>
    <div class="cpw">${X.companionGrid()}</div>`);

  S.settings = () => {
    const th = [["Graphite", true, ["#0b0b0d", "#151518", "#7466ff"]], ["Snow", false, ["#f6f6f8", "#ffffff", "#5b50e8"]], ["Ink", false, ["#080c12", "#111823", "#3d8bff"]]];
    const nav = [["Account", ["Profile", "Accounts", "Notifications"]], ["App", ["General", "Appearance", "Keyboard", "Sidebar", "Live sync", "Privacy & spending"]], ["System", ["Updates & about", "Data", "Developer", "Advanced"]]];
    return `<aside class="sn"><div class="s2-it" style="margin-bottom:8px">${ic("back", 14)}<span>Back to Omnex</span><em>Esc</em></div>${nav.map(([g, items]) => `<div class="s2-sec">${g}</div>${items.map((t) => `<div class="s2-it ${t === "Appearance" ? "on" : ""}"><span>${t}</span></div>`).join("")}`).join("")}</aside>
    <main class="main">${bar(["Settings", "Appearance"], "", `<span class="sel" style="width:220px;height:28px">${ic("search", 13, "dim")}<span class="dim">Find a setting</span><span class="sp"></span>${kbd("/")}</span>`)}
      <div class="sgrid"><div class="sform">
        <h1>Appearance</h1><p>How Omnex looks on this computer. Synced to your other devices.</p>
        <div class="sgt">Theme</div>
        <div class="thm">${th.map(([n, on, c]) => `<div class="thc ${on ? "on" : ""}"><div class="pv"><i style="width:28%;background:${c[0]}"></i><i style="flex:1;background:${c[1]};position:relative;display:block"><b style="position:absolute;left:10px;top:12px;width:44%;height:5px;border-radius:3px;background:${c[2]}"></b>${[26, 38, 50, 62].map((y) => `<b style="position:absolute;left:10px;top:${y}px;width:${70 - y / 2}%;height:4px;border-radius:3px;background:${n === "Snow" ? "#dcdce2" : "#2c2c33"}"></b>`).join("")}</i></div><span>${rad(on)}${n}</span></div>`).join("")}</div>
        <div class="sgt">Interface</div>
        <div class="sgrp">
          <div class="srow"><div class="grow"><b>Density</b><small>Compact fits about 30% more rows</small></div>${seg(["Compact", "Comfortable"], "Compact", "sm")}</div>
          <div class="srow"><div class="grow"><b>Show properties panel</b><small>The right column on list pages</small></div>${tog(true)}</div>
          <div class="srow"><div class="grow"><b>Show shortcut hints</b><small>Small key labels next to actions</small></div>${tog(true)}</div>
          <div class="srow"><div class="grow"><b>Font size</b></div>${seg(["12", "13", "14", "15"], "13", "sm")}</div>
          <div class="srow"><div class="grow"><b>Pointer on buttons</b><small>Hand cursor on clickable rows</small></div>${tog(false)}</div>
        </div>
        <div class="sgt">Sidebar</div>
        <div class="sgrp">
          <div class="srow"><div class="grow"><b>Favorites</b><small>AI Chat, Code, Voice, Weekly report</small></div>${btn("Customize", { sm: true, kbd: "G M" })}</div>
          <div class="srow"><div class="grow"><b>Show counts</b><small>Inbox and section totals</small></div>${tog(true)}</div>
        </div>
      </div>
      <div class="pv2"><div class="sgt">Preview · Compact</div>
        <div class="pv2-box"><div class="lh">Running<em>2</em></div>
          ${[["run", "OMX-214", "Companion wake word setting", "now"], ["run", "AUTO-14", "Summarize Slack #design", "2 min"]].map(([t, k, n, w]) => `<div class="lr">${st(t)}<span class="key">${k}</span><span class="t">${n}</span><small>${w}</small></div>`).join("")}
          <div class="lh">Needs you<em>2</em></div>
          ${[["warn", "OMX-213", "Phone AI download screen", "12 min"], ["warn", "VOIC-03", "3 voice commands waiting", "1 h"]].map(([t, k, n, w]) => `<div class="lr">${st(t)}<span class="key">${k}</span><span class="t">${n}</span><small>${w}</small></div>`).join("")}
          <div class="lh">Done<em>3</em></div>
          ${[["ok", "OMX-212", "Fix Arrange menu drag", "3 h"], ["ok", "REP-52", "Weekly report is ready", "6 h"], ["ok", "DL-08", "nomic-embed-text ready", "10:31"]].map(([t, k, n, w]) => `<div class="lr">${st(t)}<span class="key">${k}</span><span class="t">${n}</span><small>${w}</small></div>`).join("")}
        </div>
        <p class="dim" style="font-size:12px;margin-top:8px">Changes apply as you pick them. Esc goes back.</p>
      </div></div>
    </main>`;
  };

  S.map = () => {
    const shortcut = { "Overview": "G O", "AI Chat": "G C", "Code": "G D", "Voice": "G V", "Inbox": "G I", "History": "G H", "Projects": "G P", "Notes": "G N", "Settings": "G S", "Downloads": "G L", "Weekly report": "G R", "Companion": "G A", "Library": "G B", "Queue & autopilot": "G Q", "Limits & resets": "G U" };
    const cols = [[MAPS[2][0], MAPS[2][1], MAPS[2][2]], [MAPS[2][3], MAPS[2][4], MAPS[2][5]], [MAPS[2][6], MAPS[2][7], MAPS[2][8]]];
    return `<aside class="sn"><div class="s2-it" style="margin-bottom:8px">${ic("back", 14)}<span>Back to Omnex</span><em>Esc</em></div>${[["Account", ["Profile", "Accounts", "Notifications"]], ["App", ["General", "Appearance", "Keyboard", "Sidebar", "Live sync", "Privacy & spending"]], ["System", ["Updates & about", "Data", "Developer", "Advanced"]]].map(([g, items]) => `<div class="s2-sec">${g}</div>${items.map((t) => `<div class="s2-it ${t === "Sidebar" ? "on" : ""}"><span>${t}</span></div>`).join("")}`).join("")}</aside>
    <main class="main">${bar(["Settings", "Sidebar"], views([["All 41 pages"], ["Favorites", 4], ["Hidden", 0]]), btn("Reset to default", { ghost: true }) + btn("Done", { pri: true }))}
      <div style="padding:14px 22px 0;color:var(--muted);font-size:12.5px">Drag to reorder. ${ic("star", 12)} adds a page to Favorites. Sections fold in the sidebar. Every page also opens from Ctrl K or its shortcut.</div>
      <div class="cust">${cols.map((col) => `<div class="col" style="gap:14px">${col.map((g) => `<div class="cg"><div class="cg-h">${ic("chevD", 11)}${g.g === "Top" ? "Top of the sidebar" : g.g === "Bottom" ? "Bottom of the sidebar" : g.g}<span class="sp"></span><em style="font-style:normal;font-weight:400;color:var(--dim)">${g.p.length}</em></div>${g.p.map((p) => `<div class="cr"><span class="grip">${ic("menu", 12)}</span>${pic(p, 14)}<span class="grow">${p}</span>${shortcut[p] ? kbd(shortcut[p]) : ""}<span class="star ${FAV.includes(p) ? "on" : ""}">${ic("star", 13)}</span></div>`).join("")}</div>`).join("")}</div>`).join("")}</div>
      <div class="kb">
        <div class="kb-t"><b>Or never touch the sidebar</b><p>Ctrl K opens the command menu. Type a few letters of any page, chat, setting or command. G then a letter jumps straight to a page.</p><div class="row" style="margin-top:10px;gap:6px">${kbd("Ctrl K")}<span class="dim">command menu</span>${kbd("G C")}<span class="dim">AI Chat</span>${kbd("G D")}<span class="dim">Code</span>${kbd("G V")}<span class="dim">Voice</span></div></div>
        <div class="pal"><div class="pal-in">${ic("search", 14, "dim")}<span>voi</span><i class="caret"></i><span class="sp"></span>${kbd("Esc")}</div>
          ${[["Voice", "Go to page", "G V", true], ["Voice Studio", "Go to page", ""], ["Companion", "Go to page · Voice", "G A"], ["Voice control settings", "Settings · General", ""]].map(([t, d, k, on]) => `<div class="pal-r ${on ? "on" : ""}">${pic(t.startsWith("Voice control") ? "Settings" : t, 14)}<span>${t}</span><small>${d}</small><span class="sp"></span>${k ? kbd(k) : ""}</div>`).join("")}</div>
      </div>
    </main>`;
  };

  window.CONCEPTS = window.CONCEPTS || {};
  window.CONCEPTS[2] = { cls: "k2", themes: ["graphite", "snow", "ink"], screens: S, get: "Installs" };
})();
