// 05 History (src/pages/HistoryPage.tsx, CodeHistoryRows): every chat from every AI, Code sessions, imports and Inside files.
(() => {
  const { I, esc, av, btn, ib, chip, tag, dot, meter, search, seg, tabs, cap, card, wl, stats, bars, topbar, bigHead, fab, calendar, prop, cb } = K;

  // [ai key, title, source label, model/where, messages, ago, folder, tags, kind]
  const R = [
    ["chatgpt", "Godot for app development", "Omnex", "GPT-5.5", 4, "38m", "Ideas", ["games"], "omnex"],
    ["cc", "5.10 coding cockpit build", "Claude Code", "Omnex", 26, "now", "", [], "code"],
    ["claude", "Git command not recognized", "Omnex", "Opus 5.5", 6, "1h", "Help", ["windows"], "omnex"],
    ["claude", "Tauri updater signing", "Omnex", "Sonnet 5", 14, "3h", "Work", ["release"], "omnex"],
    ["codex", "Fix Arrange menu drag", "Codex", "Omnex", 9, "3h", "", [], "code"],
    ["claude", "Weekly usage report", "Omnex", "Opus 5.5", 3, "1d", "Reports", ["weekly"], "omnex"],
    ["gemini", "Trip budget for March", "Omnex", "Gemini 3 Pro", 9, "1d", "Travel", ["budget"], "omnex"],
    ["cc", "Budget charts and goals", "Claude Code", "NestEgg Finance", 18, "1d", "", [], "code"],
    ["chatgpt", "Banana picture test", "Omnex", "GPT Image 2", 2, "1d", "", [], "omnex"],
    ["claudeai", "Rust lifetimes explained", "claude.ai", "imported", 11, "3d", "Learning", ["rust"], "import"],
    ["local", "Meal plan for the week", "Omnex", "Llama 3.3 70B", 5, "4d", "Home", [], "omnex"],
    ["chatgpt", "Resume bullet points", "ChatGPT", "imported", 7, "5d", "", ["jobs"], "import"],
    ["local", "Spanish practice", "Omnex", "Llama 3.3 70B", 40, "1w", "Learning", ["spanish"], "omnex"],
    ["chatgpt", "Home server notes", "ChatGPT", "imported", 12, "2w", "Home", ["server"], "import"],
    ["claudeai", "Wedding toast ideas", "claude.ai", "imported", 8, "3w", "", [], "import"],
    ["gemini", "Garden plan for spring", "Omnex", "Gemini 3 Pro", 8, "2w", "Home", ["garden"], "omnex"],
  ];
  const srcTag = (r) => r[8] === "code" ? tag("Code", "accent") : r[8] === "import" ? tag(r[2], "line") : "";
  const sub = (r) => `${r[2]}${r[8] === "omnex" ? " · " + r[3] : r[8] === "code" ? " · " + r[3] : ""} · ${r[4]} ${r[8] === "code" ? "turns" : "messages"} · ${r[5]}${r[5] === "now" ? "" : " ago"}`;
  const hrow = (r, o = {}) => `<div class="hrow ${o.on ? "on" : ""}">${av(r[0], 30)}<div class="grow col" style="gap:2px;min-width:0"><div class="row" style="gap:8px"><b class="ell">${esc(r[1])}</b>${srcTag(r)}${r[6] && o.folder !== false ? tag(r[6], "muted") : ""}</div><span class="small m ell">${sub(r)}</span></div>${o.acts === false ? "" : `<div class="hacts">${btn("Another AI", { sm: true, ghost: true, icon: "refresh" })}${ib("folder", { sm: true, t: "Folder and tags" })}${ib("archive", { sm: true, t: "Archive" })}</div>`}</div>`;
  const filters = (o = {}) => `<div class="row" style="gap:8px;flex-wrap:nowrap">${search(o.short ? "Search titles, tags and messages" : "Search titles, folders, tags and messages", { cls: "grow" })}${chip("Every AI", { caret: true })}${chip("Every project", { caret: true })}${o.short ? "" : `${chip("Every folder", { caret: true })}${chip("Every tag", { caret: true })}`}<span class="row small" style="gap:8px;white-space:nowrap;flex:none">${K.cb(false)}<span>Archived</span></span></div>`;
  const shared = `<div class="shl">${I("link", 15)}<span class="grow m">Paste a chat or artifact link someone shared with you</span>${btn("Open link", { sm: true, ghost: true })}</div>`;
  const codeRows = (n = 3) => card("Code sessions", R.filter((r) => r[8] === "code").slice(0, n).map((r) => `<div class="crow2">${tag("Code", "accent")}<div class="grow col" style="min-width:0;gap:1px"><b class="ell">${esc(r[1])}</b><span class="small m ell">${r[3]} · ${r[2]}</span></div><span class="small c-dim" style="width:44px;text-align:right">Dec ${r[5] === "1d" ? 4 : 5}</span></div>`).join(""), { icon: "code", more: "Open Code" });
  const css = `<style>
    .hrow{display:flex;align-items:center;gap:12px;padding:10px 12px;border-top:1px solid #1d1d1d;min-width:0}.hrow:first-child{border-top:0}.hrow.on{background:#1a1726;border-radius:10px;box-shadow:inset 2px 0 0 var(--accent);border-top-color:transparent}.hrow.on+.hrow{border-top-color:transparent}
    .hacts{display:flex;align-items:center;gap:2px;flex:none}
    .crow2{display:flex;align-items:center;gap:10px;min-height:48px;border-top:1px solid #1f1f1f}.card-h+.crow2{border-top:0}
    .shl{display:flex;align-items:center;gap:10px;padding:8px 8px 8px 14px;border:1px dashed var(--line2);border-radius:10px;color:var(--muted)}
    .fhit{display:flex;gap:14px;padding:14px 16px;border:1px solid var(--line);border-radius:12px;background:var(--card);min-width:0}.fhit .fi{width:36px;height:36px;border-radius:9px;background:var(--surface2);display:grid;place-items:center;color:var(--muted);flex:none}.fhit p{margin:4px 0 0;color:var(--muted);font-size:12.5px;line-height:1.55}.fhit mark{background:rgba(180,156,251,.22);color:#efe9ff;border-radius:3px;padding:0 2px}
  </style>`;
  const headR = (o = {}) => `${seg(["Chats", "Inside files"], o.files ? 1 : 0)}${o.link === false ? "" : btn("Open shared link", { ghost: true, icon: "link" })}`;

  const L = [];
  // 1 Command header
  L.push({
    name: "Command header",
    where: "The Chats / Inside files switch and Open shared link sit top right of the large header; search and filters are the first section, and Another AI, Folder and Archive are on each row.",
    best: "Finding any past chat from any AI, with the totals in view.",
    side: { chat: null },
    html: () => `${css}${bigHead("History", "Every chat in one place: Omnex chats on every AI, Claude Code and Codex sessions on this PC, and chats imported from claude.ai and ChatGPT.", headR(), { kicker: "486 chats · 128 Code sessions" })}
      <div class="scroll" style="padding:0 32px 32px;display:flex;flex-direction:column;gap:16px">
        ${stats([["486", "Omnex chats", "on 6 AIs", "muted"], ["128", "Code sessions", "Claude Code and Codex", "accent"], ["41", "from claude.ai", "imported Nov 30", "muted"], ["63", "from ChatGPT", "imported Nov 30", "muted"], ["9.8k", "messages", "searchable offline", "muted"], ["41", "archived", "hidden from AI Chat", "muted"]])}
        ${filters()}
        <div class="g2" style="grid-template-columns:1fr 2fr">
          <div class="stack">${codeRows(3)}${card("Folders", `${[["Work", 38], ["Learning", 24], ["Home", 19], ["Ideas", 12], ["Reports", 8]].map(([f, n]) => wl(f, `${n}`, { icon: "folder" })).join("")}`, { icon: "folder" })}${card("Tags", `<div class="row wrap" style="gap:6px">${["release", "rust", "weekly", "games", "budget", "spanish", "server", "jobs"].map((t) => tag("#" + t, "line")).join("")}</div>`, { icon: "tag" })}</div>
          ${card("Chats", R.filter((r) => r[8] !== "code").slice(0, 9).map((r, i) => hrow(r, { acts: i < 9 })).join(""), { icon: "chat", right: `<span class="small m">14 of 486 · newest first</span>` })}
        </div>
      </div>`,
  });
  // 2 List and detail
  L.push({
    name: "List and detail",
    where: "Search and source filters sit above the history list on the left; the selected chat's preview is on the right with Open and Continue in another AI in its header, Folder and Archive beside them.",
    best: "Reading an old chat before deciding to reopen it or move it to another AI.",
    side: { chat: null },
    html: () => `${css}<div class="ld" style="grid-template-columns:420px 1fr">
        <div class="ld-l"><div class="ld-lh"><div class="row"><b style="font-size:16px" class="grow">History</b>${seg(["Chats", "Inside files"], 0)}</div>${search("Search titles, folders, tags and messages")}<div class="row" style="gap:6px">${chip("Every AI", { caret: true })}${chip("Every project", { caret: true })}${chip("Archived")}</div></div><div class="ld-items" style="gap:0">${R.slice(0, 12).map((r, i) => hrow(r, { on: i === 9, acts: false, folder: false })).join("")}</div></div>
        <div class="ld-r">
          <div class="pbar" style="height:72px">${av("claudeai", 36)}<div class="col" style="gap:2px"><b style="font-size:16px">Rust lifetimes explained</b><small class="m">Imported from claude.ai · 11 messages · Dec 2</small></div><span class="grow"></span>${ib("folder", { t: "Folder and tags" })}${ib("archive", { t: "Archive" })}${btn("Continue in another AI", { ghost: true, icon: "refresh" })}${btn("Continue in Omnex", { pri: true })}</div>
          <div class="row" style="gap:8px;padding:12px 32px;border-bottom:1px solid var(--line)">${tag("Learning", "muted")}${tag("#rust", "line")}<span class="grow"></span><span class="small m">Read-only preview · continuing starts a new chat with this context</span></div>
          <div class="msgs" style="padding-top:20px">
            <div class="mm u"><div>What does a lifetime actually mean in Rust?</div></div>
            <div class="mm a">${av("claude", 26)}<div><div class="meta">Claude · claude.ai</div><p>A lifetime says how long a reference stays valid. The compiler checks that no reference outlives the value it points to.</p><div class="codeblk"><div class="cb-h">${I("code", 13)}<span>rust</span></div><pre><span class="x-kw">fn</span> <span class="x-fn">longest</span>&lt;'a&gt;(x: &amp;'a <span class="x-kw">str</span>, y: &amp;'a <span class="x-kw">str</span>) -&gt; &amp;'a <span class="x-kw">str</span> {\n    <span class="x-kw">if</span> x.len() &gt; y.len() { x } <span class="x-kw">else</span> { y }\n}</pre></div><p>Here <code>'a</code> ties the result to the shorter of the two inputs.</p></div></div>
            <div class="mm u"><div>So why does the compiler sometimes add them for me?</div></div>
            <div class="mm a">${av("claude", 26)}<div><div class="meta">Claude · claude.ai</div><p>That's lifetime elision: for simple signatures with one input reference, Rust fills in the lifetime so you don't have to write it.</p></div></div>
            <div class="mm u"><div>Can a struct hold a reference?</div></div>
            <div class="mm a">${av("claude", 26)}<div><div class="meta">Claude · claude.ai</div><p>Yes, but the struct needs a lifetime too, so it can't outlive what it borrows:</p><div class="codeblk"><div class="cb-h">${I("code", 13)}<span>rust</span></div><pre><span class="x-kw">struct</span> Excerpt&lt;'a&gt; { part: &amp;'a <span class="x-kw">str</span> }</pre></div></div></div>
          </div>
        </div>
      </div>`,
  });
  // 3 Bento grid
  L.push({
    name: "Bento grid",
    where: "Search is the biggest tile with its filters; Open shared link is top right and each tile (sources, Code sessions, folders, tags, archived) opens a filtered list.",
    best: "Getting a feel for everything you've asked every AI, then drilling in.",
    side: { chat: null },
    html: () => `${css}<style>.lay-3 .bento{grid-template-columns:repeat(4,1fr);grid-template-rows:auto 1fr .78fr}.lay-3 .bento>div{display:flex;min-height:0}.lay-3 .bento>div>.card{flex:1}.srcrow{display:flex;align-items:center;gap:10px;margin-bottom:12px}.srcrow .meter{flex:1}</style>
      ${topbar("History", { icon: "history", sub: "486 chats · 128 Code sessions · 104 imported", right: headR() })}
      <div class="bento">
        <div style="grid-column:1/3;grid-row:1/3">${card("Search everything", `${filters({ short: true })}<div class="kcap" style="margin-top:16px">Results for "worktree"</div>${[R[1], R[4], R[3], R[7], R[0], ["claude", "Omnex release checklist", "Omnex", "Opus 5.5", 58, "2h", "Work", ["release"], "omnex"], ["cc", "Phase 2 import", "Claude Code", "omnex-source", 33, "6d", "", [], "code"]].map((r) => hrow(r, { acts: false })).join("")}<p class="small m" style="margin:12px 0 0">7 of 718 chats (message text searched too).</p>`, { icon: "search" })}</div>
        <div style="grid-column:3/5">${card("By source", `${[["omnex", "Omnex chats", 486, 70], ["cc", "Claude Code", 96, 14], ["codex", "Codex", 32, 5], ["chatgpt", "ChatGPT imports", 63, 9], ["claudeai", "claude.ai imports", 41, 6]].map(([k, n, c, p]) => `<div class="srcrow">${av(k, 22)}<span style="width:130px" class="small">${n}</span>${meter(p, k === "omnex" ? "accent" : "muted")}<span class="small m" style="width:36px;text-align:right">${c}</span></div>`).join("")}`, { icon: "usage" })}</div>
        <div>${codeRows(3)}</div>
        <div>${card("Folders", `${[["Work", 38], ["Learning", 24], ["Home", 19], ["Ideas", 12]].map(([f, n]) => wl(f, `${n}`, { icon: "folder" })).join("")}`, { icon: "folder", more: "All" })}</div>
        <div style="grid-column:1/2">${card("Tags", `<div class="row wrap" style="gap:6px">${["release", "rust", "weekly", "games", "budget", "spanish", "server", "jobs", "windows", "garden"].map((t) => tag("#" + t, "line")).join("")}</div><div class="row small m" style="margin-top:auto;gap:8px"><span class="grow">10 tags · 94 tagged chats</span>${btn("Manage", { sm: true, ghost: true })}</div>`, { icon: "tag" })}</div>
        <div>${card("This week", bars([12, 18, 9, 22, 15, 26, 11], ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], { h: 96 }), { icon: "calendar" })}</div>
        <div>${card("Inside files", `<p class="small m" style="margin:0 0 12px;line-height:1.5">Search the text in attached PDFs, Word, Excel, PowerPoint and the words in pictures.</p>${search("Search inside files")}<div class="small c-dim" style="margin-top:10px">312 files indexed · 4 waiting for OCR</div>`, { icon: "file" })}</div>
        <div>${card("Archived", `<div class="big-num">41</div><div class="small m" style="margin-top:6px">chats hidden from AI Chat; still searchable here</div><div style="margin-top:auto">${btn("Show archived", { sm: true, ghost: true })}</div>`, { icon: "archive" })}</div>
      </div>`,
  });
  // 4 Tabs and toolbar
  const hc = (r, o = {}) => `<div class="hcard2 ${o.sel ? "sel" : ""}"><div class="row">${av(r[0], 26)}<b class="grow ell">${esc(r[1])}</b>${srcTag(r)}</div><div class="small m">${sub(r)}</div><div class="row" style="gap:6px;margin-top:auto">${r[6] ? tag(r[6], "muted") : ""}${r[7].map((t) => tag("#" + t, "line")).join("")}<span class="grow"></span>${ib("refresh", { sm: true, t: "Another AI" })}${ib("folder", { sm: true, t: "Folder and tags" })}${ib("archive", { sm: true, t: "Archive" })}</div></div>`;
  L.push({
    name: "Tabs and toolbar",
    where: "Tabs split History into All, Omnex chats, Code sessions, Imported, Archived and Inside files; search, AI, project, folder, tag and sort are in the toolbar; Open shared link is top right.",
    best: "Browsing history by where it came from.",
    side: { chat: null },
    html: () => `${css}<style>.hcard2{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px;display:flex;flex-direction:column;gap:8px;min-width:0}.hcard2.sel{border-color:#4b3b7a;box-shadow:0 0 0 1px #4b3b7a}</style>
      ${topbar("History", { icon: "history", sub: "Every chat from every AI", right: btn("Open shared link", { ghost: true, icon: "link" }) })}
      ${tabs([["All", 718], ["Omnex chats", 486], ["Code sessions", 128], ["Imported", 104], ["Archived", 41], "Inside files"], 0)}
      <div class="toolbar">${search("Search titles, folders, tags and messages", { cls: "grow" })}${chip("Every AI", { caret: true })}${chip("Every project", { caret: true })}${chip("Every folder", { caret: true })}${chip("Every tag", { caret: true })}<div class="vr"></div>${chip("Newest first", { icon: "sort", caret: true })}</div>
      <div class="scroll pad24" style="display:grid;grid-template-columns:repeat(3,1fr);grid-auto-rows:120px;gap:16px">${R.slice(0, 15).map((r, i) => hc(r, { sel: i === 0 })).join("")}</div>`,
  });
  // 5 Inspector
  L.push({
    name: "Inspector",
    where: "The history list fills the center under search and filters; the right inspector holds the selected chat's source, folder and tags, with Continue in another AI and Archive at its foot.",
    best: "Organizing: filing chats into folders and tagging them as you go.",
    side: { chat: null },
    html: () => `${css}<div class="row" style="flex:1;min-height:0;align-items:stretch;gap:0">
      <div class="col grow" style="min-height:0">${topbar("History", { icon: "history", sub: "718 items", right: headR({ link: false }) })}
        <div class="toolbar" style="border-bottom:0;padding-bottom:4px">${filters({ short: true })}</div>
        <div class="scroll" style="padding:8px 24px 24px">${shared}<div class="small m" style="margin:12px 2px 8px">14 of 718 chats. Import claude.ai or ChatGPT exports from AI Chat → Continue where you left off.</div><div class="card" style="padding:4px">${R.slice(0, 11).map((r, i) => hrow(r, { on: i === 3, acts: false })).join("")}</div></div>
      </div>
      <aside class="insp">
        <div class="insp-h">${av("claude", 22)}<b class="grow ell">Tauri updater signing</b>${ib("x", { sm: true })}</div>
        <div class="insp-b">
          <div class="isec">${cap("Chat")}${prop("Source", "Omnex")}${prop("AI", "Claude · Sonnet 5")}${prop("Project", "Omnex")}${prop("Messages", "14")}${prop("Started", "Dec 5, 8:12 PM")}${prop("Updated", "3 h ago")}</div>
          <div class="isec">${cap("Organize")}${K.field("Folder", `${I("folder", 14)}&nbsp;&nbsp;Work`)}<div style="height:12px"></div>${K.field("Tags (comma separated)", "release, tauri")}<div class="row wrap" style="gap:6px;margin-top:10px">${["release", "rust", "weekly", "server"].map((t) => chip("#" + t, { on: t === "release" })).join("")}</div></div>
          <div class="isec">${cap("First message")}<p class="small" style="margin:0;color:var(--muted);line-height:1.55">How do I sign the Tauri update bundle so the updater accepts it on every platform?</p></div>
          <div class="isec">${cap("Continue in another AI")}<div class="row" style="gap:8px">${chip("ChatGPT: GPT-5.5", { icon: "spark", caret: true, cls: "grow" })}${btn("Continue there", { sm: true })}</div><p class="small c-dim" style="margin:8px 0 0">Starts a new chat there with this chat's summary.</p></div>
        </div>
        <div class="insp-f">${btn("", { ghost: true, icon: "archive", cls: "icon-only" })}${btn("Open", { ghost: true })}${btn("Another AI", { pri: true, icon: "refresh" })}</div>
      </aside></div><style>.insp-f .icon-only{flex:none;width:36px;padding:0;justify-content:center}</style>`,
  });
  // 6 Columns
  const mini = (r) => `<div class="bc"><div class="row" style="gap:10px">${av(r[0], 22)}<b class="grow ell">${esc(r[1])}</b></div><div class="bc-m"><span>${r[8] === "code" ? r[3] : r[3]} · ${r[4]} ${r[8] === "code" ? "turns" : "msgs"} · ${r[5]}</span></div>${r[6] || r[7].length ? `<div class="row" style="gap:6px">${r[6] ? tag(r[6], "muted") : ""}${r[7].map((t) => tag("#" + t, "line")).join("")}</div>` : ""}</div>`;
  L.push({
    name: "Columns",
    where: "One column per source (Omnex chats, Code sessions, claude.ai, ChatGPT); each column has its own count and the cards open the chat; search and Open shared link are in the header.",
    best: "Seeing what lives where before importing or cleaning up.",
    side: { chat: null },
    html: () => `${css}${topbar("History", { icon: "history", sub: "By source", mid: `<div class="row" style="margin-left:16px;gap:8px">${search("Search all sources", { cls: "w280" })}</div>`, right: headR() })}
      <div class="board" style="grid-template-columns:repeat(4,1fr)">
        <div class="bcol"><div class="bcol-h">${av("omnex", 20)}<b>Omnex chats</b><em>486</em></div><div class="bcol-b">${R.filter((r) => r[8] === "omnex").slice(0, 7).map(mini).join("")}</div></div>
        <div class="bcol"><div class="bcol-h">${tag("Code", "accent")}<b>Code sessions</b><em>128</em></div><div class="bcol-b">${R.filter((r) => r[8] === "code").map(mini).join("")}${[["cc", "Phone AI download screen", "Claude Code", "Omnex", 14, "12m", "", [], "code"], ["codex", "RovePlay app setup", "Codex", "RovePlay", 3, "25m", "", [], "code"], ["cc", "Phase 3 continuation", "Claude Code", "omnex-source", 41, "4m", "", [], "code"]].map(mini).join("")}</div></div>
        <div class="bcol"><div class="bcol-h">${av("claudeai", 20)}<b>claude.ai</b><em>41</em></div><div class="bcol-b">${[R[9], R[14], ["claudeai", "Cover letter tips", "claude.ai", "imported", 6, "1mo", "Work", ["jobs"], "import"], ["claudeai", "Book club questions", "claude.ai", "imported", 4, "1mo", "", [], "import"]].map(mini).join("")}<div class="note">${I("info", 14)}<span>Imported Nov 30 from your claude.ai export. Continue any of them on any AI.</span></div></div></div>
        <div class="bcol"><div class="bcol-h">${av("chatgpt", 20)}<b>ChatGPT</b><em>63</em></div><div class="bcol-b">${[R[11], R[13], ["chatgpt", "Sourdough schedule", "ChatGPT", "imported", 9, "1mo", "Home", [], "import"], ["chatgpt", "Excel formula help", "ChatGPT", "imported", 5, "2mo", "Work", [], "import"]].map(mini).join("")}<div class="note">${I("info", 14)}<span>Import a fresh export from AI Chat → Continue where you left off.</span></div></div></div>
      </div><style>.w280{width:280px}</style>`,
  });
  // 7 Table first
  const trow = (r, sel) => `<tr class="${sel ? "sel" : ""}"><td>${cb(sel)}</td><td><span class="cellt">${av(r[0], 22)}<b>${esc(r[1])}</b></span></td><td>${r[8] === "code" ? tag("Code", "accent") : r[8] === "import" ? tag(r[2], "line") : `<span class="m">Omnex</span>`}</td><td class="m">${r[3]}</td><td class="m">${r[6] || "—"}</td><td>${r[7].map((t) => tag("#" + t, "line")).join(" ")}</td><td class="num m">${r[4]}</td><td class="num m">${r[5]}</td></tr>`;
  L.push({
    name: "Table first",
    where: "Source chips and search sit above a sticky-header table; Move to folder, Tag, Archive and Continue in another AI act on the selected rows from the bulk bar; Open shared link is top right.",
    best: "Filing and archiving dozens of old chats in one go.",
    side: { chat: null },
    html: () => `${css}${topbar("History", { icon: "history", sub: "718 items", right: headR() })}
      <div class="toolbar"><div class="fchips">${chip("All", { on: true, count: 718 })}${chip("Omnex", { count: 486 })}${chip("Code", { count: 128 })}${chip("claude.ai", { count: 41 })}${chip("ChatGPT", { count: 63 })}${chip("Every folder", { icon: "folder", caret: true })}${chip("Archived")}</div><span class="grow"></span>${search("Search", { cls: "w220" })}</div>
      <div style="padding:12px 0 0"><div class="bulk"><b>3 selected</b><span class="m small">Banana picture test, Resume bullet points, Home server notes</span><span class="grow"></span>${btn("Move to folder", { sm: true, ghost: true, icon: "folder" })}${btn("Tag", { sm: true, ghost: true, icon: "tag" })}${btn("Another AI", { sm: true, ghost: true, icon: "refresh" })}${btn("Archive", { sm: true, pri: true, icon: "archive" })}</div></div>
      <div class="scroll" style="padding:12px 24px 24px"><div class="tblwrap"><table class="tbl"><colgroup><col style="width:44px"><col><col style="width:120px"><col style="width:150px"><col style="width:100px"><col style="width:170px"><col style="width:70px"><col style="width:70px"></colgroup>
        <thead><tr><th></th><th>Chat</th><th>Source</th><th>Model or place</th><th>Folder</th><th>Tags</th><th class="num">Msgs</th><th class="num">${I("chevD", 11)}</th></tr></thead>
        <tbody>${R.map((r, i) => trow(r, i === 8 || i === 11 || i === 13)).join("")}</tbody></table></div></div>
      <style>.w220{width:220px}.tblwrap{border:1px solid var(--line);border-radius:12px;overflow:hidden;background:#141414}.tbl tr:last-child td{border-bottom:0}.tbl td{height:44px}</style>`,
  });
  // 8 Focus (Inside files)
  const fh = (ic, name, conv, when, snippet) => `<div class="fhit"><span class="fi">${I(ic, 17)}</span><div class="grow" style="min-width:0"><div class="row" style="gap:8px"><b class="ell">${name}</b><span class="small c-dim">· ${conv}</span><span class="grow"></span><span class="small c-dim">${when}</span></div><p>${snippet}</p></div></div>`;
  L.push({
    name: "Focus",
    where: "One centered search for the text inside attached files (PDFs, Word, Excel, PowerPoint and pictures) with results below; Chats / Inside files, file type and Search float in a bar at the bottom.",
    best: "Finding that one number or sentence in a file you attached weeks ago.",
    side: { chat: null },
    html: () => `${css}<div class="scroll" style="display:flex;justify-content:center;padding:48px 32px 112px"><div style="width:760px;display:flex;flex-direction:column;gap:16px">
        <div><div class="g-hello" style="font-size:28px">Search inside files</div><div class="g-sub" style="font-size:14px">Text, PDFs, Word, Excel, PowerPoint and the words in pictures. 312 files indexed on this PC.</div></div>
        <label class="search big">${I("search", 16)}<span class="ph" style="color:var(--text)">flight cost</span>${K.kbd("Enter")}</label>
        <div class="small m">4 files match · searched 312 · 4 pictures still waiting for text recognition</div>
        ${fh("docs", "March trip budget.xlsx", "Trip budget for March", "Dec 4", "Flights · Seattle → Lisbon · <mark>flight cost</mark> $642 for two, checked bag $70 each way…")}
        ${fh("file", "Itinerary.pdf", "Trip budget for March", "Dec 4", "Day 1: arrive 9:40 AM. The <mark>flight cost</mark> includes seat selection; the train to Porto is booked separately…")}
        ${fh("image", "receipt-photo.jpg", "Expense notes", "Nov 21", "Words found in the picture: AIR TAP · <mark>FLIGHT</mark> TP1371 · <mark>COST</mark> EUR 289.00…")}
        ${fh("docs", "Q4 travel policy.docx", "Work travel questions", "Nov 12", "Book economy for trips under six hours; the <mark>flight cost</mark> must be approved if it is above $800…")}
        ${fh("docs", "Family trips 2026.pptx", "Trip ideas", "Oct 30", "Slide 4 · Lisbon in March: <mark>flight cost</mark> about $320 each, five nights in Alfama…")}
        ${fh("file", "Credit card statement.pdf", "Budget check-in", "Oct 8", "TAP AIR PORTUGAL · <mark>flight</mark> deposit · <mark>cost</mark> $150.00…")}
        <div class="note">${I("info", 14)}<span>4 pictures are still waiting for text recognition. They are searched as soon as it finishes; nothing leaves this PC.</span></div>
      </div></div>
      ${fab(`${seg(["Chats", "Inside files"], 1)}<span class="vr"></span>${chip("All file types", { icon: "file", caret: true })}${chip("Any time", { icon: "calendar", caret: true })}<span class="vr"></span>${btn("Search", { pri: true, icon: "search" })}`)}
      <style>.search.big{height:48px;border-radius:12px;font-size:15px;padding:0 16px;gap:12px}.lay-8 .fab .sg button{height:30px}</style>`,
  });
  // 9 Timeline
  const ev = (t, r, o = {}) => `<div class="tli"><div class="tt">${t}</div><div class="tn"><span class="${r[8] === "code" ? "acc" : ""}">${I(r[8] === "code" ? "code" : r[8] === "import" ? "imp" : "chat", 14)}</span></div><div class="tc"><div class="row">${av(r[0], 20)}<b class="grow ell">${esc(r[1])}</b>${srcTag(r)}${r[6] ? tag(r[6], "muted") : ""}</div><p>${o.p ?? sub(r)}</p></div></div>`;
  L.push({
    name: "Timeline",
    where: "A calendar, sources and folders sit in the left rail; chats run down the middle by day with separators; search and Open shared link are in the header.",
    best: "Remembering what you were working on on a given day.",
    side: { chat: null },
    html: () => `${css}${topbar("History", { icon: "history", sub: "By day", mid: `<div class="row" style="margin-left:16px">${search("Search history", { cls: "w280" })}</div>`, right: headR() })}
      <div class="row" style="flex:1;min-height:0;align-items:stretch;gap:0">
        <aside style="width:256px;flex:none;border-right:1px solid var(--line);padding:20px 16px;display:flex;flex-direction:column;gap:20px;background:#121212">
          ${calendar({ today: 5, marks: [1, 2, 3, 4, 5] })}
          <div>${cap("Sources")}${[["Omnex chats", 486], ["Code sessions", 128], ["claude.ai", 41], ["ChatGPT", 63]].map(([t, n]) => `<div class="tn2">${cb(true)}<span>${t}</span><small>${n}</small></div>`).join("")}</div>
          <div>${cap("Folders")}${[["Work", 38], ["Learning", 24], ["Home", 19]].map(([t, n]) => `<div class="tn2">${I("folder", 14)}<span>${t}</span><small>${n}</small></div>`).join("")}</div>
          <div>${cap("Tags")}<div class="row wrap" style="gap:6px">${["release", "rust", "weekly", "server"].map((t) => tag("#" + t, "line")).join("")}</div></div>
        </aside>
        <div class="scroll" style="padding:24px 40px"><div class="tl" style="max-width:860px">
          ${K.dayrule("Today", "Saturday, December 5 · 9 chats")}
          ${ev("11:02 PM", R[0])}
          ${ev("10:52 PM", R[1], { p: "Claude Code · Omnex · omnex/coding-cockpit · 26 turns" })}
          ${ev("9:40 PM", R[2])}
          ${ev("8:12 PM", R[3])}
          ${K.dayrule("Yesterday", "Friday, December 4 · 14 chats")}
          ${ev("6:30 PM", R[5])}
          ${ev("2:05 PM", R[6])}
          ${ev("11:48 AM", R[7], { p: "Claude Code · NestEgg Finance · feat/goals · PR #12" })}
          ${ev("9:15 AM", R[8])}
          ${K.dayrule("Thursday, December 3", "11 chats")}
          ${ev("10:20 PM", R[9], { p: "Imported from claude.ai · 11 messages" })}
          ${ev("7:05 PM", R[10])}
        </div></div>
      </div><style>.w280{width:280px}</style>`,
  });
  // 10 Workspace
  L.push({
    name: "Workspace",
    where: "Folders, tags and sources are a tree on the left, the matching chats fill the middle and the selected chat's preview is on the right with Continue in another AI at its foot.",
    best: "Tidying history like files in a pro tool: browse a folder, preview, act.",
    side: { chat: null },
    html: () => `${css}${topbar("History", { icon: "history", sub: "Folder: Work", right: headR() })}
      <div class="ws" style="grid-template-columns:232px 1fr 440px">
        <section style="background:#121212"><div class="ws-h">Library</div><div class="tree">
          <div class="tn2">${I("history", 14)}<span>All history</span><small>718</small></div>
          <div class="tn2 h">Folders</div>
          ${[["Work", 38, 1], ["Learning", 24], ["Home", 19], ["Ideas", 12], ["Reports", 8], ["Travel", 6], ["Help", 5]].map(([f, n, on]) => `<div class="tn2 ${on ? "on" : ""}">${I("folder", 14)}<span>${f}</span><small>${n}</small></div>`).join("")}
          <div class="tn2 h">Tags</div>
          ${["release", "rust", "weekly", "server", "jobs"].map((t) => `<div class="tn2">${I("tag", 14)}<span>#${t}</span></div>`).join("")}
          <div class="tn2 h">Sources</div>
          <div class="tn2">${I("code", 14)}<span>Code sessions</span><small>128</small></div>
          <div class="tn2">${I("imp", 14)}<span>Imported</span><small>104</small></div>
          <div class="tn2">${I("archive", 14)}<span>Archived</span><small>41</small></div>
          <div class="tn2">${I("file", 14)}<span>Inside files</span><small>312</small></div>
        </div></section>
        <section><div class="ws-h">Work<span class="m">· 38 chats</span><span class="grow"></span>${chip("Newest first", { icon: "sort", caret: true })}</div>
          <div style="padding:12px 16px 4px">${search("Search in Work")}</div>
          <div class="scroll" style="padding:8px 8px 16px">${[R[3], ["claude", "Omnex release checklist", "Omnex", "Opus 5.5", 58, "2h", "Work", ["release"], "omnex"], ["claude", "Prompt library", "Omnex", "Opus 5.5", 22, "6d", "Work", ["prompts"], "omnex"], ["claude", "Budget app data model", "Omnex", "Sonnet 5", 16, "1w", "Work", ["design"], "omnex"], ["claude", "Cover letter draft", "Omnex", "Sonnet 5", 9, "3w", "Work", ["jobs"], "omnex"], ["chatgpt", "Excel formula help", "ChatGPT", "imported", 5, "2mo", "Work", [], "import"], ["claudeai", "Cover letter tips", "claude.ai", "imported", 6, "1mo", "Work", ["jobs"], "import"], ["openrouter", "Compare vector databases", "Omnex", "DeepSeek V4", 6, "3w", "Work", ["research"], "omnex"], ["claude", "Meeting notes cleanup", "Omnex", "Haiku 5", 4, "1mo", "Work", [], "omnex"], ["gemini", "Quarterly goals draft", "Omnex", "Gemini 3 Pro", 7, "1mo", "Work", [], "omnex"], ["claude", "Code review checklist", "Omnex", "Opus 5.5", 11, "2mo", "Work", ["review"], "omnex"]].map((r, i) => hrow(r, { on: i === 0, acts: false, folder: false })).join("")}</div></section>
        <section style="background:#121212"><div class="ws-h">${av("claude", 18)}Tauri updater signing<span class="grow"></span>${ib("folder", { sm: true, t: "Folder and tags" })}${ib("archive", { sm: true, t: "Archive" })}</div>
          <div class="msgs" style="padding:16px 0">
            <div class="mm u" style="padding:0 16px"><div style="font-size:12.5px">How do I sign the Tauri update bundle so the updater accepts it on every platform?</div></div>
            <div class="mm a" style="padding:0 16px">${av("claude", 22)}<div style="font-size:12.5px"><p>Sign each bundle with your private key, then upload the <code>.sig</code> file next to it. The updater checks the signature with the public key in your config.</p><div class="codeblk"><div class="cb-h">${I("terminal", 13)}<span>powershell</span></div><pre>npm run tauri signer sign -- \\\n  -k $env:TAURI_KEY bundle.msi</pre></div><p>Keep the key out of the repo; store it in your user folder.</p></div></div>
            <div class="mm u" style="padding:0 16px"><div style="font-size:12.5px">And for the Mac build from GitHub Actions?</div></div>
            <div class="mm a" style="padding:0 16px">${av("claude", 22)}<div style="font-size:12.5px"><p>Download the run's artifact, sign it locally the same way and publish the signature with the release.</p></div></div>
            <div class="mm u" style="padding:0 16px"><div style="font-size:12.5px">Where does latest.json come from?</div></div>
            <div class="mm a" style="padding:0 16px">${av("claude", 22)}<div style="font-size:12.5px"><p>The release script writes it: one entry per platform with the version, the download address and the signature. The updater reads it on start.</p><div class="codeblk"><div class="cb-h">${I("code", 13)}<span>json</span></div><pre>{ <span class="x-str">"version"</span>: <span class="x-str">"5.10.1"</span>,\n  <span class="x-str">"platforms"</span>: { <span class="x-str">"windows-x86_64"</span>: { … } } }</pre></div></div></div>
          </div>
          <div class="insp-f">${btn("Open", { ghost: true })}${btn("Continue in another AI", { pri: true, icon: "refresh" })}</div></section>
      </div>`,
  });

  window.PAGES["05-history"] = { title: "History", side: "history", layouts: L };
})();
