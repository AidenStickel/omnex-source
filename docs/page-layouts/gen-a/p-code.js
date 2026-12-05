// 03 Code: coding cockpit (src/pages/CodePage.tsx, src/components/code/*). New sessions use the
// AI Chat start screen (hexagon, greeting, composer) as the owner asked.
(() => {
  const { I, esc, av, btn, ib, chip, tag, dot, meter, search, seg, tabs, cap, card, wl, stats, topbar, bigHead, fab, calendar, prop, cb, composer, greet, toggle } = K;

  const SESS = [
    { t: "5.10 coding cockpit build", env: "Omnex", ag: "Claude Code", k: "cc", br: "omnex/coding-cockpit", st: "run", lab: "Running", ago: "now", add: 142, del: 18, files: 6, ctx: 41, cost: "$1.84" },
    { t: "Phone AI download screen", env: "Omnex", ag: "Claude Code", k: "cc", br: "omnex/phone-ai", st: "need", lab: "Needs you", ago: "12m", add: 112, del: 15, files: 3, ctx: 34, cost: "$0.94" },
    { t: "RovePlay app setup", env: "RovePlay", ag: "Codex", k: "codex", br: "main", st: "need", lab: "Needs you", ago: "25m", add: 0, del: 0, files: 0, ctx: 18, cost: "—" },
    { t: "Phase 3 continuation", env: "omnex-source", ag: "Claude Code", k: "cc", br: "main", st: "run", lab: "Running", ago: "4m", add: 61, del: 9, files: 4, ctx: 22, cost: "$0.62" },
    { t: "Fix Arrange menu drag", env: "Omnex", ag: "Codex", k: "codex", br: "fix/arrange-drag", st: "done", lab: "Ready to merge", ago: "3h", add: 38, del: 4, files: 3, ctx: 0, cost: "$0.21" },
    { t: "Budget charts and goals", env: "NestEgg Finance", ag: "Claude Code", k: "cc", br: "feat/goals", st: "idle", lab: "PR #12", ago: "1d", add: 204, del: 31, files: 9, ctx: 12, cost: "$0.40" },
    { t: "Contact form validation", env: "Portfolio site", ag: "Codex", k: "codex", br: "fix/contact-form", st: "fail", lab: "Tests failed", ago: "2d", add: 12, del: 3, files: 2, ctx: 9, cost: "$0.33" },
  ];
  const ENVS = [
    { n: "Omnex", p: "D:\\Code\\omnex", br: "omnex/coding-cockpit", src: "Claude Code", s: 3, last: "5.10 coding cockpit build", st: "need", cmd: "npm run tauri dev", test: "cargo test", sk: 4, cn: 2 },
    { n: "omnex-source", p: "D:\\Code\\omnex-source", br: "main", src: "Claude Code", s: 1, last: "Phase 3 continuation", st: "run", cmd: "npm run dev", test: "npm test", sk: 2, cn: 1 },
    { n: "RovePlay", p: "D:\\Code\\roveplay", br: "main", src: "Codex", s: 1, last: "RovePlay app setup", st: "need", cmd: "godot --path .", test: "gdunit run", sk: 1, cn: 0 },
    { n: "NestEgg Finance", p: "D:\\Code\\finance_tracker", br: "feat/goals", src: "Claude Code", s: 1, last: "Budget charts and goals", st: "idle", pin: true, cmd: "npm run dev", test: "vitest", sk: 3, cn: 1 },
    { n: "Portfolio site", p: "D:\\Code\\portfolio", br: "fix/contact-form", src: "Codex", s: 1, last: "Contact form validation", st: "fail", cmd: "npm run dev", test: "playwright test", sk: 1, cn: 1 },
  ];
  const stTone = { run: "ok", need: "warn", done: "accent", idle: "muted", fail: "bad" };
  const diffs = (s) => s.files ? `<span class="mono small"><span class="c-ok">+${s.add}</span> <span class="c-bad">−${s.del}</span></span>` : `<span class="small c-dim">no changes</span>`;

  // header like the real Code page (title, branch, worktree, status · env picker, agent, cost · panel buttons)
  const panels = (o = {}) => `<div class="cxp">${ib("diff", { t: "Changes (review)", badge: o.newSession ? undefined : o.badge ?? 6, on: o.on === "changes" })}${ib("terminal", { t: "Terminal", on: o.on === "terminal" })}${ib("folder", { t: "Files", on: o.on === "files" })}${ib("play", { t: "Run and preview", on: o.on === "run" })}${ib("test", { t: "Tests", on: o.on === "test" })}${o.compact ? "" : `${ib("pr", { t: "Pull request", on: o.on === "pr" })}${ib("docs", { t: "Instructions (CLAUDE.md and AGENTS.md)" })}${ib("plug", { t: "Skills and connectors for this project" })}`}${o.compact ? "" : ib("open", { t: "Open in terminal (the CLI, resumed)" })}</div>`;
  const head = (o = {}) => {
    const s = o.s ?? SESS[0];
    return `<header class="pbar cxh">${o.newSession ? `<div class="pbar-t"><b>New session</b></div>` : `<div class="pbar-t"><b class="ell" style="max-width:${o.tmax ?? 260}px">${esc(s.t)}</b></div>${chip(s.br, { ghost: true, icon: "branch" })}${o.compact ? "" : chip("worktree", { ghost: true, icon: "worktree" })}${tag(s.lab, stTone[s.st], { dot: true })}`}<span class="grow"></span>${o.picker === false ? "" : chip(o.env ?? s.env ?? "Omnex", { icon: "laptop", caret: true, cls: "envpick" })}${o.newSession || o.compact ? "" : chip(s.ag, { ghost: true, icon: "code" })}${o.newSession || o.compact || o.nocost ? "" : chip(`${s.cost} · plan 38% · ctx ${s.ctx}%`, { ghost: true })}${panels(o)}</header>`;
  };
  const transcript = (o = {}) => `
    <div class="mm u"><div>Give every session its own worktree and a finish bar when it's done.</div></div>
    <div class="mm a">${av("cc", 26)}<div><div class="meta">Claude Code · Opus 5.5 · Accept edits</div><p>I'll add a worktree helper in Rust and a finish bar in the session view.</p>
      ${o.plan ? `<div class="plan"><div class="row small" style="margin-bottom:6px"><b class="grow">Plan</b><span class="m">Written by AI · approved 10:54 PM</span></div>${[["Add add_worktree and remove_worktree in worktree.rs", 1], ["Start each session in .omnex/worktrees/&lt;name&gt;", 1], ["Show a finish bar when a session stops with changes", 0], ["Wire Review, Pull request and Merge to the finish bar", 0]].map(([t, d]) => `<div class="row small" style="gap:10px;min-height:26px">${K.cb(!!d)}<span class="${d ? "m" : ""}">${t}</span></div>`).join("")}</div>` : ""}
      <div class="tool">${I("file", 13)} Read <code>src-tauri/src/workbench.rs</code></div>
      <div class="tool">${I("diff", 13)} Edited <code>src-tauri/src/worktree.rs</code><span class="add">+142</span></div>
      <div class="tool">${I("diff", 13)} Edited <code>src/components/SessionBar.tsx</code><span class="add">+38</span><span class="del">−4</span></div>
      <div class="tool">${I("terminal", 13)} Ran <code>cargo test</code><span class="ok">321 passed</span></div>
      ${o.more ? `<p style="margin-top:12px">Tests pass. Now I'll wire the finish bar to Review, Pull request and Merge.</p><div class="tool">${I("diff", 13)} Edited <code>src/pages/CodePage.tsx</code><span class="add">+24</span><span class="del">−6</span></div>` : ""}
      ${o.approve === false ? "" : `<div class="approve"><div><b>Claude Code wants to run a command</b><code>git worktree add .omnex/worktrees/fix-login</code></div><div class="ap-b">${btn("Deny", { ghost: true })}${btn("Allow", { pri: true })}</div></div>`}
    </div></div>`;
  const finbar = (s = SESS[0]) => `<div class="finbar"><b>${s.files} files changed</b>${diffs(s)}<span class="grow"></span>${btn("Review", { sm: true, ghost: true })}${btn("Pull request", { sm: true, ghost: true })}${btn("Merge…", { sm: true })}</div>`;
  const sessComposer = (o = {}) => composer({ code: true, env: false, ph: "Ask Claude Code to change something…  Type @ for files, folders, notes, chats or web pages", mode: o.mode ?? "Accept edits", model: "Claude Code · Opus 5.5", style: o.style ?? "" });
  const startComposer = (o = {}) => composer({ code: true, big: o.big, compact: o.compact, ph: "Ask Claude Code to build or change something…  Type @ for files, folders, notes, chats or web pages", style: o.style ?? "" });
  const recentEnvs = (n = 4) => `<div class="hcards">${ENVS.slice(0, n).map((e, i) => `<div class="hcard ${i === 0 ? "on" : ""}">${I("laptop", 16)}<b class="ell">${e.n}</b><small class="mono ell">${e.p}</small><span class="ell">${e.last}</span></div>`).join("")}</div>`;
  const sessRow = (s, o = {}) => wl(`<b>${esc(s.t)}</b> <small>· ${esc(s.env)} · ${esc(s.ag)}</small>`, `${s.files ? diffs(s) + "&nbsp;&nbsp;" : ""}${o.ctx && s.ctx ? `<span class="small m">ctx ${s.ctx}%</span>&nbsp;&nbsp;` : ""}${tag(s.lab, stTone[s.st], { dot: true })}&nbsp;&nbsp;<span class="small m" style="display:inline-block;width:30px;text-align:right">${s.ago}</span>`, { lead: dot(s.st === "done" ? "acc" : s.st) });

  const css = `<style>
    .cxp{display:flex;gap:2px;padding-left:8px;margin-left:4px;border-left:1px solid var(--line)}
    .cxh .chip.ghost{height:24px}.cxh .envpick{height:30px}
    .plan{border:1px solid var(--line);border-radius:10px;background:var(--card);padding:10px 14px;margin:4px 0 8px}
    .finbar{display:flex;align-items:center;gap:10px;margin:0 32px 12px;padding:10px 12px 10px 16px;border:1px solid var(--line2);border-radius:12px;background:var(--card);flex:none}
    .hcards{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;width:100%}
    .hcard{display:flex;flex-direction:column;gap:4px;padding:12px 14px;border:1px solid var(--line);border-radius:12px;background:var(--card);min-width:0}.hcard>.i{color:var(--muted);margin-bottom:4px}.hcard small{color:var(--dim);font-size:10.5px}.hcard span{color:var(--muted);font-size:12px}.hcard.on{border-color:#4b3b7a;background:#16131f}
    .envc2{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px;display:flex;flex-direction:column;gap:12px;min-width:0}
    .envc2 .eh{display:flex;align-items:center;gap:12px}.envc2 .ei{width:36px;height:36px;border-radius:10px;background:var(--surface2);display:grid;place-items:center;color:var(--muted);flex:none}
    .envc2 .em{display:flex;align-items:center;gap:12px;color:var(--muted);font-size:12px}.envc2 .em span{display:inline-flex;align-items:center;gap:5px;white-space:nowrap}
    .ecmd{border-top:1px solid #1f1f1f;padding-top:4px}.ecmd .prop{min-height:28px}.ecmd .prop>span{width:56px}
    .ring{width:88px;height:88px;border-radius:50%;background:conic-gradient(var(--ok) 0 100%);display:grid;place-items:center;flex:none}.ring>div{width:72px;height:72px;border-radius:50%;background:var(--card);display:grid;place-items:center;font-weight:700;font-size:18px}
    .mode-o{padding:10px 12px;border:1px solid var(--line);border-radius:10px;display:flex;flex-direction:column;gap:2px}.mode-o.on{border-color:#4b3b7a;background:#16131f}.mode-o b{font-size:12.5px;display:flex;align-items:center;gap:6px}.mode-o small{color:var(--muted);font-size:11.5px;line-height:1.4}
  </style>`;

  const L = [];
  // 1 Command header
  L.push({
    name: "Command header",
    where: "New environment and New session sit top right of the large header; Allow, Answer and Merge are on the cards in each section below the stats.",
    best: "A morning check of every environment and agent before diving into one.",
    html: () => `${css}${bigHead("Code", "5 environments · 7 sessions · agents working in their own worktrees on this PC.", `${btn("Import", { ghost: true, icon: "imp" })}${btn("New environment", { ghost: true, icon: "laptop" })}${btn("New session", { pri: true, icon: "plus", kbd: "Ctrl N" })}`, { kicker: "Coding cockpit" })}
      <div class="scroll" style="padding:0 32px 32px;display:flex;flex-direction:column;gap:16px">
        ${stats([["2", "running", "Omnex, omnex-source", "ok"], ["2", "need you", "1 permission · 1 question", "warn"], ["14", "files changed today", "+253 −48", "muted"], ["321", "tests passed", "cargo test · 2m ago", "ok"], ["$3.94", "cost today", "Claude plan 38%", "muted"], ["1", "pull request open", "checks passing", "accent"]])}
        <div>${cap("Needs you")}<div class="g2">
          <div class="card" style="gap:10px"><div class="row">${av("cc", 26)}<b class="grow">Phone AI download screen</b><span class="small m">Omnex · 12m</span></div><div class="approve" style="margin:0"><div><b>Claude Code wants to run a command</b><code>npm run build</code></div><div class="ap-b">${btn("Deny", { ghost: true, sm: true })}${btn("Allow", { pri: true, sm: true })}</div></div></div>
          <div class="card" style="gap:10px"><div class="row">${av("codex", 26)}<b class="grow">RovePlay app setup</b><span class="small m">RovePlay · 25m</span></div><div class="approve" style="margin:0;border-color:#2c2642;background:#17151f"><div><b>Codex asks a question</b><span class="small m">Which package manager should I use: npm or pnpm?</span></div><div class="ap-b">${btn("npm", { ghost: true, sm: true })}${btn("pnpm", { ghost: true, sm: true })}${btn("Answer", { sm: true })}</div></div></div>
        </div></div>
        <div>${cap("Running and recent")}<div class="card" style="padding:4px 16px">${[SESS[0], SESS[3], SESS[4], SESS[5], SESS[6]].map((s) => sessRow(s, { ctx: true })).join("")}</div></div>
        <div>${cap("Pull requests")}<div class="card" style="padding:12px 16px;flex-direction:row;align-items:center;gap:12px">${I("pr", 16)}<div class="grow col"><b>#12 Budget charts and goals</b><span class="small m">NestEgg Finance · feat/goals → main · build and lint passed · auto-fix on</span></div>${tag("Checks passing", "ok", { dot: true })}${btn("Merge when checks pass", { sm: true })}</div></div>
        <div>${cap("Environments", `<button class="more">All 5${I("chevR", 12)}</button>`)}<div style="display:grid;grid-template-columns:repeat(5,1fr);gap:8px">${ENVS.map((e) => `<div class="hcard">${I("laptop", 16)}<b class="ell">${e.n}</b><small class="mono ell">${e.p}</small><span class="row" style="gap:6px">${dot(e.st === "fail" ? "fail" : e.st)}<span class="ell">${e.s} session${e.s > 1 ? "s" : ""} · ${e.br}</span></span></div>`).join("")}</div></div>
      </div>`,
  });
  // 2 List and detail
  L.push({
    name: "List and detail",
    where: "Search and status filters sit above the session list (grouped by environment); the open session's branch, panels and Allow are in its header and transcript, with the finish bar and composer at the bottom.",
    best: "Hopping between agents in different projects and steering each one.",
    side: { session: 0 },
    html: () => {
      const groups = [["Omnex", [SESS[0], SESS[1], SESS[4]]], ["omnex-source", [SESS[3]]], ["RovePlay", [SESS[2]]], ["NestEgg Finance", [SESS[5]]], ["Portfolio site", [SESS[6]]]];
      const list = groups.map(([g, rows], gi) => `<div class="kcap" style="margin:${gi ? 10 : 2}px 8px 2px"><span>${g}</span></div>${rows.map((s, i) => `<div class="li ${gi === 0 && i === 0 ? "on" : ""}">${dot(s.st === "done" ? "acc" : s.st)}<div class="li-b"><div class="li-t"><b>${esc(s.t)}</b><small>${s.ago}</small></div><div class="li-s">${s.ag} · ${s.br}</div></div></div>`).join("")}`).join("");
      return `${css}<style>.lay-2 .li .dot{margin-top:6px}</style><div class="ld" style="grid-template-columns:340px 1fr">
        <div class="ld-l"><div class="ld-lh"><div class="row"><b style="font-size:16px" class="grow">Sessions</b>${btn("New session", { pri: true, sm: true, icon: "plus" })}</div>${search("Search sessions")}${seg([["All", 7], ["Running", 2], ["Needs you", 2], ["Done", 3]], 0)}</div><div class="ld-items">${list}</div></div>
        <div class="ld-r">${head({ compact: true, tmax: 220 })}<div class="msgs">${transcript({ plan: true, more: true })}</div>${finbar()}<div class="cmpwrap" style="padding-top:0">${sessComposer()}</div></div>
      </div>`;
    },
  });
  // 3 Bento grid
  L.push({
    name: "Bento grid",
    where: "The new-session start screen (greeting and composer with its send button) is the biggest tile; New session is top right and Allow, Merge when checks pass and Open sit on their tiles.",
    best: "Starting the next task while tests, changes and pull requests stay in view.",
    html: () => `${css}<style>.lay-3 .bento{grid-template-columns:repeat(4,1fr);grid-template-rows:1fr 1fr .74fr}.lay-3 .bento>div{display:flex;min-height:0}.lay-3 .bento>div>.card{flex:1}.starttile{align-items:center;justify-content:center;padding:24px 28px}.starttile .cmp{box-shadow:none}</style>
      ${topbar("Code", { icon: "code", sub: "5 environments · 2 need you · 2 running", right: `${btn("New environment", { ghost: true, icon: "laptop" })}${btn("New session", { pri: true, icon: "plus" })}` })}
      <div class="bento">
        <div style="grid-column:1/3;grid-row:1/3">${card(null, `${greet({ size: 64 })}<div style="height:24px"></div>${startComposer({ style: "max-width:none", compact: true })}<div class="row small m" style="margin-top:14px;gap:8px">${I("laptop", 13)} Working in <b style="color:var(--text)">Omnex</b> · <code>D:\\Code\\omnex</code> · own worktree</div>`, { cls: "starttile hl" })}</div>
        <div style="grid-column:3/5">${card("Needs you", `<div class="approve" style="margin:0 0 8px"><div><b>Phone AI download screen</b><span class="small m">Claude Code wants to run <code>npm run build</code></span></div><div class="ap-b">${btn("Deny", { ghost: true, sm: true })}${btn("Allow", { pri: true, sm: true })}</div></div><div class="approve" style="margin:0;border-color:#2c2642;background:#17151f"><div><b>RovePlay app setup</b><span class="small m">Codex asks: npm or pnpm?</span></div><div class="ap-b">${btn("Answer", { sm: true })}</div></div><div class="approve" style="margin:8px 0 0;border-color:#4a2626;background:#1c1414"><div><b>Contact form validation</b><span class="small m">2 tests failed in <code>contact.test.ts</code></span></div><div class="ap-b">${btn("Send the failure to the agent", { sm: true })}</div></div>`, { icon: "bell", badge: tag("3", "warn") })}</div>
        <div>${card("Tests", `<div class="row" style="gap:16px"><div class="ring"><div>321</div></div><div class="col" style="gap:4px"><b class="c-ok">All passed</b><span class="small m">cargo test · 2m ago</span><span class="small m">npm test · 214 passed</span></div></div><div class="col" style="gap:2px;margin-top:10px">${wl("npm run build", `<span class="c-ok small">ok</span>`, { icon: "terminal" })}${wl("cargo clippy", `<span class="c-warn small">2 warnings</span>`, { icon: "warn" })}</div><div style="margin-top:auto">${btn("Run tests", { sm: true, ghost: true, icon: "test" })}</div>`, { icon: "test" })}</div>
        <div>${card("Pull request", `<div class="row" style="gap:8px"><b class="grow ell">#12 Budget charts and goals</b>${tag("Open", "ok")}</div><div class="small m" style="margin-top:4px">NestEgg Finance · feat/goals → main</div><div class="col" style="gap:2px;margin-top:8px">${wl("Build and test", `<span class="c-ok">passed</span>`, { icon: "ok" })}${wl("Lint", `<span class="c-ok">passed</span>`, { icon: "ok" })}</div><div style="margin-top:auto">${btn("Merge when checks pass", { sm: true })}</div>`, { icon: "pr" })}</div>
        <div>${card("Running", `${[SESS[0], SESS[3]].map((s) => `<div class="col" style="gap:6px;margin-bottom:14px"><div class="row small"><b class="grow ell">${s.t}</b>${diffs(s)}</div>${meter(s.ctx, "ok")}<span class="small c-dim">${s.env} · ctx ${s.ctx}% · ${s.cost}</span></div>`).join("")}`, { icon: "play" })}</div>
        <div>${card("Changes today", `<div class="big-num">14<small> files</small></div><div class="small m" style="margin-top:6px"><span class="c-ok mono">+253</span> <span class="c-bad mono">−48</span> across 4 sessions</div><div class="col" style="gap:2px;margin-top:10px">${wl("worktree.rs", `<span class="c-ok mono small">+142</span>`, { icon: "fileCode" })}${wl("ModelDownload.tsx", `<span class="c-ok mono small">+88</span>`, { icon: "fileCode" })}</div>`, { icon: "diff" })}</div>
        <div>${card("Ready to merge", `<div class="row" style="gap:8px"><b class="grow ell">Fix Arrange menu drag</b></div><div class="small m" style="margin-top:4px">Omnex · Codex · fix/arrange-drag</div><div class="small" style="margin-top:8px">${diffs(SESS[4])} · 3 files · all tests passed</div><div class="row" style="gap:6px;margin-top:auto">${btn("Review", { sm: true, ghost: true })}${btn("Merge…", { sm: true })}</div>`, { icon: "check" })}</div>
        <div>${card("Environments", `${ENVS.slice(0, 4).map((e) => wl(`${e.n}`, `<span class="row" style="gap:6px">${dot(e.st)}${e.s}</span>`, { icon: "laptop" })).join("")}`, { icon: "laptop", more: "All" })}</div>
      </div>`,
  });
  // 4 Tabs and toolbar
  const envCard = (e, o = {}) => `<div class="envc2 ${o.on ? "sel" : ""}"><div class="eh"><span class="ei">${I("laptop", 17)}</span><div class="grow col"><b class="ell" style="font-size:14px">${e.n}</b><small class="mono c-dim ell">${e.p}</small></div>${e.pin ? `<span class="c-accent" style="display:grid">${I("pin", 14)}</span>` : ""}${ib("more", { sm: true })}</div><div class="em"><span>${I("branch", 12)}${e.br}</span><span>${e.s} session${e.s > 1 ? "s" : ""}</span>${tag(e.src, "line")}</div><div class="row small" style="gap:8px;padding:8px 10px;border-radius:8px;background:#121212">${dot(e.st)}<span class="grow ell">${e.last}</span></div><div class="ecmd">${prop("Start", `<span class="mono small">${e.cmd ?? "npm run dev"}</span>`)}${prop("Test", `<span class="mono small">${e.test ?? "npm test"}</span>`)}${prop("Skills", `${e.sk ?? 2} skill${(e.sk ?? 2) === 1 ? "" : "s"} · ${e.cn ?? 1} connector${(e.cn ?? 1) === 1 ? "" : "s"}`)}</div><div class="row" style="gap:6px">${btn("New session", { sm: true, icon: "plus" })}${btn("Open folder", { sm: true, ghost: true, icon: "folder" })}<span class="grow"></span>${ib("docs", { sm: true, t: "Instructions" })}${ib("plug", { sm: true, t: "Skills and connectors" })}${ib("play", { sm: true, t: "Commands" })}</div></div>`;
  L.push({
    name: "Tabs and toolbar",
    where: "Tabs switch between Sessions, Environments, Pull requests, Skills & connectors and Instructions; search, agent, sort and the grid or list switch are in the toolbar; New environment is top right.",
    best: "Managing many projects: folders, branches, instructions and skills per environment.",
    html: () => `${css}<style>.envc2.sel{border-color:#4b3b7a}</style>${topbar("Code", { icon: "code", sub: "Environments are local folders; each session runs in its own worktree", right: `${btn("Import from Claude Code or Codex", { ghost: true, icon: "imp" })}${btn("New environment", { pri: true, icon: "plus" })}` })}
      ${tabs([["Sessions", 7], ["Environments", 5], ["Pull requests", 1], "Skills & connectors", "Instructions"], 1)}
      <div class="toolbar">${search("Search environments", { cls: "grow" })}${chip("Claude Code and Codex", { icon: "code", caret: true })}${chip("This PC", { icon: "laptop", caret: true })}${chip("Last used", { icon: "sort", caret: true })}<div class="vr"></div>${seg(["Grid", "List"], 0)}</div>
      <div class="scroll pad24" style="display:grid;grid-template-columns:repeat(3,1fr);grid-template-rows:repeat(2,auto);gap:16px;align-content:start">
        ${ENVS.map((e, i) => envCard(e, { on: i === 0 })).join("")}
        <div class="envc2" style="border-style:dashed;background:transparent;align-items:center;justify-content:center;text-align:center;gap:8px"><span class="ei" style="width:44px;height:44px;border-radius:12px;background:var(--surface);display:grid;place-items:center;color:var(--accent-soft)">${I("plus", 18)}</span><b>New environment</b><span class="small m">A local folder, or create one. Sessions from Claude Code and Codex are added too.</span></div>
        <div style="grid-column:1/4">${card("Detected on this PC", `${[["RovePlay-web", "D:\\Code\\roveplay\\web", "Claude Code", "3 sessions"], ["godot-prototype", "D:\\Games\\godot-prototype", "Claude Code", "2 sessions"], ["finance_tracker", "D:\\Code\\finance_tracker", "Codex", "Same folder as NestEgg Finance: its sessions are added there"]].map(([n, p, s, c]) => wl(`<b>${n}</b> <small class="mono">· ${p}</small>`, `${tag(s, "line")}&nbsp;&nbsp;<span class="small m">${c}</span>&nbsp;&nbsp;${btn("Add", { sm: true, ghost: true })}`, { icon: "laptop" })).join("")}`, { icon: "imp", right: `<span class="small m">From the last two weeks</span>` })}</div>
      </div>`,
  });
  // 5 Inspector
  L.push({
    name: "Inspector",
    where: "The start screen fills the center (greeting, composer, recent environments); the right inspector holds the new session's environment, agent, model, effort, mode and worktree options.",
    best: "Setting up a session exactly: which agent, account, model and how much it may do.",
    html: () => `${css}<div class="row" style="flex:1;min-height:0;align-items:stretch;gap:0">
      <div class="col grow" style="min-height:0">${head({ newSession: true, picker: true, compact: true })}
        <div class="scroll" style="display:flex;flex-direction:column;align-items:center;justify-content:center;padding:0 40px 24px">${greet({ size: 76 })}<div style="height:28px"></div>${startComposer({ big: true })}<div style="width:760px;margin-top:28px">${cap("Recent environments")}${recentEnvs(4)}</div></div></div>
      <aside class="insp">
        <div class="insp-h">${I("sliders", 15)}<b class="grow">Session options</b>${ib("x", { sm: true })}</div>
        <div class="insp-b" style="gap:16px">
          <div class="isec">${cap("Where")}${prop("Environment", `${I("laptop", 13)}Omnex`)}${prop("Folder", `<span class="mono small">D:\\Code\\omnex</span>`)}${prop("Own worktree", toggle(true))}${prop("Runs on", "This PC")}</div>
          <div class="isec">${cap("Agent")}${prop("Agent", `${av("cc", 18)} Claude Code`)}${prop("Account", "This computer's sign-in")}${prop("Model", "Smart pick")}${prop("Effort", "High")}</div>
          <div class="isec">${cap("Mode")}<div class="col" style="gap:6px">
            <div class="mode-o on"><b>Ask ${I("check", 13)}</b><small>Asks before every edit or command. Approvals reach the Inbox and your phone.</small></div>
            <div class="mode-o"><b>Accept edits</b><small>Edits files in its worktree freely; still asks before commands.</small></div>
            <div class="mode-o"><b>Plan</b><small>Writes a checklist plan you edit and approve first.</small></div>
            <div class="mode-o"><b>Auto</b><small>No prompts at all. Only inside a worktree; off until you turn it on.</small></div>
          </div></div>
          <div class="isec">${cap("This project")}${prop("Instructions", `${I("docs", 13)}CLAUDE.md · AGENTS.md`)}${prop("Skills", "4 skills · 2 connectors")}</div>
        </div>
        <div class="insp-f">${btn("Save as default", { ghost: true })}</div>
      </aside></div>`,
  });
  // 6 Columns
  const sc = (s, o = {}) => `<div class="bc ${o.cls ?? ""}"><div class="row" style="align-items:flex-start;gap:8px">${av(s.k, 20)}<div class="bc-t grow">${esc(s.t)}</div></div><div class="bc-m"><span>${s.env} · ${s.br}</span></div>${o.p ? `<p>${o.p}</p>` : ""}<div class="row small" style="gap:8px">${diffs(s)}<span class="grow"></span>${s.ctx ? `<span class="c-dim">ctx ${s.ctx}%</span>` : ""}<span class="c-dim">${s.ago}</span></div>${o.foot ? `<div class="row" style="gap:6px">${o.foot}</div>` : ""}</div>`;
  L.push({
    name: "Columns",
    where: "Sessions sit in status columns (Needs you, Running, Ready to review, Pull requests and done); Allow, Review, Merge and Merge when checks pass are on the cards; New session is top right.",
    best: "Running several agents at once and moving each from working to merged.",
    html: () => `${css}${topbar("Code", { icon: "code", sub: "Session board · all environments", mid: `<div class="row" style="margin-left:16px;gap:6px">${chip("All environments", { icon: "laptop", caret: true })}${chip("Claude Code and Codex", { icon: "code", caret: true })}</div>`, right: btn("New session", { pri: true, icon: "plus", kbd: "Ctrl N" }) })}
      <div class="board" style="grid-template-columns:repeat(4,1fr)">
        <div class="bcol"><div class="bcol-h">${dot("need")}<b>Needs you</b><em>3</em></div><div class="bcol-b">
          ${sc(SESS[1], { cls: "hl", p: "Wants to run <code>npm run build</code>", foot: `${btn("Deny", { sm: true, ghost: true })}${btn("Allow", { sm: true, pri: true })}` })}
          ${sc(SESS[2], { cls: "hl", p: "Which package manager should I use: npm or pnpm?", foot: btn("Answer", { sm: true }) })}
          ${sc(SESS[6], { cls: "hl", p: "2 tests failed in <code>contact.test.ts</code>", foot: btn("Send the failure to the agent", { sm: true }) })}
        </div></div>
        <div class="bcol"><div class="bcol-h">${dot("run")}<b>Running</b><em>2</em></div><div class="bcol-b">
          ${sc(SESS[0], { p: `Editing <code>CodePage.tsx</code>${meter(41, "ok", { cls: "mt8" })}`, foot: `${btn("Open", { sm: true, ghost: true })}${btn("Stop", { sm: true, ghost: true, icon: "stop" })}` })}
          ${sc(SESS[3], { p: `Running <code>npm test</code>${meter(22, "ok", { cls: "mt8" })}`, foot: `${btn("Open", { sm: true, ghost: true })}${btn("Stop", { sm: true, ghost: true, icon: "stop" })}` })}
          <div class="bc" style="border-style:dashed;background:transparent"><div class="row small m" style="gap:8px">${I("clock", 14)}<span class="grow">Queued until another session finishes</span></div><b>Translate settings page</b><span class="small m">Omnex · Claude Code</span></div>
        </div></div>
        <div class="bcol"><div class="bcol-h">${dot("acc")}<b>Ready to review</b><em>2</em></div><div class="bcol-b">
          ${sc(SESS[4], { p: "Finished · all 321 tests passed", foot: `${btn("Review", { sm: true, ghost: true })}${btn("Pull request", { sm: true, ghost: true })}${btn("Merge…", { sm: true })}` })}
          ${sc({ t: "Dark mode for charts", env: "NestEgg Finance", br: "feat/dark-charts", k: "codex", add: 66, del: 12, files: 4, ctx: 0, ago: "40m" }, { p: "Finished · vitest 88 passed", foot: `${btn("Review", { sm: true, ghost: true })}${btn("Merge…", { sm: true })}` })}
          <div class="note">${I("info", 14)}<span>Finished sessions keep their worktree until you merge, keep it as a branch or discard it.</span></div>
        </div></div>
        <div class="bcol"><div class="bcol-h">${dot("done")}<b>Pull requests and done</b><em>4</em></div><div class="bcol-b">
          ${sc(SESS[5], { p: `PR #12 · checks passing${`<span class="row" style="gap:6px;margin-top:8px">${tag("Build passed", "ok")}${tag("Lint passed", "ok")}</span>`}`, foot: btn("Merge when checks pass", { sm: true }) })}
          <div class="bc"><div class="row" style="gap:8px">${av("cc", 20)}<b class="grow">Updater dialog copy</b>${tag("Merged", "accent")}</div><span class="small m">Omnex · 1d · +22 −9</span></div>
          <div class="bc"><div class="row" style="gap:8px">${av("codex", 20)}<b class="grow">Sprite loader cleanup</b>${tag("Merged", "accent")}</div><span class="small m">RovePlay · 2d · +48 −61</span></div>
          <div class="bc"><div class="row" style="gap:8px">${av("cc", 20)}<b class="grow">Try SQLite WAL mode</b>${tag("Kept as branch", "muted")}</div><span class="small m">NestEgg Finance · 3d</span></div>
        </div></div>
      </div><style>.mt8{margin-top:8px}</style>`,
  });
  // 7 Table first
  const trow = (sel, s) => `<tr class="${sel ? "sel" : ""}"><td>${cb(sel)}</td><td><span class="cellt">${dot(s.st === "done" ? "acc" : s.st)}<b>${esc(s.t)}</b></span></td><td class="m">${s.env}</td><td><span class="cellt">${av(s.k, 20)}<span class="m">${s.ag}</span></span></td><td class="m mono" style="font-size:11.5px">${s.br}</td><td>${tag(s.lab, stTone[s.st], { dot: true })}</td><td class="num">${s.files ? diffs(s) : `<span class="c-dim">—</span>`}</td><td class="num m">${s.ctx ? s.ctx + "%" : "—"}</td><td class="num m">${s.cost}</td><td class="num m">${s.ago}</td></tr>`;
  const more = [
    { t: "Updater dialog copy", env: "Omnex", ag: "Claude Code", k: "cc", br: "copy/updater", st: "idle", lab: "Merged", ago: "1d", add: 22, del: 9, files: 2, ctx: 0, cost: "$0.12" },
    { t: "Sprite loader cleanup", env: "RovePlay", ag: "Codex", k: "codex", br: "chore/sprites", st: "idle", lab: "Merged", ago: "2d", add: 48, del: 61, files: 5, ctx: 0, cost: "$0.28" },
    { t: "Try SQLite WAL mode", env: "NestEgg Finance", ag: "Claude Code", k: "cc", br: "try/wal", st: "idle", lab: "Kept as branch", ago: "3d", add: 14, del: 2, files: 1, ctx: 0, cost: "$0.09" },
    { t: "Dark mode for charts", env: "NestEgg Finance", ag: "Codex", k: "codex", br: "feat/dark-charts", st: "idle", lab: "Merged", ago: "4d", add: 66, del: 12, files: 4, ctx: 0, cost: "$0.31" },
    { t: "Portfolio hero image", env: "Portfolio site", ag: "Claude Code", k: "cc", br: "feat/hero", st: "idle", lab: "Discarded", ago: "5d", add: 0, del: 0, files: 0, ctx: 0, cost: "$0.05" },
    { t: "Phase 2 import", env: "omnex-source", ag: "Claude Code", k: "cc", br: "main", st: "idle", lab: "Moved", ago: "6d", add: 310, del: 74, files: 12, ctx: 0, cost: "$2.10" },
    { t: "Level select screen", env: "RovePlay", ag: "Codex", k: "codex", br: "feat/levels", st: "idle", lab: "Merged", ago: "1w", add: 140, del: 8, files: 6, ctx: 0, cost: "$0.44" },
    { t: "Settings search box", env: "Omnex", ag: "Claude Code", k: "cc", br: "feat/settings-search", st: "idle", lab: "Merged", ago: "1w", add: 58, del: 6, files: 3, ctx: 0, cost: "$0.26" },
    { t: "CSV import for accounts", env: "NestEgg Finance", ag: "Claude Code", k: "cc", br: "feat/csv", st: "idle", lab: "Merged", ago: "1w", add: 121, del: 14, files: 5, ctx: 0, cost: "$0.52" },
    { t: "Lighthouse fixes", env: "Portfolio site", ag: "Codex", k: "codex", br: "perf/lighthouse", st: "idle", lab: "Merged", ago: "2w", add: 33, del: 27, files: 7, ctx: 0, cost: "$0.18" },
  ];
  L.push({
    name: "Table first",
    where: "Filter chips and search sit above a sticky-header table of every session; Open in terminal, Stop and Merge act on the selected rows from the bulk bar; New session is top right.",
    best: "Auditing all agent work across projects: what changed, what it cost, what's left.",
    html: () => `${css}${topbar("Code", { icon: "code", sub: "14 sessions in 5 environments", right: btn("New session", { pri: true, icon: "plus" }) })}
      <div class="toolbar"><div class="fchips">${chip("Open", { on: true, count: 7 })}${chip("Running", { count: 2 })}${chip("Needs you", { count: 3 })}${chip("Finished", { count: 7 })}${chip("All environments", { icon: "laptop", caret: true })}${chip("Claude Code and Codex", { icon: "code", caret: true })}</div><span class="grow"></span>${search("Search sessions", { cls: "w220" })}</div>
      <div style="padding:12px 0 0"><div class="bulk"><b>2 selected</b><span class="m small">Fix Arrange menu drag, Budget charts and goals</span><span class="grow"></span>${btn("Open in terminal", { sm: true, ghost: true, icon: "terminal" })}${btn("Stop", { sm: true, ghost: true, icon: "stop" })}${btn("Merge…", { sm: true, pri: true, icon: "check" })}</div></div>
      <div class="scroll" style="padding:12px 24px 24px"><div class="tblwrap"><table class="tbl"><colgroup><col style="width:44px"><col><col style="width:130px"><col style="width:130px"><col style="width:160px"><col style="width:136px"><col style="width:96px"><col style="width:64px"><col style="width:64px"><col style="width:60px"></colgroup>
        <thead><tr><th></th><th>Session</th><th>Environment</th><th>Agent</th><th>Branch</th><th>Status</th><th class="num">Changes</th><th class="num">Ctx</th><th class="num">Cost</th><th class="num">${I("chevD", 11)}</th></tr></thead>
        <tbody>${SESS.map((s, i) => trow(i === 4 || i === 5, s)).join("")}${more.map((s) => trow(false, s)).join("")}</tbody></table></div></div>
      <style>.w220{width:220px}.tblwrap{border:1px solid var(--line);border-radius:12px;overflow:hidden;background:#141414}.tbl tr:last-child td{border-bottom:0}.tbl td{height:44px}</style>`,
  });
  // 8 Focus
  L.push({
    name: "Focus",
    where: "The AI Chat start screen alone: hexagon, greeting and the composer (tools, environment, model picker, mode chip, purple send); recent environments sit below and the environment, branch, worktree and panels float in a bar at the bottom.",
    best: "Starting a new coding task the same way you start a chat.",
    html: () => `${css}<div class="scroll" style="display:flex;flex-direction:column;align-items:center;justify-content:center;padding:0 48px 120px">
        ${greet({ size: 88 })}
        <div style="height:32px"></div>
        ${startComposer({ big: true })}
        <div style="width:760px;margin-top:32px">${cap("Recent environments", `<button class="more">All 5${I("chevR", 12)}</button>`)}${recentEnvs(4)}</div>
      </div>
      ${fab(`${chip("Omnex", { icon: "laptop", caret: true })}${chip("main", { icon: "branch", caret: true })}${K.toggle(true, "Own worktree", { cls: "fabt" })}<span class="vr"></span>${ib("terminal", { t: "Terminal" })}${ib("folder", { t: "Files" })}${ib("play", { t: "Run and preview" })}${ib("test", { t: "Tests" })}${ib("docs", { t: "Instructions" })}${ib("plug", { t: "Skills and connectors" })}<span class="vr"></span>${btn("Import", { ghost: true, sm: true, icon: "imp" })}`)}
      <style>.fab .chip{height:32px}.fabt{padding:0 8px}</style>`,
  });
  // 9 Timeline
  const ev = (t, icon, tone, title, p, o = {}) => `<div class="tli"><div class="tt">${t}</div><div class="tn"><span class="${tone}">${I(icon, 14)}</span></div><div class="tc"><div class="row">${o.lead ?? ""}<b class="grow ell">${title}</b>${o.right ?? ""}</div>${p ? `<p>${p}</p>` : ""}${o.foot ? `<div class="row" style="margin-top:10px;gap:6px">${o.foot}</div>` : ""}</div></div>`;
  L.push({
    name: "Timeline",
    where: "A calendar, event types and environments sit in the left rail; Allow, Review and Merge are inline on events; New session is top right.",
    best: "Seeing what every agent did overnight, in order, with the decisions waiting on you.",
    html: () => `${css}${topbar("Code", { icon: "code", sub: "Activity · all environments", right: btn("New session", { pri: true, icon: "plus" }) })}
      <div class="row" style="flex:1;min-height:0;align-items:stretch;gap:0">
        <aside style="width:256px;flex:none;border-right:1px solid var(--line);padding:20px 16px;display:flex;flex-direction:column;gap:20px;background:#121212">
          ${calendar({ today: 5, marks: [1, 2, 3, 4, 5] })}
          <div>${cap("Events")}${[["Approvals and questions", 3], ["Edits", 18], ["Commands and tests", 9], ["Pull requests", 2], ["Merges", 3]].map(([t, n]) => `<div class="tn2">${cb(true)}<span>${t}</span><small>${n}</small></div>`).join("")}</div>
          <div>${cap("Environments")}${ENVS.map((e) => `<div class="tn2">${dot(e.st)}<span>${e.n}</span><small>${e.s}</small></div>`).join("")}</div>
        </aside>
        <div class="scroll" style="padding:24px 40px"><div class="tl" style="max-width:860px">
          ${K.dayrule("Today", "Saturday, December 5")}
          ${ev("11:32 PM", "code", "warn", "Claude Code wants to run npm run build", "Phone AI download screen · Omnex · omnex/phone-ai", { foot: `${btn("Deny", { sm: true, ghost: true })}${btn("Allow", { sm: true, pri: true })}`, right: tag("Needs you", "warn") })}
          ${ev("11:20 PM", "test", "ok", "cargo test passed", "5.10 coding cockpit build · 321 passed in 48 s")}
          ${ev("11:05 PM", "check", "acc", "Fix Arrange menu drag finished", "Codex · 3 files · +38 −4 · ready to merge", { foot: `${btn("Review", { sm: true, ghost: true })}${btn("Merge…", { sm: true })}` })}
          ${ev("10:52 PM", "play", "", "5.10 coding cockpit build started", "Claude Code · Opus 5.5 · Accept edits · own worktree")}
          ${K.dayrule("Yesterday", "Friday, December 4")}
          ${ev("6:40 PM", "pr", "ok", "PR #12 checks passed after an auto-fix", "Budget charts and goals · the agent fixed a lint error and pushed again")}
          ${ev("4:10 PM", "pr", "acc", "PR #12 opened", "Budget charts and goals · feat/goals → main · 9 files")}
          ${ev("2:15 PM", "imp", "", "Synced from Claude Code", "omnex-source and its sessions were added. Omnex keeps them in step.")}
          ${K.dayrule("Thursday, December 3")}
          ${ev("8:30 PM", "fail", "bad", "Tests failed in Portfolio site", "Contact form validation · 2 of 41 Playwright tests failed", { foot: btn("Send the failure to the agent", { sm: true }) })}
        </div></div>
      </div>`,
  });
  // 10 Workspace
  const dline = (cls, n, t) => `<div class="${cls}"><span class="ln">${n}</span>${t}</div>`;
  L.push({
    name: "Workspace",
    where: "Files are a tree on the left, the Changes review (diff with Undo and comments) is in the middle with Commit and Merge at its foot, and Run and preview with Tests is on the right.",
    best: "Reviewing an agent's work like a pro tool: files, diff and the running app side by side.",
    side: { session: 0 },
    html: () => `${css}<style>.lay-10 .diff div{padding:0 16px}.prevapp{margin:16px;border:1px solid var(--line2);border-radius:10px;overflow:hidden;background:#0d0d0d}.prevapp .pa-h{display:flex;align-items:center;gap:6px;height:30px;padding:0 10px;border-bottom:1px solid var(--line);font-size:11px;color:var(--muted)}.pa-b{display:flex;height:200px}.pa-s{width:30%;background:#141414;border-right:1px solid #222;padding:10px;display:flex;flex-direction:column;gap:6px}.pa-s i{display:block;height:8px;border-radius:4px;background:#262626}.pa-m{flex:1;padding:12px;display:flex;flex-direction:column;gap:8px}.pa-m i{display:block;height:10px;border-radius:4px;background:#222}.pa-bar{margin-top:auto;height:26px;border-radius:6px;border:1px solid #333;display:flex;align-items:center;gap:6px;padding:0 8px;font-size:10px;color:#aaa}.pa-bar em{margin-left:auto;font-style:normal;background:var(--accent);color:#fff;border-radius:4px;padding:1px 6px}.log{font:11.5px/1.7 "Cascadia Mono",Consolas,monospace;color:var(--muted);padding:0 16px}.log b{color:var(--ok);font-weight:500}</style>
      ${head({ on: "changes", nocost: true })}
      <div class="ws" style="grid-template-columns:248px 1fr 380px">
        <section style="background:#121212"><div class="ws-h">Files<span class="m">· worktree</span></div><div style="padding:8px 8px 0">${search("Find a file")}</div><div class="tree">
          <div class="tn2">${I("chevD", 12)}${I("folder", 14)}<span>src-tauri/src</span></div>
          <div class="tn2 sub on">${I("fileCode", 14)}<span>worktree.rs</span><small class="c-ok">+142</small></div>
          <div class="tn2 sub">${I("fileCode", 14)}<span>workbench.rs</span></div>
          <div class="tn2 sub">${I("fileCode", 14)}<span>lib.rs</span><small class="c-ok">+3</small></div>
          <div class="tn2">${I("chevD", 12)}${I("folder", 14)}<span>src/components</span></div>
          <div class="tn2 sub">${I("fileCode", 14)}<span>SessionBar.tsx</span><small class="c-ok">+38</small></div>
          <div class="tn2 sub">${I("fileCode", 14)}<span>FinishBar.tsx</span><small class="c-ok">+52</small></div>
          <div class="tn2">${I("chevD", 12)}${I("folder", 14)}<span>src/pages</span></div>
          <div class="tn2 sub">${I("fileCode", 14)}<span>CodePage.tsx</span><small class="c-ok">+24</small></div>
          <div class="tn2">${I("chevD", 12)}${I("folder", 14)}<span>src/lib</span></div>
          <div class="tn2 sub">${I("fileCode", 14)}<span>code.ts</span><small class="c-ok">+6</small></div>
          <div class="tn2 sub">${I("fileCode", 14)}<span>looks.ts</span></div>
          <div class="tn2">${I("chevR", 12)}${I("folder", 14)}<span>src/assets</span></div>
          <div class="tn2">${I("chevR", 12)}${I("folder", 14)}<span>docs</span></div>
          <div class="tn2">${I("chevR", 12)}${I("folder", 14)}<span>scripts</span></div>
          <div class="tn2">${I("file", 14)}<span>AGENTS.md</span></div>
          <div class="tn2">${I("file", 14)}<span>CLAUDE.md</span></div>
          <div class="tn2">${I("file", 14)}<span>Cargo.toml</span></div>
          <div class="tn2">${I("file", 14)}<span>package.json</span></div>
        </div></section>
        <section><div class="ws-h">Changes<span class="m">· 6 files · <span class="c-ok">+142</span> <span class="c-bad">−18</span></span><span class="grow"></span>${seg(["Unified", "Side by side"], 0)}</div>
          <div class="scroll" style="padding:12px 0">
            <div class="row" style="padding:0 16px 8px;gap:8px">${I("fileCode", 14)}<b class="mono small">src-tauri/src/worktree.rs</b><span class="grow"></span>${ib("chat", { sm: true, t: "Comment on this file" })}${ib("refresh", { sm: true, t: "Undo every change to this file" })}</div>
            <div class="diff">${dline("h", "", "@@ -1,6 +1,28 @@")}${dline("", 1, "use std::path::{Path, PathBuf};")}${dline("", 2, "use std::process::Command;")}${dline("a", 3, "+")}${dline("a", 4, "+/// Creates a worktree for one session under .omnex/worktrees/&lt;name&gt;.")}${dline("a", 5, "+pub fn add_worktree(repo: &amp;Path, name: &amp;str) -&gt; Result&lt;PathBuf, String&gt; {")}${dline("a", 6, "+    let dir = repo.join(\".omnex/worktrees\").join(name);")}${dline("a", 7, "+    let out = Command::new(\"git\")")}${dline("a", 8, "+        .args([\"worktree\", \"add\", \"-b\", name])")}${dline("a", 9, "+        .arg(&amp;dir).current_dir(repo).output()")}${dline("a", 10, "+        .map_err(|e| e.to_string())?;")}${dline("a", 11, "+    if !out.status.success() {")}${dline("a", 12, "+        return Err(String::from_utf8_lossy(&amp;out.stderr).into());")}${dline("a", 13, "+    }")}${dline("a", 14, "+    Ok(dir)")}${dline("a", 15, "+}")}${dline("", 16, "")}${dline("d", 17, "-fn remove(dir: &amp;Path) { let _ = std::fs::remove_dir_all(dir); }")}${dline("a", 17, "+pub fn remove_worktree(repo: &amp;Path, dir: &amp;Path) -&gt; Result&lt;(), String&gt; {")}${dline("a", 18, "+    run_git(repo, &amp;[\"worktree\", \"remove\", \"--force\"], dir)")}${dline("a", 19, "+}")}</div>
            <div class="row" style="padding:16px 16px 8px;gap:8px">${I("fileCode", 14)}<b class="mono small">src/components/SessionBar.tsx</b><span class="grow"></span><span class="mono small"><span class="c-ok">+38</span> <span class="c-bad">−4</span></span></div>
            <div class="diff">${dline("h", "", "@@ -12,7 +12,11 @@ export function SessionBar")}${dline("d", 14, "-  return &lt;div className=\"bar\"&gt;{title}&lt;/div&gt;;")}${dline("a", 14, "+  return (")}${dline("a", 15, "+    &lt;div className=\"bar\"&gt;{title}&lt;FinishBar session={s} /&gt;&lt;/div&gt;")}${dline("a", 16, "+  );")}</div>
            <div class="row" style="padding:16px 16px 8px;gap:8px">${I("fileCode", 14)}<b class="mono small">src/pages/CodePage.tsx</b><span class="grow"></span><span class="mono small"><span class="c-ok">+24</span> <span class="c-bad">−6</span></span></div>
            <div class="diff">${dline("h", "", "@@ -208,6 +208,12 @@ const finishBar = () =&gt; {")}${dline("", 208, "  const s = session;")}${dline("d", 209, "-  if (!s) return null;")}${dline("a", 209, "+  if (!s || !s.worktree || s.finished) return null;")}${dline("a", 210, "+  if (s.filesChanged === 0) return null;")}${dline("", 211, "  return &lt;div className=\"cx-finbar\"&gt;")}</div>
          </div>
          <div class="cfoot">${K.field("", "Add a worktree helper and a finish bar", { cls: "grow cmsg" })}${btn("Commit", { ghost: true })}${btn("Merge…", { pri: true })}</div></section>
        <section style="background:#121212"><div class="ws-h">${I("play", 14)}Run and preview<span class="grow"></span>${btn("Stop", { sm: true, ghost: true, icon: "stop" })}${ib("open", { sm: true, t: "Open in your browser" })}</div>
          <div class="prevapp"><div class="pa-h">${dot("run")} localhost:1420</div><div class="pa-b"><div class="pa-s"><i style="width:70%"></i><i></i><i style="width:80%"></i><i style="width:60%"></i><i style="width:75%"></i></div><div class="pa-m"><i style="width:60%;height:12px;background:#2c2c2c"></i><i></i><i style="width:85%"></i><i style="width:70%"></i><div class="pa-bar">6 files changed <span style="color:var(--ok)">+142</span><em>Merge…</em></div></div></div></div>
          <div style="padding:0 16px 8px">${cap("Start command")}<div class="inp mono" style="height:32px;display:flex;align-items:center;padding:0 10px;border:1px solid var(--line2);border-radius:8px;background:var(--surface);font-size:12px">npm run tauri dev</div></div>
          <div class="log">vite v6.2 ready in 412 ms<br>➜ Local: <b>http://localhost:1420/</b><br>Compiling omnex v5.10.1 (src-tauri)<br>Finished dev profile in 14.2 s</div>
          <div style="padding:16px 16px 0">${cap("Tests", `<span class="small c-ok" style="letter-spacing:0;text-transform:none">535 passed</span>`)}${wl("cargo test", `<span class="c-ok small">321 passed · 48 s</span>`, { icon: "test" })}${wl("npm test", `<span class="c-ok small">214 passed · 9 s</span>`, { icon: "test" })}${wl("cargo clippy --all-targets", `<span class="c-warn small">2 warnings</span>`, { icon: "warn" })}</div>
          <div style="padding:16px 16px 0">${cap("Pull request")}<div class="row" style="gap:10px;padding:10px 12px;border:1px dashed var(--line2);border-radius:10px">${I("pr", 15)}<span class="grow small m">No pull request yet for omnex/coding-cockpit</span>${btn("Draft one", { sm: true, ghost: true })}</div></div>
        </section>
      </div><style>.cfoot{display:flex;align-items:center;gap:8px;padding:12px 16px;border-top:1px solid var(--line);flex:none}.cmsg .inp{min-height:32px;height:32px;padding:0 12px;font-size:12.5px;white-space:nowrap}.cmsg{gap:0}.cmsg label{display:none}</style>`,
  });

  window.PAGES["03-code"] = { title: "Code", side: "code", layouts: L };
})();
