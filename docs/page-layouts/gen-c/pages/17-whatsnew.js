// 17 What's New and Roadmap: src/pages/WhatsNewPage.tsx, RoadmapPage.tsx, src/lib/changelog.ts (release
// notes), docs/roadmap.json (releases). 5.11 Omnex in Chrome comes from docs/superpowers/specs/2026-12-05-omnex-in-chrome-design.md.
(() => {
  const { I, btn, chip, badge, dot, cb, seg, input, sel, meter, kv, h3, link, stat, ring, cal } = window.K;
  const L = window.L;

  const R = [
    { v: "5.10.1", d: "Dec 4", date: "December 4, 2026", t: "Skills and connectors per project", h: 4, f: 0, installed: true },
    { v: "5.10.0", d: "Dec 4", date: "December 4, 2026", t: "Coding cockpit", h: 13, f: 0 },
    { v: "5.9.0", d: "Dec 4", date: "December 4, 2026", t: "Every AI, every account", h: 15, f: 2 },
    { v: "5.8.5", d: "Dec 4", date: "December 4, 2026", t: "Pay what you want", h: 5, f: 0 },
    { v: "5.8.4", d: "Dec 3", date: "December 3, 2026", t: "Phone and polish", h: 11, f: 3 },
    { v: "5.8.2", d: "Dec 2", date: "December 2, 2026", t: "Claude accounts on a Mac", h: 1, f: 1 },
    { v: "5.8.1", d: "Dec 1", date: "December 1, 2026", t: "The right account, live", h: 1, f: 1 },
    { v: "5.8.0", d: "Dec 1", date: "December 1, 2026", t: "Claude and ChatGPT in Omnex, and agents you can steer", h: 7, f: 2 },
    { v: "5.7.1", d: "Dec 1", date: "December 1, 2026", t: "Carbon Pro: a cleaner, more professional look", h: 4, f: 4 },
    { v: "5.7.0", d: "Dec 1", date: "December 1, 2026", t: "Live foundation: your AI dashboard, Inbox and Voice Studio", h: 7, f: 2 },
    { v: "5.6.11", d: "Dec 1", date: "December 1, 2026", t: "Live usage every second and a tidier Settings", h: 5, f: 2 },
    { v: "5.6.10", d: "Nov 30", date: "November 30, 2026", t: "Multiple AI accounts and a new look", h: 5, f: 2 },
    { v: "5.6.9", d: "Nov 30", date: "November 30, 2026", t: "Live plan usage and a collapsible menu", h: 4, f: 0 },
    { v: "5.6.8", d: "Nov 30", date: "November 30, 2026", t: "AI Chat toolbar: terminal, changes, browser and files", h: 5, f: 0 },
  ];
  const H1 = [
    "Skills just for one project: the new plug button on the Code page (also in each environment's menu) opens Skills and connectors. Skills you add there load only in that project's Claude Code and Codex sessions.",
    "Add a skill folder, move one of your own skills into the project, or pick \"One project only…\" when you install a skill from the skills store. Project skills are kept in Omnex's data folder, so your repository stays untouched.",
    "Turn any of your skills or connectors off for one project. Omnex passes the switches to Claude Code and Codex each time a session starts there.",
    "Editing an environment keeps its switches, environment files carry them, and removing an environment removes its project skills.",
  ];
  const H0 = [
    ["code", "Code: a new page next to Chat where Claude Code and Codex work in your projects, live, with no terminal window."],
    ["laptop", "Environments: pick a folder or create one, with optional environment variables. Choose environment sits in the top bar."],
    ["imp", "Omnex finds the projects Claude Code and Codex already use, adds the recent ones (with Review and Undo) and keeps their sessions in sync."],
    ["worktree", "A worktree for every session, so agents run at once on one repository. When it's done: Merge, Keep as branch, or Discard."],
    ["shield", "Ask, Accept edits, Plan or Auto for each session (Auto only inside a worktree). Permission prompts show as Allow / Deny cards."],
    ["diff", "Review the full diff, undo a file or one change, comment on lines and commit with a message the AI suggests and you edit."],
    ["branch", "Pull requests with an AI-drafted description. A failing check goes back to the same session to fix, three tries at most. Merge asks first."],
    ["play", "Run and test: Run starts the dev server in a preview pane; Tests shows results and hands a failure to the agent."],
    ["docs", "Type @ to point the agent at files, folders, notes, chats or a web page. One editor keeps CLAUDE.md and AGENTS.md in step."],
    ["fwd", "Keep going: when a plan runs out mid-task, continue on the other agent or another account in the same worktree. It asks first."],
    ["overview", "A session board on Overview and in the Code sidebar, Code sessions in History, and cost, plan use and context per session."],
    ["phone", "Sessions on your always-on PC, steered from this computer or the phone: approve, comment, merge or start a task."],
    ["menu", "Chat and Code share a side panel with one big Menu button. Settings → Appearance has ten looks and ten menus."],
  ];
  const RM = [
    { v: "5.11", n: "Omnex in Chrome", st: "next", items: 14, goal: "Claude or ChatGPT does tasks in your own browser with your sign-ins, from any part of Omnex." },
    { v: "6.0", n: "Platform and intelligence", st: "planned", items: 16, goal: "Omnex picks the right AI for each job, learns which AI works best for you, and opens up to scripts, plugins and more platforms." },
    { v: "6.2", n: "Desktop assistant", st: "planned", items: 2, goal: "Omnex everywhere in Windows and macOS." },
    { v: "5.10", n: "Coding cockpit", st: "built", items: 14, goal: "Coding inside Omnex as good as the Claude and ChatGPT apps: sessions, worktrees, review, pull requests, preview and tests." },
    { v: "5.9", n: "Every AI, every account", st: "built", items: 29, goal: "More AIs and local servers in one live view, accounts that rotate themselves and one history across every AI." },
    { v: "5.8.5", n: "Pay what you want", st: "built", items: 1, goal: "Omnex stays free; anyone can support it with any amount." },
    { v: "5.8.4", n: "Phone and polish", st: "built", items: 9, goal: "The phone sees agents and approves them, updates other devices, and Notes sync to every device." },
    { v: "5.8", n: "Agents and control, plus Claude and ChatGPT in Omnex", st: "built", items: 25, goal: "Every coding agent visible and steerable from Omnex and the phone." },
    { v: "5.7", n: "Live foundation", st: "built", items: 21, goal: "Every Claude and ChatGPT number arrives the moment it happens; the home screen becomes your own." },
    { v: "5.6", n: "Teams, documents, images and research", st: "built", items: 9, goal: "AI teams, autopilot, documents, images, web research, voice input and a richer phone." },
    { v: "5.5", n: "Simpler, organized Omnex", st: "built", items: 5, goal: "A simpler default app, merged pages, new looks, private-server guide and one-click updates for every device." },
    { v: "5.4", n: "Omnex Mobile 2.0", st: "built", items: 3, goal: "Chat, statistics, tasks and PC control from the phone." },
  ];
  const CHROME = ["Side panel and an Omnex tab group", "Approvals before buying or sending", "Shortcuts, recordings and chains", "Schedules and page watching", "Many background tasks at once", "Page and writing tools", "Save pages into Notes or a project", "Browsing memory (off by default)", "Search your browsing history with AI", "Voice in the side panel", "Developer tools for Code sessions", "Tasks from AI Chat, Code, Automation and the phone", "Native messaging or a paired local connection", "Chrome, Edge, Brave, Arc, Opera and Vivaldi"];
  const SIX = ["Data analysis", "Smart routing and cost-quality preview", "Which AI is best for you", "Monthly recap", "Branching conversations", "Local API and command-line companion", "Plugin widgets and connectors", "Stream Deck and Raycast actions", "Linux edition", "Cloud and enterprise AIs", "Image servers and more coding agents", "Website, package managers and privacy promise", "Community and content", "AI Extension System", "MCP Integration", "Workflow Marketplace"];
  const CODING = ["Agent sessions inside Omnex", "Permission modes and plan first", "A worktree for every session", "Review with line comments", "Session board and notices", "Pull requests, checks and auto-fix", "Run, preview and test", "Sessions on your always-on PC", "Coding from the phone", "Project setup and @-mentions", "Keep going on another AI", "Code page and environments", "Bring environments in and out", "Menu button and recents sidebar"];
  const stBadge = (st) => (st === "built" ? badge("✓ Built", "ok") : st === "next" ? badge("Next", "acc") : badge("Planned"));
  const tourBtn = (o = {}) => btn("Show me what's new", { pri: true, icon: "play", cls: o.cls ?? "" });
  const hubSeg = (on) => seg(["What's New", "Roadmap"], on);
  const relCard = (r, bullets, more = "") => `<section class="x-card"><div class="x-card-h"><div class="x-card-t"><div><b style="font-size:16px">${r.v} · ${r.t}</b></div></div>${r.installed ? badge("installed", "ok") : ""}<span class="x-small">${r.date}</span></div><div class="x-card-b"><ul class="x-bul">${bullets.map((b) => `<li>${b}</li>`).join("")}</ul>${more}</div></section>`;
  const comingNext = `<section class="x-card"><div class="x-card-h"><div class="x-card-t"><div><b>Coming next</b></div></div>${link("Roadmap →")}</div><div class="x-card-b x-gap12">${RM.slice(0, 2).map((r) => `<div class="x-row" style="gap:12px;align-items:flex-start"><span class="mono x-b ${r.st === "next" ? "acc" : ""}" style="height:22px">${r.v}</span><div class="x-grow"><b>${r.n}</b> <span class="t-mut">— ${r.goal}</span></div></div>`).join("")}</div></section>`;

  const layouts = {
    1: () => L.command({
      hub: "About", title: "What's New", summary: "You're on Omnex 5.10.1: Skills and connectors per project.",
      actions: hubSeg("What's New") + tourBtn({ cls: "lg" }),
      stats: stat("5.10.1", "Installed", { icon: "check", sub: "December 4, 2026", subTone: "ok" }) + stat("5 releases", "This week", { icon: "sparkle", sub: "5.8.4 → 5.10.1" }) + stat("17", "Changes in 5.10", { icon: "listv", sub: "13 in 5.10.0 · 4 in 5.10.1" }) + stat("5.11", "Next", { icon: "flag", sub: "Omnex in Chrome" }) + stat("83%", "Roadmap built", { icon: "roadmap", meter: 83, meterTone: "acc" }),
      body: `<div class="x-grid2" style="grid-template-columns:1.25fr 1fr;align-items:start">
          <div class="x-gap16">${relCard(R[0], H1)}${relCard(R[2], ["More AIs: Groq, Grok (xAI), llama.cpp, Jan, GPT4All and any OpenAI-compatible server, with a ★ Smart pick in the model picker.", "Accounts that look after themselves, one history across every AI, and Ctrl K for a command palette.", "Office files, quick entry over any app, Slack inside Omnex and pictures in any chat."], `<div class="x-row" style="margin-top:14px">${link("Show all 15 →")}<span class="x-small">· 2 fixes</span></div>`)}</div>
          <div class="x-gap16">${relCard(R[1], H0.slice(0, 4).map(([, t]) => t), `<div class="x-row" style="margin-top:14px">${link("Show all 13 →")}</div>`)}${comingNext}<section class="x-card"><div class="x-card-h"><div class="x-card-t"><div><b>Earlier this week</b></div></div></div><div class="x-card-b x-gap8">${R.slice(3, 6).map((r) => `<div class="x-row" style="gap:12px"><span class="mono x-small" style="width:48px;color:var(--text)">${r.v}</span><span class="x-grow">${r.t}</span><span class="x-small">${r.d}</span></div>`).join("")}</div></section></div>
        </div>`,
    }),

    2: () => L.listDetail({
      top: { hub: "About", title: "What's New", sub: "14 releases since November 30", mid: `<span style="margin-left:8px">${hubSeg("What's New")}</span>`, right: tourBtn() },
      tools: input("Search release notes") + `<div class="x-row">${chip("All", { on: true })}${chip("5.10")}${chip("5.9")}${chip("5.8")}${chip("Has fixes")}</div>`,
      list: R.slice(0, 12).map((r, i) => L.item({ on: i === 1, lead: `<span class="mono x-b ${r.installed ? "ok" : i === 1 ? "acc" : ""}" style="height:24px;min-width:56px;justify-content:center">${r.v}</span>`, title: r.t, sub: `${r.d} · ${r.h} highlight${r.h === 1 ? "" : "s"}${r.f ? ` · ${r.f} fix${r.f === 1 ? "" : "es"}` : ""}`, right: r.installed ? badge("installed", "ok") : "" })).join(""),
      listFoot: `${I("listv", 14)}<span>Older releases: 5.6.9 and earlier</span>`,
      detail: `<div class="l2-dhead"><span class="x-pi" style="width:52px;height:52px;border-radius:12px;background:#1f1b2e;color:var(--accent-soft)">${I("code", 24)}</span><div class="x-grow"><h2>5.10.0 · Coding cockpit</h2><p>December 4, 2026 · 13 highlights</p></div><div class="x-acts">${btn("Open Code", { icon: "code" })}${btn("Roadmap: 5.10", { ghost: true })}</div></div>
        <div class="l2-dbody" style="gap:0;padding-top:12px">${H0.map(([ic, t]) => `<div class="x-row" style="gap:14px;align-items:flex-start;padding:11px 0;border-bottom:1px solid var(--line)"><span class="x-pi" style="width:30px;height:30px;border-radius:8px;background:#1d1d1d;color:var(--muted)">${I(ic, 15)}</span><span style="line-height:1.5;color:#d4d4d4;padding-top:5px">${t}</span></div>`).join("")}</div>`,
    }),

    3: () => L.bento({
      top: { hub: "About", title: "What's New", sub: "Omnex 5.10.1", mid: `<span style="margin-left:8px">${hubSeg("What's New")}</span>`, right: tourBtn() },
      grid:
        L.tile({ c: 6, r: 2, cls: "hero", title: "Installed", icon: "sparkle", right: badge("5.10.1", "ok"), body: `<div style="font-size:24px;font-weight:650;letter-spacing:-.02em">Skills and connectors per project</div><div class="x-small" style="margin:4px 0 16px">December 4, 2026</div><ul class="x-bul sm">${H1.map((h) => `<li>${h}</li>`).join("")}</ul>` }) +
        L.tile({ c: 3, r: 2, title: "Guided tour", icon: "play", body: `<div style="border-radius:8px;overflow:hidden;border:1px solid var(--line2);position:relative"><img class="x-thumb" style="border:0;border-radius:0" src="/src/assets/looks/look-07.jpg"><span style="position:absolute;left:10px;bottom:10px" class="x-b acc">Step 1 of 6 · Code</span></div><p class="x-small" style="margin-top:12px">A tour of the new features on the real screens.</p><div class="x-gap8" style="margin-top:12px">${["Code page", "Environments", "A worktree for every session", "Review and pull requests"].map((t, i) => `<div class="x-row x-small" style="gap:8px"><span class="x-b ${i === 0 ? "acc" : ""}" style="height:18px;min-width:20px;justify-content:center">${i + 1}</span>${t}</div>`).join("")}<span class="x-small">+2 more steps</span></div><div style="margin-top:auto">${btn("Start the tour", { sm: true, icon: "play" })}</div>` }) +
        L.tile({ c: 3, r: 2, title: "Coming next", icon: "flag", right: badge("Next", "acc"), body: `<div class="mono t-acc" style="font-size:13px">5.11</div><div style="font-size:20px;font-weight:650;margin:2px 0 8px">Omnex in Chrome</div><p class="x-small">${RM[0].goal}</p><div class="x-gap8" style="margin-top:16px">${CHROME.slice(0, 7).map((c) => `<div class="x-row x-small" style="gap:8px;align-items:flex-start">${I("chevR", 12, "t-acc")}${c}</div>`).join("")}</div><div class="x-small" style="margin-top:auto">14 items · publishing approved</div>` }) +
        L.tile({ c: 3, r: 2, title: "Roadmap", icon: "roadmap", body: `<div class="x-row" style="justify-content:center;flex:1">${ring(83, 150, 12, "83%", "built")}</div><div class="x-small" style="text-align:center">248 of 298 planned features are built.</div><div class="x-row" style="margin-top:14px;justify-content:center">${btn("Open Roadmap", { sm: true })}</div>` }) +
        L.tile({ c: 5, r: 2, title: "Recent releases", icon: "history", right: "this week", body: `<div class="x-gap8">${R.slice(1, 8).map((r) => `<div class="x-row" style="gap:12px;min-height:40px;border-bottom:1px solid var(--line)"><span class="mono x-small" style="width:48px;color:var(--text)">${r.v}</span><span class="x-grow x-ell">${r.t}</span><span class="x-small">${r.d}</span></div>`).join("")}</div>` }) +
        L.tile({ c: 4, r: 2, title: "Planned", icon: "cal", right: "6.0 · 6.2", body: `<b>6.0 · Platform and intelligence</b><p class="x-small" style="margin:4px 0 12px">${RM[1].goal}</p><div class="x-row x-wrap" style="gap:6px">${SIX.slice(0, 7).map((s) => chip(s)).join("")}<span class="x-small">+9</span></div><div style="margin-top:auto;padding-top:14px;border-top:1px solid var(--line)"><b>6.2 · Desktop assistant</b><div class="x-small">Clipboard Assistant and Voice Conversation</div></div>` }),
    }),

    4: () => {
      const card = (r) => `<div class="x-gc ${r.st === "next" ? "on" : ""}"><div class="x-gc-h"><span class="mono x-b ${r.st === "next" ? "acc" : r.st === "built" ? "ok" : ""}" style="height:24px;font-size:12px">${r.v}</span><div><b>${r.n.split(",")[0]}</b></div></div><p>${r.goal}</p><div class="x-gc-f">${stBadge(r.st)}<span class="x-small">${r.items} items</span><span class="sp"></span>${meter(r.st === "built" ? 100 : 0, r.st === "built" ? "ok" : "acc")}</div></div>`;
      return L.tabs({
        title: "Roadmap", summary: "You're on Omnex 5.10.1. 248 of 298 planned features are built (83%).",
        actions: tourBtn(),
        tabs: [["What's New", 14], ["Roadmap", 26, true]].map(([t, n, on]) => `<span class="${on ? "on" : ""}">${t}<em>${n}</em></span>`).join(""),
        toolbar: seg(["All", "Built", "Coming up"], "All") + input("Search features", { w: 300 }) + sel("Newest first", { icon: "sort", w: 170 }) + `<span class="sp"></span><div class="x-row" style="width:300px;gap:12px"><span class="x-small" style="white-space:nowrap">83% built</span>${meter(83, "acc")}</div>`,
        content: `<div class="x-grid3">${RM.slice(0, 12).map(card).join("")}</div>`,
      });
    },

    5: () => {
      const r0 = RM[0];
      const row = (r, on) => `<div class="x-r ${on ? "sel" : ""}" style="min-height:64px"><span class="x-dot ${r.st === "built" ? "ok" : r.st === "next" ? "acc" : ""}"></span><span class="mono" style="width:48px;color:var(--text)">${r.v}</span><div class="x-r-t"><b>${r.n}</b><small>${r.goal}</small></div>${stBadge(r.st)}<span class="x-small" style="width:64px;text-align:right">${r.items} items</span></div>`;
      return L.inspector({
        top: { hub: "About", title: "Roadmap", sub: "Every release, built and next", mid: `<span style="margin-left:8px">${hubSeg("Roadmap")}</span>`, right: tourBtn() },
        main: `<div class="x-row" style="gap:16px"><span class="x-small" style="white-space:nowrap">You're on Omnex 5.10.1. 248 of 298 planned features are built (83%).</span>${meter(83, "acc")}</div>
          <div class="x-row">${seg(["All", "Built", "Coming up"], "All")}<span class="sp"></span>${input("Search features", { w: 260, cls: "sm" })}</div>
          <section class="x-card flush"><div class="x-rows" style="margin-top:-1px">${RM.slice(0, 11).map((r, i) => row(r, i === 0)).join("")}</div></section>`,
        insp: `<div class="x-insp-head"><span class="x-pi" style="width:44px;height:44px;border-radius:11px;background:#1f1b2e;color:var(--accent-soft)">${I("globe", 20)}</span><div><b>5.11 · Omnex in Chrome</b><small>Next · 14 items</small></div>${badge("Next", "acc")}</div>
          <div class="x-insp-body">
            ${L.isec("Goal", `<p class="x-small" style="color:#cfcfcf">${r0.goal} It matches Claude in Chrome and adds more: many background tasks, chained shortcuts, page watching and saving into Omnex.</p>`)}
            ${L.isec("Done when", `<p class="x-small" style="color:#cfcfcf">Tasks run in Chrome, Edge, Brave, Arc, Opera and Vivaldi on Windows and macOS, through native messaging or a paired local connection.</p>`)}
            ${L.isec("Items", `<div class="x-gap8">${CHROME.slice(0, 9).map((c) => `<div class="x-row x-small" style="gap:8px;color:#cfcfcf">${I("chevR", 12, "t-acc")}${c}</div>`).join("")}<span class="x-small">+5 more</span></div>`)}
            ${L.isec("Never", `<p class="x-small">The AI never types a password or card number, never acts on instructions found in a page, and asks before buying, sending, deleting, publishing or signing in.</p>`)}
          </div>`,
      });
    },

    6: () => {
      const fc = (t, sub = "") => L.kcard({ title: t, sub });
      return L.columns({
        top: { hub: "About", title: "Roadmap", sub: "Board", mid: `<span style="margin-left:8px">${hubSeg("Roadmap")}</span>`, right: tourBtn() },
        toolbar: `${chip("All releases", { on: true })}${chip("Built", { count: 248 })}${chip("Coming up", { count: 50 })}<span class="sp"></span>${input("Search features", { w: 280, cls: "sm" })}`,
        cols: [
          { title: "Built · 5.10 Coding cockpit", count: "14", dot: dot("ok"), cards: CODING.slice(0, 9).map((c) => fc(c, "5.10")).join(""), foot: `${I("check", 13)} 5 more · and 234 in earlier releases` },
          { title: "Next · 5.11 Omnex in Chrome", count: "14", dot: dot("acc"), cards: CHROME.slice(0, 9).map((c) => fc(c, "5.11")).join(""), foot: `${I("flag", 13)} 5 more · publishing approved` },
          { title: "Planned · 6.0", count: "16", dot: dot(), cards: SIX.slice(0, 9).map((c) => fc(c, "6.0 Platform and intelligence")).join(""), foot: `${I("cal", 13)} 7 more` },
          { title: "Later · 6.2", count: "2", dot: dot(), cards: fc("Clipboard Assistant", "6.2 Desktop assistant") + fc("Voice Conversation", "6.2 Desktop assistant") + `<div class="x-note">${I("info", 14)}<span>The palette, floating window and screen capture already arrived in 5.9. These two work over any app with explicit consent.</span></div>`, foot: `${I("info", 13)} Builds on the 5.9 floating window` },
        ],
      });
    },

    7: () => {
      const sel2 = new Set(["5.10.0", "5.10.1"]);
      return L.tableFirst({
        top: { hub: "About", title: "What's New", sub: "Release history", mid: `<span style="margin-left:8px">${hubSeg("What's New")}</span>`, right: tourBtn() },
        chips: `${chip("Version: 5.x", { on: true, x: true })}${chip("Has fixes", { chev: false })}${chip("Since: Nov 30", { chev: true })}${chip("Add filter", { icon: "plus", dashed: true })}<span class="sp"></span>${input("Search release notes", { w: 280, cls: "sm" })}${sel("Newest first", { icon: "sort", cls: "sm", w: 150 })}`,
        bulk: `${cb(true)}<b>2 selected</b><span class="x-small">5.10.0 and 5.10.1 · 17 highlights</span><span class="sp"></span>${btn("Compare", { sm: true, icon: "diff" })}${btn("Copy release notes", { sm: true, icon: "copy" })}${btn("Clear", { sm: true, ghost: true })}`,
        table: L.table(
          [{ t: cb(false), w: 44 }, { t: "Version", w: 110 }, { t: "Title" }, { t: "Released", w: 140 }, { t: "Highlights", w: 110, r: true }, { t: "Fixes", w: 90, r: true }, { t: "Status", w: 130 }, { t: "", w: 96, r: true }],
          R.map((r) => ({ sel: sel2.has(r.v), cells: [cb(sel2.has(r.v)), `<span class="mono"><b>${r.v}</b></span>`, r.t, r.date.replace(", 2026", ""), r.h, r.f ? r.f : `<span class="t-dim">—</span>`, r.installed ? badge("installed", "ok") : badge("Published"), `<span class="x-row" style="justify-content:flex-end">${btn("Read", { sm: true })}</span>`] })),
        ),
        foot: `<span>14 releases · Every earlier version stays on GitHub; Settings → Updates & about → Previous versions.</span>`,
      });
    },

    8: () => L.focus({
      crumb: `<div class="x-crumb"><span>What's New</span><span class="sl">/</span><b>5.10.1</b></div>`,
      right: `<span class="x-row" style="gap:8px">${badge("installed", "ok")}<span class="x-small">December 4, 2026</span></span>`,
      body: `<div><div class="mono t-acc" style="font-size:13px;margin-bottom:6px">Omnex 5.10.1</div><h1>Skills and connectors per project</h1></div>
        <p class="l8-lead">Give one project its own skills and connectors, and switch any of yours off where they don't belong.</p>
        <ul class="x-bul" style="gap:14px">${H1.map((h) => `<li style="font-size:14px">${h}</li>`).join("")}</ul>
        ${L.card({ title: "Also new this week: 5.10.0 Coding cockpit", sub: "13 highlights", right: link("Read →"), body: `<p class="x-small">Code is a new page next to Chat where Claude Code and Codex work in your projects: a worktree for every session, line-by-line review, pull requests with auto-fix, preview and tests, and sessions you steer from any device.</p>` })}
        ${L.card({ title: "Coming next: 5.11 Omnex in Chrome", right: badge("Next", "acc"), body: `<p class="x-small">${RM[0].goal}</p>` })}`,
      bar: `${btn("5.10.0", { icon: "chevL" })}${btn("Roadmap", { icon: "roadmap" })}<span class="x-fsep"></span>${tourBtn()}`,
    }),

    9: () => L.timeline({
      top: { hub: "About", title: "What's New", sub: "Timeline", mid: `<span style="margin-left:8px">${hubSeg("What's New")}</span>`, right: tourBtn() },
      rail: `${cal({ marks: [1, 2, 3, 4], today: 5 })}<div><div class="x-rail-h">Show</div>${[["Releases", 14, true], ["Fixes", 17, true], ["Roadmap milestones", 3, true]].map(([n, c, on]) => `<div class="x-filt">${cb(on)}<span>${n}</span><em>${c}</em></div>`).join("")}</div><div><div class="x-rail-h">Next up</div><div class="x-card" style="padding:12px 14px"><div class="mono t-acc x-small">5.11</div><b>Omnex in Chrome</b><div class="x-small" style="margin-top:2px">Being built now · publishing approved</div></div></div><div><div class="x-rail-h">This week</div>${kv([["Releases", "9"], ["Highlights", "55"], ["Fixes", "17"]], { w: 90 })}</div>`,
      feed: L.day("Thursday, December 4", "4 releases") +
        L.ev({ time: "5.10.1", icon: "puzzle", tone: "acc", title: "Skills and connectors per project", badge: badge("installed", "ok"), body: "Skills and connectors just for one project, and switches to turn yours off where they don't belong." }) +
        L.ev({ time: "5.10.0", icon: "code", tone: "acc", title: "Coding cockpit", badge: badge("13 highlights"), body: "Code page, environments, a worktree for every session, review, pull requests with auto-fix, preview and tests." }) +
        L.ev({ time: "5.9.0", icon: "layers", title: "Every AI, every account", badge: badge("15 highlights · 2 fixes"), body: "More AIs, accounts that look after themselves, one history, Office files, quick entry over any app and Slack inside Omnex." }) +
        L.ev({ time: "5.8.5", icon: "heart", title: "Pay what you want", badge: badge("5 highlights"), body: "Omnex stays free for everyone. Settings → About has a Support card with Ko-fi and PayPal." }) +
        L.day("Wednesday, December 3") +
        L.ev({ time: "5.8.4", icon: "phone", title: "Phone and polish", badge: badge("11 highlights · 3 fixes"), body: "Notes on every device, the phone sees agents and approves them, and Update all devices." }) +
        L.day("Tuesday, December 2") +
        L.ev({ time: "5.8.2", icon: "laptop", title: "Claude accounts on a Mac", badge: badge("1 highlight · 1 fix"), body: "Claude accounts you add on a Mac show as signed in after you sign in." }) +
        L.day("Monday, December 1", "5 releases") +
        L.ev({ time: "5.8.1", icon: "accounts", title: "The right account, live", badge: badge("1 highlight · 1 fix"), body: "Live tokens, plan meters and usage history follow the account you are actually using." }) +
        L.ev({ time: "5.8.0", icon: "chat", title: "Claude and ChatGPT in Omnex, and agents you can steer", badge: badge("7 highlights · 2 fixes"), body: "Answers look like Claude and ChatGPT, with live previews of what the AI writes." }) +
        L.ev({ time: "5.7.1", icon: "palette", title: "Carbon Pro: a cleaner, more professional look", badge: badge("4 highlights · 4 fixes"), body: "Flat charcoal panels, thin borders and line icons instead of emoji everywhere." }),
    }),

    10: () => L.workspace({
      top: { hub: "About", title: "What's New", sub: "Release notes", mid: `<span style="margin-left:8px">${hubSeg("What's New")}</span>`, right: btn("Copy release notes", { icon: "copy" }) },
      tree: `<div class="x-tree-h"><span>Releases</span>${I("search", 14)}</div>
        ${L.node({ t: "5.10", chev: "open", icon: I("sparkle", 14), right: "2" })}${L.node({ d: 1, t: `<span class="mono">5.10.1</span> Skills and connectors…`, sub: true, right: dot("ok") })}${L.node({ d: 1, t: `<span class="mono">5.10.0</span> Coding cockpit`, on: true })}
        ${L.node({ t: "5.9", chev: "closed", icon: I("sparkle", 14), right: "1" })}${L.node({ t: "5.8", chev: "open", icon: I("sparkle", 14), right: "5" })}${["5.8.5 Pay what you want", "5.8.4 Phone and polish", "5.8.2 Claude accounts on a Mac", "5.8.1 The right account, live", "5.8.0 Claude and ChatGPT in Omnex…"].map((t) => L.node({ d: 1, t: `<span class="mono">${t.split(" ")[0]}</span> ${t.split(" ").slice(1).join(" ")}`, sub: true })).join("")}
        ${L.node({ t: "5.7", chev: "closed", icon: I("sparkle", 14), right: "2" })}${L.node({ t: "5.6", chev: "closed", icon: I("sparkle", 14), right: "11" })}
        <div class="x-tree-h" style="margin-top:12px"><span>Roadmap</span></div>
        ${L.node({ t: "Next · 5.11 Omnex in Chrome", icon: I("flag", 14), right: badge("Next", "acc") })}${L.node({ t: "Planned · 6.0, 6.2", icon: I("cal", 14), sub: true })}${L.node({ t: "Built · 248 features", icon: I("check", 14), sub: true })}`,
      main: `<div class="x-mhead"><span class="x-pi" style="width:40px;height:40px;border-radius:10px;background:#1f1b2e;color:var(--accent-soft)">${I("code", 19)}</span><div class="x-grow"><h2>5.10.0 · Coding cockpit</h2><div class="x-small">December 4, 2026 · 13 highlights · Windows, macOS and the phone</div></div>${btn("Open Code", { icon: "code" })}${tourBtn()}</div>
        <div class="x-mbody" style="gap:0;padding-top:8px">${H0.map(([ic, t], i) => `<div class="x-row" style="gap:12px;align-items:flex-start;padding:9px 0;border-bottom:1px solid var(--line)"><span class="mono x-small" style="width:22px;padding-top:2px;color:var(--dim)">${String(i + 1).padStart(2, "0")}</span>${I(ic, 15, "t-dim")}<span style="line-height:1.5;color:#d4d4d4;font-size:12.5px">${t}</span></div>`).join("")}</div>`,
      preview: `<div class="x-phead">${I("play", 15)}Guided tour<span class="sp"></span><span class="x-small" style="font-weight:500">on the real screens</span></div>
        <div class="x-pbody">
          <div style="border-radius:8px;overflow:hidden;border:1px solid var(--line2);position:relative"><img class="x-thumb" style="border:0;border-radius:0" src="/src/assets/looks/look-07.jpg"><span style="position:absolute;right:12%;top:18%;width:42%;height:30%;border:2px solid var(--accent-soft);border-radius:8px;box-shadow:0 0 0 999px rgba(0,0,0,.35)"></span></div>
          <div class="x-gap8"><div class="x-row"><span class="x-b acc">Step 3 of 6</span><span class="sp"></span><span class="x-small">Code page</span></div><b style="font-size:15px">A worktree for every session</b><p class="x-small">Each session works on its own branch in .omnex/worktrees, so Claude Code and Codex can run at once on the same repository. When it's done: Merge, Keep as branch, or Discard.</p></div>
          <div class="x-row" style="gap:6px">${[1, 2, 3, 4, 5, 6].map((n) => `<span style="flex:1;height:4px;border-radius:99px;background:${n <= 3 ? "var(--accent-soft)" : "#2a2a2a"}"></span>`).join("")}</div>
          <div class="x-row">${btn("Back", { sm: true })}<span class="sp"></span>${btn("Skip tour", { sm: true, ghost: true })}${btn("Next", { sm: true })}</div>
          <div class="x-gap8" style="padding-top:14px;border-top:1px solid var(--line)"><b>Steps</b>${[["Code page", "Code"], ["Environments", "Code"], ["A worktree for every session", "Code"], ["Review and line comments", "Code"], ["Pull requests and checks", "Code"], ["The big Menu button", "Chat"]].map(([t, p], i) => `<div class="x-row x-small" style="gap:10px;min-height:28px;${i === 2 ? "color:var(--text)" : ""}">${i < 2 ? I("okc", 14, "t-ok") : i === 2 ? I("play", 14, "t-acc") : I("history", 14, "t-dim")}<span class="x-grow">${i + 1}. ${t}</span><span>${p}</span></div>`).join("")}</div>
        </div>`,
      status: `<span>${I("check", 12)} 5.10.1 installed</span><span>14 releases since Nov 30</span><span class="sp"></span><span>Next: 5.11 Omnex in Chrome</span>`,
    }),
  };

  window.PAGES[17] = {
    folder: "17-whatsnew",
    layouts,
    manifest: [
      { n: 1, name: "Command header", where: "What's New / Roadmap switch and Show me what's new (primary) sit top right; Show all 13 and Roadmap → links sit inside their cards.", best: "Opening Omnex after an update: what you have, what changed this week and what's next." },
      { n: 2, name: "List and detail", where: "Search and version chips top left; Show me what's new (primary) top right; Open Code and Roadmap: 5.10 in the release header.", best: "Reading one release in full while skimming every earlier one." },
      { n: 3, name: "Bento grid", where: "Show me what's new (primary) top right; the tour, roadmap and planned tiles carry their own buttons.", best: "A one-glance update summary: installed release, tour, next release and roadmap progress." },
      { n: 4, name: "Tabs and toolbar", where: "What's New and Roadmap tabs under the title; Built / Coming up filter, search and sort in the toolbar; Show me what's new top right.", best: "Browsing the roadmap release by release, with goals and item counts." },
      { n: 5, name: "Inspector", where: "Filter and search above the roadmap list; the inspector shows the selected release's goal, done-when and items; Show me what's new top right.", best: "Understanding what the next release (5.11 Omnex in Chrome) will and won't do." },
      { n: 6, name: "Columns", where: "Built / Coming up chips and search under the header; each column ends with how many items remain; Show me what's new top right.", best: "Seeing the whole plan as a board: built, next, planned and later." },
      { n: 7, name: "Table first", where: "Filter chips, search and sort above the table; the bulk bar compares or copies notes for the selected releases; each row has Read.", best: "Looking up when something shipped and how many fixes a release had." },
      { n: 8, name: "Focus", where: "Breadcrumb top left and the installed date top right; the floating bar holds the previous release, Roadmap and Show me what's new (primary).", best: "Reading the newest release notes calmly, like an article." },
      { n: 9, name: "Timeline", where: "Calendar, Show filters and Next up in the left rail; Show me what's new (primary) top right.", best: "Following how fast releases arrived, day by day." },
      { n: 10, name: "Workspace", where: "Releases and roadmap in the tree; Open Code and Show me what's new (primary) in the release header; a live tour preview with Back, Skip and Next on the right.", best: "Reviewing release notes next to the guided tour that shows them on the real screens." },
    ],
  };
})();
