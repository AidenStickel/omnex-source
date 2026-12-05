// 02 AI Chat (src/pages/ChatPage.tsx, src/components/ChatPane.tsx, ChatWorkbench.tsx).
(() => {
  const { I, esc, av, btn, ib, chip, tag, dot, meter, search, seg, tabs, cap, card, wl, stats, topbar, bigHead, fab, calendar, prop, cb, composer, greet, hex } = K;

  const TITLE = "Godot for app development";
  const headBtns = (o = {}) => `${o.temp === false ? "" : btn("Temporary", { ghost: true, sm: true, icon: "clock" })}${ib("brain", { t: "Memory", s: 16 })}${ib("docs", { t: "Summary", s: 16 })}${ib("share", { t: "Share", s: 16 })}${ib("phone", { t: "Continue on your phone", s: 16 })}${ib("exp", { t: "Export", s: 16 })}${o.panels === false ? "" : `<span class="vr"></span>${ib("info", { t: "Chat details", s: 16, on: o.details })}${ib("terminal", { t: "Terminal", s: 16 })}${ib("diff", { t: "Changes", s: 16 })}${ib("globe", { t: "Browser", s: 16 })}${ib("folder", { t: "Files", s: 16, on: o.files })}`}${ib("more", { s: 16 })}`;
  const chatHead = (o = {}) => `<header class="pbar">${o.icon ? `<span class="pbar-i">${I("chat", 16)}</span>` : ""}<div class="pbar-t"><b>${esc(o.title ?? TITLE)}</b></div>${chip(o.model ?? "ChatGPT · GPT-5.5", { ghost: true })}${o.project === false ? "" : chip("Omnex", { ghost: true, icon: "projects" })}<span class="grow"></span>${headBtns(o)}</header>`;

  const acts = `<div class="acts2">${ib("copy", { t: "Copy", s: 14 })}${ib("edit", { t: "Edit", s: 14 })}${ib("side", { t: "Canvas", s: 14 })}${ib("refresh", { t: "Ask again", s: 14 })}${ib("thumb", { t: "Good answer", s: 14 })}${ib("branch", { t: "Branch from here", s: 14 })}${ib("brain", { t: "Remember this", s: 14 })}<span class="sp"></span><span>1.4k in · 620 out · ≈$0.02 API value</span></div>`;
  const CODE1 = `<span class="x-cm">res://</span>\n  scenes/    main.tscn, player.tscn\n  scripts/   player.gd, hud.gd\n  assets/    sprites/, audio/`;
  const CODE2 = `<span class="x-kw">extends</span> CharacterBody2D\n<span class="x-kw">const</span> SPEED := <span class="x-num">220.0</span>\n\n<span class="x-kw">func</span> <span class="x-fn">_physics_process</span>(delta):\n    <span class="x-kw">var</span> dir := Input.<span class="x-fn">get_vector</span>(<span class="x-str">"left"</span>, <span class="x-str">"right"</span>, <span class="x-str">"up"</span>, <span class="x-str">"down"</span>)\n    velocity = dir * SPEED\n    <span class="x-fn">move_and_slide</span>()`;
  const codeblk = (lang, code) => `<div class="codeblk"><div class="cb-h">${I("code", 13)}<span>${lang}</span><span class="sp" style="flex:1"></span>${I("copy", 13)}<span>Copy</span></div><pre>${code}</pre></div>`;
  const msgs = (o = {}) => `
    <div class="mm u"><div>Which engine should I use for a small 2D phone game, Godot or Unity?</div></div>
    <div class="mm a">${av("chatgpt", 26)}<div><div class="meta">GPT-5.5</div><p>For a small 2D phone game, <b>Godot</b> is the lighter choice: it is free, opens in seconds and exports to Android and iOS. Unity has a bigger asset store and more tutorials.</p>${o.short ? "" : `<ul><li><b>Godot 4:</b> tiny download, GDScript is quick to learn, 2D tools are first-class.</li><li><b>Unity:</b> more ads and analytics plugins, but a heavier editor.</li></ul>`}<p>If you want, I can sketch a starter project layout for Godot 4.</p></div></div>
    <div class="mm u"><div>Yes, sketch the layout and a player script.</div></div>
    <div class="mm a">${av("chatgpt", 26)}<div><div class="meta">GPT-5.5</div><p>Here's a layout that stays tidy as the game grows:</p>${o.code1 === false ? "" : codeblk("text", CODE1)}${codeblk("player.gd", CODE2)}${o.acts === false ? "" : acts}<div class="follow">${chip("Add touch controls")}${chip("Export to Android")}${chip("Add a pause menu")}</div></div></div>`;
  const pickup = (n = 4) => [
    ["cc", "5.10 coding cockpit build", "Claude Code · Omnex", "now"],
    ["codex", "RovePlay app setup", "Codex · RovePlay", "25m"],
    ["claude", "Tauri updater signing", "Omnex chat · Claude", "3h"],
    ["chatgpt", "Trip budget for March", "chatgpt.com import", "1d"],
    ["claudeai", "Rust lifetimes explained", "claude.ai import", "3d"],
    ["local", "Spanish practice", "Omnex chat · Local", "1w"],
  ].slice(0, n).map(([k, t, s, a]) => `<div class="pu">${av(k, 28)}<div class="grow col"><b class="ell">${t}</b><small class="m ell">${s} · ${a}</small></div>${I("refresh", 14)}</div>`).join("");
  const RECENT = [
    ["chatgpt", "Godot for app development", "Here's a layout that stays tidy as the game grows…", "38m", "GPT-5.5"],
    ["claude", "Git command not recognized", "Add Git to PATH: open System Properties → Environment…", "1h", "Opus 5.5"],
    ["claude", "Tauri updater signing", "Sign the bundle with the private key, then upload…", "3h", "Sonnet 5"],
    ["claude", "Weekly usage report", "This week you used Claude for 58% of requests…", "1d", "Opus 5.5"],
    ["gemini", "Trip budget for March", "Flights are the biggest item at about $640…", "1d", "Gemini 3 Pro"],
    ["chatgpt", "Banana picture test", "Here is the picture: a banana on a blue desk…", "1d", "GPT Image 2"],
    ["claude", "Rust lifetimes explained", "A lifetime says how long a reference stays valid…", "3d", "Opus 5.5"],
    ["local", "Meal plan for the week", "Monday: lentil soup. Tuesday: tacos with…", "4d", "Llama 3.3 70B"],
    ["chatgpt", "Resume bullet points", "Led a team of four to ship a desktop app…", "5d", "GPT-5.5"],
  ];

  const css = `<style>
    .pu{display:flex;align-items:center;gap:12px;padding:12px 14px;border:1px solid var(--line);border-radius:12px;background:var(--card);min-width:0}.pu>.i{color:var(--dim)}
    .pu-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:8px;width:100%}
    .cl{display:flex;align-items:flex-start;gap:12px;padding:12px 2px;border-top:1px solid #1f1f1f;min-width:0}.cl:first-child{border-top:0}.cl .grow{min-width:0}.cl b{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.cl small{display:block;color:var(--muted);font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px}.cl .tm{font-size:11.5px;color:var(--dim);white-space:nowrap}
    .ccard{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px;display:flex;flex-direction:column;gap:10px;min-width:0}.ccard p{margin:0;color:var(--muted);font-size:12.5px;line-height:1.5;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}.ccard.sel{border-color:#4b3b7a;box-shadow:0 0 0 1px #4b3b7a}
    .mm.compact{margin-bottom:14px}.lay-6 .mm{padding:0}
  </style>`;

  const L = [];
  // 1 Command header
  L.push({
    name: "Command header",
    where: "Compare AIs and New chat sit top right of the large header; the composer is the first section, with its tools, model picker and send button on its bottom row.",
    best: "A chat home that shows your limits, what to pick up and what you pinned before you type.",
    side: { chat: null },
    html: () => `${css}${bigHead("AI Chat", "Talk to any AI: Claude, ChatGPT, Gemini, OpenRouter or a local model. Every AI is available right now.", `${btn("Compare AIs", { ghost: true, icon: "split" })}${btn("New chat", { pri: true, icon: "plus", kbd: "Ctrl N" })}`, { kicker: "Working late, Alex" })}
      <div class="scroll" style="padding:0 32px 32px;display:flex;flex-direction:column;gap:16px">
        ${stats([["38%", "Claude 5-hour window", "resets in 2h 14m", "ok"], ["22%", "ChatGPT this week", "resets Mon", "ok"], ["12", "chats today", "486 in all", "muted"], ["182k", "tokens today", "≈$1.10 API value", "muted"], ["22%", "answered locally", "free and private", "teal"], ["64", "memories", "3 used in this chat", "accent"]])}
        ${composer({ big: true, style: "max-width:none" })}
        <div class="g2" style="grid-template-columns:1fr 1fr">
          ${card("Pick up where you left off", `<div class="col" style="gap:8px">${pickup(6)}</div>`, { icon: "refresh", more: "See all" })}
          ${card("Recent chats", RECENT.slice(0, 7).map(([k, t, s, a, m]) => `<div class="cl">${av(k, 26)}<div class="grow"><b>${esc(t)}</b><small>${esc(m)} · ${esc(s)}</small></div><span class="tm">${a}</span></div>`).join(""), { icon: "chat", more: "History" })}
        </div>
      </div>`,
  });
  // 2 List and detail
  L.push({
    name: "List and detail",
    where: "Search and AI filters sit above the chat list on the left; the open chat's tools (Temporary, Memory, Share, Export, panels) are in its header and the composer is at the bottom.",
    best: "Scanning many chats with previews, like an email app, and replying in place.",
    html: () => {
      const groups = [["Today", RECENT.slice(0, 3)], ["Yesterday", RECENT.slice(3, 6)], ["Previous 7 days", RECENT.slice(6, 9)], ["Previous 30 days", [["claude", "Prompt library", "Saved prompts: release notes, code review, weekly report…", "6d", "Opus 5.5"], ["local", "Spanish practice", "¿Qué hiciste el fin de semana? Answer in Spanish…", "1w", "Llama 3.3 70B"]]]];
      const list = groups.map(([g, rows], gi) => `<div class="kcap" style="margin:${gi ? 10 : 2}px 8px 2px">${g}</div>${rows.map(([k, t, s, a, m]) => `<div class="li ${t === TITLE ? "on" : ""}">${av(k, 28)}<div class="li-b"><div class="li-t"><b>${esc(t)}</b><small>${a}</small></div><div class="li-s">${esc(s)}</div></div></div>`).join("")}`).join("");
      return `${css}<div class="ld" style="grid-template-columns:360px 1fr">
        <div class="ld-l"><div class="ld-lh"><div class="row"><b style="font-size:16px" class="grow">Chats</b>${btn("Select", { ghost: true, sm: true, icon: "check" })}${btn("New chat", { pri: true, sm: true, icon: "plus" })}</div>${search("Search chats and messages", { kbd: "Ctrl K" })}${seg(["All", "Pinned", "Claude", "ChatGPT", "Local"], 0)}</div><div class="ld-items">${list}</div></div>
        <div class="ld-r">${chatHead({ panels: false, temp: false })}<div class="msgs">${msgs({ short: true })}</div><div class="cmpwrap">${composer({ model: "GPT-5.5" })}</div></div>
      </div>`;
    },
  });
  // 3 Bento grid
  L.push({
    name: "Bento grid",
    where: "The start screen (greeting and composer with its send button) is the biggest tile; New chat is top right and every other tile links to its page.",
    best: "Starting a chat while seeing limits, memory and recent work around it.",
    side: { chat: null },
    html: () => `${css}<style>.lay-3 .bento{grid-template-columns:repeat(4,1fr);grid-template-rows:1fr 1fr .62fr}.lay-3 .bento>div{display:flex;min-height:0}.lay-3 .bento>div>.card{flex:1}.starttile{align-items:center;justify-content:center;padding:24px 32px}.starttile .cmp{box-shadow:none}</style>
      ${topbar("AI Chat", { icon: "chat", sub: "Every AI available", right: `${btn("Compare AIs", { ghost: true, icon: "split" })}${btn("New chat", { pri: true, icon: "plus" })}` })}
      <div class="bento">
        <div style="grid-column:1/3;grid-row:1/3">${card(null, `${greet({ size: 64 })}<div style="height:24px"></div>${composer({ style: "max-width:none" })}`, { cls: "starttile hl" })}</div>
        <div>${card("Your AIs", `${[["claude", "Claude", 38, "5h 38% · resets 2h 14m", "ok"], ["chatgpt", "ChatGPT", 22, "Week 22% · resets Mon", "ok"], ["local", "Local · Ollama", 14, "free · Llama 3.3 70B", "teal"]].map(([k, n, p, s, t]) => `<div class="row" style="gap:10px;margin-bottom:12px">${av(k, 26)}<div class="grow"><div class="row small"><b class="grow">${n}</b><span class="m">${p}%</span></div>${meter(p, t, { cls: "mt6" })}<div class="small c-dim" style="margin-top:4px">${s}</div></div></div>`).join("")}`, { icon: "spark", more: "Limits" })}</div>
        <div>${card("Pinned", `${wl("Omnex release checklist", "Claude", { icon: "star" })}${wl("Prompt library", "Claude", { icon: "star" })}${wl("Spanish practice", "Local", { icon: "star" })}${wl("Home server notes", "ChatGPT", { icon: "star" })}${wl("Garden plan for spring", "Gemini", { icon: "star" })}`, { icon: "pin", more: "All" })}</div>
        <div style="grid-column:3/5">${card("Pick up where you left off", `<div class="pu-grid">${pickup(4)}</div><div class="pu" style="margin-top:8px;border-style:dashed;background:transparent">${I("refresh", 16)}<div class="grow col"><b>Continue a chat from Claude Code, Codex, Claude or ChatGPT</b><small class="m">Imports the context and keeps going on any AI</small></div>${btn("Pick", { sm: true })}</div>`, { icon: "refresh", more: "See all" })}</div>
        <div>${card("Compare AIs", `<p class="small m" style="margin:0 0 12px;line-height:1.5">Ask 2 to 5 AIs the same question; a judge picks the best answer.</p><div class="row" style="gap:6px;margin-bottom:12px">${av("claude", 28)}${av("chatgpt", 28)}${av("gemini", 28)}${av("local", 28)}</div><div style="margin-top:auto">${btn("Compare", { sm: true, icon: "split" })}</div>`, { icon: "split" })}</div>
        <div>${card("Memory", `<div class="big-num">64</div><div class="small m" style="margin-top:6px">facts and preferences every AI can use</div><div class="col" style="gap:6px;margin-top:12px">${tag("Prefers TypeScript", "accent")}${tag("Plain American English", "accent")}</div>`, { icon: "brain", more: "Manage" })}</div>
        <div>${card("Projects", `${wl("Omnex", "142 chats", { icon: "projects" })}${wl("NestEgg Finance", "38 chats", { icon: "projects" })}${wl("Home & family", "21 chats", { icon: "projects" })}`, { icon: "projects", more: "All" })}</div>
        <div>${card("Images", `<div class="row" style="gap:8px;flex:1"><div class="thumb img1" style="flex:1;height:72px"></div><div class="thumb img2" style="flex:1;height:72px"></div></div><div class="small m" style="margin-top:10px">Banana picture test · GPT Image 2</div>`, { icon: "image", more: "Open" })}</div>
      </div><style>.mt6{margin-top:6px}.thumb.img1{background:radial-gradient(circle at 30% 35%,#f3d36b 0 12%,transparent 13%),linear-gradient(160deg,#2b3a55,#1d2433 60%,#3b2f24)}.thumb.img2{background:radial-gradient(circle at 60% 60%,#e6d27a 0 18%,transparent 19%),linear-gradient(135deg,#2c2440,#202a2a)}</style>`,
  });
  // 4 Tabs and toolbar
  const cc = (k, t, s, a, m, o = {}) => `<div class="ccard ${o.sel ? "sel" : ""}"><div class="row">${av(k, 26)}<b class="grow ell">${esc(t)}</b>${o.pin ? `<span class="c-accent" style="display:grid">${I("star", 13)}</span>` : ""}</div><p>${esc(s)}</p><div class="row small m" style="margin-top:auto">${o.proj ? tag(o.proj, "line") : ""}<span class="grow ell">${esc(m)} · ${o.n ?? 12} messages</span><span>${a}</span></div></div>`;
  L.push({
    name: "Tabs and toolbar",
    where: "Tabs split chats into All, Pinned, Projects, Folders, Shared links and Archived; search, AI, project, sort and the grid or list switch are in the toolbar; New chat is top right.",
    best: "Browsing and tidying a big library of chats.",
    side: { chat: null },
    html: () => `${css}${topbar("AI Chat", { icon: "chat", sub: "486 chats", right: `${btn("Select", { ghost: true, icon: "check" })}${btn("New chat", { pri: true, icon: "plus" })}` })}
      ${tabs([["All", 486], ["Pinned", 4], ["Projects", 6], ["Folders", 9], ["Shared links", 3], ["Archived", 41]], 0)}
      <div class="toolbar">${search("Search titles, folders, tags and messages", { cls: "grow" })}${chip("Every AI", { icon: "filter", caret: true })}${chip("Every project", { icon: "projects", caret: true })}${chip("Last updated", { icon: "sort", caret: true })}<div class="vr"></div>${seg(["Grid", "List"], 0)}</div>
      <div class="scroll pad24" style="display:grid;grid-template-columns:repeat(3,1fr);grid-auto-rows:144px;gap:16px">
        ${cc("chatgpt", TITLE, "Here's a layout that stays tidy as the game grows: scenes, scripts and assets…", "38m", "GPT-5.5", { proj: "Omnex", n: 4, sel: true })}
        ${cc("claude", "Omnex release checklist", "1. Run the checks. 2. Build in a per-tag worktree. 3. Publish staged…", "2h", "Opus 5.5", { pin: true, proj: "Omnex", n: 58 })}
        ${cc("claude", "Git command not recognized", "Add Git to PATH: open System Properties → Environment Variables…", "1h", "Opus 5.5", { n: 6 })}
        ${cc("claude", "Tauri updater signing", "Sign the bundle with the private key, then upload the .sig next to it…", "3h", "Sonnet 5", { proj: "Omnex", n: 14 })}
        ${cc("claude", "Weekly usage report", "This week you used Claude for 58% of requests and local AI for 14%…", "1d", "Opus 5.5", { n: 3 })}
        ${cc("gemini", "Trip budget for March", "Flights are the biggest item at about $640 for two; hotels next…", "1d", "Gemini 3 Pro", { proj: "Home & family", n: 9 })}
        ${cc("chatgpt", "Banana picture test", "Here is the picture: a banana on a blue desk, soft light from the left…", "1d", "GPT Image 2", { n: 2 })}
        ${cc("claude", "Rust lifetimes explained", "A lifetime says how long a reference stays valid; the compiler checks…", "3d", "Opus 5.5", { n: 11 })}
        ${cc("local", "Meal plan for the week", "Monday: lentil soup. Tuesday: tacos with black beans and slaw…", "4d", "Llama 3.3 70B", { proj: "Home & family", n: 5 })}
        ${cc("chatgpt", "Resume bullet points", "Led a team of four to ship a desktop app used on 3 platforms…", "5d", "GPT-5.5", { n: 7 })}
        ${cc("claude", "Prompt library", "Saved prompts: release notes, code review, weekly report…", "6d", "Opus 5.5", { pin: true, n: 22 })}
        ${cc("local", "Spanish practice", "¿Qué hiciste el fin de semana? Answer in Spanish and I'll correct…", "1w", "Llama 3.3 70B", { pin: true, n: 40 })}
        ${cc("claude", "Budget app data model", "Accounts, transactions and goals; each goal has a target and…", "1w", "Sonnet 5", { proj: "NestEgg Finance", n: 16 })}
        ${cc("chatgpt", "Home server notes", "Tailscale is up; the sync server listens on 443 inside the…", "2w", "GPT-5.5", { pin: true, n: 12 })}
        ${cc("gemini", "Garden plan for spring", "Raised beds along the south fence: tomatoes, basil and…", "2w", "Gemini 3 Pro", { proj: "Home & family", n: 8 })}
      </div>`,
  });
  // 5 Inspector
  L.push({
    name: "Inspector",
    where: "The open chat fills the center with the composer at the bottom; the right inspector holds the chat's model, project, persona, memory and usage, with Share, Export and Branch at its foot.",
    best: "Long working chats where you tune the model, persona and memory as you go.",
    html: () => `${css}<div class="row" style="flex:1;min-height:0;align-items:stretch;gap:0">
      <div class="col grow" style="min-height:0">${chatHead({ details: true, temp: false })}<div class="msgs">${msgs({ short: true })}</div><div class="cmpwrap">${composer({ model: "GPT-5.5" })}</div></div>
      <aside class="insp">
        <div class="insp-h">${I("info", 15)}<b class="grow">Chat details</b>${ib("x", { sm: true })}</div>
        <div class="insp-b">
          <div class="isec">${cap("Model")}${prop("AI", `${av("chatgpt", 18)} ChatGPT · GPT-5.5`)}${prop("Thinking", "High")}${prop("Style", "Normal")}${prop("Auto pick", K.toggle(false))}</div>
          <div class="isec">${cap("Context")}${prop("Project", `${I("projects", 13)}Omnex`)}${prop("Persona", "Project default")}${prop("Memory", "3 memories used")}${prop("Files", "None attached")}</div>
          <div class="isec">${cap("Usage")}<div class="row small" style="margin-bottom:6px"><span class="m grow">Context window</span><b>12%</b></div>${meter(12, "ok")}<div class="row small" style="margin-top:12px"><span class="m grow">This chat</span><b>6.4k in · 2.1k out</b></div><div class="row small" style="margin-top:8px"><span class="m grow">API value</span><b>≈$0.05 · covered by your plan</b></div></div>
          <div class="isec">${cap("Summary")}<p class="small" style="margin:0;color:var(--muted);line-height:1.55">Picked Godot 4 over Unity for a small 2D phone game; drafted a project layout and a player script.</p></div>
          <div class="isec">${cap("Continue")}${wl("Continue on your phone", "", { icon: "phone" })}${wl("Continue in another AI", "", { icon: "refresh" })}${wl("Ask another AI side by side", "Ctrl+\\", { icon: "split" })}${wl("Open as a Claude Code session", "", { icon: "terminal" })}</div>
        </div>
        <div class="insp-f">${btn("Branch", { ghost: true, icon: "branch" })}${btn("Export", { ghost: true, icon: "exp" })}${btn("Share", { pri: true, icon: "share" })}</div>
      </aside></div>`,
  });
  // 6 Columns
  const score = (sc) => `<div class="scores">${cap("Judge's scores", `<b class="small" style="color:var(--text);letter-spacing:0">${sc[3]} / 10</b>`)}${[["Complete", sc[0]], ["Accurate", sc[1]], ["Clear", sc[2]]].map(([t, v]) => `<div class="row small" style="gap:10px;margin-top:6px"><span class="m" style="width:64px">${t}</span>${meter(v * 10, v >= 9 ? "accent" : "muted", { cls: "grow" })}<span class="m" style="width:20px;text-align:right">${v}</span></div>`).join("")}</div>`;
  const ans = (k, model, time, body, o = {}) => `<div class="bcol ${o.win ? "win" : ""}"><div class="bcol-h">${av(k, 22)}<b>${AI_N[k]}</b><em>${model}</em><span class="grow"></span>${o.win ? tag("Judge's pick", "accent") : `<span class="small c-dim">${time}</span>`}</div><div class="bcol-b" style="gap:12px;padding:16px;flex:1">${body}${score(o.sc)}</div><div class="ansf">${btn("Continue with " + AI_N[k], { sm: true, ghost: !o.win, pri: !!o.win })}<span class="grow"></span><span class="small c-dim">${o.tok}</span></div></div>`;
  const AI_N = { claude: "Claude", chatgpt: "ChatGPT", gemini: "Gemini", local: "Local" };
  L.push({
    name: "Columns",
    where: "One question, one column per AI; the judge's pick is marked, Continue with is at the foot of each column and the shared composer is at the bottom.",
    best: "Asking several AIs the same thing and keeping the best answer.",
    side: { chat: null },
    html: () => `${css}<style>.lay-6 .bcol.win{border-color:#4b3b7a;background:#16131f}.ansf{display:flex;align-items:center;gap:8px;padding:10px 12px;border-top:1px solid var(--line);margin-top:auto}.lay-6 .bcol-b p{margin:0;line-height:1.6;font-size:13px}.lay-6 .bcol-b ul{margin:0;padding-left:18px;line-height:1.6;font-size:13px;color:var(--text)}.scores{margin-top:auto;padding-top:12px;border-top:1px solid var(--line)}.judge{display:flex;align-items:center;gap:12px;margin:16px 24px 0;padding:12px 16px;border:1px solid #3a2f5c;background:#1a1626;border-radius:12px;flex:none}</style>
      ${topbar("Compare AIs", { icon: "split", sub: "Which engine should I use for a small 2D phone game?", right: `${btn("Add an AI", { ghost: true, icon: "plus" })}${btn("New chat", { pri: true, icon: "plus" })}` })}
      <div class="judge">${av("claude", 28)}<div class="grow"><b>Judge · Claude Opus 5.5</b><div class="small m">Claude's answer is the most complete: it covers export, scripting and cost, and suggests a next step.</div></div>${btn("Keep Claude's answer", { sm: true })}</div>
      <div class="board" style="grid-template-columns:repeat(4,1fr);padding-bottom:16px">
        ${ans("claude", "Opus 5.5", "6s", `<p>Pick <b>Godot 4</b>. For a small 2D phone game it is free, light and exports to Android and iOS from one project.</p><ul><li>GDScript reads like Python</li><li>2D physics and tilemaps built in</li><li>No fees or splash screen</li></ul><p>Choose Unity only if you need its ad and analytics plugins.</p><p class="m">Next: I can set up a starter project with touch controls.</p>`, { win: true, tok: "980 out · ≈$0.03", sc: [10, 9, 9, 9.3] })}
        ${ans("chatgpt", "GPT-5.5", "4s", `<p>For a small 2D phone game, <b>Godot</b> is the lighter choice: it is free, opens in seconds and exports to Android and iOS.</p><p>Unity has a bigger asset store and more tutorials, but a heavier editor.</p><p>If you want, I can sketch a starter project layout for Godot 4.</p>`, { tok: "620 out · ≈$0.02", sc: [8, 9, 9, 8.6] })}
        ${ans("gemini", "3 Pro", "5s", `<p>Both work. <b>Godot</b> suits small 2D games and has no fees; <b>Unity</b> suits teams that want ready-made assets.</p><ul><li>Godot: 120 MB editor</li><li>Unity: large install, more plugins</li></ul><p>For a first phone game, start with Godot.</p>`, { tok: "540 out · ≈$0.01", sc: [7, 8, 9, 8.0] })}
        ${ans("local", "Llama 3.3 70B", "11s", `<p>Godot is a good fit: open source, small and made for 2D. Unity is more common in jobs and has more tutorials.</p><p>Answered on this PC: nothing left your computer.</p>`, { tok: "410 out · free", sc: [6, 8, 8, 7.4] })}
      </div>
      <div class="cmpwrap" style="padding-top:0">${composer({ ph: "Ask all four again…  (Enter to send to every column)", style: "max-width:980px" })}</div>`,
  });
  // 7 Table first
  const trow = (sel, k, t, model, proj, folder, tags, n, tok, upd) => `<tr class="${sel ? "sel" : ""}"><td>${cb(sel)}</td><td><span class="cellt">${av(k, 22)}<b>${esc(t)}</b></span></td><td class="m">${model}</td><td class="m">${proj}</td><td class="m">${folder}</td><td>${tags.map((x) => tag("#" + x, "line")).join(" ")}</td><td class="num m">${n}</td><td class="num m">${tok}</td><td class="num m">${upd}</td></tr>`;
  L.push({
    name: "Table first",
    where: "Filter chips and search sit above a sticky-header table of chats; Move to folder, Tag, Archive and Delete act on the selected rows from the bulk bar; New chat is top right.",
    best: "Cleaning up: tagging, filing and archiving dozens of chats at once.",
    side: { chat: null },
    html: () => `${css}${topbar("AI Chat", { icon: "chat", sub: "486 chats", right: btn("New chat", { pri: true, icon: "plus" }) })}
      <div class="toolbar"><div class="fchips">${chip("This week", { on: true, count: 31 })}${chip("Pinned", { count: 4 })}${chip("Every AI", { icon: "filter", caret: true })}${chip("Every project", { icon: "projects", caret: true })}${chip("Every folder", { icon: "folder", caret: true })}${chip("Archived")}</div><span class="grow"></span>${search("Search chats", { cls: "w240" })}</div>
      <div style="padding:12px 0 0"><div class="bulk"><b>3 selected</b><span class="m small">Banana picture test, Resume bullet points, Meal plan for the week</span><span class="grow"></span>${btn("Move to folder", { sm: true, ghost: true, icon: "folder" })}${btn("Tag", { sm: true, ghost: true, icon: "tag" })}${btn("Archive", { sm: true, ghost: true, icon: "archive" })}${btn("Delete", { sm: true, danger: true, icon: "trash" })}</div></div>
      <div class="scroll" style="padding:12px 24px 24px"><div class="tblwrap"><table class="tbl"><colgroup><col style="width:44px"><col><col style="width:130px"><col style="width:130px"><col style="width:100px"><col style="width:170px"><col style="width:70px"><col style="width:80px"><col style="width:80px"></colgroup>
        <thead><tr><th></th><th>Chat</th><th>Model</th><th>Project</th><th>Folder</th><th>Tags</th><th class="num">Msgs</th><th class="num">Tokens</th><th class="num">Updated ${I("chevD", 11)}</th></tr></thead><tbody>
        ${trow(0, "chatgpt", TITLE, "GPT-5.5", "Omnex", "Ideas", ["games"], 4, "8.5k", "38m")}
        ${trow(0, "claude", "Git command not recognized", "Opus 5.5", "—", "Help", ["windows"], 6, "3.1k", "1h")}
        ${trow(0, "claude", "Tauri updater signing", "Sonnet 5", "Omnex", "Work", ["release"], 14, "22k", "3h")}
        ${trow(0, "claude", "Omnex release checklist", "Opus 5.5", "Omnex", "Work", ["release"], 58, "96k", "2h")}
        ${trow(0, "claude", "Weekly usage report", "Opus 5.5", "—", "Reports", ["weekly"], 3, "4.2k", "1d")}
        ${trow(0, "gemini", "Trip budget for March", "Gemini 3 Pro", "Home & family", "Travel", ["budget"], 9, "11k", "1d")}
        ${trow(1, "chatgpt", "Banana picture test", "GPT Image 2", "—", "—", [], 2, "1.2k", "1d")}
        ${trow(0, "claude", "Rust lifetimes explained", "Opus 5.5", "—", "Learning", ["rust"], 11, "15k", "3d")}
        ${trow(1, "local", "Meal plan for the week", "Llama 3.3 70B", "Home & family", "—", [], 5, "6.0k", "4d")}
        ${trow(1, "chatgpt", "Resume bullet points", "GPT-5.5", "—", "—", [], 7, "5.4k", "5d")}
        ${trow(0, "claude", "Prompt library", "Opus 5.5", "—", "Work", ["prompts"], 22, "31k", "6d")}
        ${trow(0, "local", "Spanish practice", "Llama 3.3 70B", "—", "Learning", ["spanish"], 40, "44k", "1w")}
        ${trow(0, "claude", "Budget app data model", "Sonnet 5", "NestEgg Finance", "Work", ["design"], 16, "19k", "1w")}
        ${trow(0, "chatgpt", "Home server notes", "GPT-5.5", "—", "Home", ["server"], 12, "9.8k", "2w")}
        ${trow(0, "gemini", "Garden plan for spring", "Gemini 3 Pro", "Home & family", "Home", ["garden"], 8, "7.1k", "2w")}
        ${trow(0, "claude", "Cover letter draft", "Sonnet 5", "—", "Work", ["jobs"], 9, "8.2k", "3w")}
        ${trow(0, "openrouter", "Compare vector databases", "DeepSeek V4", "—", "Learning", ["research"], 6, "12k", "3w")}
      </tbody></table></div></div>
      <style>.w240{width:240px}.tblwrap{border:1px solid var(--line);border-radius:12px;overflow:hidden;background:#141414}.tbl tr:last-child td{border-bottom:0}.tbl td{height:44px}</style>`,
  });
  // 8 Focus
  L.push({
    name: "Focus",
    where: "The start screen alone: hexagon, greeting and the composer (tools, model picker, mode chip, send) in one centered column; Temporary chat, Continue, Compare AIs and Voice mode float in a bar at the bottom.",
    best: "Starting fresh with nothing else on screen.",
    side: { chat: null },
    html: () => `${css}<div class="scroll" style="display:flex;flex-direction:column;align-items:center;justify-content:center;padding:0 48px 120px">
        ${greet({ size: 88 })}
        <div style="height:32px"></div>
        ${composer({ big: true })}
        <div style="width:760px;margin-top:32px"><div class="kcap"><span>Pick up where you left off</span><span class="sp"></span><button class="more">See all${I("chevR", 12)}</button></div><div class="pu-grid">${pickup(4)}</div></div>
      </div>
      ${fab(`${btn("Temporary chat", { ghost: true, icon: "clock" })}${btn("Continue where you left off", { ghost: true, icon: "refresh" })}<span class="vr"></span>${btn("Compare AIs", { ghost: true, icon: "split" })}${btn("Voice mode", { ghost: true, icon: "voice" })}`)}`,
  });
  // 9 Timeline
  const sys = (t) => `<div class="sysl"><span>${t}</span></div>`;
  L.push({
    name: "Timeline",
    where: "A calendar, jump-to points and filters (messages, files, branches, memories) sit in the left rail; the chat runs down the middle with day separators and the composer at the bottom.",
    best: "Long chats that run over several days, like a release checklist.",
    side: { chat: "Omnex release checklist" },
    html: () => `${css}<style>.sysl{display:flex;justify-content:center;margin:4px 0 16px}.sysl span{font-size:11.5px;color:var(--muted);border:1px solid var(--line);border-radius:99px;padding:3px 12px;background:#141414}.lay-9 .mm{max-width:none;padding:0}.lay-9 .day{margin:20px 0 14px}</style>
      ${chatHead({ title: "Omnex release checklist", model: "Claude · Opus 5.5", panels: false })}
      <div class="row" style="flex:1;min-height:0;align-items:stretch;gap:0">
        <aside style="width:256px;flex:none;border-right:1px solid var(--line);padding:20px 16px;display:flex;flex-direction:column;gap:20px;background:#121212">
          ${calendar({ today: 5, marks: [1, 3, 4, 5] })}
          <div>${cap("Jump to")}${[["Dec 1", "Kick-off and scope"], ["Dec 3", "Tests and clippy"], ["Dec 4", "Publish 5.10.1"], ["Dec 5", "Mac signing"]].map(([d, t], i) => `<div class="tn2 ${i === 3 ? "on" : ""}"><small style="width:40px">${d}</small><span>${t}</span></div>`).join("")}</div>
          <div>${cap("Show")}${[["Messages", 58], ["Files", 6], ["Branches", 2], ["Memories saved", 4]].map(([t, n]) => `<div class="tn2">${cb(true)}<span>${t}</span><small>${n}</small></div>`).join("")}</div>
          <div>${cap("Files")}${[["docs", "release-notes-5.10.1.md"], ["terminal", "checks.log"], ["image", "updater-dialog.png"]].map(([i, t]) => `<div class="tn2">${I(i, 14)}<span>${t}</span></div>`).join("")}</div>
        </aside>
        <div class="col grow" style="min-height:0">
          <div class="scroll" style="padding:12px 48px 0"><div style="max-width:760px;margin:0 auto">
            ${K.dayrule("Thursday, December 3", "14 messages")}
            <div class="mm u compact"><div>Run every check before we tag 5.10.1.</div></div>
            <div class="mm a compact">${av("claude", 26)}<div><p style="margin:0">All three pass: <code>npm run build</code>, <code>cargo test</code> (321 passed) and <code>cargo clippy --all-targets</code> with no warnings.</p></div></div>
            ${sys("Memory saved: Release steps need the owner's approval before publishing")}
            ${K.dayrule("Friday, December 4", "22 messages")}
            <div class="mm u compact"><div>Build and stage 5.10.1 in its own worktree.</div></div>
            <div class="mm a compact">${av("claude", 26)}<div><p style="margin:0">Staged in <code>../omnex-build/5.10.1</code>. Windows and Linux bundles are signed; the macOS build runs in GitHub Actions.</p></div></div>
            ${sys("Attached release-notes-5.10.1.md · 4 KB")}
            ${K.dayrule("Today", "Saturday, December 5")}
            <div class="mm u compact"><div>Did the Windows installer pass its smoke test?</div></div>
            <div class="mm a compact">${av("claude", 26)}<div><p style="margin:0">Yes. It installed over 5.10.0, kept the database and opened on the Code page in 3.1 seconds.</p></div></div>
            <div class="mm u compact"><div>The Mac run finished. What's left?</div></div>
            <div class="mm a compact">${av("claude", 26)}<div><p style="margin:0 0 6px">Only the Mac update signature. Run <code>publish-mac.ps1 -Version 5.10.1</code> with the run number, then 5.10.1 is out on every platform.</p>${acts}</div></div>
          </div></div>
          <div class="cmpwrap">${composer({ model: "Claude Opus 5.5" })}</div>
        </div>
      </div>`,
  });
  // 10 Workspace
  L.push({
    name: "Workspace",
    where: "The chat's outline, files and branches are a tree on the left, the chat is in the middle with the composer at the bottom, and the answer opens in Canvas on the right with Edit with AI and Export.",
    best: "Turning an answer into a document or code you keep editing next to the chat.",
    html: () => `${css}<style>.lay-10 .mm{padding:0 24px}.canvas-doc{padding:20px 24px;line-height:1.65;font-size:13px}.canvas-doc h2{font-size:18px;margin:0 0 8px}.canvas-doc h3{font-size:13.5px;margin:16px 0 6px}.canvas-doc p{margin:0 0 8px;color:#d6d6d6}.canvas-doc .codeblk{margin:8px 0}</style>
      ${chatHead({ panels: false, temp: false })}
      <div class="ws" style="grid-template-columns:240px 1fr 460px">
        <section style="background:#121212"><div class="ws-h">This chat</div><div class="tree">
          <div class="tn2 h">Outline</div>
          <div class="tn2">${I("chat", 14)}<span>Godot or Unity?</span></div>
          <div class="tn2 on">${I("chat", 14)}<span>Layout and player script</span></div>
          <div class="tn2 sub">${I("code", 13)}<span>Project layout</span></div>
          <div class="tn2 sub">${I("code", 13)}<span>player.gd</span></div>
          <div class="tn2 h">Canvas</div>
          <div class="tn2">${I("docs", 14)}<span>Godot starter plan</span><small>v3</small></div>
          <div class="tn2 h">Files</div>
          <div class="tn2">${I("image", 14)}<span>mockup-title.png</span></div>
          <div class="tn2">${I("file", 14)}<span>game-ideas.md</span></div>
          <div class="tn2">${I("image", 14)}<span>player-sprite.png</span></div>
          <div class="tn2 h">Branches</div>
          <div class="tn2">${I("branch", 14)}<span>Try it in Unity</span><small>3</small></div>
          <div class="tn2">${I("branch", 14)}<span>Pixel art style</span><small>5</small></div>
          <div class="tn2 h">Memory</div>
          <div class="tn2">${I("brain", 14)}<span>Prefers 2D pixel art</span></div>
          <div class="tn2">${I("brain", 14)}<span>Targets Android first</span></div>
          <div class="tn2 h">Shared links</div>
          <div class="tn2">${I("link", 14)}<span>Read-only link</span><small>2 views</small></div>
        </div></section>
        <section><div class="msgs" style="padding-top:16px">${msgs({ short: true, acts: false })}</div><div class="cmpwrap" style="padding:8px 24px 16px">${composer({ model: "GPT-5.5", style: "max-width:none" })}</div></section>
        <section style="background:#121212"><div class="ws-h">${I("side", 14)}Canvas<span class="m">· Godot starter plan · v3</span><span class="grow"></span>${ib("copy", { sm: true, t: "Copy" })}${ib("exp", { sm: true, t: "Export" })}</div>
          <div class="scroll canvas-doc"><h2>Godot starter plan</h2><p>A small 2D phone game in Godot 4 with touch controls and an Android export.</p><h3>1. Project layout</h3>${codeblk("text", CODE1)}<h3>2. Player</h3><p>A <code>CharacterBody2D</code> that reads the four directions and moves at 220 pixels a second.</p><h3>3. Touch controls</h3><p>Add a <code>TouchScreenButton</code> for each direction and map them to the same actions.</p><h3>4. Export</h3><p>Install the Android export template, then Project → Export → Android.</p></div>
          <div class="insp-f">${btn("Export", { ghost: true, icon: "exp" })}${btn("Edit with AI", { pri: true, icon: "wand" })}</div></section>
      </div>`,
  });

  window.PAGES["02-chat"] = { title: "AI Chat", side: "chat", layouts: L };
})();
