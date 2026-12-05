// 04 Inbox (src/pages/InboxPage.tsx): permission requests, agents, waiting on you, alerts, runs and Slack.
(() => {
  const { I, esc, av, btn, ib, chip, tag, dot, meter, search, seg, tabs, cap, card, wl, stats, topbar, bigHead, fab, calendar, prop, cb, toggle } = K;

  const N = [
    { g: "agents", k: "cc", ic: "terminal", t: "Claude Code needs permission in Omnex", b: "Run npm run build · Phone AI download screen", ago: "2m", un: 1, tone: "warn" },
    { g: "other", k: "slack", ic: "hash", t: "Slack: #design mentioned you", b: "Can the Code page start screen match the chat one?", ago: "15m", un: 1, tone: "accent" },
    { g: "agents", k: "codex", ic: "chat", t: "Codex is waiting in RovePlay", b: "Which package manager should I use: npm or pnpm?", ago: "25m", un: 1, tone: "warn" },
    { g: "usage", k: "claude", ic: "usage", t: "Claude 5-hour limit at 80%", b: "About 50 minutes left at this pace · resets 2:14 AM", ago: "40m", un: 1, tone: "warn" },
    { g: "runs", k: "claude", ic: "auto", t: "Weekly usage report is ready for approval", b: "Draft written by Claude Opus 5.5 · 1 page", ago: "1h", un: 1, tone: "accent" },
    { g: "alerts", k: "claude", ic: "dollar", t: "Spending spike: $4.10 in the last hour", b: "Claude API · 3 Opus requests with long context", ago: "1h", un: 1, tone: "bad" },
    { g: "alerts", k: "cc", ic: "brain", t: "Context at 85% in Phase 3 continuation", b: "omnex-source · start a new session or let it compact", ago: "1h", un: 1, tone: "warn" },
    { g: "alerts", k: "claude", ic: "clock", t: "Weekly pace is high", b: "61% of your Claude week used by Saturday; on track for 92%", ago: "2h", un: 0, tone: "warn" },
    { g: "agents", k: "codex", ic: "check", t: "Fix Arrange menu drag finished", b: "Codex · 3 files · +38 −4 · all tests passed", ago: "3h", un: 0, tone: "ok" },
    { g: "usage", k: "chatgpt", ic: "refresh", t: "ChatGPT limit reset", b: "GPT-5.5 is available again", ago: "5h", un: 0, tone: "ok" },
    { g: "runs", k: "omnex", ic: "server", t: "Nightly backup done", b: "84.2 MB saved to the server PC", ago: "5h", un: 0, tone: "ok" },
    { g: "other", k: "omnex", ic: "laptop", t: "Omnex 5.10.1 installed on MacBook Air", b: "Synced 486 chats and 32 notes", ago: "2h", un: 0, tone: "muted" },
    { g: "alerts", k: "claude", ic: "usage", t: "Your weekly report", b: "486 chats, 3.4M tokens, 22% answered locally", ago: "1d", un: 0, tone: "muted" },
  ];
  const GROUPS = [["All", 7], ["Agents", 2], ["Alerts", 2], ["Usage", 1], ["Runs", 1], ["Other", 1]];
  const icn = (n, s = 32) => `<span class="nic t-${n.tone}" style="width:${s}px;height:${s}px">${I(n.ic, 15)}</span>`;
  const nrow = (n, o = {}) => `<div class="nrow ${n.un ? "un" : ""} ${o.on ? "on" : ""}">${n.un ? `<i class="ud"></i>` : `<i class="ud off"></i>`}${icn(n)}<div class="grow col" style="gap:2px;min-width:0"><b class="ell">${esc(n.t)}</b><span class="small m ell">${esc(n.b)}</span></div><span class="small c-dim" style="white-space:nowrap">${n.ago}</span></div>`;
  const perm = (summary, meta, o = {}) => `<div class="prow">${av("cc", 28)}<div class="grow col" style="gap:2px;min-width:0"><b>${summary}</b><span class="small m ell">${meta}</span></div>${o.timer ? `<span class="small c-warn" style="white-space:nowrap">${o.timer}</span>` : ""}${btn("Deny", { sm: true, ghost: true })}${btn("Allow", { sm: true, pri: o.pri !== false })}</div>`;
  const perms = (o = {}) => card(`Claude Code permission requests (2)`, `${perm("Run <code>npm run build</code>", "Omnex · Phone AI download screen · 2 min ago", { timer: o.timer === false ? "" : "1:42 left" })}${perm("Edit <code>src/pages/PhonePage.tsx</code>", "Omnex · Phone AI download screen · 2 min ago", { timer: o.timer === false ? "" : "1:51 left", pri: false })}${o.note === false ? "" : `<p class="small c-dim" style="margin:10px 0 0">Claude Code waits about 2 minutes for your answer here, then asks in its terminal.</p>`}`, { icon: "shield", right: toggle(true, "Approve from Omnex") });
  const agentRow = (k, name, proj, meta, o = {}) => `<div class="arow">${o.live ? `<i class="live on"></i>` : `<i class="live"></i>`}${av(k, 26)}<div class="grow col" style="gap:2px;min-width:0"><b class="ell">${name} · ${proj}</b><span class="small m ell">${meta}</span></div>${o.btns === false ? "" : `${btn("Replay", { sm: true, ghost: true })}${btn("Resume", { sm: true })}`}</div>`;
  const AGENTS = [
    ["cc", "Claude Code", "Omnex", "working · Opus 5.5 · context 41% · 182k tokens · this computer's sign-in · now", { live: 1 }],
    ["codex", "Codex", "RovePlay", "waiting · GPT-5.5 Codex · context 18% · 41k tokens · saved account · 25m", { live: 1 }],
    ["cc", "Claude Code", "omnex-source", "using a tool · Opus 5.5 · context 85% · 640k tokens · this computer's sign-in · 1m", { live: 1 }],
    ["codex", "Codex", "Omnex", "finished · GPT-5.5 Codex · context 33% · 96k tokens · saved account · 3h", {}],
    ["cc", "Claude Code", "NestEgg Finance", "idle · Sonnet 5 · context 12% · 58k tokens · this computer's sign-in · 1d", {}],
  ];
  const agents = (n = 4, o = {}) => card(`Agents today (${AGENTS.length})`, AGENTS.slice(0, n).map((a) => agentRow(a[0], a[1], a[2], a[3], { ...a[4], btns: o.btns })).join(""), { icon: "terminal", more: o.more ?? null });
  const waiting = () => card("Waiting on you (2)", `<div class="prow">${av("codex", 28)}<div class="grow col" style="gap:2px;min-width:0"><b>Codex in RovePlay</b><span class="small m ell">Which package manager should I use: npm or pnpm? · 25 min ago</span></div>${tag("Open its terminal to answer", "warn")}</div><div class="prow">${av("claude", 28)}<div class="grow col" style="gap:2px;min-width:0"><b>Weekly usage report</b><span class="small m ell">Task waiting for approval · Claude · Opus 5.5</span></div>${btn("Decline", { sm: true, ghost: true })}${btn("Approve", { sm: true })}</div>`, { icon: "bell" });
  const headBtns = `${btn("Clear", { ghost: true })}${btn("Mark all read", { pri: true, icon: "check" })}`;

  const css = `<style>
    .nic{border-radius:9px;display:grid;place-items:center;flex:none}
    .nrow{display:flex;align-items:center;gap:12px;padding:10px 12px;border-radius:10px;min-width:0}.nrow+.nrow{border-top:1px solid #1d1d1d;border-radius:0}.nrow.on{background:#1a1726;box-shadow:inset 2px 0 0 var(--accent);border-radius:10px}
    .nrow .ud{width:7px;height:7px;border-radius:50%;background:var(--accent-soft);flex:none}.nrow .ud.off{background:transparent}.nrow:not(.un) b{font-weight:500;color:#cfcfcf}
    .prow,.arow{display:flex;align-items:center;gap:12px;padding:10px 0;border-top:1px solid #1f1f1f;min-width:0}.card-h+.prow,.card-h+.arow{border-top:0;padding-top:2px}
    .prow code{font-size:12px}
    .live{width:8px;height:8px;border-radius:50%;background:#4a4a4a;flex:none}.live.on{background:var(--ok);box-shadow:0 0 0 3px rgba(143,181,160,.15)}
    .rstep{display:grid;grid-template-columns:56px 1fr auto;gap:12px;align-items:start;padding:10px 0;border-top:1px solid #1f1f1f;font-size:12.5px}.rstep .rk{font-size:10.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--dim);padding-top:2px}.rstep .rk.r-you{color:var(--accent-soft)}.rstep .rk.r-ai{color:#c98a66}.rstep .rk.r-tool{color:var(--teal)}
  </style>`;

  const L = [];
  // 1 Command header
  L.push({
    name: "Command header",
    where: "Clear and Mark all read sit top right of the large header; Allow, Approve, Replay and Resume are on the rows of each section below the stats.",
    best: "Clearing everything that needs you in one pass, top to bottom.",
    html: () => `${css}${bigHead("Inbox", "Everything that needs you, from every AI: approvals, agents waiting for permission, finished runs and alerts.", headBtns, { kicker: "7 unread · 4 need you" })}
      <div class="scroll" style="padding:0 32px 32px;display:flex;flex-direction:column;gap:16px">
        ${stats([["4", "need you", "2 permissions · 2 waiting", "warn"], ["7", "unread", "of 13 today", "muted"], ["3", "agents live", "Claude Code and Codex", "ok"], ["4", "alerts today", "limit, pace, context, spending", "warn"], ["9", "runs finished", "1 failed this week", "muted"], ["On", "approve from Omnex", "and from your phone", "accent"]])}
        <div class="g2">${perms()}${waiting()}</div>
        ${agents(3)}
        <div class="g2">${card("Alerts and usage", [N[3], N[5]].map((n) => nrow(n)).join(""), { icon: "warn", more: "All 6" })}${card("Runs and other", [N[4], N[1]].map((n) => nrow(n)).join(""), { icon: "auto", more: "All 4" })}</div>
      </div><style>.lay-1 .card .nrow{padding:8px 4px}</style>`,
  });
  // 2 List and detail
  L.push({
    name: "List and detail",
    where: "Group filters and search sit above the notification list on the left; the selected request's Deny and Allow are in its detail header on the right, with Replay and Resume below.",
    best: "Reading each alert or request in full before you act on it.",
    html: () => `${css}<div class="ld" style="grid-template-columns:420px 1fr">
        <div class="ld-l"><div class="ld-lh"><div class="row"><b style="font-size:16px" class="grow">Inbox</b>${btn("Mark all read", { ghost: true, sm: true, icon: "check" })}</div>${search("Search the inbox")}${seg(GROUPS.slice(0, 5), 0)}</div><div class="ld-items" style="gap:0">${N.slice(0, 11).map((n, i) => nrow(n, { on: i === 0 })).join("")}</div></div>
        <div class="ld-r">
          <div class="pbar" style="height:72px">${icn(N[0], 36)}<div class="col" style="gap:2px"><b style="font-size:16px">Claude Code needs permission in Omnex</b><small class="m">Phone AI download screen · omnex/phone-ai · 2 min ago</small></div><span class="grow"></span>${btn("Deny", { ghost: true })}${btn("Allow", { pri: true })}</div>
          <div class="scroll pad24 stack">
            <div class="approve" style="margin:0"><div><b>Run a command</b><code>npm run build</code><span class="small m">In D:\\Code\\omnex\\.omnex\\worktrees\\phone-ai · waits 1:42 more, then asks in the terminal</span></div></div>
            <div class="g2">
              ${card("Session", `${prop("Agent", `${av("cc", 18)} Claude Code · Opus 5.5`)}${prop("Project", "Omnex")}${prop("Account", "This computer's sign-in")}${prop("Context", `${meter(34, "ok", { cls: "pm" })} 34%`)}${prop("Tool calls", "38 · 22 min")}`, { icon: "terminal" })}
              ${card("Why it asks", `<p class="small" style="margin:0;line-height:1.6;color:var(--muted)">The session runs in Ask mode, so every command needs your answer. Accept edits lets it edit files freely but it still asks before commands.</p><div class="row" style="gap:8px;margin-top:12px">${chip("Ask", { on: true, icon: "check" })}${chip("Accept edits")}${chip("Plan")}</div>`, { icon: "info" })}
            </div>
            ${card("Session so far", `${[["you", "You", "Show every local model with its size and a progress bar.", "11:10 PM"], ["ai", "AI", "I'll update ModelDownload.tsx and the phone list.", "11:11 PM"], ["tool", "Tool", "Edited src/components/ModelDownload.tsx · +88 −12", "11:18 PM"], ["tool", "Tool", "Ran npm test · 214 passed", "11:24 PM"], ["ai", "AI", "Before I build the phone bundle I need to run npm run build.", "11:32 PM"]].map(([c, k, t, tm]) => `<div class="rstep"><span class="rk r-${c}">${k}</span><span>${esc(t)}</span><span class="small c-dim">${tm}</span></div>`).join("")}`, { icon: "list", right: `${btn("Replay", { sm: true, ghost: true })}${btn("Resume", { sm: true })}` })}
            ${card("Earlier requests in this session", `${wl("Edit <code>src/components/ModelDownload.tsx</code>", `<span class="c-ok">Allowed</span> · 11:12 PM`, { icon: "edit" })}${wl("Edit <code>src/lib/phone.ts</code>", `<span class="c-ok">Allowed</span> · 11:15 PM`, { icon: "edit" })}${wl("Run <code>npm test</code>", `<span class="c-ok">Allowed from your phone</span> · 11:23 PM`, { icon: "terminal" })}`, { icon: "shield" })}
          </div>
        </div>
      </div><style>.pm{width:110px;display:inline-block}</style>`,
  });
  // 3 Bento grid
  L.push({
    name: "Bento grid",
    where: "Permission requests are the biggest tile with Allow and the Approve from Omnex switch; Mark all read is top right and each smaller tile has its own action.",
    best: "A glance at how many things need you and how close you are to your limits.",
    html: () => `${css}<style>.lay-3 .bento{grid-template-columns:repeat(4,1fr);grid-template-rows:auto 1fr .7fr}.lay-3 .bento>div{display:flex;min-height:0}.lay-3 .bento>div>.card{flex:1}.tile-k{font-size:12px;color:var(--muted);margin-top:8px}.mt12{margin-top:12px}</style>
      ${topbar("Inbox", { icon: "inbox", sub: "7 unread · 4 need you", right: headBtns })}
      <div class="bento">
        <div style="grid-column:1/3">${perms({ timer: true })}</div>
        <div style="grid-column:3/5;grid-row:1/3">${card("Notifications", `${seg(GROUPS, 0, { cls: "mb8" })}${N.slice(1, 9).map((n) => nrow(n)).join("")}`, { icon: "bell", more: "All 13" })}</div>
        <div>${card("Waiting on you", `<div class="big-num">2</div><div class="col mt12" style="gap:2px">${wl("Codex in RovePlay <small>· npm or pnpm?</small>", "25m", { lead: av("codex", 20) })}${wl("Weekly usage report <small>· approve</small>", "1h", { lead: av("claude", 20) })}</div><div class="row" style="gap:6px;margin-top:auto">${btn("Approve task", { sm: true })}${btn("Open terminal", { sm: true, ghost: true })}</div>`, { icon: "bell" })}</div>
        <div>${card("Agents live", `<div class="big-num">3</div><div class="col mt12" style="gap:2px">${wl("Omnex <small>· working</small>", "ctx 41%", { lead: `<i class="live on"></i>` })}${wl("RovePlay <small>· waiting</small>", "ctx 18%", { lead: `<i class="live on"></i>` })}${wl("omnex-source <small>· tool</small>", `<span class="c-warn">ctx 85%</span>`, { lead: `<i class="live on"></i>` })}</div>`, { icon: "terminal", more: "Agents" })}</div>
        <div>${card("Claude limit", `<div class="big-num c-warn">80<small>%</small></div><div class="tile-k">5-hour window · resets 2:14 AM</div>${meter(80, "warn", { cls: "mt12" })}<div class="tile-k">About 50 min left at this pace</div><div class="row small" style="margin-top:12px"><span class="m grow">Week</span><b>61%</b></div>${K.meter(61, "warn", { cls: "mt6" })}`, { icon: "usage", more: "Limits" })}</div>
        <div>${card("Spending spike", `<div class="big-num c-bad">$4<small>.10</small></div><div class="tile-k">in the last hour on the Claude API</div><div class="tile-k">3 Opus requests with long context</div><div class="mt12">${K.spark([2, 2, 3, 2, 3, 2, 4, 3, 9, 14], { w: 240, h: 40, c: "var(--bad)" })}</div>`, { icon: "dollar", more: "Charts" })}</div>
        <div>${card("Slack", `${wl("<b>#design</b> <small>· mentioned you</small>", "15m", { icon: "hash" })}${wl("<b>#releases</b> <small>· 5.10.1 is out</small>", "1h", { icon: "hash" })}${wl("<b>Sam</b> <small>· sent a file</small>", "3h", { icon: "user" })}${wl("<b>#general</b> <small>· 4 new</small>", "5h", { icon: "hash" })}`, { icon: "hash", more: "Open Slack" })}</div>
        <div>${card("Runs finished", `<div class="big-num">9</div><div class="tile-k">this week · 1 failed</div><div class="col mt12" style="gap:2px">${wl("Nightly backup", `<span class="c-ok">done</span>`, { icon: "server" })}${wl("Weekly report", `<span class="c-warn">approve</span>`, { icon: "auto" })}${wl("Slack summary", `<span class="c-ok">done</span>`, { icon: "hash" })}</div>`, { icon: "auto", more: "Queue" })}</div>
      </div><style>.mb8{margin-bottom:8px}</style>`,
  });
  // 4 Tabs and toolbar
  const ncard = (n) => `<div class="ccard2 ${n.un ? "un" : ""}"><div class="row">${icn(n, 30)}<b class="grow ell">${esc(n.t)}</b>${n.un ? `<i class="ud2"></i>` : ""}</div><p>${esc(n.b)}</p><div class="row small m" style="margin-top:auto">${av(n.k, 18)}<span class="grow">${K.AI[n.k].n}</span><span>${n.ago}</span></div></div>`;
  L.push({
    name: "Tabs and toolbar",
    where: "Tabs split the inbox into All, Agents, Alerts, Usage, Runs, Other and Slack; search, AI filter, Unread only and sort are in the toolbar; Mark all read is top right.",
    best: "Sorting a busy inbox by kind, like folders in an email app.",
    html: () => `${css}<style>.ccard2{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px;display:flex;flex-direction:column;gap:8px;min-width:0}.ccard2.un{border-color:#2f2a40}.ccard2 p{margin:0;color:var(--muted);font-size:12.5px;line-height:1.5;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}.ud2{width:7px;height:7px;border-radius:50%;background:var(--accent-soft)}</style>
      ${topbar("Inbox", { icon: "inbox", sub: "13 today · 7 unread", right: headBtns })}
      ${tabs([["All", 13], ["Agents", 3], ["Alerts", 4], ["Usage", 2], ["Runs", 2], ["Other", 2], ["Slack", 4]], 0)}
      <div class="toolbar">${search("Search the inbox", { cls: "grow" })}${chip("Every AI", { icon: "filter", caret: true })}${toggle(true, "Unread first")}<div class="vr"></div>${chip("Newest first", { icon: "sort", caret: true })}</div>
      <div class="scroll pad24" style="display:grid;grid-template-columns:repeat(3,1fr);grid-auto-rows:136px;gap:16px">${N.slice(0, 15).map(ncard).join("")}<div class="ccard2" style="border-style:dashed;background:transparent;align-items:center;justify-content:center;color:var(--muted)">${I("bell", 18)}<span class="small">Connect live telemetry on the Usage page for more agent alerts</span></div><div class="ccard2" style="border-style:dashed;background:transparent;align-items:center;justify-content:center;color:var(--muted)">${I("phone", 18)}<span class="small">Approvals also reach your phone</span></div></div>`,
  });
  // 5 Inspector
  L.push({
    name: "Inspector",
    where: "The inbox list fills the center in Needs you, Today and Earlier sections; the right inspector shows the selected agent with Replay and Resume at its foot.",
    best: "Watching your coding agents: who is working, waiting or nearly out of context.",
    html: () => `${css}<div class="row" style="flex:1;min-height:0;align-items:stretch;gap:0">
      <div class="col grow" style="min-height:0">${topbar("Inbox", { icon: "inbox", sub: "7 unread", right: headBtns })}
        <div class="scroll pad24 stack">
          ${perms({ note: false })}
          ${card("Agents now", AGENTS.slice(0, 3).map((a, i) => `<div class="${i === 2 ? "selrow" : ""}">${agentRow(a[0], a[1], a[2], a[3], { ...a[4], btns: false })}</div>`).join(""), { icon: "terminal" })}
          ${card("Today", N.slice(3, 8).map((n) => nrow(n)).join(""), { icon: "bell", right: seg(GROUPS.slice(0, 4), 0) })}
        </div>
      </div>
      <aside class="insp">
        <div class="insp-h"><i class="live on"></i><b class="grow ell">Claude Code · omnex-source</b>${ib("x", { sm: true })}</div>
        <div class="insp-b">
          <div class="isec">${cap("Status")}${prop("State", `${tag("Using a tool", "ok", { dot: true })}`)}${prop("Doing", "Bash: npm test")}${prop("Tool calls", "112")}${prop("Started", "9:40 PM")}</div>
          <div class="isec">${cap("Context")}<div class="row small" style="margin-bottom:6px"><span class="m grow">Context window</span><b class="c-warn">85%</b></div>${meter(85, "warn")}<p class="small c-dim" style="margin:8px 0 0">Near the limit: start a new session or let it compact.</p></div>
          <div class="isec">${cap("Account")}${prop("Model", "Opus 5.5")}${prop("Tokens", "640k this session")}${prop("Sign-in", "This computer's sign-in")}${prop("Turns", "26")}</div>
          <div class="isec">${cap("Last steps")}${[["r-tool", "Tool", "Ran npm test", "11:37 PM"], ["r-ai", "AI", "Fixing the import order in api.ts", "11:35 PM"], ["r-tool", "Tool", "Edited src/lib/api.ts · +6 −2", "11:33 PM"]].map(([c, k, t, tm]) => `<div class="rstep" style="grid-template-columns:40px 1fr auto"><span class="rk ${c}">${k}</span><span>${t}</span><span class="small c-dim">${tm}</span></div>`).join("")}</div>
        </div>
        <div class="insp-f">${btn("Replay", { ghost: true, icon: "list" })}${btn("Resume", { pri: true, icon: "terminal" })}</div>
      </aside></div><style>.selrow{background:#1a1726;border-radius:8px;box-shadow:inset 2px 0 0 var(--accent);padding:0 10px}.selrow .arow{border-top-color:transparent}</style>`,
  });
  // 6 Columns
  const bc = (n, o = {}) => `<div class="bc ${o.cls ?? ""}"><div class="row" style="align-items:flex-start;gap:10px">${icn(n, 28)}<div class="bc-t grow">${esc(n.t)}</div>${n.un ? `<i class="ud3"></i>` : ""}</div><p>${esc(n.b)}</p><div class="row small m" style="gap:8px">${av(n.k, 18)}<span class="grow">${K.AI[n.k].n}</span><span class="c-dim">${n.ago}</span></div>${o.foot ? `<div class="row" style="gap:6px">${o.foot}</div>` : ""}</div>`;
  L.push({
    name: "Columns",
    where: "Columns by kind: Needs you, Agents, Alerts and usage, Runs and other; Allow, Approve and Resume are on the cards; Mark all read is top right.",
    best: "Seeing at once which kind of thing is piling up.",
    html: () => `${css}<style>.ud3{width:7px;height:7px;border-radius:50%;background:var(--accent-soft);margin-top:6px;flex:none}</style>${topbar("Inbox", { icon: "inbox", sub: "By kind", right: headBtns })}
      <div class="board" style="grid-template-columns:repeat(4,1fr)">
        <div class="bcol"><div class="bcol-h">${dot("need")}<b>Needs you</b><em>4</em></div><div class="bcol-b">
          ${bc({ ...N[0], t: "Run npm run build", b: "Claude Code in Omnex · Phone AI download screen · 1:42 left" }, { cls: "hl", foot: `${btn("Deny", { sm: true, ghost: true })}${btn("Allow", { sm: true, pri: true })}` })}
          ${bc({ ...N[0], t: "Edit src/pages/PhonePage.tsx", b: "Claude Code in Omnex · 1:51 left" }, { cls: "hl", foot: `${btn("Deny", { sm: true, ghost: true })}${btn("Allow", { sm: true })}` })}
          ${bc(N[2], { cls: "hl", foot: tag("Open its terminal to answer", "warn") })}
          ${bc(N[4], { cls: "hl", foot: `${btn("Decline", { sm: true, ghost: true })}${btn("Approve", { sm: true })}` })}
        </div></div>
        <div class="bcol"><div class="bcol-h">${dot("run")}<b>Agents</b><em>5</em></div><div class="bcol-b">
          ${AGENTS.map((a) => `<div class="bc"><div class="row" style="gap:10px">${a[4].live ? `<i class="live on"></i>` : `<i class="live"></i>`}${av(a[0], 22)}<b class="grow ell">${a[1]} · ${a[2]}</b></div><p>${a[3].split(" · ").slice(0, 3).join(" · ")}</p><div class="row" style="gap:6px">${btn("Replay", { sm: true, ghost: true })}${btn("Resume", { sm: true, ghost: true })}</div></div>`).join("")}
        </div></div>
        <div class="bcol"><div class="bcol-h">${dot("need")}<b>Alerts and usage</b><em>6</em></div><div class="bcol-b">
          ${[N[3], N[5], N[6], N[7], N[9]].map((n) => bc(n)).join("")}
        </div></div>
        <div class="bcol"><div class="bcol-h">${dot("done")}<b>Runs and other</b><em>4</em></div><div class="bcol-b">
          ${[N[1], N[10], N[8], N[11]].map((n) => bc(n)).join("")}
        </div></div>
      </div>`,
  });
  // 7 Table first
  const KIND = { agents: "Agent", alerts: "Alert", usage: "Usage", runs: "Run", other: "Other" };
  L.push({
    name: "Table first",
    where: "Group chips and search sit above a sticky-header table; Mark read, Open and Clear act on the selected rows from the bulk bar; Mark all read is top right.",
    best: "Bulk-clearing a long inbox after a day away.",
    html: () => `${css}${topbar("Inbox", { icon: "inbox", sub: "13 notifications", right: headBtns })}
      <div class="toolbar"><div class="fchips">${GROUPS.map(([g, n], i) => chip(g, { on: i === 0, count: n })).join("")}${chip("Every AI", { icon: "filter", caret: true })}</div><span class="grow"></span>${search("Search", { cls: "w220" })}</div>
      <div style="padding:12px 0 0"><div class="bulk"><b>3 selected</b><span class="m small">ChatGPT limit reset, Nightly backup done, Omnex 5.10.1 installed</span><span class="grow"></span>${btn("Open", { sm: true, ghost: true, icon: "open" })}${btn("Clear", { sm: true, ghost: true, icon: "trash" })}${btn("Mark read", { sm: true, pri: true, icon: "check" })}</div></div>
      <div class="scroll" style="padding:12px 24px 24px"><div class="tblwrap"><table class="tbl"><colgroup><col style="width:44px"><col style="width:28px"><col><col style="width:110px"><col style="width:130px"><col style="width:120px"><col style="width:80px"></colgroup>
        <thead><tr><th></th><th></th><th>Notification</th><th>Kind</th><th>From</th><th>Status</th><th class="num">When ${I("chevD", 11)}</th></tr></thead>
        <tbody>${N.map((n, i) => { const sel = i === 9 || i === 10 || i === 11; return `<tr class="${sel ? "sel" : ""}"><td>${cb(sel)}</td><td>${n.un ? `<i class="udt"></i>` : ""}</td><td><span class="cellt">${icn(n, 26)}<span class="col" style="min-width:0"><b class="ell">${esc(n.t)}</b><span class="small m ell">${esc(n.b)}</span></span></span></td><td class="m">${KIND[n.g]}</td><td><span class="cellt">${av(n.k, 20)}<span class="m">${K.AI[n.k].n}</span></span></td><td>${n.un ? tag("Unread", "accent") : tag("Read", "muted")}</td><td class="num m">${n.ago}</td></tr>`; }).join("")}</tbody></table></div></div>
      <style>.w220{width:220px}.tblwrap{border:1px solid var(--line);border-radius:12px;overflow:hidden;background:#141414}.tbl tr:last-child td{border-bottom:0}.lay-7 .tbl td{height:52px}.udt{display:block;width:7px;height:7px;border-radius:50%;background:var(--accent-soft)}</style>`,
  });
  // 8 Focus
  L.push({
    name: "Focus",
    where: "One calm column with only what needs a decision, each with its own Allow, Answer or Approve; Mark all read, the Approve from Omnex switch and the group filter float in a bar at the bottom.",
    best: "Answering agents quickly without the noise of every alert.",
    html: () => `${css}<div class="scroll" style="display:flex;justify-content:center;padding:48px 32px 112px"><div style="width:720px;display:flex;flex-direction:column;gap:24px">
        <div><div class="g-hello" style="font-size:28px">4 things need you</div><div class="g-sub" style="font-size:14px">2 permission requests, a question from Codex and a task to approve.</div></div>
        <div>${cap("Permission requests")}<div class="card" style="padding:4px 16px">${perm("Run <code>npm run build</code>", "Omnex · Phone AI download screen · 2 min ago", { timer: "1:42 left" })}${perm("Edit <code>src/pages/PhonePage.tsx</code>", "Omnex · Phone AI download screen · 2 min ago", { timer: "1:51 left", pri: false })}</div></div>
        <div>${cap("Waiting on you")}<div class="card" style="padding:4px 16px"><div class="prow" style="border-top:0">${av("codex", 28)}<div class="grow col" style="gap:2px"><b>Codex in RovePlay</b><span class="small m">Which package manager should I use: npm or pnpm?</span></div>${btn("Open terminal", { sm: true })}</div><div class="prow">${av("claude", 28)}<div class="grow col" style="gap:2px"><b>Weekly usage report</b><span class="small m">Task waiting for approval · Claude · Opus 5.5</span></div>${btn("Decline", { sm: true, ghost: true })}${btn("Approve", { sm: true })}</div></div></div>
        <div>${cap("Agents now")}<div class="card" style="padding:4px 16px">${AGENTS.slice(0, 3).map((a) => agentRow(a[0], a[1], a[2], a[3].split(" · ").slice(0, 3).join(" · "), { ...a[4], btns: false })).join("")}</div></div>
      </div></div>
      ${fab(`${btn("Mark all read", { pri: true, icon: "check" })}<span class="vr"></span>${toggle(true, "Approve from Omnex", { cls: "fabt" })}<span class="vr"></span>${chip("Needs you", { on: true, caret: true })}${btn("Clear", { ghost: true })}<span class="fab-t">3 more alerts hidden</span>`)}
      <style>.fabt{padding:0 8px}.lay-8 .card .prow,.lay-8 .card .arow{min-height:60px}</style>`,
  });
  // 9 Timeline
  const ev = (t, n, o = {}) => `<div class="tli"><div class="tt">${t}</div><div class="tn"><span class="${{ warn: "warn", bad: "bad", ok: "ok", accent: "acc", muted: "" }[n.tone]}">${I(n.ic, 14)}</span></div><div class="tc"><div class="row">${av(n.k, 18)}<b class="grow ell">${esc(n.t)}</b>${n.un ? tag("Unread", "accent") : ""}</div><p>${esc(n.b)}</p>${o.foot ? `<div class="row" style="margin-top:10px;gap:6px">${o.foot}</div>` : ""}</div></div>`;
  L.push({
    name: "Timeline",
    where: "A calendar, kinds and AIs sit in the left rail; the inbox runs down the middle by time with day separators; Allow and Approve are inline; Mark all read is top right.",
    best: "Reconstructing what happened and when, like an activity log.",
    html: () => `${css}${topbar("Inbox", { icon: "inbox", sub: "Activity", right: headBtns })}
      <div class="row" style="flex:1;min-height:0;align-items:stretch;gap:0">
        <aside style="width:256px;flex:none;border-right:1px solid var(--line);padding:20px 16px;display:flex;flex-direction:column;gap:20px;background:#121212">
          ${calendar({ today: 5, marks: [2, 3, 4, 5] })}
          <div>${cap("Kinds")}${GROUPS.slice(1).map(([g, n]) => `<div class="tn2">${cb(true)}<span>${g}</span><small>${n} unread</small></div>`).join("")}</div>
          <div>${cap("From")}<div class="row wrap" style="gap:6px">${chip("Claude Code", { on: true })}${chip("Codex", { on: true })}${chip("Claude", { on: true })}${chip("Slack")}${chip("Omnex")}</div></div>
        </aside>
        <div class="scroll" style="padding:24px 40px"><div class="tl" style="max-width:860px">
          ${K.dayrule("Today", "Saturday, December 5")}
          ${ev("11:38 PM", N[0], { foot: `${btn("Deny", { sm: true, ghost: true })}${btn("Allow", { sm: true, pri: true })}` })}
          ${ev("11:25 PM", N[1])}
          ${ev("11:15 PM", N[2], { foot: btn("Open its terminal", { sm: true }) })}
          ${ev("11:00 PM", N[3])}
          ${ev("10:40 PM", N[4], { foot: `${btn("Decline", { sm: true, ghost: true })}${btn("Approve", { sm: true })}` })}
          ${K.dayrule("Yesterday", "Friday, December 4")}
          ${ev("9:00 PM", N[12])}
          ${ev("6:15 PM", N[8], { foot: `${btn("Review", { sm: true, ghost: true })}${btn("Open in Code", { sm: true, ghost: true })}` })}
          ${ev("3:00 AM", N[10])}
          ${ev("1:14 AM", N[11])}
        </div></div>
      </div>`,
  });
  // 10 Workspace
  L.push({
    name: "Workspace",
    where: "Inbox sections and Slack channels are a tree on the left, agents fill the middle and the selected session's step-by-step replay is on the right with Resume at its foot.",
    best: "Following an agent's work in detail while the rest of the inbox stays one click away.",
    html: () => `${css}${topbar("Inbox", { icon: "inbox", sub: "Agents", right: headBtns })}
      <div class="ws" style="grid-template-columns:240px 1fr 420px">
        <section style="background:#121212"><div class="ws-h">Inbox</div><div class="tree">
          <div class="tn2">${I("shield", 14)}<span>Permission requests</span><small>2</small></div>
          <div class="tn2">${I("bell", 14)}<span>Waiting on you</span><small>2</small></div>
          <div class="tn2 on">${I("terminal", 14)}<span>Agents today</span><small>5</small></div>
          <div class="tn2 h">Notifications</div>
          ${GROUPS.map(([g, n], i) => `<div class="tn2">${I(["inbox", "terminal", "warn", "usage", "auto", "more"][i], 14)}<span>${g}</span><small>${n}</small></div>`).join("")}
          <div class="tn2 h">Slack</div>
          <div class="tn2">${I("hash", 14)}<span>design</span><small>1</small></div>
          <div class="tn2">${I("hash", 14)}<span>releases</span></div>
          <div class="tn2">${I("hash", 14)}<span>general</span></div>
          <div class="tn2">${I("hash", 14)}<span>omnex-builds</span></div>
          <div class="tn2">${I("user", 14)}<span>Sam</span><small>1</small></div>
          <div class="tn2">${I("user", 14)}<span>Jordan</span></div>
          <div class="tn2 h">Saved</div>
          <div class="tn2">${I("star", 14)}<span>Needs me</span></div>
          <div class="tn2">${I("star", 14)}<span>Spending alerts</span></div>
        </div></section>
        <section><div class="ws-h">Agents today<span class="m">· every Claude Code and Codex session from the last day</span></div>
          <div class="scroll" style="padding:16px;display:flex;flex-direction:column;gap:16px">
            ${stats([["3", "live now", "2 working · 1 waiting", "ok"], ["1.0M", "tokens today", "on 2 accounts", "muted"], ["85%", "highest context", "omnex-source", "warn"]])}
            <div class="card" style="padding:4px 16px">${AGENTS.map((a, i) => `<div class="${i === 0 ? "selrow" : ""}">${agentRow(a[0], a[1], a[2], a[3], { ...a[4], btns: false })}</div>`).join("")}</div>
            ${card("Permission requests", `${perm("Run <code>npm run build</code>", "Omnex · 2 min ago", { timer: "1:42 left" })}${perm("Edit <code>src/pages/PhonePage.tsx</code>", "Omnex · 2 min ago", { timer: "1:51 left", pri: false })}`, { icon: "shield", right: toggle(true, "Approve from Omnex") })}
            ${waiting()}
          </div></section>
        <section style="background:#121212"><div class="ws-h">${I("list", 14)}Omnex · replay<span class="grow"></span>${ib("x", { sm: true })}</div>
          <div class="scroll" style="padding:4px 16px 16px">${[["you", "You", "Give every session its own worktree and a finish bar.", "10:52 PM"], ["ai", "AI", "I'll add a worktree helper in Rust and a finish bar.", "10:53 PM"], ["tool", "Tool", "Read src-tauri/src/workbench.rs", "10:54 PM"], ["tool", "Tool", "Edited src-tauri/src/worktree.rs · +142", "11:02 PM"], ["tool", "Tool", "Edited src/components/SessionBar.tsx · +38 −4", "11:09 PM"], ["tool", "Tool", "Ran cargo test · 321 passed", "11:20 PM"], ["ai", "AI", "Tests pass. Wiring the finish bar to Review and Merge.", "11:21 PM"], ["tool", "Tool", "Edited src/pages/CodePage.tsx · +24 −6", "11:30 PM"], ["you", "You", "Use a dashed border for queued sessions.", "11:34 PM"], ["ai", "AI", "Done; queued sessions now use a dashed card.", "11:36 PM"]].map(([c, k, t, tm]) => `<div class="rstep"><span class="rk r-${c}">${k}</span><span>${esc(t)}</span><span class="small c-dim">${tm}</span></div>`).join("")}<p class="small m" style="margin:12px 0 0">4 prompts · 38 tool calls · 182k tokens</p></div>
          <div class="insp-f">${btn("Open in Code", { ghost: true, icon: "code" })}${btn("Resume", { pri: true, icon: "terminal" })}</div></section>
      </div><style>.selrow{background:#1a1726;border-radius:8px;box-shadow:inset 2px 0 0 var(--accent);padding:0 10px}.selrow .arow{border-top-color:transparent}.lay-10 .rstep{grid-template-columns:44px 1fr auto}</style>`,
  });

  window.PAGES["04-inbox"] = { title: "Inbox", side: "inbox", layouts: L };
})();
