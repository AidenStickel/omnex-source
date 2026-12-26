// Concept 4 "Notion Workspace": a collapsible page tree (each group is a parent page with its pages nested under
// it) + document-canvas pages: cover, icon, title, properties, then blocks. Settings open as a window over the page.
(() => {
  const X = window.RC;
  const { ic, btn, ib, chip, tog, cb, rad, kbd, seg, av, pi, meter, dot, logo, pic, MAPS, CHATS, SESSIONS, STEPS, DIFF, AIS, VOICE, CHAT } = X;
  const G = MAPS[4];
  const WS = G.slice(0, 7), BTS = G.slice(7);
  const tg = (t, c = "") => `<span class="tg4 ${c}">${t}</span>`;

  const side = (page) => {
    const node = (g) => {
      const open = g.p.includes(page);
      const parentOn = g.p[0] === page;
      const head = `<div class="s4-it ${parentOn ? "on" : ""}"><span class="tw">${ic(open ? "chevD" : "chevR", 11)}</span>${pic(g.p[0], 15)}<span>${g.g}</span></div>`;
      return head + (open ? g.p.slice(1).map((p) => `<div class="s4-it ${p === page ? "on" : ""}" style="padding-left:30px"><span class="tw">${ic("chevR", 10)}</span>${pic(p, 14)}<span>${p}</span></div>`).join("") : "");
    };
    return `<aside class="s4">
      <div class="s4-ws"><span class="sq">A</span><span>Alex's Omnex</span>${ic("chevsUD", 12, "dim")}<span class="sp"></span>${ib("edit", { s: 15, t: "New page" })}</div>
      <div class="s4-it">${ic("search", 15)}<span>Search</span><em>Ctrl K</em></div>
      <div class="s4-it ${page === "Overview" ? "" : ""}">${ic("home", 15)}<span>Home</span></div>
      <div class="s4-it">${ic("inbox", 15)}<span>Inbox</span><em>3</em></div>
      <div class="s4-sec">Favorites</div>
      <div class="s4-it"><span class="tw"></span>${ic("chat", 15)}<span>AI Chat</span></div>
      <div class="s4-it"><span class="tw"></span>${ic("flag", 15)}<span>Weekly report</span></div>
      <div class="s4-it"><span class="tw"></span>${ic("docs", 15)}<span>Omnex 6.0 plan</span></div>
      <div class="s4-sec">Workspace</div>
      ${WS.map(node).join("")}
      <div class="s4-sec">Behind the scenes</div>
      ${BTS.map(node).join("")}
      <div class="s4-bot"><div class="s4-it">${ic("plus", 15)}<span>New page</span></div></div>
    </aside>`;
  };
  const top = (crumbs, right = "") => `<div class="tb4">${crumbs.map((c, i) => `<span class="cr ${i === crumbs.length - 1 ? "l" : ""}">${c}</span>`).join('<span class="sl">/</span>')}<span class="sp"></span>${right || `<span class="tx">Edited just now</span><span class="tx">Share</span>${ib("star", { s: 15 })}${ib("more", { s: 15 })}`}</div>`;
  const p4 = (icon, k, v) => `<div class="p4"><span>${ic(icon, 14)}${k}</span><span>${v}</span></div>`;
  const page = (s, m) => `${s}<main class="main">${m}</main>`;
  const S = {};

  S.home = () => page(side("Overview"), `
    ${top([`${ic("overview", 14)} Overview`])}
    <div class="canvas">
      <div class="cover sm"></div>
      <div class="doc wide">
        <div class="picon">${ic("sun", 36)}</div>
        <h1 class="pt">Good morning, Alex</h1>
        <div class="row mut" style="gap:14px;font-size:13.5px">${ic("cal", 14)}Friday, December 26 ${ic("refresh", 14)} Updated 1 min ago</div>
        <div class="callout" style="margin-top:14px"><span class="ci">${ic("sparkle", 18)}</span><div><b>3 tasks finished overnight.</b> The weekly report is ready, Slack #design is summarized and Fix Arrange menu drag passed its tests. <span class="acc">One coding session needs you.</span></div></div>
        <div class="h3" style="margin-top:18px">${ic("listv", 16, "dim")}Running and waiting</div>
        <div class="vt"><span class="on">${ic("listv", 14)}Table</span><span>${ic("grid", 14)}Board</span><span>${ic("cal", 14)}Timeline</span><span class="sp"></span><span>${ic("filter", 14)}</span><span>${ic("sort", 14)}</span></div>
        <table class="db"><tr><th>${ic("page", 13)}Name</th><th>${ic("tag", 13)}Type</th><th>${ic("target", 13)}Status</th><th>${ic("bot", 13)}Who</th><th>${ic("history", 13)}When</th></tr>
          ${[["Phone AI download screen", tg("Code", "blue"), tg("Needs you", "yellow"), `${pi("codex-cli", 16)} Codex`, "12 min ago"],
             ["Companion wake word setting", tg("Code", "blue"), tg("Running", "purple"), `${pi("claude-cli", 16)} Claude Code`, "6 min"],
             ["Summarize Slack #design", tg("Autopilot", "orange"), tg("Running", "purple"), `${pi("anthropic", 16)} Claude`, "2 min"],
             ["Usage meter refactor plan", tg("Queue", "orange"), tg("Needs approval", "yellow"), `${pi("claude-cli", 16)} Claude Code`, "40 min ago"],
             ["Weekly report export", tg("Schedule", "gray"), tg("Waiting for reset", "gray"), "Mon 9:00 AM", "in 3 days"]].map(([n, t, s, w, h]) => `<tr><td class="nm"><span class="row">${ic("page", 14, "dim")}${n}</span></td><td>${t}</td><td>${s}</td><td><span class="row">${w}</span></td><td class="mut">${h}</td></tr>`).join("")}</table>
        <div class="two" style="margin-top:4px">
          <div><div class="h3">${ic("gauge", 16, "dim")}Your AIs</div>${AIS.map((a) => `<div class="row" style="min-height:34px;gap:10px">${pi(a.id, 18)}<span style="width:118px">${a.n}</span><span class="grow">${meter(a.pct, a.tone)}</span><span class="mut num" style="font-size:12.5px;width:112px;text-align:right;white-space:nowrap">${a.pct}% · ${a.note.replace("resets ", "").replace("in 2 h 14 m", "2 h 14 m").replace("free and private", "free")}</span></div>`).join("")}</div>
          <div><div class="h3">${ic("docs", 16, "dim")}Recent pages</div><div class="gal">${[["Omnex 6.0 plan", "Document · 2 h ago", "linear-gradient(120deg,#5b4b8a,#2f3b55)"], ["Weekly usage report", "Chat · Claude · 5 h", "linear-gradient(120deg,#8a5a44,#3b2a24)"], ["Spring trip ideas", "Note · Yesterday", "linear-gradient(120deg,#3f6e55,#2a3d35)"]].map(([t, s, c]) => `<div class="gc"><div class="gcv" style="background:${c}"></div><div class="gcb"><b>${t}</b><small>${s}</small></div></div>`).join("")}</div></div>
        </div>
      </div>
    </div>`);

  S.chat = () => page(side("AI Chat"), `
    ${top([`${ic("chat", 14)} AI Chat`, CHAT.title])}
    <div class="canvas">
      <div class="doc" style="width:800px">
        <div class="picon flat">${pi("anthropic", 44)}</div>
        <h1 class="pt" style="font-size:34px">${CHAT.title}</h1>
        <div class="props4">${p4("bot", "AI", `${pi("anthropic", 16)} Claude · Opus 5.5`)}${p4("accounts", "Account", "Main account")}${p4("projects", "Project", tg("Omnex", "purple"))}</div>
        <div class="hr"></div>
        <div class="ub">${av("A", 22)}<span>${CHAT.u1}</span></div>
        <div class="ab">${CHAT.a1}${X.chatTable()}${CHAT.a1b}<div style="margin-top:8px">${X.toolLine()}</div></div>
        <div class="ub">${av("A", 22)}<span>${CHAT.u2}</span></div>
        <div class="ab">${CHAT.a2}</div>
      </div>
      <div class="ai4">${ic("sparkle", 18, "acc")}<span class="ph2">Reply to Claude, or type / for blocks and commands…</span>${btn("Opus 5.5", { sm: true, ghost: true, caret: true })}${ib("attach", { s: 16 })}${ib("voice", { s: 16 })}<span class="send">${ic("send", 15)}</span></div>
    </div>`);

  S.code = () => page(side("Code"), `
    ${top([`${ic("code", 14)} Code`, "Omnex", "Companion wake word setting"])}
    <div class="canvas">
      <div class="doc" style="width:860px">
        <div class="picon flat">${ic("code", 36)}</div>
        <h1 class="pt" style="font-size:34px">Companion wake word setting</h1>
        <div class="two" style="gap:10px"><div class="props4" style="margin:0">${p4("target", "Status", tg("Running · 6 min", "purple"))}${p4("bot", "Agent", `${pi("claude-cli", 16)} Claude Code · Opus 5.5`)}${p4("laptop", "Environment", "Omnex")}</div>
          <div class="props4" style="margin:0">${p4("branch", "Branch", `<code style="font-size:12.5px">companion-part1d-chat</code>`)}${p4("diff", "Changes", `<span style="color:var(--ok)">+65</span> <span style="color:var(--bad)">−11</span> · 3 files`)}${p4("okc", "Tests", `${tg("321 passed", "green")}`)}</div></div>
        <div class="hr" style="margin-top:10px"></div>
        <div class="ub">${av("A", 22)}<span>Add a setting so the mic stays on for the companion wake word.</span></div>
        <div class="h3">Plan</div>
        ${[["Add alwaysListen to the companion settings", true], ["Keep the mic open in the listener unless “Mic off”", true], ["Show it under How to call it", true], ["Build and run the tests", true], ["Commit on the session branch", false]].map(([t, d]) => `<div class="todo ${d ? "done" : ""}">${cb(d)}<span>${t}</span></div>`).join("")}
        <div class="tgl" style="margin-top:6px">${ic("chevD", 12)}<b style="font-weight:600">HomeParts.tsx</b><span class="mut" style="font-size:13px">+38 −4</span></div>
        <div class="codeb"><span class="lang">TypeScript</span>${DIFF.slice(1, 7).map(([k, n, t]) => `<div class="dl ${k}"><i>${n}</i>${t.replace(/</g, "&lt;")}</div>`).join("")}</div>
        <div class="tgl">${ic("chevR", 12)}<span>listen.ts</span><span class="mut" style="font-size:13px">+21 −7</span><span style="width:20px"></span>${ic("chevR", 12)}<span>settings.ts</span><span class="mut" style="font-size:13px">+6</span></div>
        <div class="callout warn" style="margin-top:10px;align-items:center"><span class="ci">${ic("terminal", 18)}</span><div class="grow"><b>Claude Code wants to run a command</b><div class="mono" style="font-size:12.5px;margin-top:2px">git commit -m "Companion: Always listen for my wake word"</div></div>${btn("Deny", { sm: true })}${btn("Allow", { sm: true, pri: true })}</div>
      </div>
    </div>`);

  S.voice = () => page(side("Voice"), `
    ${top([`${ic("voice", 14)} Voice`])}
    <div class="canvas">
      <div class="cover sm" style="background:linear-gradient(120deg,#1f3346,#243d30)"></div>
      <div class="doc wide">
        <div class="picon">${ic("voice", 36)}</div>
        <h1 class="pt">Voice</h1>
        <div class="row mut" style="gap:10px;font-size:13.5px">${dot("ok")}Listening for “Hey Omnex” · ${VOICE.sub}</div>
        <div class="callout" style="margin-top:14px;align-items:center"><span class="ci">${ic("voice", 18)}</span><div class="grow">Last command: <b>“close notepad”</b> → asked: close all 3 Notepad windows? <span class="mut">Heard 180 ms · understood 40 ms · done 310 ms</span></div>${btn("Test my voice", { sm: true, icon: "target" })}</div>
        <div class="h3" style="margin-top:18px">${ic("listv", 16, "dim")}Commands</div>
        <div class="vt"><span class="on">${ic("listv", 14)}All 268</span><span>${ic("accounts", 14)}Made by you 23</span><span>${ic("sparkle", 14)}Made by Omnex 26</span><span>${ic("alert", 14)}Waiting 3</span><span class="sp"></span><span>${ic("search", 14)}</span><span>${ic("filter", 14)}</span>${btn("New", { sm: true, pri: true })}</div>
        <table class="db"><tr><th>${ic("voice", 13)}Say</th><th>${ic("page", 13)}What it does</th><th>${ic("accounts", 13)}Made by</th><th>${ic("usage", 13)}Uses</th><th>${ic("target", 13)}Status</th></tr>
          ${VOICE.cmds.map(([c, d, by, n]) => `<tr><td class="nm">“${c}”</td><td class="mut">${d}</td><td>${by === "Waiting" ? tg("Omnex", "blue") : tg(by, by === "You" ? "purple" : by === "Omnex" ? "blue" : "gray")}</td><td class="num">${n}</td><td>${by === "Waiting" ? tg("Waiting for OK", "yellow") : tg("On", "green")}</td></tr>`).join("")}</table>
        <div class="row mut" style="margin-top:8px;font-size:13px;gap:16px">${ic("plus", 14)}New command <span class="sp"></span>${VOICE.servers.map(([n, a]) => `<span class="row" style="gap:6px">${dot("ok")}${n} <code style="font-size:12px">${a}</code></span>`).join("")}</div>
      </div>
    </div>`);

  S.companion = () => page(side("Companion"), `
    ${top([`${ic("voice", 14)} Voice`, `${ic("bot", 14)} Companion`])}
    <div class="canvas" style="padding:0 30px">
      <div class="row" style="align-items:flex-end;gap:12px;margin-top:10px"><div class="picon flat" style="margin-top:0;width:54px;height:54px;border-radius:12px">${ic("bot", 28)}</div><div class="grow"><h1 class="pt" style="font-size:30px;margin:0">Companion</h1><div class="mut" style="font-size:13px">${X.CP_SUB}</div></div>
        <span class="b">${tog(true)}<span>Companion on</span></span>${btn("What's new")}${btn("Test it", { pri: true, icon: "play" })}</div>
      <div class="vt" style="margin:10px 0 14px">${X.CP_TABS.map(([t, n], i) => `<span class="${i === 0 ? "on" : ""}">${t}${n ? ` <span class="mut">${n}</span>` : ""}</span>`).join("")}</div>
      <div style="--cp-gap:12px">${X.companionGrid()}</div>
    </div>`);

  S.settings = () => {
    const nav = [["Account", [["accounts", "My account"], ["settings", "My settings"], ["bell", "My notifications"]]], ["Omnex", [["settings", "General"], ["palette", "Appearance"], ["refresh", "Live sync"], ["shield", "Privacy & spending"], ["gift", "Updates & about"], ["db", "Data"], ["sliders", "Advanced"]]]];
    return page(side("Settings"), `
      ${top([`${ic("settings", 14)} Settings`])}
      <div class="canvas"><div class="cover sm"></div><div class="doc"><div class="picon">${ic("settings", 36)}</div><h1 class="pt">Settings</h1></div>
      <div class="veil"><div class="modal">
        <div class="mnav"><div class="s4-it" style="height:44px;margin-bottom:6px">${av("A", 26)}<div><b style="display:block;font-size:13px;color:var(--text)">Alex</b><small style="font-size:11.5px">Main account</small></div></div>
          ${nav.map(([g, items]) => `<div class="s4-sec">${g}</div>${items.map(([i, t]) => `<div class="s4-it ${t === "Appearance" ? "on" : ""}">${ic(i, 15)}<span>${t}</span></div>`).join("")}`).join("")}</div>
        <div class="mbody"><h2>Appearance</h2>
          <div class="mr"><div class="grow"><b>Theme</b><small>Soft dark is the default</small></div></div>
          <div class="thp">${[["Soft dark", true, ["#202020", "#191919", "#8f73f0"]], ["Paper", false, ["#f8f8f7", "#ffffff", "#7c5cdb"]], ["Sepia", false, ["#efe5d3", "#f7f0e3", "#a35d24"]]].map(([n, on, c]) => `<div class="${on ? "on" : ""}"><div class="pv"><i style="width:30%;background:${c[0]}"></i><i style="flex:1;background:${c[1]};position:relative;display:block"><b style="position:absolute;left:12px;top:14px;width:60%;height:8px;border-radius:3px;background:${n === "Soft dark" ? "#3b3b3b" : "#d8d2c4"}"></b><b style="position:absolute;left:12px;top:30px;width:40%;height:6px;border-radius:3px;background:${c[2]}"></b></i></div><span>${n}</span></div>`).join("")}</div>
          <div class="mr" style="margin-top:8px"><div class="grow"><b>Page font</b><small>For documents, notes and AI answers</small></div><div class="fonts"><div class="on"><b>Ag</b><small>Default</small></div><div><b style="font-family:Georgia">Ag</b><small>Serif</small></div><div><b style="font-family:Cascadia Mono,Consolas;font-size:21px">Ag</b><small>Mono</small></div></div></div>
          <div class="mr"><div class="grow"><b>Full width pages</b><small>Use the whole window for tables and chats</small></div>${tog(false)}</div>
          <div class="mr"><div class="grow"><b>Small text</b><small>Fits more on each page</small></div>${tog(false)}</div>
          <div class="mr"><div class="grow"><b>Page covers</b><small>The soft band at the top of pages</small></div>${tog(true)}</div>
          <div class="mr"><div class="grow"><b>Sidebar</b><small>Open the group of the page you are on</small></div>${seg(["Auto", "All open", "All closed"], "Auto", "sm")}</div>
        </div>
      </div></div></div>`);
  };

  const tn = (g) => `<div class="tn"><div class="tr0">${ic("chevD", 12)}${pic(g.p[0], 16)}<span>${g.g}</span>${g.g !== g.p[0] ? `<span class="mut" style="font-weight:400;font-size:12.5px">opens ${g.p[0].replace(" & autopilot", "")}</span>` : ""}</div>${g.p.slice(1).map((p) => `<div class="tr1">${pic(p, 14)}<span>${p}</span></div>`).join("")}</div>`;
  S.map = () => page(side("Projects"), `
    ${top([`${ic("listv", 14)} All pages`])}
    <div class="canvas">
      <div class="cover sm"></div>
      <div class="doc wide">
        <div class="picon">${ic("listv", 36)}</div>
        <h1 class="pt">All pages</h1>
        <div class="mut" style="font-size:14px;margin-bottom:16px">41 pages, nested like documents. Every top page opens its group; the triangle shows the pages inside. Ctrl K finds any page by name.</div>
        <div class="tree2"><div class="s4-sec" style="grid-column:1/3;padding:0">Workspace · 7 top pages</div><div class="s4-sec" style="grid-column:3/5;padding:0">Behind the scenes · 4 top pages</div>${[[G[0], G[1], G[2]], [G[3], G[4], G[5], G[6]], [G[7], G[8]], [G[9], G[10]]].map((col) => `<div>${col.map(tn).join("")}</div>`).join("")}</div>
      </div>
    </div>`);

  window.CONCEPTS = window.CONCEPTS || {};
  window.CONCEPTS[4] = { cls: "k4", themes: ["soft", "paper", "sepia"], screens: S, get: "Installs" };
})();
