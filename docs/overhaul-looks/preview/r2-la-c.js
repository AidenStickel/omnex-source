// Round 2 · Launcher C: Big Picture. A couch-and-voice launcher: one big focus panel per hub and a column of four large
// action tiles, each with the phrase to say. The hub's tabs sit in a sub-dock just above the main dock.
(() => {
  const OX = window.OX, A = OX.A, D = OX.D, D2 = OX.D2;
  const { I, PI, HUBS, logo, btn, ib, chip, seg, meter, dot, av, panel, row, link, navA, simpleAdv, gear, argus, dlBar, tog, kbd, hud } = OX;
  const say = (t) => `<span class="vh">${I("mic", 11)}Say “${t}”</span>`;
  const tile = (ic, t, s, o = {}) => `<div class="bt2 ${o.cls || ""}"><span class="bt2-ic">${o.art || I(ic, 24)}</span><div class="bt2-t"><b>${t}</b><small>${s}</small>${o.extra || ""}</div>${o.say ? say(o.say) : ""}</div>`;
  const focus = (kick, title, body, o = {}) => `<section class="fc ${o.cls || ""}"><div class="fc-h"><div><small class="hero-k">${kick}</small><h2>${title}</h2></div><span class="sp"></span>${o.right || ""}</div>${body}</section>`;
  const tiles = (...t) => `<div class="bts">${t.join("")}</div>`;

  const sub = (ctx) => {
    const h = OX.hub(ctx.h);
    const items = ctx.h === "settings" ? OX.SET.map((c) => `<a class="${c.id === A.curCat(ctx).id ? "on" : ""}" href="${A.catHref(ctx, c.id)}">${I(c.icon, 15)}${c.label}</a>`).join("")
      : (ctx.h === "home" ? [["today", "Today"], ["inbox", "Inbox 4"], ["report", "Weekly report"], ["news", "What's New"], ...(ctx.adv ? [["roadmap", "Roadmap", 1]] : [])] : OX.tabsOf(ctx)).map(([id, l, a], i) => `<span class="${i === 0 ? "on" : ""} ${a ? "adv" : ""}">${l}</span>`).join("");
    return `<nav class="subd"><span class="subd-h">${I(h.icon, 16)}<b>${h.label}</b></span>${items}${ctx.h === "settings" ? "" : gear(ctx, "subd-g")}</nav>`;
  };

  const hubs = {
    home: (ctx) => `<div class="lac ck">
      ${focus("Continue · Code · needs you", "Argus HUD panels fade on drop", `<p class="fc-p">Claude Code finished the fade. 3 files changed and 41 tests passed. It waits for your OK to commit.</p><div class="h1-acts">${btn("Resume", { icon: "play", kind: "pri", cls: "xl" })}${btn("See changes", { cls: "xl" })}${say("resume")}</div><div class="lac-art">${A.steps(5)}${A.diff(5)}</div>`, { cls: "home" })}
      ${tiles(tile("", "Argus", "Listening for “Hey Argus”", { art: argus(46, { seed: 8 }), cls: "ag", say: "Hey Argus" }), tile("inbox", "4 waiting", "Code, Argus, Mail, Camera", { say: "open the inbox" }), tile("clock", "Tonight", "9:00 PM wrap-up · 11:00 PM Night", { say: "what's next" }), tile("disk", "Disk C: low", "Clean up frees 41 GB", { cls: "warn", say: "clean up" }))}</div>`,
    chat: (ctx) => `<div class="lac ck">
      ${focus("Chat · qwen4:35b-a3b · on this PC", D.chats[0][0], `<div class="thread">${A.msgs(4)}</div>${A.composer(ctx)}`, { cls: "chat", right: chip("8 chats today") })}
      ${tiles(tile("mic", "Talk instead", "Hands-free, Argus answers aloud", { cls: "pri", say: "Hey Argus" }), tile("plus", "New chat", "Ctrl N", { say: "new chat" }), tile("clock", "Recent", "Gesture doctor · Photosynthesis · SignalRGB", { say: "show history" }), tile("", "qwen4:35b-a3b", "Local · 14 tok/s · change model", { art: PI("ollama", 26), say: "use Claude" }))}</div>`,
    argus: (ctx) => `<div class="lac ck">
      ${focus("Live stage", "Argus is talking", A.stage({ size: 220, huds: 3, chips: 6 }), { cls: "stage", right: link("Use CRT Bot") })}
      ${tiles(tile("mic", "Talk to Argus", "Push-to-talk: Ctrl Shift Space", { cls: "pri", say: "Hey Argus" }), tile("moon", "Night protocol", "Lights low, downloads on", { say: "night mode" }), tile("cap", "Lesson 2 of 5", "Photosynthesis · 4 min", { extra: meter(40), say: "continue the lesson" }), tile("wave", "Calibrate my voice", "2 minutes · after a mic change", { say: "calibrate" }))}</div>`,
    camera: (ctx) => `<div class="lac ck">
      ${focus("Live · Music profile", "Camera sees your hand", `${A.camView()}<div class="lac-gs">${D.gestures.slice(0, 5).map(([n, d, r]) => `<span>${I("hand", 14)}<b>${n}</b><small>${d.split(" · ")[0]}</small></span>`).join("")}</div>`, { cls: "cam", right: chip("Everything stays on this PC", { dot: "ok" }) })}
      ${tiles(tile("sparkle", "Teach a new gesture", "Show it 5 times", { cls: "pri", say: "teach a gesture" }), tile("target", "Practice Thumbs down", "72% reliable · 5 tries", { cls: "warn", say: "practice" }), tile("music", "Profile: Music", "Switches by itself when music plays", { say: "gaming profile" }), tile("scan", "Show and ask", "Hold it up, then ask", { say: "what is this" }))}</div>`,
    code: (ctx) => `<div class="lac ck">
      ${focus("Needs you · Claude Code · Opus 5.5", "Argus HUD panels fade on drop", `<div class="lac-cd"><div>${A.trU()}${A.steps(5)}</div>${A.diff(5)}</div><div class="lac-ok"><div><b>Claude Code wants to run a command</b><code>git commit -m "Gesture doctor: why-overlay"</code></div><span class="sp"></span>${btn("Deny", { cls: "xl", kbd: "D" })}${btn("Allow", { kind: "pri", cls: "xl", kbd: "A" })}</div>`, { cls: "code", right: `${chip("+65 −11")}${chip("41 tests passed", { dot: "ok" })}` })}
      ${tiles(tile("play", "1 running", "Gesture doctor · 6 min", { cls: "run", say: "show running" }), tile("listv", "2 in the queue", "Autopilot starts them at 11 PM", { say: "open the queue" }), tile("check", "2 done today", "Hearing guards · Downloads bar", { say: "what finished" }), tile("plus", "New session", "Claude Code or Codex", { say: "new coding task" }))}</div>`,
    library: (ctx) => `<div class="lac ck">
      ${focus("Note · Omnex 6.0 plan · synced to Mac", "Wake word fixes", `<div class="lac-doc"><p>Argus misheard the wake word 4 times today. Whisper base.en hears “hey August” and “hey Angus”.</p><ul><li>Near-misses need a second check.</li><li>Wake threshold 0.62 (was 0.55).</li><li>Run the 2-minute calibration after a mic change.</li></ul><p class="mut">Next: test with music playing and the window fan on.</p></div><div class="doc-ask">${I("sparkle", 15)}<span>Ask about this note…</span><span class="sp"></span>${kbd("Ctrl J")}</div>`, { cls: "lib", right: btn("Read aloud", { icon: "wave" }) })}
      ${tiles(tile("search", "Search everything", "Projects, notes, PDFs, offline", { say: "find" }), tile("pdf", "Omnex_Argus_Guide.pdf", "Page 21 of 60", { extra: meter(35), say: "keep reading" }), tile("book", "Offline Library", "Wikipedia · 6.9 million articles", { say: "teach me about" }), tile("plus", "New note", "Type or dictate", { cls: "pri", say: "take a note" }))}</div>`,
    ai: (ctx) => `<div class="lac ck">
      ${focus("One press · local AI", "Best models for this PC", `${A.flow(5)}${A.specs()}${A.bestRows(5)}<div class="h1-acts">${A.bestBtn("Set up all 5")}${btn("Drive and budget", { cls: "xl" })}${say("set up local AI")}<span class="sp"></span>${A.bestNote()}</div>`, { cls: "ai", right: chip("Monthly check · asks first", { icon: "clock" }) })}
      ${tiles(tile("auto", "82% on this PC", "Local first · cloud asked 14 times", { say: "who answers" }), tile("", "Claude 38%", "Max window · resets in 2 h 14 m", { art: PI("anthropic", 26), extra: meter(38), say: "check limits" }), tile("trend", "Improve overnight", "3 tune runs · asks before big changes", { cls: "run", say: "stop improving" }), tile("dl", "Get models", "Browse and download", { say: "get models" }))}</div>`,
    system: (ctx) => `<div class="lac ck">
      ${focus("PC guardian · watching", "This PC", `<div class="lac-bars">${[["gpu", "GPU", "58 °C", "RX 6600", 58], ["memory", "VRAM", "6.4 / 8 GB", "Ollama + voice", 80], ["layers", "RAM", "21 / 64 GB", "", 33], ["disk", "Disk C:", "8 GB free", "Clean up frees 41 GB", 96]].map(([ic, k, v, s, p]) => `<div class="lb2 ${p > 90 ? "warn" : ""}">${I(ic, 20)}<span><b>${k}</b><small>${s}</small></span>${meter(p, p > 90 ? "warn" : "")}<em>${v}</em></div>`).join("")}</div><div class="lac-dl"><span class="mut">Downloads today</span>${A.spark()}</div>`, { cls: "sys", right: chip("Watching", { dot: "ok" }) })}
      ${tiles(tile("sparkle", "Clean up 41 GB", "Move caches from C: to G:", { cls: "warn", say: "clean up" }), tile("server", "Your server", "Healthy · synced 2 min ago", { say: "sync status" }), tile("dl", "qwen3.5:9b · 62%", "24.6 MB/s · 3 min left", { extra: meter(62), say: "pause downloads" }), tile("shield", "Backup at 2:00 AM", "Nightly to G:\\Backups", { say: "back up now" }))}</div>`,
    settings: (ctx) => `<div class="lac ck">
      ${focus("Settings", A.curCat(ctx).label, `${A.setSearch()}<div class="lac-rows ${A.curCat(ctx).id === "appearance" ? "apg" : ""}">${A.setRows(ctx)}</div>`, { cls: "set" })}
      ${tiles(tile("sliders", "Mode: Simple", "Advanced shows every tab", { say: "advanced mode" }), tile("moon", "Theme: Dark", "Near-black + Argus cyan", { say: "light theme" }), tile("wave", "Motion: Subtle", "Rich or None", { say: "less motion" }), tile("cloud", "Offline mode: Off", "Pause sync and cloud AI", { say: "go offline" }))}</div>`,
  };

  OX.addVar({
    id: "LA-C", fam: "la", key: "lac", letter: "C", sub: "Big Picture", name: "Launcher C: Big Picture",
    nav: "Big dock plus a sub-dock with the hub's tabs", homeName: "One huge Continue panel and four voice tiles",
    hubIdea: "One big focus panel and four large action tiles, each with the phrase to say",
    idea: "A couch-and-voice launcher: one big thing per hub, four big actions beside it, and the words to say for each.",
    where: ["The dock at the bottom holds the 9 hubs as big tiles.", "Just above it, a sub-dock shows the hub's tabs and its gear.", "Each hub shows one big focus panel on the left and four action tiles on the right.", "Every action tile shows the phrase to say, such as “practice” or “clean up”."],
    best: "You use Omnex from across the room, with a controller, or mostly by voice.",
    improved: ["Each hub shows one big thing, so it reads from across the room.", "Action tiles teach the voice phrase for each action.", "Tabs move into a sub-dock, so the top of the screen stays clean.", "Code puts Allow and Deny in big buttons.", "Settings puts four quick toggles (Mode, Theme, Motion, Offline) beside the list."],
    light: "camera",
    bestAt: { home: "Continue panel readable from across the room", chat: "Talk-instead tile for hands-free chat", argus: "Biggest Live Stage", camera: "Big view with the gestures underneath", code: "Big Allow / Deny", library: "Large reading view with Read aloud", ai: "Best models with one big Set up button", system: "Large bars for every PC part", settings: "Quick toggles beside the list" },
    shell: (ctx, body) => `<div class="app col"><header class="lcx"><a class="lcx-brand" href="${OX.href(ctx, "home")}">${logo(28)}<b>OMNEX</b></a>${chip("Argus listening", { dot: "run" })}<span class="sp"></span>${simpleAdv(ctx)}<span class="lcx-clock">${D.time}</span>${av("A")}</header>
      <main class="pg"><div class="pg-b">${body}</div></main>${sub(ctx)}
      <nav class="dock">${HUBS.map((h) => navA(ctx, h.id, `<span class="dk-ic">${I(h.icon, 24)}</span><span>${h.label}</span>`, "dk")).join("")}</nav></div>${dlBar(ctx, "la")}`,
    hubs,
  });
})();
