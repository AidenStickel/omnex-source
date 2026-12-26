// Voice page concepts: shared mock data and pieces. Uses window.K (docs/page-layouts/gen-c/kit.js).
// Command groups come from src/lib/voice/catalog.ts; services and voices from src/lib/voice/engines.ts and
// src/lib/voice/library.ts. Counts, times, percentages and usage numbers are sample values for the concepts only.
(() => {
  const { I, btn, chip, badge, dot, tog, cb, rd, seg, input, sel, meter } = window.K;

  // ---- extra line icons the shared kit has no mark for ----
  const EX = {
    speaker: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>',
    brain: '<path d="M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 1V5a2 2 0 0 0-3-1zM15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 1"/>',
    kbd: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    wave: '<path d="M3 12h2M7 8v8M11 5v14M15 9v6M19 11v2"/>',
    zap: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
    win: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M7 6.5h.01M10 6.5h.01"/>',
    grip: '<circle cx="9" cy="6" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="18" r="1"/>',
    expand: '<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
    music: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
    routine: '<path d="M4 7h11M4 12h7M4 17h11"/><path d="M17 10l3 2-3 2z"/>',
  };
  const J = (n, s = 16, extra = "") => EX[n] ? `<svg class="i ${extra}" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${EX[n]}</svg>` : I(n, s, extra);

  // ---- real services ----
  const SVCS = [
    { k: "speech", name: "Speech", where: "127.0.0.1:8081", sub: "whisper large-v3-turbo · GPU" },
    { k: "voice", name: "Orpheus voice", where: ":8095", sub: "British Assistant" },
    { k: "ai", name: "Home AI", where: ":1234", sub: "LM Studio · qwen3.5-4b" },
  ];
  const svcChip = (s, o = {}) => `<span class="vc-svc">${dot("ok")}<b>${s.name}</b><span class="mono">${s.where}</span>${o.sub ? `<span class="t-dim">· ${s.sub}</span>` : ""}</span>`;
  const svcChips = (o = {}) => `<span class="vc-svcs">${SVCS.map((s) => svcChip(s, o)).join("")}</span>`;

  const eq = (h = [6, 12, 16, 9, 14, 7, 11]) => `<span class="vc-eq">${h.map((x) => `<i style="height:${x}px"></i>`).join("")}</span>`;
  const mic = (s = 56, o = {}) => `<span class="vc-mic ${o.off ? "off" : ""} ${s < 44 ? "sm" : ""}" style="width:${s}px;height:${s}px">${I("voice", Math.round(s * 0.42))}</span>`;
  const wake = (o = {}) => `<span class="vc-wake">${eq()}Listening for <b>“Hey Omnex”</b>${o.tail ?? ""}</span>`;
  const tryBox = (o = {}) => `<div class="vc-try" ${o.style ? `style="${o.style}"` : ""}>${I("search", 15)}<span>${o.text ?? "Or type a command… “close notepad”, “game time”"}</span>${o.kbd === false ? "" : "<kbd>Ctrl Shift Space</kbd>"}${btn("Run", { sm: true, icon: "play" })}</div>`;

  // ---- last command: "close notepad" with 3 windows open ----
  const LAST = { heard: "close notepad", when: "12 s ago", reply: "3 Notepad windows are open. Close all 3? “todo.txt” has unsaved changes.", heardMs: 180, undMs: 40, doneMs: 310 };
  const timing = (o = {}) => `<div class="vc-timing"><div><small>${J("wave", 12)}Heard</small><b>${LAST.heardMs} ms</b></div><div><small>${J("brain", 12)}Understood</small><b>${LAST.undMs} ms</b></div><div><small>${I("check", 12)}Done</small><b>${LAST.doneMs} ms</b></div></div>`;
  const tline = () => `<span class="vc-tline">Heard <b>${LAST.heardMs} ms</b><span class="sep">·</span>Understood <b>${LAST.undMs} ms</b><span class="sep">·</span>Done <b>${LAST.doneMs} ms</b></span>`;
  const WINS = [["todo.txt", "unsaved"], ["notes - RovePlay.txt", ""], ["Untitled", ""]];
  const askCard = (o = {}) => `<div class="vc-ask">
    <div class="x-row" style="flex-wrap:nowrap">${J("win", 15, "t-acc")}<b style="font-weight:650;white-space:nowrap">${o.compact ? "Close all 3 Notepads?" : "Close Notepad?"}</b>${o.compact ? "" : '<span class="x-small" style="white-space:nowrap">3 windows open</span>'}<span class="sp"></span>${badge("Asks first", "risk")}</div>
    ${o.wins === false ? "" : `<div class="x-gap8" style="gap:4px">${WINS.slice(0, o.maxWins ?? 3).map(([n, u]) => `<div class="vc-win">${J("win", 13, "t-dim")}<span class="n">${n}</span>${u ? `<span class="x-b warn">Unsaved</span>` : `<span class="x-small">saved</span>`}</div>`).join("")}</div>`}
    ${o.compact ? `<div class="x-row" style="gap:6px">${btn("Close all 3", { sm: true, pri: true })}${btn("Save first", { sm: true })}${btn("This one", { sm: true })}${btn("Cancel", { sm: true, ghost: true })}</div>` : `<div class="x-row">${btn("Close all 3", { sm: true, pri: true })}${btn("Save, then close", { sm: true })}${btn("Just this one", { sm: true })}${btn("Cancel", { sm: true, ghost: true })}</div>`}
    ${o.hint === false ? "" : '<span class="x-small">Say “yes”, “all”, “just this one” or “cancel”. todo.txt is unsaved.</span>'}
  </div>`;
  const lastCmd = (o = {}) => `<div class="vc-last">
    <div class="vc-heard">${I("voice", 15, "t-acc")}<q>${LAST.heard}</q><span class="x-small">${LAST.when}</span><span class="sp"></span>${o.badges === false ? "" : badge("Built-in", "k-built") + badge("Apps", "")}</div>
    ${o.reply === false ? "" : `<div class="vc-reply">${J("speaker", 14)}<span>${LAST.reply}</span></div>`}
    ${o.timing === "line" ? tline() : o.timing === false ? "" : timing()}
  </div>`;

  // ---- today ----
  const TODAY = { cmds: 47, acc: 94, avg: "0.53 s", fixes: 3, week: "+2%" };
  const todayStats = (o = {}) => `<div class="x-stats" ${o.style ? `style="${o.style}"` : ""}>
    ${window.K.stat(TODAY.cmds, "Commands today", { icon: "voice", sub: "31 by voice · 16 typed" })}
    ${window.K.stat(TODAY.acc + "%", "Understood", { sub: `${TODAY.week} this week`, subTone: "ok" })}
    ${window.K.stat(TODAY.avg, "Average speed", { sub: "heard → done" })}
    ${o.three ? "" : window.K.stat(TODAY.fixes, "Mistakes to fix", { sub: "in the mistake log", subTone: "warn" })}
  </div>`;

  // ---- commands ----
  // kind: built | me | omx | sug
  const KIND = { built: ["Built-in", "k-built"], me: ["Made by me", "k-me"], omx: ["Made by Omnex", "k-omx"], sug: ["Suggested", "k-sug"] };
  const kb = (k) => badge(KIND[k][0], KIND[k][1]);
  const say = (t) => t.replace(/\{(\w+)\}/g, '<span class="vc-slot">{$1}</span>');
  const CMDS = [
    { say: "close {app}", does: "Closes the app; asks when several are open", g: "Apps", k: "built", n: 212, last: "12 s ago", on: true, risk: true },
    { say: "open {app}", does: "Opens an app, project or folder (picks your usual)", g: "Apps", k: "built", n: 486, last: "4 min ago", on: true },
    { say: "search youtube for {thing}", does: "Opens YouTube results in Edge", g: "Websites", k: "me", n: 41, last: "Today 9:12", on: true },
    { say: "game time", does: "Godot + RovePlay + Discord, volume 40%", g: "Routines", k: "me", n: 18, last: "Yesterday", on: true },
    { say: "open RovePlay", does: "Opens the RovePlay project in Godot", g: "Projects", k: "omx", n: 27, last: "Today 8:40", on: true },
    { say: "set a timer for {minutes}", does: "Starts a timer and tells you when it ends", g: "Everyday", k: "built", n: 33, last: "Today 7:58", on: true },
    { say: "volume {level}", does: "Sets the system volume", g: "Media", k: "built", n: 64, last: "Today 9:30", on: true },
    { say: "open downloads", does: "Opens your Downloads folder", g: "Folders", k: "omx", n: 9, last: "Mon", on: true },
    { say: "show my usage", does: "Opens Usage with this week's limits", g: "Omnex", k: "built", n: 22, last: "Today 8:02", on: true },
    { say: "start voice lab", does: "Starts the Orpheus and whisper servers", g: "Omnex", k: "sug", n: 0, last: "You did this 6× this week", on: false, why: "You do it often" },
    { say: "open Blender", does: "New app found in the Start menu", g: "Apps", k: "sug", n: 0, last: "Found today", on: false, why: "New app found" },
  ];
  const GROUPS = [["Apps", "win", 58], ["Projects", "projects", 12], ["Folders", "folder", 14], ["Websites", "globe", 21], ["Routines", "routine", 6], ["Omnex", "sparkle", 43], ["Media & volume", "music", 17], ["Timers & reminders", "clock", 9], ["Files", "docs", 11], ["PC questions", "info", 13]];
  const BUILTIN = [["Computer", 19], ["Apps", 31], ["Media", 17], ["Omnex pages", 25], ["Omnex window", 9], ["Chat", 18], ["Code", 14], ["Everyday", 15], ["Voice", 14], ["Voice library", 9], ["Notes", 4], ["Library and installs", 6], ["Usage questions", 4], ["Automation", 2], ["Files & folders", 16], ["Timers & reminders", 13]];
  const COUNTS = { all: 268, built: 216, me: 23, omx: 26, sug: 3 };
  const kindSeg = (on = "All") => seg([`All ${COUNTS.all}`, `Built-in ${COUNTS.built}`, `Made by me ${COUNTS.me}`, `Made by Omnex ${COUNTS.omx}`, `Suggested ${COUNTS.sug}`], on);
  const kindChips = (on = "all") => [["all", "All", COUNTS.all], ["built", "Built-in", COUNTS.built], ["me", "Made by me", COUNTS.me], ["omx", "Made by Omnex", COUNTS.omx], ["sug", "Suggested", COUNTS.sug]].map(([k, l, n]) => chip(l, { on: k === on, count: n })).join("");

  const cmdTable = (rows = CMDS, o = {}) => {
    const cols = o.cols ?? ["say", "group", "kind", "used", "last", "test", "on"];
    const W = { say: o.wSay ?? null, does: null, group: 96, kind: 124, used: 62, last: 112, test: 86, on: 52 };
    const head = { say: "What you say", does: "What it does", group: "Group", kind: "Made by", used: "Used", last: "Last run", test: "", on: "On" };
    const cell = (c, r) => {
      if (c === "say") return `<td><span class="vc-say">${say(r.say)}</span>${o.sub !== false ? `<small>${r.does}</small>` : ""}</td>`;
      if (c === "does") return `<td class="t-mut">${r.does}</td>`;
      if (c === "group") return `<td class="t-mut">${r.g}</td>`;
      if (c === "kind") return `<td>${kb(r.k)}</td>`;
      if (c === "used") return `<td class="r" style="font-variant-numeric:tabular-nums">${r.n ? r.n + "×" : "—"}</td>`;
      if (c === "last") return `<td class="t-mut">${r.k === "sug" ? `<span class="t-warn">${r.why}</span>` : r.last}</td>`;
      if (c === "test") return `<td class="r">${r.k === "sug" ? btn("OK", { sm: true, pri: true }) : btn("Test", { sm: true, icon: "play" })}</td>`;
      if (c === "on") return `<td class="r">${r.k === "sug" ? `<span class="x-ib" style="width:26px;height:26px;display:inline-grid">${I("x", 13)}</span>` : tog(r.on)}</td>`;
      return "<td></td>";
    };
    return `<table class="vc-ct ${o.dense ? "dense" : ""}"><colgroup>${cols.map((c) => `<col ${W[c] ? `style="width:${(o.w && o.w[c]) || W[c]}px"` : ""}>`).join("")}</colgroup>
      <tr>${cols.map((c) => `<th class="${["used", "test", "on"].includes(c) ? "r" : ""}">${head[c]}</th>`).join("")}</tr>
      ${rows.map((r, i) => `<tr class="${o.sel === i ? "sel" : ""}">${cols.map((c) => cell(c, r)).join("")}</tr>`).join("")}</table>`;
  };
  const groupList = (on = "Apps", o = {}) => `<div class="vc-groups">${o.cap === false ? "" : `<div class="vc-gcap">My groups</div>`}${GROUPS.slice(0, o.max ?? 10).map(([n, ic, c]) => `<div class="vc-g ${n === on ? "on" : ""}">${J(ic, 14)}${n}<em>${c}</em></div>`).join("")}</div>`;
  const builtinList = (o = {}) => `<div class="vc-groups"><div class="vc-gcap">Built-in · ${COUNTS.built}</div>${BUILTIN.slice(0, o.max ?? 8).map(([n, c]) => `<div class="vc-g">${I("layers", 14)}${n}<em>${c}</em></div>`).join("")}${o.more ? `<div class="vc-g t-mut">${I("more", 14)}${BUILTIN.length - (o.max ?? 8)} more groups</div>` : ""}</div>`;

  // ---- suggested (waiting for OK) ----
  const SUGG = CMDS.filter((c) => c.k === "sug").concat([{ say: "what did Claude say", does: "Reads the last Claude reply aloud", g: "Omnex", k: "sug", why: "Failed 3× today" }]);
  const suggRow = (s, o = {}) => `<div class="vc-li">${J("sparkle", 14, "t-warn")}<div class="t"><b><span class="vc-say">${say(s.say)}</span></b><small>${s.why}${o.full ? " · " + s.does : ""}</small></div>${btn("OK", { sm: true, pri: o.pri !== false })}<span class="x-ib">${I("x", 13)}</span></div>`;

  // ---- editor ----
  const STEPS = [
    ["globe", "Open website", 'youtube.com · search for <span class="vc-slot">{thing}</span>', 'YouTube · <span class="vc-slot">{thing}</span>'],
    ["win", "Use app", "Microsoft Edge · new tab", "Edge · new tab"],
    ["speaker", "Say", "“Searching YouTube for <span class=\"vc-slot\">{thing}</span>”", "“Searching for <span class=\"vc-slot\">{thing}</span>”"],
  ];
  const steps = (o = {}) => `<div class="vc-steps">
    <div class="vc-sh">${I("sparkle", 13, "t-acc")}<b>Steps</b><span>${o.compact ? "by home AI · 0.8 s" : "made by home AI · qwen3.5-4b · 0.8 s"}</span><span class="sp"></span>${o.edit === false ? "" : o.compact ? '<span class="x-ib" title="Make again">' + I("refresh", 13) + "</span>" : btn("Make again", { sm: true, ghost: true, icon: "refresh" })}</div>
    ${STEPS.slice(0, o.max ?? 3).map(([ic, ty, d, dc], i) => `<div class="vc-st">${o.compact ? "" : '<span class="grip">⋮⋮</span>'}<span class="n">${i + 1}</span><span class="ty">${J(ic, 12)}${ty}</span><span class="d">${o.compact ? dc : d}</span>${o.compact ? "" : '<span class="x-ib">' + I("edit", 13) + "</span>"}<span class="x-ib">${I("trash", 13)}</span></div>`).join("")}
    ${o.add === false ? "" : `<div class="vc-st add">${I("plus", 13)}Add a step: app · window · file · website · Omnex action · type text · keys · wait</div>`}
  </div>`;
  const sayBox = (o = {}) => `<div class="vc-box"><label>What you'll say <small>use {slots} for blanks you fill when speaking</small></label><div class="vc-in focus">search youtube for <span class="vc-slot">{thing}</span></div></div>`;
  const doBox = (o = {}) => `<div class="vc-box"><label>What it should do <small>plain words; Omnex turns this into steps</small></label><div class="vc-in area">Open YouTube in my browser and search for the thing I said. Say what you're searching for.</div></div>`;
  const ALTS = ["youtube {thing}", "look up {thing} on youtube", "play {thing} on youtube"];
  const alts = (o = {}) => `<div class="vc-box"><label>Also say <small>alternate phrasings</small></label><div class="vc-alts">${ALTS.slice(0, o.max ?? 3).map((a) => `<span class="vc-alt">${say(a)}${I("x", 11)}</span>`).join("")}<span class="vc-alt add">${I("plus", 12)}Add</span>${o.suggest !== false ? `<span class="vc-alt add" style="border-color:#3b2f63;color:var(--accent-soft)">${I("sparkle", 12)}Suggest more</span>` : ""}</div></div>`;
  const TRIG = [["kbd", "Keyboard shortcut", "Ctrl Alt Y", true], ["cal", "On a schedule", "Off · e.g. weekdays 9:00", false], ["bolt", "When something happens", "Off · e.g. Godot opens", false]];
  const triggers = (o = {}) => `<div class="vc-box"><label>Also run it by <small>besides the phrase</small></label><div class="vc-trig" style="grid-template-columns:repeat(${o.cols ?? 3},1fr)">${TRIG.map(([ic, t, s, on]) => `<div class="vc-tr ${on ? "on" : ""}">${o.noIcon ? "" : J(ic, 15)}<div><b>${t}</b><small>${s}</small></div>${tog(on)}</div>`).join("")}</div></div>`;
  const edMeta = () => `<div class="x-row" style="flex-wrap:wrap;gap:6px">${sel("Group: Websites", { cls: "sm", icon: "tag" })}${chip("Asks first", { icon: "shield" })}${chip("This PC only", { icon: "laptop", on: true })}${chip("No clash found", { icon: "check", on: false })}</div>`;
  const testResult = (o = {}) => `<div class="x-note ok">${I("okc", 15)}<div style="min-width:0"><b style="color:var(--text);font-weight:600">Test passed</b> · “search youtube for lofi beats” → <span class="vc-slot">{thing}</span> = “lofi beats” → 3 steps ran in 0.9 s${o.short ? "" : ". No clash with “search {thing}”."}</div></div>`;

  // ---- scanner + self-creating ----
  const tbar = window.IC.tbar;
  const scanner = (o = {}) => `<div class="vc-scan">
    ${o.title === false ? "" : `<div class="x-row">${I("refresh", 15, "t-acc")}<b style="font-weight:650;white-space:nowrap">Update voice commands</b><span class="sp"></span>${o.btns === false ? "" : btn("Pause", { sm: true, icon: "pause" }) + btn("Cancel", { sm: true, ghost: true })}</div>`}
    <span class="ic-tbar">${tbar(64, o.n ?? 26)}<b style="color:var(--text)">64%</b></span>
    <span class="ic-pmeta">38 of 59<span class="t-dim">·</span>about 20 s left<span class="t-dim">·</span>7 new so far</span>
    <span class="x-small">Looking in the Start menu, projects and folders</span>
    ${o.found === false ? "" : `<div class="vc-found">${chip("Blender", { icon: "plus" })}${chip("RovePlay build folder", { icon: "plus" })}${chip("Audacity", { icon: "plus" })}${chip("4 more", {})}</div>`}
  </div>`;
  const selfCreate = (o = {}) => o.stack ? `<div class="x-gap8" style="gap:10px">
    <div class="x-gap8" style="gap:5px;align-items:flex-start"><b style="font-size:12.5px;font-weight:600">When to look</b>${seg(["When idle", "Daily", "When I ask"], "When idle")}</div>
    <div class="x-gap8" style="gap:5px;align-items:flex-start"><b style="font-size:12.5px;font-weight:600">Brain</b>${seg(["Home AI only", "Cloud for hard ones"], "Home AI only")}</div>
    ${o.after === false ? "" : `<div class="x-row" style="gap:6px">${I("check", 13, "t-ok")}<span class="x-small">Tested first · no clashes · on right away · tells you</span></div>`}
  </div>` : `<div class="x-gap8" style="gap:10px">
    <div class="vc-set"><div><b>When to look</b><small>for new commands by itself</small></div>${seg(["When idle", "Daily", "Only when I ask"], "When idle")}</div>
    <div class="vc-set"><div><b>Brain</b><small>what thinks up commands</small></div>${seg(["Home AI only", "Cloud for hard ones"], "Home AI only")}</div>
    ${o.sources === false ? "" : `<div class="vc-set"><div><b>Learn from</b><small>what you do often, what fails, new apps & projects, your chats</small></div><span class="x-row" style="gap:4px">${chip("Often", { on: true })}${chip("Fails", { on: true })}${chip("New apps", { on: true })}${chip("Chats", { on: true })}</span></div>`}
    ${o.after === false ? "" : `<div class="vc-set"><div><b>New ones</b><small>tested, no duplicates or clashes, broken ones fixed</small></div>${badge("On right away · tell me", "acc")}</div>`}
  </div>`;

  // ---- listening ----
  const slider = (pct, val, l = "", r = "") => `<span class="vc-sl">${l}<span class="tr"><i style="width:${pct}%"></i><b style="left:${pct}%"></b></span>${r}<b>${val}</b></span>`;
  const LISTEN = [
    ["Speech model", "whisper large-v3-turbo on GPU · 127.0.0.1:8081", sel("large-v3-turbo · GPU", { cls: "sm" })],
    ["Fallback", "when the GPU is busy", sel("base.en · CPU", { cls: "sm" })],
    ["Wake word", "“Hey Omnex”", sel("Hey Omnex", { cls: "sm" })],
    ["Sensitivity", "higher hears you from farther away", `<span style="width:200px">${slider(62, "62%")}</span>`],
    ["Noise cleanup", "removes fans, keyboard and game sound", tog(true)],
    ["Learn my voice", "calibrated Dec 20 · 92% match", btn("Calibrate again", { sm: true, icon: "voice" })],
    ["Follow-up window", "keep listening after a reply", `<span style="width:200px">${slider(40, "8 s")}</span>`],
    ["Interrupt any time", "talk over Omnex to stop it (barge-in)", tog(true)],
    ["Feedback sounds", "a soft tick when it hears you", tog(true)],
    ["Live words", "show words as you speak", tog(true)],
    ["Spoken replies", "answers out loud", tog(true)],
  ];
  const listenRows = (from = 0, to = 99) => LISTEN.slice(from, to).map(([t, s, c]) => `<div class="vc-set"><div><b>${t}</b><small>${s}</small></div>${c}</div>`).join("");

  // ---- voices ----
  const VOICES = [
    { n: "British Assistant", s: "Justin Brett · main voice · Orpheus :8095", c: "#5b3fb0", main: true },
    { n: "Atlas", s: "Deep, steady narrator", c: "#2f5f8f" }, { n: "Blaze", s: "Fast, hyped gamer", c: "#c2552d" },
    { n: "Sunny", s: "Bright and cheerful", c: "#b8892f" }, { n: "Vance", s: "Cool, dry, low", c: "#34495e" },
    { n: "Luna", s: "Soft and calm", c: "#6b3fb5" }, { n: "Unit7", s: "Robot, clipped", c: "#2b6b6b" },
    { n: "Brock", s: "Big, gruff", c: "#7a4b2a" }, { n: "Hazel", s: "Warm storyteller", c: "#2f7d4f" },
    { n: "Ambrose", s: "Old, wise", c: "#6b5b45" }, { n: "Clara", s: "Clear, friendly", c: "#9d3d74" },
  ];
  const FAST = { n: "George", s: "Kokoro · fast voice for quick replies", c: "#9d3d74" };
  const av = (v, s = 34) => `<span class="vc-av" style="width:${s}px;height:${s}px;background:${v.c};font-size:${Math.round(s * 0.4)}px">${v.n[0]}</span>`;
  const voiceCard = (v, o = {}) => `<div class="vc-vc ${v.main ? "main" : ""}"><div class="vc-vh">${av(v, o.s ?? 34)}<div><b>${v.n}</b><small>${v.s}</small></div>${v.main ? badge("Main", "acc") : ""}</div><div class="x-row"><span class="vc-play ${o.playing ? "on" : ""}">${I(o.playing ? "pause" : "play", 12)}</span>${o.playing ? eq([5, 9, 13, 8, 11, 6, 9, 12]) : `<span class="x-small">Preview</span>`}<span class="sp"></span>${v.main ? "" : btn("Use", { sm: true })}</div></div>`;
  const voiceMini = (v, o = {}) => `<div class="vc-vmini">${av(v, o.s ?? 24)}<b>${v.n}</b>${v.main ? badge("Main", "acc") : ""}<span class="vc-play" style="width:24px;height:24px">${I("play", 10)}</span></div>`;

  // ---- memory ----
  const FACTS = [["my game project is RovePlay", "Dec 18"], ["my browser is Edge", "Dec 2"], ["my music app is Spotify", "Nov 30"], ["Rove means the RovePlay project", "Dec 19"]];
  const FAVS = [["Notepad", "notepad.exe"], ["RovePlay", "G:\\Games\\RovePlay"], ["Downloads", "folder"], ["YouTube", "website"]];
  const CORR = [["Tai Pillow", "?", true], ["note pad", "Notepad"], ["omen ex", "Omnex"], ["close the app", "close the app in front"]];
  const ROUT = [["game time", "Godot, RovePlay, Discord, volume 40%"], ["wrap up", "save all, close apps, sleep in 5 min"], ["morning", "weather, usage, today's notes"]];
  const memRow = (a, b, o = {}) => `<div class="vc-li"><div class="t"><b>${a}</b>${b ? `<small>${b}</small>` : ""}</div>${o.right ?? ""}<span class="x-ib">${I("trash", 13)}</span></div>`;
  const corrRow = ([a, b, q], o = {}) => `<div class="vc-li"><span class="t-mut" style="white-space:nowrap">“${a}”</span>${I("fwd", 13, "vc-arrow")}${q ? `<span class="x-grow">${btn(o.compact ? "Teach" : "What did you mean?", { sm: true, icon: "edit" })}</span>` : `<b class="x-grow x-ell" style="font-weight:600">${b}</b>`}<span class="x-ib">${I("trash", 13)}</span></div>`;

  // ---- activity ----
  const HIST = [
    ["9:41:12", "close notepad", "Asked: close all 3?", "530", "ok"],
    ["9:40:02", "open rove", "RovePlay (your usual)", "610", "ok"],
    ["9:31:47", "volume 30", "Volume 30%", "390", "ok"],
    ["9:30:15", "close the app", "Nothing ran", "—", "bad"],
    ["9:12:03", "youtube godot shaders", "YouTube in Edge", "880", "ok"],
    ["8:58:40", "set a timer for 25 minutes", "Timer 25:00", "420", "ok"],
    ["8:40:11", "tai pillow", "Asked what you meant", "—", "warn"],
  ];
  const histTable = (o = {}) => `<table class="vc-hist"><colgroup><col style="width:${o.wT ?? 66}px"><col style="width:${o.wH ?? 34}%"><col><col style="width:${o.wMs ?? 60}px"></colgroup><tr><th>Time</th><th>Heard</th><th>Ran</th><th class="r">ms</th></tr>${HIST.slice(0, o.max ?? 7).map(([t, h, r, ms, st]) => `<tr class="${st === "bad" ? "bad" : ""}"><td class="t-dim" style="font-variant-numeric:tabular-nums">${t}</td><td>“${h}”</td><td class="${st === "bad" ? "t-bad" : st === "warn" ? "t-warn" : "t-mut"}">${r}</td><td class="r" style="font-variant-numeric:tabular-nums">${ms}</td></tr>`).join("")}</table>`;
  const mistake = (o = {}) => o.line ? `<div class="vc-mis" style="flex-direction:row;align-items:center;gap:8px;padding:7px 10px">${I("alert", 14, "t-warn")}<q>close the app</q><span class="t-mut" style="white-space:nowrap">→ nothing ran · should be</span><b class="x-ell" style="font-weight:600;flex:1;min-width:0">close Chrome</b>${btn("Fix + learn", { sm: true, pri: true })}</div>` : `<div class="vc-mis"><div class="x-row">${I("alert", 14, "t-warn")}<span class="t-mut">Heard</span><q>close the app</q><span class="t-mut">→ ran</span><b class="t-bad" style="font-weight:600">nothing</b><span class="sp"></span><span class="x-small">9:30</span></div><div class="x-row">${o.compact ? "" : `<span class="t-mut" style="white-space:nowrap">Should be</span>`}<span class="x-in sm" style="flex:1;min-width:0"><span class="v">close Chrome</span></span>${btn("Fix + learn", { sm: true, pri: true })}</div></div>`;
  const CHART = [["Thu", 86], ["Fri", 89], ["Sat", 88], ["Sun", 91], ["Mon", 92], ["Tue", 90], ["Today", 94, 1]];
  const chart = (h = 70) => `<div class="vc-chart" style="height:${h}px">${CHART.map(([l, v, hi]) => `<div><i class="${hi ? "hi" : ""}" style="height:${Math.round(((v - 80) / 20) * (h - 18))}px"></i><small>${l}</small></div>`).join("")}</div>`;
  const voiceTest = (o = {}) => `<div class="x-row" style="gap:12px">${window.K.ring(91, o.s ?? 64, 7, "91", "score")}<div class="x-grow"><b style="font-weight:650">Test with my voice</b><div class="x-small">2 min · 20 phrases · Dec 22</div><div class="x-row" style="margin-top:6px">${btn("Start test", { sm: true, icon: "play" })}${o.more === false ? "" : `<span class="x-small">3 phrases missed</span>`}</div></div></div>`;

  // ---- settings ----
  const RISKY = [["Shut down or restart", true], ["Delete files", true], ["Close unsaved work", true], ["Send messages", true], ["Empty Recycle Bin", true], ["Stop Omnex servers", false]];
  const riskRows = (o = {}) => RISKY.slice(0, o.max ?? 6).map(([t, on]) => `<div class="vc-set" style="padding:7px 0"><div><b>${t}</b></div>${on ? badge("Asks first", "risk") : badge("Just does it", "")}${o.noToggle ? "" : tog(on)}</div>`).join("");
  const LIMITS = [["shield", "Never touches EverBetter", "files, apps or windows"], ["lock", "No purchases or sign-ins", "never types passwords or pays"], ["laptop", "This PC only", "commands and memory stay here"]];
  const limitRows = () => LIMITS.map(([ic, t, s]) => `<div class="vc-set" style="padding:7px 0">${I(ic, 15, "t-dim")}<div><b>${t}</b><small>${s}</small></div>${I("lock", 13, "t-dim")}</div>`).join("");
  const notifyRows = () => `<div class="vc-set" style="padding:7px 0"><div><b>Quiet note in Omnex</b><small>when it makes a new command</small></div>${tog(true)}</div><div class="vc-set" style="padding:7px 0"><div><b>Spoken mention</b><small>“I made a command for Blender.”</small></div>${tog(true)}</div>`;

  // ---- page headers ----
  const micToggle = (o = {}) => `<span class="btn ${o.lg ? "lg" : ""}" style="border-color:#4b3c78;background:var(--accent-deep);color:var(--text)">${dot("ok")}Mic on${I("chevD", 13)}</span>`;
  const studioBtn = () => btn("Voice Studio", { icon: "external" });

  window.VC = { J, SVCS, svcChip, svcChips, eq, mic, wake, tryBox, LAST, timing, tline, askCard, lastCmd, TODAY, todayStats, KIND, kb, say, CMDS, GROUPS, BUILTIN, COUNTS, kindSeg, kindChips, cmdTable, groupList, builtinList, SUGG, suggRow, steps, sayBox, doBox, alts, triggers, edMeta, testResult, scanner, selfCreate, slider, LISTEN, listenRows, VOICES, FAST, av, voiceCard, voiceMini, FACTS, FAVS, CORR, ROUT, memRow, corrRow, HIST, histTable, mistake, chart, voiceTest, RISKY, riskRows, limitRows, notifyRows, micToggle, studioBtn };
})();
