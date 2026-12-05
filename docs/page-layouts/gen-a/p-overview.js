// 01 Overview: command center (src/pages/OverviewPage.tsx, src/components/code/CodeBoard.tsx).
(() => {
  const { I, esc, av, btn, ib, chip, tag, dot, meter, search, seg, tabs, cap, card, wl, stats, bars, spark, topbar, bigHead, fab, calendar, prop, cb, composer } = K;

  // ---- data (mock; mirrors what the page reads) ----
  const SESS = [
    { t: "Phone AI download screen", env: "Omnex", ag: "Claude Code", br: "omnex/phone-ai", st: "need", lab: "Needs you", ago: "12m", ctx: 34, cost: "$0.94" },
    { t: "RovePlay app setup", env: "RovePlay", ag: "Codex", br: "main", st: "need", lab: "Needs you", ago: "25m", ctx: 18 },
    { t: "5.10 coding cockpit build", env: "Omnex", ag: "Claude Code", br: "omnex/coding-cockpit", st: "run", lab: "Running", ago: "now", diff: "+142 −18", ctx: 41, cost: "$1.84" },
    { t: "Phase 3 continuation", env: "omnex-source", ag: "Claude Code", br: "main", st: "run", lab: "Running", ago: "4m", diff: "+61 −9", ctx: 22, cost: "$0.62" },
    { t: "Contact form validation", env: "Portfolio site", ag: "Codex", br: "fix/contact-form", st: "fail", lab: "Failed", ago: "2d", diff: "+12 −3" },
    { t: "Fix Arrange menu drag", env: "Omnex", ag: "Codex", br: "fix/arrange-drag", st: "done", lab: "Done", ago: "3h", diff: "+38 −4", cost: "$0.21" },
  ];
  const STATS = [
    ["1.2k", "AI requests this month", "3.4M tokens", "muted"],
    ["$18.40", "spent this month", "of $40.00 budget", "ok"],
    ["22%", "answered by local AI", "free and private", "teal"],
    ["7", "tasks done today", "2 waiting · 1 needs you", "warn"],
    ["2 / 3", "devices online", "synced", "ok"],
    ["486", "conversations", "9.8k messages", "muted"],
  ];
  const AIS = [
    { k: "claude", n: "Claude", s: "12 today", tone: "ok", pct: 38, pl: "5h 38% used · resets in 2h 14m", mt: "ok" },
    { k: "chatgpt", n: "ChatGPT", s: "4 today", tone: "ok", pct: 22, pl: "Week 22% used · resets Mon", mt: "ok" },
    { k: "gemini", n: "Gemini", s: "ready", tone: "ok", pct: 9, pl: "9% of this month's use", mt: "accent" },
    { k: "local", n: "Local · Ollama", s: "ready", tone: "ok", pct: 14, pl: "14% of this month's use · free", mt: "teal" },
  ];
  const TASKS = [
    ["Weekly usage report", "Needs approval", "warn"],
    ["Summarize Slack threads", "Waiting for reset · 2h 14m", "warn"],
    ["Draft 5.10 release notes", "Running", "ok"],
    ["Nightly backup", "Queued", "muted"],
  ];
  const CONT = [
    ["Godot for app development", "GPT-5.5", "38 min ago"],
    ["Git command not recognized", "Opus 5.5", "1 h ago"],
    ["Tauri updater signing", "Sonnet 5", "3 h ago"],
    ["Weekly usage report", "Opus 5.5", "1 d ago"],
  ];
  const DEV = [
    ["laptop", "Desktop PC", "this one · v5.10.1", "Live", "ok"],
    ["laptop", "MacBook Air", "v5.10.1", "2 h ago", "muted"],
    ["phone", "Phone", "Omnex Mobile 2.3", "Live", "ok"],
  ];
  const WEEK = [[38, 52, 41, 66, 58, 71, 47], ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]];
  const SHARES = ["Claude 58%", "ChatGPT 21%", "Local 14%", "Gemini 7%"];

  const stTag = (s) => tag(s.lab, { need: "warn", run: "ok", fail: "bad", done: "muted" }[s.st], { dot: true });
  const right = (s, o) => `${s.diff && o.diff !== false ? `<span class="m mono small">${s.diff}</span>&nbsp;&nbsp;` : ""}${o.ctx && s.ctx ? `<span class="m small">ctx ${s.ctx}%</span>&nbsp;&nbsp;` : ""}${o.cost && s.cost ? `<span class="m small">${s.cost}</span>&nbsp;&nbsp;` : ""}${o.tag === false ? "" : stTag(s) + "&nbsp;&nbsp;"}<span class="m small" style="display:inline-block;width:30px;text-align:right">${s.ago}</span>`;
  const sessRow = (s, o = {}) => wl(`<b>${esc(s.t)}</b> <small>· ${esc(s.env)} · ${esc(s.ag)}${o.br === false ? "" : ` · ${esc(s.br)}`}</small>`, right(s, o), { lead: dot(s.st), cls: o.cls });
  const sessRow2 = (s, o = {}) => `<div class="sr2 ${o.cls ?? ""}">${dot(s.st)}<div class="grow col" style="gap:4px"><div class="row"><b class="grow ell">${esc(s.t)}</b>${stTag(s)}</div><div class="row small m"><span class="grow ell">${esc(s.env)} · ${esc(s.ag)} · ${esc(s.br)}</span>${s.diff ? `<span class="mono">${s.diff}</span>` : ""}${s.ctx ? `<span>ctx ${s.ctx}%</span>` : ""}<span style="width:30px;text-align:right">${s.ago}</span></div></div></div>`;
  const boardHead = `<span class="m small">2 need you · 2 running</span>&nbsp;&nbsp;${btn("Open Code", { sm: true })}`;
  const codeBoard = (o = {}) => card("Code sessions", (o.list ?? SESS).map((s) => sessRow(s, o)).join(""), { icon: "code", right: o.head === false ? `<span class="m small">2 need you · 2 running</span>` : boardHead });
  const briefing = (o = {}) => card("Briefing", `<div class="brief-t">3 tasks finished overnight</div><p class="brief-p">Nightly backup, the Slack summary and a draft of the weekly usage report are done. Claude resets in 2h 14m; 2 tasks wait for it. Two coding sessions need you.</p><div class="row wrap" style="margin-top:auto">${btn("Daily digest", { pri: true, sm: true, icon: "spark" })}${btn(o.short ? "Continue" : "Continue: Godot for app development", { sm: true, icon: "refresh" })}</div>`, { icon: "sun", cls: o.cls ?? "hl" });
  const usageWeek = (o = {}) => card("Usage this week", `${bars(...WEEK, { h: o.h ?? 96 })}<div class="row wrap" style="gap:6px;margin-top:12px">${SHARES.map((s) => chip(s, { ghost: true })).join("")}</div>`, { icon: "usage", more: "Charts" });
  const aiRow = (a) => `<div class="ai-row">${av(a.k, 28)}<div class="grow"><div class="row"><b class="grow ell">${a.n}</b><span class="small c-${a.tone}">${a.s}</span></div>${meter(a.pct, a.mt)}<div class="small m">${a.pl}</div></div></div>`;
  const yourAis = (o = {}) => card("Your AIs", `<div class="stack" style="gap:12px">${AIS.slice(0, o.n ?? 4).map(aiRow).join("")}</div>${o.foot ? `<p class="small c-dim" style="margin:12px 0 0">Claude and ChatGPT bars show how much of your plan you've used.</p>` : ""}`, { icon: "spark", more: "Limits" });
  const automationCard = (o = {}) => card("Automation", `<div class="row small" style="margin-bottom:4px">${tag("On", "ok", { dot: true })}<span class="grow"></span><span class="m">4 active</span></div>${TASKS.slice(0, o.n ?? 4).map(([t, s, tone]) => wl(esc(t), s, { tone })).join("")}`, { icon: "auto", more: "Queue" });
  const continueCard = (o = {}) => card("Continue", `${CONT.slice(0, o.n ?? 4).map(([t, m, a]) => wl(`${esc(t)} <small>· ${m}</small>`, a, { icon: "chat" })).join("")}${o.handoff === false ? "" : wl("Continue from Claude Code, Codex or ChatGPT", "Pick", { icon: "refresh", tone: "accent" })}`, { icon: "refresh", more: "All chats" });
  const live = `<span class="row" style="gap:6px">${dot("run")}Live</span>`;
  const devicesCard = (o = {}) => card("Devices & server", `${DEV.map(([ic, n, s, r, tone]) => wl(`${esc(n)} <small>· ${s}</small>`, r === "Live" ? live : r, { icon: ic, tone })).join("")}${o.guide === false ? "" : wl("Private server guide and health checks", "Open", { icon: "shield", tone: "accent" })}`, { icon: "server", more: "Manage" });
  const outputsCard = (o = {}) => card("Recent outputs", `<div class="row" style="gap:8px;margin-bottom:8px"><div class="thumb img1" style="height:${o.h ?? 64}px;flex:1"></div><div class="thumb img2" style="height:${o.h ?? 64}px;flex:1"></div></div>${wl("5.10 release notes", "Open", { icon: "docs", tone: "accent" })}${o.n === 1 ? "" : wl("Trip budget for March", "Open", { icon: "docs", tone: "accent" })}`, { icon: "image", more: "Images" });
  const newsCard = () => card("What's new", `<div class="row" style="gap:12px;margin-bottom:8px"><span class="news-ic">${I("spark", 16)}</span><div class="grow"><b>5.10.1 · Coding cockpit</b><div class="small m ell">Released December 4</div></div>${btn("Read", { sm: true })}</div>${wl("Skills and connectors per project", "", { icon: "plug" })}${wl("Live pull request auto-fix checks", "", { icon: "pr" })}${wl("Code page with environments and worktrees", "", { icon: "code" })}`, { icon: "spark" });
  const headActions = `${btn("Usage", { ghost: true, icon: "usage" })}${btn("New chat", { pri: true, icon: "plus" })}`;
  const selrow = `.selrow{background:#1a1726;border-radius:8px;box-shadow:inset 2px 0 0 var(--accent);padding-left:10px!important;padding-right:8px!important}.selrow+.wl{border-top-color:transparent}`;

  const css = `<style>
    .brief-t{font-size:17px;font-weight:700;letter-spacing:-.01em;margin-bottom:6px}
    .brief-p{margin:0 0 14px;color:var(--muted);line-height:1.55;font-size:13px}
    .ai-row{display:flex;gap:12px;align-items:flex-start}.ai-row .meter{margin:6px 0 4px}
    .news-ic{width:32px;height:32px;border-radius:9px;background:var(--accent-deep);color:var(--accent-soft);display:grid;place-items:center;flex:none}
    .thumb.img1{background:radial-gradient(circle at 30% 35%,#f3d36b 0 12%,transparent 13%),linear-gradient(160deg,#2b3a55,#1d2433 60%,#3b2f24)}
    .thumb.img2{background:radial-gradient(circle at 60% 60%,#e6d27a 0 18%,transparent 19%),linear-gradient(135deg,#2c2440,#202a2a)}
    .sr2{display:flex;gap:12px;align-items:flex-start;padding:10px 2px;border-top:1px solid #1f1f1f}.sr2 .dot{margin-top:6px}.card-h+.sr2{border-top:0}
    .strip{display:flex;flex-direction:row;align-items:center;gap:24px;padding:14px 20px}.strip .vr{height:32px}.strip-i{display:flex;align-items:center;gap:12px;min-width:0;flex:1}.strip-i .ic{width:32px;height:32px;border-radius:9px;background:var(--surface2);display:grid;place-items:center;color:var(--muted);flex:none}
    .li-ic{width:30px;height:30px;border-radius:8px;background:var(--surface);border:1px solid var(--line);display:grid;place-items:center;flex:none}
    ${selrow}
  </style>`;

  const L = [];
  // 1 Command header
  L.push({
    name: "Command header",
    where: "Usage and New chat sit top right of the large greeting; Open Code is on the Code sessions card and Daily digest on the Briefing card.",
    best: "Opening Omnex in the morning and seeing every number and every session before anything else.",
    html: () => `${css}${bigHead("Working late, Alex", "Everything Omnex is doing, at a glance: your AIs, coding agents, automation and devices.", headActions, { kicker: "Command center · Saturday, December 5" })}
      <div class="scroll" style="padding:0 32px 32px;display:flex;flex-direction:column;gap:16px">
        ${stats(STATS)}
        ${codeBoard({ ctx: true, cost: true })}
        <div class="g3">${briefing()}${yourAis({ n: 4 })}${automationCard({ n: 4 })}</div>
        <section class="card strip">
          <div class="strip-i"><span class="ic">${I("laptop", 16)}</span><div class="col"><b>2 of 3 devices online</b><span class="small m ell">Desktop PC and Phone live · MacBook Air 2 h ago</span></div></div><span class="vr"></span>
          <div class="strip-i"><span class="ic">${I("shield", 16)}</span><div class="col"><b>Private server healthy</b><span class="small m ell">Last backup 3:00 AM · sync on</span></div></div><span class="vr"></span>
          <div class="strip-i"><span class="ic c-accent">${I("spark", 16)}</span><div class="col grow"><b>5.10.1 · Coding cockpit</b><span class="small m ell">Skills and connectors per project</span></div>${btn("Read", { sm: true })}</div>
        </section>
      </div>`,
  });
  // 2 List and detail
  const items = [
    { ic: "code", t: "Phone AI download screen", s: "Claude Code wants to run npm run build", m: "12m", tone: "warn", g: "Needs you", on: true },
    { ic: "code", t: "RovePlay app setup", s: "Codex asks which package manager to use", m: "25m", tone: "warn", g: "Needs you" },
    { ic: "auto", t: "Weekly usage report", s: "Task waiting for approval · Claude", m: "1h", tone: "warn", g: "Needs you" },
    { ic: "code", t: "5.10 coding cockpit build", s: "Running · 6 files changed · ctx 41%", m: "now", tone: "ok", g: "Running" },
    { ic: "code", t: "Phase 3 continuation", s: "Running · omnex-source", m: "4m", tone: "ok", g: "Running" },
    { ic: "auto", t: "Draft 5.10 release notes", s: "Automation · Claude · Sonnet 5", m: "9m", tone: "ok", g: "Running" },
    { ic: "usage", t: "Claude 5-hour limit at 80%", s: "About 50 minutes left at this pace", m: "40m", tone: "warn", g: "Alerts" },
    { ic: "dollar", t: "Spending spike", s: "$4.10 in the last hour on Claude API", m: "1h", tone: "warn", g: "Alerts" },
    { ic: "code", t: "Fix Arrange menu drag", s: "Done · +38 −4 · ready to merge", m: "3h", tone: "muted", g: "Done today" },
    { ic: "server", t: "Nightly backup", s: "Done · 84.2 MB saved to the server PC", m: "5h", tone: "muted", g: "Done today" },
  ];
  L.push({
    name: "List and detail",
    where: "Filters and search sit above the list on the left; the selected item's Allow and Deny are at the top of its detail, Open in Code is in the detail header.",
    best: "Working through what needs you one item at a time without leaving Overview.",
    html: () => {
      let g = "";
      const list = items.map((x) => {
        const head = x.g !== g ? `<div class="kcap" style="margin:${g ? 10 : 2}px 8px 2px">${x.g}</div>` : "";
        g = x.g;
        return `${head}<div class="li ${x.on ? "on" : ""}"><span class="li-ic c-${x.tone}">${I(x.ic, 15)}</span><div class="li-b"><div class="li-t"><b>${esc(x.t)}</b><small>${x.m}</small></div><div class="li-s">${esc(x.s)}</div></div></div>`;
      }).join("");
      return `${css}
      ${topbar("Overview", { icon: "overview", sub: "Saturday, December 5 · 3 need you · 3 running", right: headActions })}
      <div class="ld" style="grid-template-columns:392px 1fr">
        <div class="ld-l"><div class="ld-lh">${search("Search sessions, tasks and alerts")}${seg([["All", 10], ["Needs you", 3], ["Running", 3], ["Done", 2]], 0)}</div><div class="ld-items">${list}</div></div>
        <div class="ld-r">
          <div class="pbar" style="height:72px"><span class="li-ic c-warn" style="width:36px;height:36px">${I("code", 17)}</span><div class="col" style="gap:2px"><b style="font-size:16px">Phone AI download screen</b><small class="m">Omnex · Claude Code · omnex/phone-ai · 12 min ago</small></div><span class="grow"></span>${btn("Open in Code", { ghost: true, icon: "open" })}</div>
          <div class="scroll pad24 stack" style="gap:16px">
            <div class="approve" style="margin:0"><div><b>Claude Code wants to run a command</b><code>npm run build</code><span class="small m">In the worktree .omnex/worktrees/phone-ai · Ask mode</span></div><div class="ap-b">${btn("Deny", { ghost: true })}${btn("Allow", { pri: true })}</div></div>
            <div class="g2">
              ${card("Where it is", `${["Read src/pages/PhonePage.tsx", "Edited src/components/ModelDownload.tsx · +88 −12", "Edited src/lib/phone.ts · +24 −3", "Ran npm test · 214 passed"].map((t, i) => wl(esc(t), i === 3 ? `<span class="c-ok">passed</span>` : "", { icon: i === 0 ? "file" : i === 3 ? "terminal" : "edit" })).join("")}`, { icon: "list" })}
              ${card("Session", `${prop("Environment", "Omnex")}${prop("Agent", "Claude Code · Opus 5.5")}${prop("Mode", "Ask")}${prop("Context", `${meter(34, "ok", { cls: "pm" })} 34%`)}`, { icon: "info" })}
            </div>
            ${card("Last message", `<p style="margin:0;line-height:1.6;color:var(--text)">The download screen now lists every local model with its size and a progress bar. Before I build the phone bundle I need to run <code>npm run build</code> to check the types. Allow it?</p>`, { icon: "chat" })}
            ${card("ModelDownload.tsx", `<div class="diff" style="margin:0 -16px -16px;border-top:1px solid var(--line)"><div class="h"><span class="ln"></span>@@ -41,6 +41,14 @@ export function ModelDownload</div><div><span class="ln">41</span>  const [models, setModels] = useState&lt;LocalModel[]&gt;([]);</div><div class="d"><span class="ln">42</span>- return &lt;List items={models} /&gt;;</div><div class="a"><span class="ln">42</span>+ return &lt;List items={models} render={(m) =&gt; &lt;Row size={m.size} pct={m.pct} /&gt;} /&gt;;</div><div class="a"><span class="ln">43</span>+ // Shows size and progress for every local model</div></div>`, { icon: "diff", right: `<span class="small mono"><span class="c-ok">+88</span> <span class="c-bad">−12</span></span>` })}
            ${composer({ code: true, ph: "Reply to Claude Code…  It continues in its worktree", style: "max-width:none;box-shadow:none" })}
          </div>
        </div>
      </div><style>.pm{width:120px;display:inline-block}</style>`;
    },
  });
  // 3 Bento grid
  L.push({
    name: "Bento grid",
    where: "Usage and New chat are top right; each tile has its own small link (Open Code, Limits, Queue, Charts) in its corner and Allow sits on the big Code sessions tile.",
    best: "A wall-screen glance: the biggest tile is what needs you, the small ones are the numbers.",
    html: () => `${css}<style>.lay-3 .bento{grid-template-columns:1.2fr 1fr 1fr 1fr;grid-template-rows:repeat(3,1fr)}.lay-3 .bento>div{display:flex;min-height:0}.lay-3 .bento>div>.card{flex:1}.tile-k{font-size:12px;color:var(--muted);margin-top:8px}.mt12{margin-top:12px}.mt8{margin-top:8px}</style>
      ${topbar("Working late, Alex", { icon: "overview", sub: "Command center · Saturday, December 5", right: headActions })}
      <div class="bento">
        <div style="grid-column:1/3;grid-row:1/3">${card("Code sessions", `<div class="approve" style="margin:0 0 4px"><div><b>Phone AI download screen · Claude Code wants to run a command</b><code>npm run build</code></div><div class="ap-b">${btn("Deny", { ghost: true, sm: true })}${btn("Allow", { pri: true, sm: true })}</div></div>${SESS.map((s) => sessRow2(s)).join("")}`, { icon: "code", right: boardHead })}</div>
        <div>${card("Claude plan", `<div class="big-num">38<small>%</small></div><div class="tile-k">5-hour window used · resets in 2h 14m</div>${meter(38, "ok", { cls: "mt12" })}<div class="row small" style="margin-top:16px"><span class="m grow">Week</span><b>61%</b></div>${meter(61, "warn", { cls: "mt8" })}<div class="tile-k">Pace: about 50 min left at this rate</div>`, { icon: "usage", more: "Limits" })}</div>
        <div>${card("Spent this month", `<div class="big-num">$18<small>.40</small></div><div class="tile-k">of $40.00 budget</div>${meter(46, "accent", { cls: "mt12" })}<div class="mt12">${spark([3, 4, 3, 6, 5, 7, 6, 8, 7, 9, 8, 10], { w: 260, h: 40 })}</div><div class="tile-k">Claude $12.10 · ChatGPT $4.20 · Gemini $2.10</div>`, { icon: "dollar", more: "Charts" })}</div>
        <div>${card("Local AI", `<div class="big-num c-teal">22<small>%</small></div><div class="tile-k">of answers this month, free and private</div>${meter(22, "teal", { cls: "mt12" })}<div class="row" style="margin-top:16px;gap:8px">${av("local", 24)}<span class="small">Ollama · Llama 3.3 70B</span></div><div class="tile-k">Saved about $3.80 this month</div>`, { icon: "hdd" })}</div>
        <div>${card("Devices", `<div class="big-num">2<small> / 3 online</small></div><div class="col mt12" style="gap:2px">${wl("Desktop PC <small>· this one</small>", live, { icon: "laptop" })}${wl("Phone <small>· Mobile 2.3</small>", live, { icon: "phone" })}${wl("MacBook Air", "2 h ago", { icon: "laptop" })}</div>`, { icon: "server", more: "Manage" })}</div>
        <div>${briefing({ short: true })}</div>
        <div>${usageWeek({ h: 112 })}</div>
        <div>${automationCard({ n: 4 })}</div>
        <div>${outputsCard({ h: 88 })}</div>
      </div>`,
  });
  // 4 Tabs and toolbar
  L.push({
    name: "Tabs and toolbar",
    where: "Tabs split Overview into Today, Code, AIs & usage, Automation, Devices and Outputs; search, sort, filter and Customize widgets are in the toolbar; New chat is top right.",
    best: "People who want one tidy dashboard per topic instead of everything on one screen.",
    html: () => `${css}
      ${topbar("Overview", { icon: "overview", sub: "Saturday, December 5", right: headActions })}
      ${tabs(["Today", ["Code", 6], "AIs & usage", ["Automation", 4], "Devices", "Outputs"], 0)}
      <div class="toolbar">${search("Filter widgets", { cls: "grow" })}<div class="vr"></div>${chip("Needs you first", { icon: "sort", caret: true })}${chip("Every AI", { icon: "filter", caret: true })}<div class="vr"></div>${btn("Customize widgets", { ghost: true, sm: true, icon: "grid" })}</div>
      <div class="scroll pad24" style="display:grid;grid-template-columns:repeat(3,1fr);grid-template-rows:repeat(3,1fr);gap:16px">
        ${briefing({ short: true })}${codeBoard({ list: SESS.slice(0, 5), diff: false, br: false, tag: false, head: false })}${yourAis({ n: 3 })}
        ${continueCard({ n: 3 })}${automationCard()}${devicesCard()}
        ${usageWeek()}${outputsCard()}${newsCard()}
      </div>`,
  });
  // 5 Inspector
  L.push({
    name: "Inspector",
    where: "The selected session's properties sit in the right inspector with Stop, Review and Open in Code at its foot; New chat stays top right of the center.",
    best: "Keeping an eye on one running agent while the rest of the day stays visible.",
    html: () => `${css}<div class="row" style="flex:1;min-height:0;align-items:stretch;gap:0">
      <div class="col grow" style="min-height:0">
        ${topbar("Working late, Alex", { icon: "overview", sub: "Saturday, December 5", right: btn("New chat", { pri: true, icon: "plus" }) })}
        <div class="scroll pad24 stack">
          ${stats(STATS.slice(0, 4))}
          ${card("Code sessions", SESS.slice(0, 5).map((s, i) => sessRow(s, { br: false, cls: i === 2 ? "selrow" : "" })).join(""), { icon: "code", right: `<span class="m small">2 need you · 2 running</span>` })}
          <div class="g2">${briefing({ short: true })}${automationCard({ n: 3 })}</div>
          <div class="g2">${yourAis({ n: 3 })}${continueCard({ n: 3, handoff: false })}</div>
        </div>
      </div>
      <aside class="insp">
        <div class="insp-h">${dot("run")}<b class="grow ell">5.10 coding cockpit build</b>${ib("x", { sm: true })}</div>
        <div class="insp-b">
          <div class="isec">${cap("Session")}${prop("Environment", "Omnex")}${prop("Agent", "Claude Code · Opus 5.5")}${prop("Branch", `${I("branch", 13)}omnex/coding-cockpit`)}${prop("Worktree", "Own worktree")}${prop("Mode", "Accept edits")}${prop("Started", "10:52 PM")}</div>
          <div class="isec">${cap("Usage")}<div class="row small" style="margin-bottom:6px"><span class="m grow">Context</span><b>41%</b></div>${meter(41, "ok")}<div class="row small" style="margin:12px 0 6px"><span class="m grow">Claude plan (5h)</span><b>38%</b></div>${meter(38, "ok")}<div class="row small" style="margin-top:12px"><span class="m grow">Cost</span><b>$1.84 · 21.4k out</b></div></div>
          <div class="isec">${cap("Changes", `<span class="small mono"><span class="c-ok">+142</span> <span class="c-bad">−18</span></span>`)}${wl("src-tauri/src/worktree.rs", `<span class="c-ok mono">+96</span>`, { icon: "fileCode" })}${wl("src/components/SessionBar.tsx", `<span class="c-ok mono">+38</span> <span class="c-bad mono">−4</span>`, { icon: "fileCode" })}${wl("4 more files", `<span class="c-ok mono">+8</span> <span class="c-bad mono">−14</span>`, { icon: "file" })}</div>
          <div class="isec">${cap("Last message")}<p class="small" style="margin:0;line-height:1.55;color:var(--muted)">Tests pass. Next I'll wire the finish bar to Review, Pull request and Merge.</p></div>
          <div class="isec">${cap("Checks")}${wl("cargo test", `<span class="c-ok">321 passed</span>`, { icon: "test" })}${wl("npm run build", `<span class="c-ok">ok</span>`, { icon: "terminal" })}${wl("cargo clippy", `<span class="c-warn">2 warnings</span>`, { icon: "warn" })}</div>
        </div>
        <div class="insp-f">${btn("", { ghost: true, icon: "stop", cls: "icon-only" })}${btn("Review", { ghost: true, icon: "diff" })}${btn("Open in Code", { pri: true })}</div>
      </aside></div><style>.insp-f .icon-only{flex:none;width:36px;padding:0;justify-content:center}</style>`,
  });
  // 6 Columns
  const bc = (t, meta, o = {}) => `<div class="bc ${o.cls ?? ""}"><div class="row" style="align-items:flex-start">${o.lead ?? ""}<div class="bc-t grow">${esc(t)}</div>${o.right ?? ""}</div><div class="bc-m">${meta}</div>${o.p ? `<p>${o.p}</p>` : ""}${o.foot ? `<div class="row" style="gap:6px">${o.foot}</div>` : ""}</div>`;
  const ctxm = (p, c) => `${meter(p, "ok")}<span class="small c-dim" style="display:block;margin-top:6px">${c}</span>`;
  L.push({
    name: "Columns",
    where: "Every session, task and alert sits in a status column (Needs you, Running, Queued, Done today); Allow, Answer and Approve are on the cards; New chat is top right.",
    best: "Running several agents and automations at once and moving them along.",
    html: () => `${css}${topbar("Overview", { icon: "overview", sub: "Everything Omnex is doing, by status", mid: `<div class="row" style="margin-left:16px;gap:6px">${chip("Code", { on: true, icon: "code" })}${chip("Automation", { on: true, icon: "auto" })}${chip("Alerts", { icon: "bell" })}</div>`, right: headActions })}
      <div class="board" style="grid-template-columns:repeat(4,1fr)">
        <div class="bcol"><div class="bcol-h">${dot("need")}<b>Needs you</b><em>4</em></div><div class="bcol-b">
          ${bc("Phone AI download screen", `${av("cc", 18)}<span>Omnex · Claude Code · 12m</span>`, { cls: "hl", p: "Wants to run <code>npm run build</code>", foot: `${btn("Deny", { sm: true, ghost: true })}${btn("Allow", { sm: true, pri: true })}` })}
          ${bc("RovePlay app setup", `${av("codex", 18)}<span>RovePlay · Codex · 25m</span>`, { cls: "hl", p: "Which package manager should I use: npm or pnpm?", foot: btn("Answer", { sm: true }) })}
          ${bc("Weekly usage report", `${av("claude", 18)}<span>Automation · Claude · 1h</span>`, { cls: "hl", p: "Task waiting for approval", foot: `${btn("Decline", { sm: true, ghost: true })}${btn("Approve", { sm: true })}` })}
          ${bc("Contact form validation", `${av("codex", 18)}<span>Portfolio site · Codex · 2d</span>`, { cls: "hl", p: "2 tests failed in <code>contact.test.ts</code>", foot: btn("Send the failure to the agent", { sm: true }) })}
        </div></div>
        <div class="bcol"><div class="bcol-h">${dot("run")}<b>Running</b><em>4</em></div><div class="bcol-b">
          ${bc("5.10 coding cockpit build", `${av("cc", 18)}<span>Omnex · now</span><span class="grow"></span><span class="mono c-ok">+142</span><span class="mono c-bad">−18</span>`, { p: ctxm(41, "Context 41% · $1.84") })}
          ${bc("Phase 3 continuation", `${av("cc", 18)}<span>omnex-source · 4m</span><span class="grow"></span><span class="mono c-ok">+61</span><span class="mono c-bad">−9</span>`, { p: ctxm(22, "Context 22% · $0.62") })}
          ${bc("Draft 5.10 release notes", `${av("claude", 18)}<span>Automation · Sonnet 5 · 9m</span>`, { p: "Writing section 3 of 5" })}
          ${bc("Translate app strings to Spanish", `${av("local", 18)}<span>Automation · Ollama · 2m</span>`, { p: ctxm(62, "412 of 664 strings") })}
        </div></div>
        <div class="bcol"><div class="bcol-h">${dot("idle")}<b>Queued</b><em>4</em></div><div class="bcol-b">
          ${bc("Summarize Slack threads", `${av("claude", 18)}<span>Waits for the Claude reset</span>`, { right: tag("2h 14m", "warn") })}
          ${bc("Research local voice models", `${av("claude", 18)}<span>Deep research · waits for the reset</span>`, { right: tag("2h 14m", "warn") })}
          ${bc("Nightly backup", `${I("server", 14)}<span>Server PC · 3:00 AM</span>`, { right: tag("Scheduled", "muted") })}
          ${bc("Clean up merged worktrees", `${I("worktree", 14)}<span>Schedule · Sun 9:00 AM</span>`, { right: tag("Scheduled", "muted") })}
          <div class="bcol-add">${I("plus", 13)} Add a task</div>
        </div></div>
        <div class="bcol"><div class="bcol-h">${dot("done")}<b>Done today</b><em>7</em></div><div class="bcol-b">
          ${bc("Fix Arrange menu drag", `${av("codex", 18)}<span>Omnex · 3h · +38 −4</span>`, { foot: `${btn("Review", { sm: true, ghost: true })}${btn("Merge…", { sm: true })}` })}
          ${bc("Nightly backup", `${I("server", 14)}<span>84.2 MB · 5h ago</span>`, { right: tag("Done", "ok") })}
          ${bc("Slack summary", `${av("claude", 18)}<span>3 channels · 6h ago</span>`, { right: tag("Done", "ok") })}
          ${bc("Morning brief", `${av("claude", 18)}<span>Sent to your phone · 8:00 AM</span>`, { right: tag("Done", "ok") })}
          ${bc("Weekly report email", `${av("claude", 18)}<span>Haiku 5 · 9:00 AM</span>`, { right: tag("Done", "ok") })}
          <div class="bcol-add">${I("chevD", 13)} 2 more</div>
        </div></div>
      </div>`,
  });
  // 7 Table first
  const rows = [
    [1, "Phone AI download screen", "code", "Code session", "Omnex · Claude Code", ["Needs you", "warn"], "34%", "$0.94", "12m"],
    [1, "RovePlay app setup", "code", "Code session", "RovePlay · Codex", ["Needs you", "warn"], "18%", "—", "25m"],
    [0, "Weekly usage report", "auto", "Task", "Claude · Opus 5.5", ["Needs approval", "warn"], "—", "$0.12", "1h"],
    [0, "5.10 coding cockpit build", "code", "Code session", "Omnex · Claude Code", ["Running", "ok"], "41%", "$1.84", "now"],
    [0, "Phase 3 continuation", "code", "Code session", "omnex-source · Claude Code", ["Running", "ok"], "22%", "$0.62", "4m"],
    [0, "Draft 5.10 release notes", "auto", "Task", "Claude · Sonnet 5", ["Running", "ok"], "—", "$0.08", "9m"],
    [0, "Translate app strings to Spanish", "auto", "Task", "Local · Ollama", ["Running", "ok"], "—", "free", "2m"],
    [0, "Summarize Slack threads", "auto", "Task", "Claude · Opus 5.5", ["Waiting for reset", "warn"], "—", "—", "2h 14m"],
    [0, "Nightly backup", "server", "Schedule", "Server PC", ["Queued", "muted"], "—", "—", "3:00 AM"],
    [0, "Budget charts and goals", "code", "Code session", "NestEgg Finance · Claude Code", ["Idle", "muted"], "12%", "$0.40", "1d"],
    [0, "Fix Arrange menu drag", "code", "Code session", "Omnex · Codex", ["Done", "muted"], "—", "$0.21", "3h"],
    [0, "Contact form validation", "code", "Code session", "Portfolio site · Codex", ["Failed", "bad"], "—", "$0.33", "2d"],
    [0, "Claude 5-hour limit at 80%", "bell", "Alert", "Claude", ["Read", "muted"], "—", "—", "40m"],
    [0, "Spending spike", "bell", "Alert", "Claude API", ["Unread", "accent"], "—", "$4.10", "1h"],
    [0, "Morning brief", "sun", "Task", "Claude · Haiku 5", ["Done", "muted"], "—", "$0.01", "8:00 AM"],
  ];
  L.push({
    name: "Table first",
    where: "Filter chips and search sit above a sticky-header table; Open in Code, Stop and Allow act on the selected rows from the bulk bar; New chat is top right.",
    best: "Sorting and acting on many sessions and tasks at once, like a task manager.",
    html: () => `${css}${topbar("Overview", { icon: "overview", sub: "15 items · everything Omnex is doing", right: headActions })}
      <div class="toolbar"><div class="fchips">${chip("Needs you", { on: true, count: 3 })}${chip("Running", { count: 4 })}${chip("Queued", { count: 2 })}${chip("Done today", { count: 7 })}${chip("Every AI", { icon: "filter", caret: true })}${chip("Every environment", { icon: "laptop", caret: true })}</div><span class="grow"></span>${search("Search", { cls: "w240" })}</div>
      <div style="padding:12px 0 0">${`<div class="bulk"><b>2 selected</b><span class="m small">Phone AI download screen, RovePlay app setup</span><span class="grow"></span>${btn("Open in Code", { sm: true, ghost: true, icon: "open" })}${btn("Stop", { sm: true, ghost: true, icon: "stop" })}${btn("Allow", { sm: true, pri: true, icon: "check" })}</div>`}</div>
      <div class="scroll" style="padding:12px 24px 0"><div class="tblwrap"><table class="tbl"><colgroup><col style="width:44px"><col><col style="width:130px"><col style="width:240px"><col style="width:160px"><col style="width:84px"><col style="width:84px"><col style="width:90px"></colgroup>
        <thead><tr><th></th><th>Item ${I("chevD", 11)}</th><th>Type</th><th>Where</th><th>Status</th><th class="num">Context</th><th class="num">Cost</th><th class="num">Updated</th></tr></thead>
        <tbody>${rows.map((r) => `<tr class="${r[0] ? "sel" : ""}"><td>${cb(!!r[0])}</td><td><span class="cellt"><span class="c-muted" style="display:grid">${I(r[2], 15)}</span><b>${esc(r[1])}</b></span></td><td class="m">${r[3]}</td><td class="m">${esc(r[4])}</td><td>${tag(r[5][0], r[5][1], { dot: true })}</td><td class="num m">${r[6]}</td><td class="num m">${r[7]}</td><td class="num m">${r[8]}</td></tr>`).join("")}</tbody></table>
        <div class="tfoot"><span class="m small">15 of 23 items · done items older than today are hidden</span><span class="grow"></span>${btn("Show all", { sm: true, ghost: true })}</div></div></div>
      <style>.w240{width:240px}.tblwrap{border:1px solid var(--line);border-radius:12px;overflow:hidden;background:#141414}.tbl td{height:42px}.tfoot{display:flex;align-items:center;height:44px;padding:0 12px 0 16px;border-top:1px solid var(--line)}</style>`,
  });
  // 8 Focus
  L.push({
    name: "Focus",
    where: "One calm column: the greeting, what needs you, what's running and what to continue; New chat, Daily digest, Open Code and Usage float in a bar at the bottom.",
    best: "Starting the day without noise: only what needs a decision.",
    html: () => `${css}<div class="scroll" style="display:flex;justify-content:center;padding:48px 32px 112px"><div style="width:680px;display:flex;flex-direction:column;gap:24px">
        <div class="greet" style="align-items:flex-start;text-align:left">${K.hex(44, "glow")}<div class="g-hello">Working late, Alex</div><div class="g-sub">Saturday, December 5. 3 tasks finished overnight; 3 things need you.</div></div>
        <div>${cap("Needs you")}<div class="card" style="padding:4px 16px">
          ${wl(`<b>Phone AI download screen</b> <small>· Claude Code wants to run npm run build</small>`, `${btn("Deny", { sm: true, ghost: true })} ${btn("Allow", { sm: true })}`, { lead: dot("need") })}
          ${wl(`<b>RovePlay app setup</b> <small>· Codex asks which package manager to use</small>`, btn("Answer", { sm: true }), { lead: dot("need") })}
          ${wl(`<b>Weekly usage report</b> <small>· task waiting for approval</small>`, `${btn("Decline", { sm: true, ghost: true })} ${btn("Approve", { sm: true })}`, { lead: dot("need") })}
        </div></div>
        <div>${cap("Running")}<div class="card" style="padding:4px 16px">${sessRow(SESS[2], { br: false, ctx: true })}${sessRow(SESS[3], { br: false, ctx: true })}</div></div>
        <div>${cap("Continue")}<div class="card" style="padding:4px 16px">${CONT.slice(0, 3).map(([t, m, a]) => wl(`${esc(t)} <small>· ${m}</small>`, a, { icon: "chat" })).join("")}</div></div>
      </div></div>
      ${fab(`${btn("New chat", { pri: true, icon: "plus", kbd: "Ctrl N" })}${btn("Daily digest", { ghost: true, icon: "spark" })}<span class="vr"></span>${btn("Open Code", { ghost: true, icon: "code" })}${btn("Usage", { ghost: true, icon: "usage" })}<span class="vr"></span><span class="fab-t">Claude <b>38%</b> · resets 2h 14m</span>`)}
      <style>.lay-8 .card .wl{min-height:52px}</style>`,
  });
  // 9 Timeline
  const ev = (t, icon, tone, title, p, o = {}) => `<div class="tli"><div class="tt">${t}</div><div class="tn"><span class="${tone}">${I(icon, 14)}</span></div><div class="tc"><div class="row">${o.lead ?? ""}<b class="grow ell">${title}</b>${o.right ?? ""}</div>${p ? `<p>${p}</p>` : ""}${o.foot ? `<div class="row" style="margin-top:10px;gap:6px">${o.foot}</div>` : ""}</div></div>`;
  L.push({
    name: "Timeline",
    where: "A calendar, type filters and saved views sit in the left rail; Allow and Merge are inline on each event; New chat is top right.",
    best: "Catching up on what happened since you last looked, in order.",
    html: () => `${css}${topbar("Overview", { icon: "overview", sub: "Since your last visit · 14 events", right: headActions })}
      <div class="row" style="flex:1;min-height:0;align-items:stretch;gap:0">
        <aside style="width:264px;flex:none;border-right:1px solid var(--line);padding:20px 16px;display:flex;flex-direction:column;gap:20px;background:#121212">
          ${calendar({ today: 5, marks: [1, 2, 3, 4, 5] })}
          <div>${cap("Show")}${[["All activity", 14, 1], ["Code sessions", 6], ["Automation", 4], ["Alerts", 3], ["Devices", 1]].map(([t, n, on]) => `<div class="tn2 ${on ? "on" : ""}">${cb(true)}<span>${t}</span><small>${n}</small></div>`).join("")}</div>
          <div>${cap("AI")}<div class="row wrap" style="gap:6px">${chip("Claude", { on: true })}${chip("Codex", { on: true })}${chip("ChatGPT")}${chip("Local")}</div></div>
          <div>${cap("Saved views")}${["Needs me", "Overnight runs", "Spending alerts"].map((t) => `<div class="tn2">${I("star", 14)}<span>${t}</span></div>`).join("")}</div>
        </aside>
        <div class="scroll" style="padding:24px 40px"><div class="tl" style="max-width:840px">
          ${K.dayrule("Today", "Saturday, December 5")}
          ${ev("11:32 PM", "code", "warn", "Claude Code wants to run npm run build", "Phone AI download screen · Omnex · omnex/phone-ai", { foot: `${btn("Deny", { sm: true, ghost: true })}${btn("Allow", { sm: true, pri: true })}`, right: tag("Needs you", "warn") })}
          ${ev("11:05 PM", "check", "ok", "Fix Arrange menu drag finished", "Codex changed 3 files · +38 −4 · all 321 tests passed", { foot: `${btn("Review", { sm: true, ghost: true })}${btn("Merge…", { sm: true })}` })}
          ${ev("10:58 PM", "usage", "warn", "Claude 5-hour limit at 80%", "Pace: about 50 minutes left at this rate. 2 tasks are set to wait for the reset.")}
          ${ev("10:52 PM", "play", "acc", "5.10 coding cockpit build started", "Claude Code · Opus 5.5 · Accept edits · own worktree")}
          ${K.dayrule("Yesterday", "Friday, December 4")}
          ${ev("9:00 PM", "docs", "ok", "Weekly usage report drafted", "Waiting for your approval before it's emailed")}
          ${ev("3:00 AM", "server", "ok", "Nightly backup done", "84.2 MB saved to the server PC")}
          ${ev("1:14 AM", "laptop", "", "MacBook Air synced", "Omnex 5.10.1 · 486 chats, 32 notes")}
          ${K.dayrule("Thursday, December 3")}
          ${ev("8:00 AM", "sun", "ok", "Morning brief sent to your phone", "3 sessions overnight, Claude at 12%, 2 tasks queued")}
        </div></div>
      </div>`,
  });
  // 10 Workspace
  const envCard = (n, p, s, st) => `<div class="envc">${I("laptop", 16)}<div class="grow col"><b class="ell">${n}</b><small class="mono c-dim ell">${p}</small></div>${st ? dot(st) : ""}<span class="small m">${s}</span></div>`;
  L.push({
    name: "Workspace",
    where: "Sections are a tree on the left, the chosen section fills the middle and a live preview of the selected session sits on the right with Review and Open in Code at its foot.",
    best: "A power-user desk: jump between parts of the command center without losing the preview.",
    html: () => `${css}<style>.envc{display:flex;align-items:center;gap:12px;padding:12px 14px;border:1px solid var(--line);border-radius:10px;background:var(--card)}.envc>.i{color:var(--muted)}.envc.dashed{border-style:dashed;background:transparent;color:var(--muted)}.mb16{margin-bottom:16px}.lay-10 .tool{margin:0}</style>${topbar("Overview", { icon: "overview", sub: "Workspace", right: headActions })}
      <div class="ws" style="grid-template-columns:232px 1fr 400px">
        <section style="background:#121212"><div class="ws-h">Sections</div><div class="tree">
          <div class="tn2">${I("sun", 14)}<span>Briefing</span></div>
          <div class="tn2 on">${I("code", 14)}<span>Code sessions</span><small>6</small></div>
          <div class="tn2 sub">${dot("need")}<span>Needs you</span><small>2</small></div>
          <div class="tn2 sub">${dot("run")}<span>Running</span><small>2</small></div>
          <div class="tn2 sub">${dot("done")}<span>Done and failed</span><small>2</small></div>
          <div class="tn2">${I("spark", 14)}<span>Your AIs</span><small>4</small></div>
          <div class="tn2">${I("auto", 14)}<span>Automation</span><small>4</small></div>
          <div class="tn2">${I("refresh", 14)}<span>Continue</span><small>4</small></div>
          <div class="tn2">${I("server", 14)}<span>Devices & server</span><small>3</small></div>
          <div class="tn2">${I("image", 14)}<span>Recent outputs</span></div>
          <div class="tn2">${I("usage", 14)}<span>Usage this week</span></div>
          <div class="tn2">${I("spark", 14)}<span>What's new</span></div>
          <div class="tn2 h">Stats</div>
          <div class="tn2">${I("chat", 14)}<span>Conversations</span><small>486</small></div>
          <div class="tn2">${I("dollar", 14)}<span>Spent this month</span><small>$18</small></div>
          <div class="tn2">${I("hdd", 14)}<span>Local AI share</span><small>22%</small></div>
        </div></section>
        <section><div class="ws-h">Code sessions<span class="m">· 2 need you · 2 running</span><span class="grow"></span>${seg(["All", "This PC", "Server PC"], 0)}</div>
          <div class="scroll" style="padding:16px;display:flex;flex-direction:column;gap:16px">${stats([["6", "open sessions", "in 4 environments", "muted"], ["$3.94", "cost today", "plan 38%", "muted"], ["14", "files changed", "+253 −48", "ok"]])}
          <div class="card" style="padding:4px 14px">${SESS.map((s, i) => sessRow(s, { br: false, cls: i === 2 ? "selrow" : "" })).join("")}</div>
          ${card("Sessions per day", bars([3, 5, 2, 6, 4, 7, 6], ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], { h: 120 }), { icon: "usage" })}
          <div>${cap("Environments")}<div class="g2" style="gap:8px">${envCard("Omnex", "D:\\Code\\omnex", "3 sessions", "need")}${envCard("RovePlay", "D:\\Code\\roveplay", "1 session", "need")}${envCard("omnex-source", "D:\\Code\\omnex-source", "1 session", "run")}${envCard("NestEgg Finance", "D:\\Code\\finance_tracker", "1 session", "")}${envCard("Portfolio site", "D:\\Code\\portfolio", "1 session", "")}<div class="envc dashed">${I("plus", 16)}<b class="grow">New environment</b></div></div></div>
          </div></section>
        <section style="background:#121212"><div class="ws-h">${dot("run")}5.10 coding cockpit build<span class="grow"></span>${ib("open", { sm: true, t: "Open in Code" })}</div>
          <div class="scroll" style="padding:16px;display:flex;flex-direction:column;gap:8px">
            <div class="mm u" style="padding:0;margin:0 0 4px"><div style="max-width:300px;font-size:12.5px">Give every session its own worktree and a finish bar when it's done.</div></div>
            <p class="small" style="margin:4px 0;line-height:1.55">I'll add a worktree helper in Rust and a finish bar in the session view.</p>
            <div class="tool">${I("file", 13)} Read <code>src-tauri/src/workbench.rs</code></div>
            <div class="tool">${I("diff", 13)} Edited <code>worktree.rs</code><span class="add">+142</span></div>
            <div class="tool">${I("diff", 13)} Edited <code>SessionBar.tsx</code><span class="add">+38</span><span class="del">−4</span></div>
            <div class="tool">${I("terminal", 13)} Ran <code>cargo test</code><span class="ok">321 passed</span></div>
            <p class="small" style="margin:4px 0;line-height:1.55">Tests pass. Next I'll wire the finish bar to Review, Pull request and Merge.</p>
            <div class="tool">${I("diff", 13)} Editing <code>CodePage.tsx</code><span class="add">+12</span></div>
            <div class="row" style="margin:8px 0;gap:8px">${meter(41, "ok", { cls: "grow" })}<span class="small m">ctx 41% · $1.84</span></div>
            <div>${cap("Changes", `<span class="small mono"><span class="c-ok">+142</span> <span class="c-bad">−18</span></span>`)}${wl("src-tauri/src/worktree.rs", `<span class="c-ok mono small">+96</span>`, { icon: "fileCode" })}${wl("src/components/SessionBar.tsx", `<span class="c-ok mono small">+38</span> <span class="c-bad mono small">−4</span>`, { icon: "fileCode" })}</div>
            ${composer({ code: true, ph: "Steer Claude Code…", style: "max-width:none;box-shadow:none;padding:10px 10px 8px 12px" })}
          </div>
          <div class="insp-f">${btn("Review", { ghost: true, icon: "diff" })}${btn("Open in Code", { pri: true })}</div></section>
      </div><style>.lay-10 .cmp .cmp-tools .chip{display:none}.lay-10 .cmp .cmp-t{min-height:28px}.lay-10 .cmp .chip:not(.mode){display:none}</style>`,
  });

  window.PAGES["01-overview"] = { title: "Overview", side: "overview", layouts: L };
})();
