// 06 Projects (src/pages/ProjectsPage.tsx, MemoryPanel, KnowledgePanel, DrivePanel): instructions, memory, files and Drive.
(() => {
  const { I, esc, av, btn, ib, chip, tag, dot, meter, search, seg, tabs, cap, card, wl, stats, topbar, bigHead, fab, calendar, prop, cb, toggle, field } = K;

  const P = [
    { n: "Omnex", d: "Tauri 2 + React desktop app", c: 142, m: 31, f: 9, model: "Claude Opus 5.5", k: "claude", active: 1, upd: "2h" },
    { n: "NestEgg Finance", d: "Budget and savings tracker", c: 38, m: 12, f: 4, model: "Claude Sonnet 5", k: "claude", upd: "1d" },
    { n: "RovePlay", d: "2D phone game in Godot", c: 17, m: 5, f: 3, model: "GPT-5.5", k: "chatgpt", upd: "38m" },
    { n: "Home & family", d: "Trips, meals and the garden", c: 21, m: 9, f: 5, model: "Gemini 3 Pro", k: "gemini", upd: "1d" },
    { n: "Writing", d: "Blog drafts and newsletters", c: 12, m: 4, f: 2, model: "Claude Opus 5.5", k: "claude", upd: "4d" },
    { n: "Private journal", d: "Stays on this PC", c: 8, m: 2, f: 0, model: "Llama 3.3 70B", k: "local", offline: 1, upd: "2d" },
    { n: "Default", d: "Chats without a project", c: 24, m: 6, f: 0, model: "Smart pick", k: "omnex", upd: "3h" },
  ];
  const INSTR = "You are helping build Omnex, a Tauri 2 + React desktop app. Prefer TypeScript and Rust examples. Run npm run build, cargo test and cargo clippy before saying a change is done. Use plain American English and keep answers short.";
  const MEM = [
    ["Release steps need the owner's approval before publishing", "project", "Dec 3"],
    ["Carbon Pro is the default theme; keep it less colorful", "project", "Dec 1"],
    ["Prefers TypeScript and Rust examples", "global", "Nov 28"],
    ["Never commit the signing key or databases", "project", "Nov 27"],
    ["Builds happen in a per-tag worktree", "project", "Nov 26"],
    ["Use plain American English", "global", "Nov 20"],
    ["The sync server runs on the PC, over Tailscale", "project", "Nov 18"],
    ["Show a text progress bar and an ETA for long tasks", "project", "Nov 15"],
    ["Look 7 Split Panel with menu 10 is the default", "project", "Dec 4"],
  ];
  const DOCS = [
    ["file", "Omnex_Build_Roadmap.pdf", "2.1 MB", 48, "Dec 4"],
    ["docs", "release-notes-5.10.1.md", "4 KB", 3, "Dec 4"],
    ["docs", "STATUS.md", "6 KB", 4, "Dec 5"],
    ["docs", "PROJECT_CONTEXT.md", "18 KB", 12, "Dec 5"],
    ["file", "Code page looks.pdf", "9.4 MB", 22, "Dec 4"],
    ["image", "carbon-pro-palette.png", "310 KB", 1, "Dec 1"],
    ["cloud", "Omnex design (Drive folder)", "14 files", 36, "synced"],
  ];
  const pRow = (p, o = {}) => `<div class="prj ${o.on ? "on" : ""}"><span class="pic">${I(p.offline ? "shield" : "projects", 15)}</span><div class="grow col" style="gap:2px;min-width:0"><div class="row" style="gap:8px"><b class="ell">${esc(p.n)}</b>${p.active ? tag("Active", "ok") : ""}</div><span class="small m ell">${p.c} chats · ${p.m} memories${p.offline ? " · offline" : ""}</span></div></div>`;
  const globalRow = (on) => `<div class="prj ${on ? "on" : ""}"><span class="pic" style="color:var(--teal)">${I("globe", 15)}</span><div class="grow col" style="gap:2px;min-width:0"><b>Global memory</b><span class="small m ell">Shared with every project and model</span></div></div>`;
  const memRow = (m, o = {}) => `<div class="mem">${I("brain", 15)}<span class="grow ${o.ell === false ? "" : "ell"}">${esc(m[0])}</span>${tag(m[1] === "global" ? "Global" : "This project", m[1] === "global" ? "teal" : "line")}<span class="small c-dim" style="width:44px;text-align:right">${m[2]}</span>${o.acts === false ? "" : ib("trash", { sm: true, t: "Forget" })}</div>`;
  const docRow = (d, o = {}) => `<div class="mem">${I(d[0], 15)}<span class="grow ell">${esc(d[1])}</span><span class="small m">${d[2]}</span><span class="small c-dim" style="width:72px;text-align:right">${d[3]} chunk${d[3] === 1 ? "" : "s"}</span>${o.acts === false ? "" : ib("x", { sm: true, t: "Remove" })}</div>`;
  const projTabs = (on = 0) => tabs(["Profile", ["Memory", 31], ["Knowledge", 9], "Snapshots & export", "Import"], on);
  const profileForm = (o = {}) => `<div class="stack" style="gap:16px">
      <div class="g2">${field("Name", "Omnex")}${field("Description", "Tauri 2 + React desktop AI app")}</div>
      ${field("Instructions (sent to every model in this project)", esc(INSTR), { area: true })}
      <div class="fld"><label>Default model for new chats</label><div class="row" style="gap:8px">${chip("Claude · Opus 5.5", { icon: "spark", caret: true })}${btn("Clear", { ghost: true, sm: true })}</div></div>
      <div class="col" style="gap:12px">${toggle(false, "Offline project: chats here may only use local models")}${toggle(true, "Allow knowledge-base excerpts to be sent to cloud models")}</div>
      ${o.save === false ? "" : `<div class="row" style="gap:8px">${btn("Save", { pri: true })}<span class="small m">Saved 2 h ago</span></div>`}
    </div>`;
  const headBtns = `${btn("Import", { ghost: true, icon: "imp" })}${btn("New project", { pri: true, icon: "plus" })}`;
  const css = `<style>
    .prj{display:flex;align-items:center;gap:12px;padding:10px 12px;border-radius:10px;min-width:0}.prj.on{background:#1a1726;box-shadow:inset 2px 0 0 var(--accent)}
    .pic{width:32px;height:32px;border-radius:9px;background:var(--surface2);display:grid;place-items:center;color:var(--accent-soft);flex:none}
    .mem{display:flex;align-items:center;gap:12px;min-height:40px;border-top:1px solid #1f1f1f;min-width:0}.mem>.i{color:var(--muted);flex:none}.card-h+.mem,.mem:first-child{border-top:0}
    .pcard{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px;display:flex;flex-direction:column;gap:12px;min-width:0}.pcard.sel{border-color:#4b3b7a;box-shadow:0 0 0 1px #4b3b7a}.pcard p{margin:0;color:var(--muted);font-size:12.5px;line-height:1.5}
    .pcard .pm{display:flex;gap:16px;font-size:12px;color:var(--muted)}.pcard .pm b{color:var(--text);font-weight:600}
    .mcard{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px;display:flex;flex-direction:column;gap:10px;min-width:0}.mcard p{margin:0;font-size:13px;line-height:1.5}
  </style>`;
  const pcard = (p, o = {}) => `<div class="pcard ${o.sel ? "sel" : ""}"><div class="row" style="gap:12px"><span class="pic">${I(p.offline ? "shield" : "projects", 16)}</span><div class="grow col" style="min-width:0"><b class="ell" style="font-size:14px">${esc(p.n)}</b><span class="small m ell">${esc(p.d)}</span></div>${p.active ? tag("Active", "ok") : p.offline ? tag("Offline", "teal") : ""}</div><div class="pm"><span><b>${p.c}</b> chats</span><span><b>${p.m}</b> memories</span><span><b>${p.f}</b> files</span></div><div class="row small m" style="gap:8px">${av(p.k, 18)}<span class="grow ell">${p.model}</span><span>${p.upd}</span></div>${o.foot === false ? "" : `<div class="row" style="gap:6px">${btn("Open in chat", { sm: true })}${btn("Settings", { sm: true, ghost: true })}</div>`}</div>`;

  const L = [];
  // 1 Command header
  L.push({
    name: "Command header",
    where: "Import and New project sit top right of the large header; each project card has Open in chat and Settings, and Global memory has Manage.",
    best: "Seeing every project, how big it is and which model it uses, before opening one.",
    side: { chat: null },
    html: () => `${css}${bigHead("Projects", "Instructions, memory and files for each project. Every model in a project gets its instructions and can use its knowledge.", headBtns, { kicker: "Active: Omnex" })}
      <div class="scroll" style="padding:0 32px 32px;display:flex;flex-direction:column;gap:16px">
        ${stats([["7", "projects", "1 offline only", "muted"], ["262", "chats in projects", "24 without one", "muted"], ["69", "project memories", "across 7 projects", "accent"], ["64", "global memories", "shared with every AI", "teal"], ["23", "knowledge files", "1 Drive folder synced", "muted"], ["3", "snapshots", "last Dec 3", "muted"]])}
        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:16px">${P.map((p, i) => pcard(p, { sel: i === 0 })).join("")}<div class="pcard" style="border-style:dashed;background:transparent;align-items:center;justify-content:center;text-align:center;color:var(--muted)">${I("plus", 18)}<b style="color:var(--text)">New project</b><span class="small">Give it instructions, a default model and files</span></div></div>
        <div class="card" style="flex-direction:row;align-items:center;gap:16px;padding:14px 16px"><span class="pic" style="color:var(--teal)">${I("globe", 16)}</span><div class="grow col"><b>Global memory · 64 memories</b><span class="small m">Cross-AI memory: facts and preferences every model in every project can use, subject to each item's access setting.</span></div>${btn("Manage", { sm: true, ghost: true })}</div>
        <div class="g2">${card("Recent chats in projects", `${wl("Godot for app development <small>· RovePlay</small>", "38m", { icon: "chat" })}${wl("Omnex release checklist <small>· Omnex</small>", "2h", { icon: "chat" })}${wl("Trip budget for March <small>· Home & family</small>", "1d", { icon: "chat" })}`, { icon: "chat", more: "History" })}${card("Snapshots & export", `${wl("Before 5.10 release <small>· Omnex</small>", "Dec 3", { icon: "camera" })}${wl("Weekly auto <small>· NestEgg Finance</small>", "Nov 30", { icon: "camera" })}${wl("After 5.9 publish <small>· Omnex</small>", "Nov 28", { icon: "camera" })}`, { icon: "camera", right: btn("Export a project", { sm: true, ghost: true, icon: "exp" }) })}</div>
      </div>`,
  });
  // 2 List and detail
  L.push({
    name: "List and detail",
    where: "Projects (and Global memory) are a list on the left with New project at its foot; the selected project's tabs and form are on the right with Open in chat and Delete project in its header, Save under the form.",
    best: "Editing one project's instructions and settings, the way the page works today.",
    side: { chat: null },
    html: () => `${css}<div class="ld" style="grid-template-columns:320px 1fr">
        <div class="ld-l"><div class="ld-lh"><b style="font-size:16px">Projects</b>${search("Find a project")}</div><div class="ld-items" style="flex:1">${globalRow(false)}${P.map((p, i) => pRow(p, { on: i === 0 })).join("")}</div><div style="padding:12px 16px 16px;border-top:1px solid var(--line);display:flex;gap:8px">${field("", "New project name", { cls: "grow np" })}${btn("Add", { sm: true })}</div></div>
        <div class="ld-r">
          <div class="pbar" style="height:72px"><span class="pic" style="width:36px;height:36px">${I("projects", 17)}</span><div class="col" style="gap:2px"><div class="row" style="gap:8px"><b style="font-size:16px">Omnex</b>${tag("Active", "ok")}</div><small class="m">142 chats · 31 memories · 9 knowledge files</small></div><span class="grow"></span>${btn("Delete project", { ghost: true, cls: "dtext" })}${btn("Open in chat", { pri: true, icon: "chat" })}</div>
          ${projTabs(0)}
          <div class="scroll" style="padding:24px 32px;display:grid;grid-template-columns:1fr 300px;gap:24px;align-content:start">
            <div class="stack" style="gap:24px">${profileForm()}<div class="note">${I("info", 14)}<span>Every chat in this project sends these instructions first, then the memories it may use. Knowledge-base excerpts go to cloud models only when the switch above is on.</span></div></div>
            <div class="stack">${card("In this project", `${prop("Chats", "142")}${prop("Memories", "31")}${prop("Knowledge files", "9 · 2 cloud-allowed")}${prop("Last snapshot", "Dec 3")}`, { icon: "info" })}${card("Recent chats", `${wl("Omnex release checklist", "2h", { icon: "chat" })}${wl("Tauri updater signing", "3h", { icon: "chat" })}${wl("Godot for app development", "38m", { icon: "chat" })}`, { icon: "chat" })}${card("Snapshots", `${wl("Before 5.10 release", "Dec 3", { icon: "camera" })}${wl("Weekly auto", "Nov 30", { icon: "camera" })}`, { icon: "camera", more: "Export" })}</div>
          </div>
        </div>
      </div><style>.np .inp{min-height:28px;height:28px;padding:0 10px;color:var(--dim);font-size:12.5px}.np label{display:none}.np{gap:0}.dtext{color:#e88a8a}</style>`,
  });
  // 3 Bento grid
  L.push({
    name: "Bento grid",
    where: "The project's instructions are the biggest tile with Edit; Open in chat is top right and each tile (memory, knowledge, Drive, snapshots, privacy) has its own action.",
    best: "A one-screen summary of what a project tells the AI and what it knows.",
    side: { chat: null },
    html: () => `${css}<style>.lay-3 .bento{grid-template-columns:repeat(4,1fr);grid-template-rows:1fr 1fr .9fr}.lay-3 .bento>div{display:flex;min-height:0}.lay-3 .bento>div>.card{flex:1}.instr{font-size:14px;line-height:1.7;color:#dcdcdc;margin:0}</style>
      ${topbar("Omnex", { icon: "projects", sub: "Project · active · Tauri 2 + React desktop AI app", mid: `<div class="row" style="margin-left:12px">${chip("Switch project", { icon: "projects", caret: true })}</div>`, right: `${btn("Settings", { ghost: true, icon: "gear" })}${btn("Open in chat", { pri: true, icon: "chat" })}` })}
      <div class="bento">
        <div style="grid-column:1/3;grid-row:1/2">${card("Instructions", `<p class="instr">${esc(INSTR)} When you change UI, match the Carbon Pro look. Release steps need the owner's approval.</p><div class="row small m" style="margin-top:auto;gap:8px">${I("info", 13)}<span class="grow">Sent to every model in this project</span>${btn("Edit", { sm: true, ghost: true, icon: "edit" })}</div>`, { icon: "docs", cls: "hl" })}</div>
        <div style="grid-column:3/5;grid-row:1/3">${card("Memory", `${seg([["All", 31], ["This project", 27], ["Global", 4]], 0, { cls: "mb8" })}${[...MEM, ["The phone app is Omnex Mobile 2.3", "project", "Nov 12"], ["Docs PDFs are generated from roadmap.json", "project", "Nov 8"]].map((m) => memRow(m, { acts: false })).join("")}`, { icon: "brain", more: "All 31" })}</div>
        <div>${card("Default model", `<div class="row" style="gap:10px">${av("claude", 32)}<div class="col"><b>Claude Opus 5.5</b><span class="small m">for new chats here</span></div></div><div class="col" style="gap:2px;margin-top:10px">${wl("Thinking", "High", { icon: "brain" })}${wl("Chats can switch models", "Yes", { icon: "refresh" })}</div><div class="col" style="gap:10px;margin-top:auto">${toggle(false, "Offline only")}${toggle(true, "Cloud may read file excerpts")}</div>`, { icon: "spark" })}</div>
        <div>${card("Knowledge", `<div class="big-num">9<small> files</small></div><div class="small m" style="margin-top:6px">138 chunks · searched by keyword or meaning</div><div class="col" style="gap:2px;margin-top:10px">${DOCS.slice(0, 2).map((d) => wl(esc(d[1]), "", { icon: d[0] })).join("")}</div>`, { icon: "book", more: "Open" })}</div>
        <div>${card("Google Drive", `<div class="row" style="gap:10px">${I("cloud", 18)}<div class="col"><b>Omnex design</b><span class="small m">14 files · synced 1 h ago</span></div></div><div class="col" style="gap:2px;margin-top:8px">${wl("Look 7 mockups.pdf", "", { icon: "file" })}${wl("Icon set.svg", "", { icon: "image" })}</div><div class="row" style="gap:6px;margin-top:auto">${btn("Sync now", { sm: true })}${btn("Search Drive", { sm: true, ghost: true })}</div>`, { icon: "cloud" })}</div>
        <div>${card("Snapshots", `${wl("Before 5.10 release", "Dec 3", { icon: "camera" })}${wl("Weekly auto", "Nov 30", { icon: "camera" })}${wl("After 5.9 publish", "Nov 28", { icon: "camera" })}`, { icon: "camera", more: "Export" })}</div>
        <div>${card("Recent chats", `${wl("Omnex release checklist", "2h", { icon: "chat" })}${wl("Tauri updater signing", "3h", { icon: "chat" })}${wl("Godot for app development", "38m", { icon: "chat" })}`, { icon: "chat", more: "142" })}</div>
        <div>${card("Import", `<p class="small m" style="margin:0 0 10px;line-height:1.5">Bring ChatGPT or Claude conversations into this project from their data exports.</p><div class="small" style="line-height:1.6"><b>ChatGPT:</b> <span class="m">Settings → Data controls → Export data</span><br><b>Claude:</b> <span class="m">Settings → Privacy → Export data</span></div><div class="row" style="gap:6px;margin-top:auto">${btn("Import conversations", { sm: true, icon: "imp" })}</div>`, { icon: "imp" })}</div>
      </div><style>.mb8{margin-bottom:8px}</style>`,
  });
  // 4 Tabs and toolbar
  L.push({
    name: "Tabs and toolbar",
    where: "Project tabs (Profile, Memory, Knowledge, Snapshots & export, Import) sit under the title; search, access filter, sort and Add memory are in the toolbar; Open in chat is top right.",
    best: "Reviewing and pruning what the AI remembers about a project.",
    side: { chat: null },
    html: () => `${css}${topbar("Omnex", { icon: "projects", sub: "Project · 142 chats", mid: `<div class="row" style="margin-left:12px">${chip("Switch project", { icon: "projects", caret: true })}</div>`, right: btn("Open in chat", { pri: true, icon: "chat" }) })}
      ${projTabs(1)}
      <div class="toolbar">${search("Search memories", { cls: "grow" })}${seg([["All", 31], ["This project", 27], ["Global", 4]], 0)}${chip("Newest first", { icon: "sort", caret: true })}<div class="vr"></div>${btn("Add memory", { ghost: true, sm: true, icon: "plus" })}</div>
      <div class="scroll pad24" style="display:grid;grid-template-columns:repeat(3,1fr);grid-auto-rows:132px;gap:16px">${[...MEM, ["The phone app is Omnex Mobile 2.3", "project", "Nov 12"], ["Owner prefers no meetings; async notes", "global", "Nov 10"], ["Docs PDFs are generated from roadmap.json", "project", "Nov 8"], ["Mac updates are signed locally after CI", "project", "Nov 6"], ["Keep the intro animation", "project", "Nov 4"], ["Exit quits without asking", "project", "Nov 2"]].map((m) => `<div class="mcard"><div class="row" style="gap:8px">${I("brain", 15)}${tag(m[1] === "global" ? "Global" : "This project", m[1] === "global" ? "teal" : "line")}<span class="grow"></span>${ib("edit", { sm: true })}${ib("trash", { sm: true })}</div><p>${esc(m[0])}</p><div class="small c-dim" style="margin-top:auto">Saved ${m[2]} from a chat</div></div>`).join("")}</div>`,
  });
  // 5 Inspector
  L.push({
    name: "Inspector",
    where: "Project cards fill the center; the right inspector holds the selected project's default model, privacy switches and instructions, with Delete project and Open in chat at its foot.",
    best: "Comparing projects and adjusting each one's model and privacy quickly.",
    side: { chat: null },
    html: () => `${css}<div class="row" style="flex:1;min-height:0;align-items:stretch;gap:0">
      <div class="col grow" style="min-height:0">${topbar("Projects", { icon: "projects", sub: "7 projects · active: Omnex", right: btn("New project", { pri: true, icon: "plus" }) })}
        <div class="toolbar">${search("Find a project", { cls: "grow" })}${chip("Last used", { icon: "sort", caret: true })}</div>
        <div class="scroll pad24" style="display:grid;grid-template-columns:repeat(3,1fr);gap:16px;align-content:start">${P.map((p, i) => pcard(p, { sel: i === 0 })).join("")}<div class="pcard" style="border-style:dashed;background:transparent;align-items:center;justify-content:center;text-align:center;color:var(--muted)">${I("plus", 18)}<b style="color:var(--text)">New project</b></div><div class="pcard" style="border-style:dashed;background:transparent;align-items:center;justify-content:center;text-align:center;color:var(--muted)">${I("imp", 18)}<b style="color:var(--text)">Import a project file</b></div>
          <div style="grid-column:1/4">${card("Global memory · 64", MEM.filter((m) => m[1] === "global").concat([["Lives in the Pacific time zone", "global", "Nov 2"], ["Prefers short answers with examples", "global", "Oct 30"]]).map((m) => memRow(m, { acts: false })).join(""), { icon: "globe", more: "Manage" })}</div></div>
      </div>
      <aside class="insp">
        <div class="insp-h"><span class="pic" style="width:26px;height:26px">${I("projects", 14)}</span><b class="grow ell">Omnex</b>${tag("Active", "ok")}${ib("x", { sm: true })}</div>
        <div class="insp-b">
          <div class="isec">${cap("Model")}${prop("Default", `${av("claude", 18)} Claude Opus 5.5`)}${prop("Chats", "142")}${prop("Memories", "31")}${prop("Files", "9")}</div>
          <div class="isec">${cap("Privacy")}<div class="col" style="gap:12px;padding-top:4px">${toggle(false, "Offline only (local models)")}${toggle(true, "Cloud may read file excerpts")}</div></div>
          <div class="isec">${cap("Instructions", `<button class="more">Edit${I("chevR", 12)}</button>`)}<p class="small" style="margin:0;color:var(--muted);line-height:1.6">${esc(INSTR)}</p></div>
          <div class="isec">${cap("Snapshots")}${wl("Before 5.10 release", "Dec 3", { icon: "camera" })}${wl("Weekly auto", "Nov 30", { icon: "camera" })}</div>
          <div class="isec">${cap("Knowledge")}${DOCS.slice(0, 3).map((d) => wl(esc(d[1]), d[2], { icon: d[0] })).join("")}</div>
        </div>
        <div class="insp-f">${btn("Delete", { ghost: true, cls: "dtext" })}${btn("Open in chat", { pri: true, icon: "chat" })}</div>
      </aside></div><style>.dtext{color:#e88a8a}</style>`,
  });
  // 6 Columns
  const chatCard = (k, t, s, a) => `<div class="bc"><div class="row" style="gap:10px">${av(k, 22)}<b class="grow ell">${esc(t)}</b><span class="small c-dim">${a}</span></div><p>${esc(s)}</p></div>`;
  const pcol = (p, chats, o = {}) => `<div class="bcol"><div class="bcol-h"><span class="pic" style="width:24px;height:24px">${I(p.offline ? "shield" : "projects", 13)}</span><b>${esc(p.n)}</b><em>${p.c}</em><span class="grow"></span>${p.active ? tag("Active", "ok") : p.offline ? tag("Offline", "teal") : ""}</div><div class="bcol-b"><div class="note" style="font-size:12px">${I("docs", 14)}<span>${esc(o.instr)}</span></div>${chats.map((c) => chatCard(...c)).join("")}<div class="row small m" style="gap:12px;padding:4px 2px"><span>${I("brain", 13)} ${p.m} memories</span><span>${I("book", 13)} ${p.f} files</span></div></div><div class="ansf2">${btn("New chat here", { sm: true, ghost: true, icon: "plus" })}</div></div>`;
  L.push({
    name: "Columns",
    where: "One column per project with its instructions on top and its chats below; New chat here is at the foot of each column and New project is top right.",
    best: "Working across a few projects at once and filing chats where they belong.",
    side: { chat: null },
    html: () => `${css}<style>.ansf2{padding:10px 12px;border-top:1px solid var(--line);margin-top:auto;display:flex}</style>${topbar("Projects", { icon: "projects", sub: "Board", mid: `<div class="row" style="margin-left:16px;gap:6px">${chip("4 of 7 projects", { icon: "filter", caret: true })}</div>`, right: headBtns })}
      <div class="board" style="grid-template-columns:repeat(4,1fr)">
        ${pcol(P[0], [["chatgpt", "Godot for app development", "Here's a layout that stays tidy as the game grows…", "38m"], ["claude", "Omnex release checklist", "Only the Mac update signature is left…", "2h"], ["claude", "Tauri updater signing", "Sign each bundle with your private key…", "3h"], ["claude", "Code review checklist", "Check tests, clippy and the build first…", "2mo"], ["claude", "Settings search box", "Filter settings as you type; match tab names…", "1w"], ["chatgpt", "Updater dialog copy", "Short and friendly: what's new, then Install…", "1w"]], { instr: "Prefer TypeScript and Rust; run the checks before saying done." })}
        ${pcol(P[1], [["claude", "Budget app data model", "Accounts, transactions and goals…", "1w"], ["claude", "Savings goal math", "Monthly amount = target ÷ months left…", "2w"], ["chatgpt", "Chart colors", "Use the muted Carbon palette for charts…", "3w"], ["claude", "CSV import mapping", "Match Date, Payee and Amount columns…", "3w"], ["local", "Emergency fund target", "Six months of rent and bills is about…", "1mo"], ["claude", "Recurring bills", "Detect monthly charges by payee and amount…", "1mo"]], { instr: "Money is in cents; never round in the database." })}
        ${pcol(P[2], [["chatgpt", "Level ideas", "Three short levels that teach the jump…", "2d"], ["local", "Pixel art palette", "16 colors, two greens for grass…", "4d"], ["codex", "Touch controls", "Map TouchScreenButtons to the actions…", "1w"], ["chatgpt", "Godot for app development", "Godot is the lighter choice for 2D…", "38m"], ["chatgpt", "Store listing text", "A short line, then three bullet points…", "2w"], ["local", "Sound effects list", "Jump, coin, hit and a soft menu click…", "3w"]], { instr: "Godot 4 and GDScript; target Android first." })}
        ${pcol(P[3], [["gemini", "Trip budget for March", "Flights are the biggest item at about $640…", "1d"], ["local", "Meal plan for the week", "Monday: lentil soup. Tuesday: tacos…", "4d"], ["gemini", "Garden plan for spring", "Raised beds along the south fence…", "2w"], ["claude", "Birthday party ideas", "A picnic in the park with a scavenger hunt…", "3w"], ["local", "Weekly chores chart", "Split by age; rotate every Sunday…", "1mo"], ["gemini", "Car insurance compare", "Two quotes are close; check the deductible…", "1mo"]], { instr: "Keep it short and practical; budgets in USD." })}
      </div>`,
  });
  // 7 Table first
  L.push({
    name: "Table first",
    where: "Chips and search sit above a sticky-header table of projects; Snapshot, Export and Delete act on the selected rows from the bulk bar; New project is top right.",
    best: "Housekeeping across projects: sizes, models, privacy and backups.",
    side: { chat: null },
    html: () => `${css}${topbar("Projects", { icon: "projects", sub: "7 projects", right: headBtns })}
      <div class="toolbar"><div class="fchips">${chip("All", { on: true, count: 7 })}${chip("Offline only", { count: 1 })}${chip("With files", { count: 5 })}${chip("Every model", { icon: "spark", caret: true })}</div><span class="grow"></span>${search("Search projects", { cls: "w220" })}</div>
      <div style="padding:12px 0 0"><div class="bulk"><b>2 selected</b><span class="m small">Omnex, NestEgg Finance</span><span class="grow"></span>${btn("Export", { sm: true, ghost: true, icon: "exp" })}${btn("Delete", { sm: true, danger: true, icon: "trash" })}${btn("Take snapshot", { sm: true, pri: true, icon: "camera" })}</div></div>
      <div class="scroll" style="padding:12px 24px 24px"><div class="tblwrap"><table class="tbl"><colgroup><col style="width:44px"><col><col style="width:110px"><col style="width:76px"><col style="width:90px"><col style="width:70px"><col style="width:180px"><col style="width:90px"><col style="width:76px"></colgroup>
        <thead><tr><th></th><th>Project</th><th>Status</th><th class="num">Chats</th><th class="num">Memories</th><th class="num">Files</th><th>Default model</th><th>Snapshot</th><th class="num">Used</th></tr></thead>
        <tbody>${[{ n: "Global memory", d: "Shared with every project and model", c: "—", m: 64, f: "—", model: "—", k: "omnex", upd: "1h", g: 1 }, ...P].map((p, i) => `<tr class="${i === 1 || i === 2 ? "sel" : ""}"><td>${cb(i === 1 || i === 2)}</td><td><span class="cellt"><span class="pic" style="width:28px;height:28px${p.g ? ";color:var(--teal)" : ""}">${I(p.g ? "globe" : p.offline ? "shield" : "projects", 14)}</span><span class="col" style="min-width:0"><b class="ell">${esc(p.n)}</b><span class="small m ell">${esc(p.d)}</span></span></span></td><td>${p.active ? tag("Active", "ok") : p.offline ? tag("Offline only", "teal") : p.g ? tag("Global", "teal") : `<span class="m">—</span>`}</td><td class="num m">${p.c}</td><td class="num m">${p.m}</td><td class="num m">${p.f}</td><td>${p.model === "—" ? `<span class="m">—</span>` : `<span class="cellt">${av(p.k, 20)}<span class="m">${p.model}</span></span>`}</td><td class="m">${["Dec 3", "Dec 3", "Nov 30", "—", "Nov 28", "—", "Nov 20", "—"][i]}</td><td class="num m">${p.upd}</td></tr>`).join("")}</tbody></table>
        <div class="tfoot">${I("info", 14)}<span class="m small grow">Deleting a project permanently removes its chats, memories, documents and snapshots. Export it first if you may need it.</span></div></div>
        <div class="tblwrap" style="margin-top:16px"><table class="tbl snap"><colgroup><col><col style="width:160px"><col style="width:200px"><col style="width:120px"><col style="width:200px"></colgroup><thead><tr><th>Snapshot</th><th>Project</th><th>Contents</th><th>Taken</th><th></th></tr></thead><tbody>
          ${[["Before 5.10 release", "Omnex", "142 chats · 31 memories", "Dec 3"], ["Weekly auto", "NestEgg Finance", "38 chats · 12 memories", "Nov 30"], ["After 5.9 publish", "Omnex", "131 chats · 28 memories", "Nov 28"]].map(([n, p, c, t]) => `<tr><td><span class="cellt">${I("camera", 14)}<b>${n}</b></span></td><td class="m">${p}</td><td class="m">${c}</td><td class="m">${t}</td><td class="num">${btn("Restore", { sm: true, ghost: true })} ${btn("Export", { sm: true, ghost: true })}</td></tr>`).join("")}
        </tbody></table></div></div>
      <style>.w220{width:220px}.tblwrap{border:1px solid var(--line);border-radius:12px;overflow:hidden;background:#141414}.lay-7 .tbl td{height:60px}.lay-7 .tbl.snap td{height:44px}.tfoot{display:flex;align-items:center;gap:10px;height:48px;padding:0 16px;border-top:1px solid var(--line);color:var(--muted)}</style>`,
  });
  // 8 Focus
  L.push({
    name: "Focus",
    where: "One centered column for the project's name, instructions and default model; Save, Open in chat, Take snapshot and the privacy switches float in a bar at the bottom.",
    best: "Writing good project instructions without distractions.",
    side: { chat: null },
    html: () => `${css}<div class="scroll" style="display:flex;justify-content:center;padding:48px 32px 112px"><div style="width:720px;display:flex;flex-direction:column;gap:20px">
        <div class="row" style="gap:14px"><span class="pic" style="width:44px;height:44px;border-radius:12px">${I("projects", 20)}</span><div class="col"><div class="g-hello" style="font-size:28px">Omnex</div><div class="small m">Project · 142 chats · 31 memories · 9 files</div></div><span class="grow"></span>${chip("Switch project", { icon: "projects", caret: true })}</div>
        ${field("Description", "Tauri 2 + React desktop AI app")}
        <div class="fld"><label>Instructions (sent to every model in this project)</label><div class="inp area" style="min-height:240px;font-size:14px;line-height:1.75;padding:16px">${esc(INSTR)}<br><br>When you change UI, match the Carbon Pro look: dark, quiet, purple only for the main action.<br>Release steps need the owner's approval before anything is published.</div><small>${INSTR.length + 150} characters · about 120 tokens added to every request</small></div>
        <div class="fld"><label>Default model for new chats</label><div class="row" style="gap:8px">${chip("Claude · Opus 5.5", { icon: "spark", caret: true })}<span class="small m">Chats can still switch models any time</span></div></div>
        <div class="note">${I("brain", 14)}<span>31 memories and 9 knowledge files also go with this project. Edit them on the Memory and Knowledge tabs.</span></div>
        <div>${cap("Newest memories")}<div class="card" style="padding:4px 16px">${MEM.slice(0, 3).map((m) => memRow(m, { acts: false })).join("")}</div></div>
      </div></div>
      ${fab(`${btn("Save", { pri: true, icon: "check" })}${btn("Open in chat", { ghost: true, icon: "chat" })}<span class="vr"></span>${toggle(false, "Offline only", { cls: "fabt" })}${toggle(true, "Cloud file excerpts", { cls: "fabt" })}<span class="vr"></span>${btn("Take snapshot", { ghost: true, icon: "camera" })}`)}
      <style>.fabt{padding:0 8px}</style>`,
  });
  // 9 Timeline
  const ev = (t, icon, tone, title, p, o = {}) => `<div class="tli"><div class="tt">${t}</div><div class="tn"><span class="${tone}">${I(icon, 14)}</span></div><div class="tc"><div class="row"><b class="grow ell">${title}</b>${o.right ?? ""}</div>${p ? `<p>${p}</p>` : ""}${o.foot ? `<div class="row" style="margin-top:10px;gap:6px">${o.foot}</div>` : ""}</div></div>`;
  L.push({
    name: "Timeline",
    where: "A calendar, projects and change types sit in the left rail; project changes (memories, files, instructions, snapshots) run down the middle by day; Restore and Forget are inline.",
    best: "Seeing what changed in a project's memory and files, and undoing it.",
    side: { chat: null },
    html: () => `${css}${topbar("Projects", { icon: "projects", sub: "Activity", right: headBtns })}
      <div class="row" style="flex:1;min-height:0;align-items:stretch;gap:0">
        <aside style="width:256px;flex:none;border-right:1px solid var(--line);padding:20px 16px;display:flex;flex-direction:column;gap:20px;background:#121212">
          ${calendar({ today: 5, marks: [1, 3, 4, 5] })}
          <div>${cap("Projects")}${P.slice(0, 5).map((p, i) => `<div class="tn2 ${i === 0 ? "on" : ""}">${cb(i < 3)}<span>${p.n}</span><small>${p.c}</small></div>`).join("")}</div>
          <div>${cap("Changes")}<div class="row wrap" style="gap:6px">${chip("Memories", { on: true })}${chip("Files", { on: true })}${chip("Instructions", { on: true })}${chip("Snapshots", { on: true })}</div></div>
        </aside>
        <div class="scroll" style="padding:24px 40px"><div class="tl" style="max-width:860px">
          ${K.dayrule("Today", "Saturday, December 5")}
          ${ev("10:12 PM", "brain", "acc", "Memory saved in Omnex", "“Look 7 Split Panel with menu 10 is the default” · from Omnex release checklist", { foot: `${btn("Edit", { sm: true, ghost: true })}${btn("Forget", { sm: true, ghost: true })}` })}
          ${ev("6:40 PM", "docs", "", "STATUS.md updated in Knowledge", "Omnex · 4 chunks re-indexed")}
          ${K.dayrule("Friday, December 4")}
          ${ev("9:05 PM", "edit", "", "Instructions edited", "Omnex · added “Use plain American English and keep answers short.”", { foot: btn("Compare", { sm: true, ghost: true }) })}
          ${ev("4:30 PM", "cloud", "ok", "Google Drive folder synced", "Omnex design · 14 files · 36 chunks")}
          ${ev("2:10 PM", "file", "", "Omnex_Build_Roadmap.pdf added", "2.1 MB · 48 chunks · cloud excerpts allowed")}
          ${K.dayrule("Thursday, December 3")}
          ${ev("11:00 PM", "camera", "acc", "Snapshot: Before 5.10 release", "Omnex · 142 chats, 31 memories, 9 files", { foot: `${btn("Restore", { sm: true })}${btn("Export", { sm: true, ghost: true })}` })}
          ${ev("3:20 PM", "trash", "", "Memory forgotten in NestEgg Finance", "“Budget resets on the 1st” · removed by you")}
          ${ev("9:45 AM", "imp", "ok", "12 ChatGPT conversations imported", "RovePlay · from a ChatGPT data export")}
        </div></div>
      </div>`,
  });
  // 10 Workspace
  L.push({
    name: "Workspace",
    where: "Projects and their sections are a tree on the left, the Knowledge list with its search is in the middle and the selected file's preview is on the right with Ask about this file at its foot.",
    best: "Managing a project's files: add, search by meaning and check what the AI will read.",
    side: { chat: null },
    html: () => `${css}<style>.pdfp{margin:16px;background:#ececec;border-radius:6px;padding:28px 28px;color:#1b1b1b;font-size:11px;line-height:1.6;box-shadow:0 10px 30px rgba(0,0,0,.4)}.pdfp h4{margin:0 0 4px;font-size:15px;color:#111}.pdfp .kk{font-size:9px;letter-spacing:.12em;text-transform:uppercase;color:#7a5ad8;font-weight:700;margin-bottom:10px}.pdfp p{margin:0 0 8px}.pdfp mark{background:#e3d8ff;color:#111;padding:0 2px}.pdfp .bar{height:7px;border-radius:4px;background:#d4d4d4;margin:6px 0}.pdfp .bar.a{background:#a78bfa;width:70%}.hit{padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:var(--card);font-size:12.5px;line-height:1.5;color:var(--muted)}.hit b{color:var(--text)}.hit mark{background:rgba(180,156,251,.22);color:#efe9ff;border-radius:3px;padding:0 2px}</style>
      ${topbar("Omnex", { icon: "projects", sub: "Project · Knowledge", right: `${btn("Add files", { ghost: true, icon: "plus" })}${btn("Open in chat", { pri: true, icon: "chat" })}` })}
      <div class="ws" style="grid-template-columns:240px 1fr 440px">
        <section style="background:#121212"><div class="ws-h">Projects</div><div class="tree">
          <div class="tn2">${I("globe", 14)}<span>Global memory</span><small>64</small></div>
          <div class="tn2">${I("chevD", 12)}${I("projects", 14)}<span>Omnex</span>${tag("Active", "ok")}</div>
          <div class="tn2 sub">${I("edit", 13)}<span>Profile</span></div>
          <div class="tn2 sub">${I("brain", 13)}<span>Memory</span><small>31</small></div>
          <div class="tn2 sub on">${I("book", 13)}<span>Knowledge</span><small>9</small></div>
          <div class="tn2 sub">${I("camera", 13)}<span>Snapshots & export</span><small>3</small></div>
          <div class="tn2 sub">${I("imp", 13)}<span>Import</span></div>
          ${P.slice(1).map((p) => `<div class="tn2">${I("chevR", 12)}${I(p.offline ? "shield" : "projects", 14)}<span>${p.n}</span><small>${p.c}</small></div>`).join("")}
          <div class="tn2 h">Google Drive</div>
          <div class="tn2">${I("cloud", 14)}<span>Omnex design</span><small>14</small></div>
          <div class="tn2">${I("cloud", 14)}<span>Budget sheets</span><small>6</small></div>
        </div></section>
        <section><div class="ws-h">Knowledge<span class="m">· 9 files · 138 chunks</span><span class="grow"></span>${btn("Sync Drive", { sm: true, ghost: true, icon: "refresh" })}</div>
          <div style="padding:12px 16px 4px">${search("Search by keyword or meaning")}</div>
          <div class="scroll" style="padding:8px 16px 16px;display:flex;flex-direction:column;gap:16px">
            <div class="card" style="padding:4px 14px">${DOCS.map((d, i) => `<div class="${i === 0 ? "selrow2" : ""}">${docRow(d, { acts: false })}</div>`).join("")}</div>
            <div>${cap("Search the knowledge base · “worktree finish bar”")}<div class="col" style="gap:8px"><div class="hit"><b>Omnex_Build_Roadmap.pdf · p. 14</b><br>N150: every session runs in its own <mark>worktree</mark>; a <mark>finish bar</mark> offers Review, Pull request and Merge.</div><div class="hit"><b>release-notes-5.10.1.md</b><br>Code: skills and connectors per environment; the <mark>finish bar</mark> now shows changed files.</div><div class="hit"><b>PROJECT_CONTEXT.md</b><br>Builds happen in a per-tag <mark>worktree</mark> under ../omnex-build/&lt;ver&gt;.</div><div class="hit"><b>Code page looks.pdf · p. 6</b><br>Look 7: the <mark>finish bar</mark> sits above the composer with Review, Pull request and Merge.</div><div class="hit"><b>STATUS.md</b><br>5.10.1 published; each session gets its own <mark>worktree</mark> and Auto mode stays off by default.</div></div></div>
          </div></section>
        <section style="background:#121212"><div class="ws-h">${I("file", 14)}Omnex_Build_Roadmap.pdf<span class="grow"></span><span class="small m">p. 14 of 31</span></div>
          <div class="scroll"><div class="pdfp"><div class="kk">5.10 · Coding cockpit</div><h4>Sessions and worktrees</h4><p>Each Code session starts in its own <mark>worktree</mark> so agents never step on each other. When a session stops with changes, a <mark>finish bar</mark> shows the files changed with Review, Pull request and Merge.</p><div class="bar a"></div><div class="bar"></div><div class="bar" style="width:80%"></div><p style="margin-top:12px">Auto mode is allowed only inside a worktree and stays off until you turn it on.</p><div class="bar"></div><div class="bar" style="width:60%"></div><div class="bar" style="width:90%"></div><div class="bar" style="width:75%"></div><p style="margin-top:12px">Merge asks first; you can keep the work as a branch or discard it.</p><div class="bar" style="width:85%"></div><div class="bar" style="width:55%"></div></div>
            <div style="padding:0 16px 16px">${prop("Size", "2.1 MB · 31 pages")}${prop("Chunks", "48")}${prop("Cloud excerpts", "Allowed")}${prop("Added", "Dec 4")}</div></div>
          <div class="insp-f">${btn("Remove", { ghost: true })}${btn("Ask about this file", { pri: true, icon: "chat" })}</div></section>
      </div><style>.selrow2{background:#1a1726;border-radius:8px;box-shadow:inset 2px 0 0 var(--accent);padding:0 10px;margin:0 -10px}.selrow2+div .mem{border-top-color:transparent}</style>`,
  });

  window.PAGES["06-projects"] = { title: "Projects", side: "projects", layouts: L };
})();
