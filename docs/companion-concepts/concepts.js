// The 5 Companion page looks, 2 screens each (a = companion + settings, b = lessons or the rest of the settings).
// screen.html?s=p1a renders one inside the real Omnex shell (window.K.shell). All numbers are sample values.
(() => {
  const { I, chip, badge, tog, rd, input, sel, stat } = window.K;
  const C = window.CC;
  const btn = C.B;
  const { J, art } = C;
  const S = {};

  const panel = (title, body, o = {}) => `<div class="vc-p" style="${o.style ?? ""}"><div class="vc-ph">${o.icon ? J(o.icon, 13) : ""}${title}${o.small ? ` <small>${o.small}</small>` : ""}<span class="r">${o.right ?? ""}</span></div><div class="vc-pb" style="${o.bstyle ?? ""}">${body}</div></div>`;
  const ti = (id, s = 34) => `<span class="cc-ti" style="width:${s}px;height:${s}px">${art(id, "idle", Math.round(s * 0.92))}</span>`;
  const head = (o) => `<div class="ic-head" style="${o.style ?? ""}"><div class="x-grow">${o.crumb ?? ""}<h1>${o.icon ?? ""}Companion</h1><p>${o.sub}</p></div><div class="x-acts">${o.right ?? ""}</div></div>`;
  const onBtn = (t = "Companion on") => `<span class="btn">${tog(true)}${t}</span>`;
  const testBtn = (o = {}) => btn("Test it", { pri: true, icon: "play", cls: o.lg ? "lg" : "" });
  const tabs = (list, on, style = "") => `<div class="x-tabs" style="${style}">${list.map(([t, n]) => `<span class="${t === on ? "on" : ""}">${t}${n ? `<em>${n}</em>` : ""}</span>`).join("")}</div>`;
  const persChips = (on = 0) => `<div class="cc-chips">${C.PERS.map(([t], i) => chip(t, { on: i === on })).join("")}</div>`;
  const hideAfter = () => C.row("Hide bubble after", "", C.segx(["5 s", "10 s", "Stay"], "10 s"), { dense: true });

  // =============== Look 1: Live Stage dashboard ===============
  const T1 = [["Home"], ["Lessons", "126"], ["Knowledge"], ["Skills"], ["Memory"]];
  const head1 = () => head({ icon: ti("nova"), sub: "Vio · follows your mouse · listening for “Hey Omnex” or “Hey Vio” · local only · Windows + Mac", right: btn("Make a lesson", { icon: "plus" }) + onBtn() + testBtn() });

  S.p1a = () => `
    ${head1()}
    ${tabs(T1, "Home", "margin-top:14px")}
    <div class="ic-body" style="padding-top:14px;display:grid;grid-template-columns:440px 1fr 1fr;gap:12px">
      <div class="x-gap12" style="display:flex;flex-direction:column;gap:12px;min-height:0">
        ${panel("Live preview", `${C.stage({ char: "nova", w: 412, h: 258, size: 118, cy: 108, bw: 236, label: "Vio · talking" })}<div class="x-row">${C.stateSeg("talking", { sm: true })}<span class="sp" style="flex:1"></span><span class="x-small">Size</span><span style="width:70px;display:inline-flex"><span class="vc-sl"><span class="tr"><i style="width:55%"></i><b style="left:55%"></b></span></span></span></div>`, { icon: "eye", right: `<span class="x-small">drag it anywhere</span>` })}
        ${panel("Character", C.picker("vio", { cols: 5, size: 40 }), { icon: "smile", right: C.setSeg("gem") })}
        ${panel("Personality", `${persChips(0)}<div class="cc-txt ph">Custom: describe how it should talk…</div>`, { icon: "smile" })}
      </div>
      <div style="display:flex;flex-direction:column;gap:12px;min-height:0">
        ${panel("Where it lives", C.whereTiles(0, { w: 112, h: 46 }), { icon: "move" })}
        ${panel("When it shows", C.opts(C.WHEN, 0, { tight: true, subs: false }), { icon: "eye" })}
        ${panel("How to call it", C.checks(C.CALL("Vio"), { tight: true, subs: false }), { icon: "voice", right: C.kbd("Ctrl Shift Space") })}
      </div>
      <div style="display:flex;flex-direction:column;gap:12px;min-height:0">
        ${panel("Speech bubble", `${C.checks(C.BUB, { tight: true, grid: false })}`, { icon: "chat", right: C.segx(["5 s", "10 s", "Stay"], "10 s") })}
        ${panel("Screen vision", C.opts(C.VISION, 2, { tight: true, subs: false }), { icon: "eye" })}
        ${panel("Voice and brain", `${C.row("Voice", "", `<span class="x-sel sm" style="height:28px">British Assistant${I("chevD", 13)}</span>`, { dense: true })}${C.row("Speak as it writes", "", tog(true), { dense: true })}${C.row("Speed", "", C.slider(50, "1.0×", 120), { dense: true })}${C.row("Brain", "", C.segx(["Auto by task", "Faster", "Smarter"], "Auto by task"), { dense: true })}`, { icon: "speaker", bstyle: "gap:0" })}
      </div>
    </div>`;

  S.p1b = () => `
    ${head1()}
    ${tabs(T1, "Lessons", "margin-top:14px")}
    <div class="ic-body" style="padding-top:14px;display:grid;grid-template-columns:410px minmax(0,1fr);gap:12px">
      <div style="display:flex;flex-direction:column;gap:12px;min-height:0">
        ${panel("Lesson library", `<div class="x-row">${input("Search 126 lessons", { cls: "grow sm" })}${btn("Teach me this…", { sm: true, icon: "file" })}</div>
          <div class="cc-chips">${chip("All", { on: true, count: 126 })}${chip("3D")}${chip("Diagrams")}${chip("Slides")}${chip("My files")}</div>
          <div>${C.LESSONS.slice(0, 6).map((L, i) => C.lesRow(L, { sel: i === 0, src: true, noKind: true })).join("")}</div>`, { icon: "library" })}
        ${panel("3D model sources", C.MODELS.slice(0, 3).map((m) => C.srcRow(m)).join("") + C.srcRow(C.MODELS[3], { ctl: btn("Install", { sm: true }) }), { icon: "cube" })}
      </div>
      <div style="display:flex;flex-direction:column;gap:12px;min-height:0">
        ${C.lessonWin({ char: "nova", popped: true, exp: true, cls: "flat", style: "height:392px;flex:none", vw: 340, vh: 212, tip: "right:14px;bottom:14px", hi: true })}
        ${panel("Lesson settings", `${C.row("Default length", "You can also say “make it 10 minutes”", C.segx(C.LENGTHS, "3 min"), { dense: true })}<div style="display:grid;grid-template-columns:1fr 1fr;column-gap:22px;border-top:1px solid var(--line)">
            ${C.row("Pacing", "", C.segx(["Auto", "Wait", "Pause for Qs"], "Auto"), { dense: true })}${C.row("If no source has it", "", `<span class="x-small" style="color:var(--text)">Use AI knowledge, marked</span>`, { dense: true })}
            ${C.row("Quiz", "", C.segx(C.QUIZ.slice(0, 2), "Only when asked"), { dense: true })}${C.row("Lessons are", "", C.segx(C.PREP, "Made live"), { dense: true })}
            ${C.row("Opens in", "", C.segx(["Floating window", "Omnex"], "Floating window"), { dense: true })}${C.row("Source line", "“From Wikipedia: Heart”", tog(true), { dense: true })}
            ${C.row("Visuals", "", `${C.J("diagram", 15, "t-acc")}${C.J("cube", 15, "t-acc")}${C.J("slides", 15, "t-acc")}${C.J("sim", 15, "t-acc")}<span class="x-small">all 4</span>`, { dense: true })}${C.row("During a lesson", "", `<span class="x-small">Buttons · voice · follow-ups · zoom</span>`, { dense: true })}
          </div>`, { icon: "settings", right: `${C.exportBtns({ ghost: true, short: true })}`, bstyle: "gap:0" })}
      </div>
    </div>`;

  // =============== Look 2: Settings list + live preview pane ===============
  const JUMP = ["Character", "Placement", "Talk", "Vision", "Voice", "Skills", "Lessons", "Knowledge"];
  const jump = (on) => `<div class="cc-jump">${JUMP.map((t) => chip(t, { on: t === on })).join("")}</div>`;
  const pane2 = (o = {}) => `<div class="cc-pane">
      <div class="cc-sh">${J("eye", 13)}Preview<span class="r">${onBtn("On")}</span></div>
      ${o.lesson ? C.lessonWin({ char: "moss", compact: true, title: "Why the sky is blue", step: 2, of: 3, style: "height:340px;flex:none", visual: C.lt("prism", 362, 160, "border:0;border-radius:0"), tag: "Animated diagram", tagIcon: "diagram", say: false, quiz: false, srcText: "Wikipedia: Rayleigh scattering", text: "Sunlight hits tiny air molecules. <mark>Blue light</mark> bounces around the most." }) : C.stage({ char: "moss", w: 362, h: 290, size: 116, cy: 136, bw: 216, label: "Moss · talking", sm: true })}
      ${o.lesson ? "" : `<div class="x-row">${C.stateSeg("talking", { sm: true })}</div>`}
      ${o.lesson ? `<div class="x-note acc">${I("sparkle", 14)}<div>Lessons are made live by default. Turn on “Prepare ahead” and Omnex writes scripts for topics you ask about often, so they start at once.</div></div><div class="cc-sec" style="gap:8px"><div class="cc-sh">${J("file", 13)}Teach me this</div><span class="x-small">Drop a PDF, a code folder or a web page to make a lesson from it.</span><div class="x-row">${btn("Choose a file", { sm: true, icon: "file" })}${btn("From the clipboard", { sm: true, ghost: true })}</div></div>` : `<div class="cc-sec" style="gap:6px"><div class="cc-sh">${J("chat", 13)}Try a line</div><div class="cc-txt">What's the weather like on Mars?</div><div class="x-row">${testBtn()}${btn("Say hi", { icon: "speaker" })}${btn("Lesson demo", { icon: "play", ghost: true })}</div></div><div class="cc-sec" style="gap:6px"><div class="cc-sh">${J("bell", 13)}Speaks up on its own</div>${C.checks(C.SPEAK, { tight: true, subs: false })}</div>`}
      <div class="cc-sec" style="gap:0;margin-top:auto">${C.row("Voice pill", "Shows only when the companion is hidden", tog(true), { dense: true })}${C.row("React to what I do", "Typing, downloads, games, idle", tog(true), { dense: true })}${C.row("Self-improve", "Learns what worked; tests before keeping", tog(true), { dense: true })}</div>
    </div>`;
  const page2 = (body, pane, on) => `<div style="display:flex;flex:1;min-height:0">
      <div style="flex:1;min-width:0;display:flex;flex-direction:column;min-height:0">
        ${head({ icon: ti("moss"), sub: "Moss · sits in the corner · every option is a setting · local only", right: btn("Reset", { ghost: true, icon: "undo" }) })}
        ${jump(on)}
        <div class="ic-body" style="padding-top:14px;gap:12px">${body}</div>
      </div>${pane}</div>`;

  S.p2a = () => page2(`
      <div class="cc-sec">${C.sh("Character", "smile", C.setSeg("svg"))}${C.picker("moss", { set: "svg", cols: 10, size: 44, kind: false })}</div>
      <div class="cc-sec">${C.sh("Placement", "move")}<div style="display:grid;grid-template-columns:1.15fr 1fr;gap:14px"><div><div class="x-small" style="margin-bottom:6px">Where it lives</div>${C.whereTiles(1, { cols: 2, w: 108, h: 38 })}</div><div><div class="x-small" style="margin-bottom:6px">When it shows</div>${C.opts(C.WHEN, 0, { tight: true, subs: false })}</div></div></div>
      <div class="cc-sec">${C.sh("Personality", "smile")}<div class="x-row">${persChips(1)}<span class="cc-txt ph" style="flex:1">Custom: “Talk like a calm museum guide.”</span></div></div>
      <div class="cc-sec">${C.sh("Calling and speech bubble", "voice", `<span class="x-small">Hide bubble after</span>${C.segx(["5 s", "10 s", "Stay"], "10 s")}`)}<div style="display:grid;grid-template-columns:1.15fr 1fr;gap:14px">${C.checks(C.CALL("Moss").map((c, i) => i === 0 ? ["Wake word: “Hey Moss”", "", "voice", true] : i === 1 ? ["Push-to-talk: Ctrl Shift Space", "", "kbd", true] : c), { tight: true, subs: false })}${C.checks(C.BUB, { tight: true })}</div></div>`, pane2(), "Character");

  S.p2b = () => page2(`
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
        <div class="cc-sec">${C.sh("Screen vision", "eye")}${C.opts(C.VISION, 2, { tight: true, subs: false, grid: true })}${C.row("Point and click for me", "", tog(true), { dense: true })}</div>
        <div class="cc-sec">${C.sh("Skills", "bolt")}${C.checks(C.SKILLS.map((k, i) => i === 1 ? ["Research the web", ...k.slice(1)] : k), { tight: true, subs: false, grid: true, icons: false })}${C.row("Asks first", "", `<span class="x-small" style="color:var(--text)">Only risky things</span>`, { dense: true })}</div>
      </div>
      <div class="cc-sec" style="gap:0">${C.sh("Voice and brain", "speaker")}<div style="display:grid;grid-template-columns:1fr 1fr;column-gap:22px;margin-top:4px">${C.row("Voice", "", `<span class="x-sel sm" style="height:28px">British Assistant${I("chevD", 13)}</span>`, { dense: true })}${C.brainRow({ dense: true, short: true, sub: "" })}${C.row("Quick replies by Kokoro", "", tog(true), { dense: true })}${C.row("Speaks up on its own", "Reminders · Omnex events · tips", tog(true), { dense: true })}${C.row("Speak as it writes", "", tog(true), { dense: true })}${C.row("Remembers me", "Shared memory with Omnex", tog(true), { dense: true })}${C.row("Speed", "", C.slider(50, "1.0×", 120), { dense: true })}${C.row("Runs on", "", `${badge("Windows PC", "acc")}${badge("Mac", "acc")}${badge("Local only", "ok")}`, { dense: true })}</div></div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
        <div class="cc-sec" style="gap:0">${C.sh("Lessons", "library", `<span class="x-link">Library (126) →</span>`)}${C.row("Length", "", C.segx(["1", "3", "5", "10 min", "Deep"], "3"), { dense: true })}${C.row("Pacing", "", C.segx(["Auto", "Wait", "Pause"], "Auto"), { dense: true })}${C.row("Quiz", "", C.segx(["When asked", "Always"], "When asked"), { dense: true })}${C.row("Lessons are", "", C.segx(C.PREP, "Made live"), { dense: true })}${C.row("Export", "", C.exportBtns({ ghost: true, short: true }).replace("Web page", "Web"), { dense: true })}</div>
        <div class="cc-sec" style="gap:0">${C.sh("Knowledge", "wiki", `<span class="x-small">Sources win</span>`)}${C.KNOW.map((k) => C.srcRow([k[0], k[1], k[2].split(" · ")[0], k[3]])).join("")}${C.indexRow({ dense: true, sub: "Full-text + meaning" }).replace("Full-text + meaning index", "Index my wikis")}</div>
      </div>`, pane2({ lesson: true }), "Voice");

  // =============== Look 3: Tabbed ===============
  const T3 = [["Overview"], ["Character"], ["Behavior"], ["Calling and voice"], ["Vision and skills"], ["Lessons", "126"], ["Knowledge"]];
  const head3 = () => `<div class="ic-head" style="align-items:center"><span class="cc-ti" style="width:64px;height:64px;border-radius:16px">${art("sona", "idle", 60)}</span><div class="x-grow"><h1>Companion</h1><p style="display:flex;gap:8px;align-items:center;margin-top:6px"><b style="color:var(--text);font-weight:600">Robo</b>· Robot ${badge(`${I("voice", 11)}Hey Robo`, "acc")}${badge("Local only", "ok")}${badge("Windows + Mac", "")}</p></div><div class="x-acts">${onBtn()}${testBtn()}</div></div>`;
  const sum3 = () => `<div class="cc-sum">${[["Lives", "Follows the mouse"], ["Shows", "Always, hides in games"], ["Personality", "Friendly buddy"], ["Call", "Wake word · key · click · type"], ["Vision", "When I say “look”"], ["Voice", "British Assistant"], ["Brain", "Auto by task"]].map(([k, v]) => `<span>${k} <b>${v}</b>${I("edit", 11)}</span>`).join("")}</div>`;

  S.p3a = () => `
    ${head3()}
    ${tabs(T3, "Character", "margin-top:16px")}
    <div class="ic-body" style="padding-top:14px;gap:12px">
      ${sum3()}
      <div style="display:grid;grid-template-columns:1fr 372px;gap:12px;flex:1;min-height:0">
        ${panel("Pick a character", `${C.picker("robo", { cols: 5, size: 62, kind: true, max: 20 })}<div class="x-row" style="margin-top:auto">${btn("Show all 30", { icon: "chevD" })}${btn("Make my own", { icon: "sparkle" })}<span class="x-small">Describe it; Omnex draws 4 states for it.</span><span style="flex:1"></span><span class="x-small">Its name works as a wake word</span></div>`, { icon: "smile", right: C.setSeg("gem") })}
        ${panel("Robo in action", `${C.states("sona", "listening", { size: 104, style: "grid-template-columns:1fr 1fr" })}${C.row("Size", "", C.slider(55, "M", 140), { dense: true })}${C.row("React to what I do", "Typing, downloads, games, idle", tog(true), { dense: true })}${C.row("Voice pill", "Only when Robo is hidden", tog(true), { dense: true })}`, { icon: "eye", bstyle: "gap:6px" })}
      </div>
    </div>`;

  S.p3b = () => `
    ${head3()}
    ${tabs(T3, "Lessons", "margin-top:16px")}
    <div class="ic-body" style="padding-top:14px;gap:12px">
      <div class="x-stats">${stat("126", "Lessons saved", { icon: "library" })}${stat("41", "From downloaded wikis", { sub: "Wikipedia offline" })}${stat("6", "From your files", { sub: "“Teach me this”" })}${stat("3 h 12 m", "Watched this month")}</div>
      <div style="display:grid;grid-template-columns:1fr 352px;gap:12px;flex:1;min-height:0">
        <div style="display:flex;flex-direction:column;gap:10px;min-height:0">
          <div class="x-row">${input("Search lessons", { cls: "grow sm" })}${sel("Newest", { cls: "sm", icon: "sort" })}${btn("New lesson", { pri: true, icon: "plus" })}</div>
          <div class="cc-lgrid" style="grid-template-columns:repeat(3,1fr)">${C.LESSONS.slice(0, 6).map((L, i) => C.lesCard(L, { on: i === 0, w: 228, h: 88 })).join("")}</div>
          <div class="cc-drop" style="margin-top:auto">${J("file", 22, "t-acc")}<div style="flex:1"><b>Teach me this</b>Drop a PDF, a code folder or a web page. Omnex makes a lesson from it and keeps it in the library.</div>${btn("Choose a file", { icon: "file" })}</div>
        </div>
        ${panel("Lesson settings", `${C.row("Default length", "", C.segx(["1", "3", "5", "10 min", "Deep"], "3"), { dense: true })}${C.row("Pacing", "", C.segx(["Auto", "Wait", "Pause"], "Auto"), { dense: true })}${C.row("Quiz", "", C.segx(["When asked", "Always"], "When asked"), { dense: true })}${C.row("Lessons are", "", C.segx(C.PREP, "Made live"), { dense: true })}${C.row("Opens in", "", C.segx(["Floating", "Omnex"], "Floating"), { dense: true })}${C.row("Source line", "", tog(true), { dense: true })}
          <div class="x-small" style="margin-top:8px">Visuals</div><div class="cc-chips">${chip("Diagrams", { on: true })}${chip("3D models", { on: true })}${chip("Slides", { on: true })}${chip("Simulations", { on: true })}</div>
          <div class="x-small" style="margin-top:10px">3D models from</div><div class="cc-chips">${chip("Starter pack", { on: true })}${chip("Free sites", { on: true })}${chip("AI shapes", { on: true })}${chip("Local generator", { dashed: true })}</div>
          <div class="x-small" style="margin-top:10px">Export</div><div class="cc-chips">${C.exportBtns({ short: true })}</div>`, { icon: "settings", bstyle: "gap:0" })}
      </div>
    </div>`;

  // =============== Look 4: Library first (Steam-like) ===============
  const rail4 = (on) => `<div class="cc-rail">
      ${input("Search", { cls: "sm" })}
      <div class="cc-rcap">Companion</div>
      <div class="cc-ri ${on === "comp" ? "on" : ""}">${art("mochi", "idle", 26)}<span>Mochi</span><small>settings</small></div>
      <div class="cc-rcap"><span>Lessons</span><span>126</span></div>
      <div class="cc-rcap" style="padding-top:2px">Recent</div>
      ${C.LESSONS.slice(0, 3).map((L, i) => `<div class="cc-ri ${on === "les" && i === 0 ? "on" : ""}">${C.lt(L.a, 30, 20)}<span>${L.t}</span></div>`).join("")}
      <div class="cc-rcap" style="padding-top:2px">Science · 38</div>
      ${[C.LESSONS[4], C.LESSONS[7]].map((L) => `<div class="cc-ri">${C.lt(L.a, 30, 20)}<span>${L.t}</span></div>`).join("")}
      <div class="cc-rcap" style="padding-top:2px">Space · 14</div>
      <div class="cc-ri">${C.lt("planets", 30, 20)}<span>The solar system to scale</span></div>
      <div class="cc-rcap" style="padding-top:2px">Your files · 6</div>
      <div class="cc-ri">${C.lt("leaf", 30, 20)}<span>Your PDF: Q4 budget</span></div>
      <div style="margin-top:auto;display:flex;flex-direction:column;gap:6px">${btn("Teach me this…", { icon: "file" })}${btn("Get offline knowledge", { icon: "installs", ghost: true })}</div>
    </div>`;
  const page4 = (body, on) => `<div style="display:flex;flex:1;min-height:0">${rail4(on)}<div style="flex:1;min-width:0;display:flex;flex-direction:column;padding:22px 26px 22px;gap:14px;min-height:0">${body}</div></div>`;

  S.p4a = () => page4(`
      <div class="cc-banner"><svg width="836" height="290" viewBox="0 0 836 290" style="display:block"><rect width="836" height="290" fill="#1a0c10"/><g transform="translate(404 12)">${C.heartBig(420, 273).replace(/^<svg[^>]*>|<\/svg>$/g, "")}</g></svg><div class="ov"></div>
        <div class="tx">${badge(`${J("cube", 11)}3D model lesson`, "acc")}<h2>How the heart pumps</h2><span class="x-small" style="color:#cfc6e6">6 steps · 3 min · last played today 10:42</span>${C.srcLine("Wikipedia: Heart (offline)")}
        <div class="x-row">${btn("Replay", { pri: true, icon: "play", cls: "lg" })}${btn("Continue from step 4", { cls: "lg" })}${btn("Ask about it", { icon: "chat", ghost: true })}</div></div></div>
      <div class="cc-sh">${J("listv", 13)}Steps<span class="r"><span class="x-small">Click a step to jump</span></span></div>
      <div style="display:grid;grid-template-columns:repeat(6,1fr);gap:10px">${["The four rooms", "Into the right side", "Off to the lungs", "Back to the left", "The big push", "Valves and beat"].map((t, i) => `<div class="cc-step ${i === 3 ? "on" : ""}">${C.lt(i === 2 ? "prism" : "heart", 126, 54, "border:0;border-radius:0;width:100%")}<div class="b"><b>${i + 1}. ${t}</b>${["0:00", "0:28", "0:55", "1:24", "1:58", "2:31"][i]}</div></div>`).join("")}</div>
      <div style="display:grid;grid-template-columns:1.25fr 1fr 290px;gap:12px;flex:1;min-height:0">
        ${panel("This lesson", `${C.row("Length", "", C.segx(["1", "3", "5", "10 min", "Deep"], "3"), { dense: true })}${C.row("Pacing", "", C.segx(["Auto", "Wait", "Pause"], "Auto"), { dense: true })}${C.row("Made", "", C.segx(C.PREP, "Made live"), { dense: true })}${C.row("Opens in", "", C.segx(["Floating", "Omnex"], "Floating"), { dense: true })}${C.row("Quiz", "Only when you ask", btn("Quiz me", { sm: true, icon: "quiz" }), { dense: true })}`, { icon: "settings", bstyle: "gap:0" })}
        ${panel("Share", `${C.row("Video", "MP4 with narration", btn("Export", { sm: true, icon: "video" }), { dense: true })}${C.row("Web page", "One HTML file", btn("Export", { sm: true, icon: "globe" }), { dense: true })}${C.row("Phone or Mac", "Opens there", btn("Send", { sm: true, icon: "send" }), { dense: true })}${C.row("Sources", "Wikipedia: Heart · Cardiac cycle", `<span class="x-link">2</span>`, { dense: true })}`, { icon: "send", bstyle: "gap:0" })}
        <div class="vc-p" style="background:linear-gradient(160deg,#1c1830,#181818 70%);border-color:#2d2545;position:relative;overflow:hidden">${C.stage({ char: "mochi", w: 288, h: 196, size: 92, cx: 4, cy: 70, label: false, ctl: false, cursor: false, bw: 176, sm: true, you: "Is the left side stronger?", ans: "Yes. The left ventricle pushes blood to your whole body.", style: "border:0;border-radius:0;background:transparent" })}<div class="x-small" style="padding:0 14px 12px;margin-top:auto">Mochi answers follow-ups mid-lesson, then goes on.</div></div>
      </div>`, "les");

  S.p4b = () => page4(`
      <div class="cc-banner" style="height:250px;background:radial-gradient(ellipse at 30% 30%,#2a2142,#14121c 70%)">${C.stage({ char: "mochi", w: 836, h: 250, size: 150, cx: 470, cy: 50, bx: 626, by: 54, bw: 190, label: false, ctl: false, wins: [[0.72, 0.6, 0.26, 0.3]], style: "border:0;border-radius:0;background:transparent;position:absolute;inset:0", sm: true, you: "Hey Mochi, what's on my calendar?", ans: "Two things: dentist at 3, then pick up the parcel." })}<div class="ov" style="background:linear-gradient(90deg,rgba(14,12,20,.95) 0%,rgba(14,12,20,.6) 40%,rgba(14,12,20,0) 55%)"></div>
        <div class="tx" style="max-width:420px">${badge("Your companion", "acc")}<h2>Mochi</h2><span class="x-small" style="color:#cfc6e6">Ghost blob · listening for “Hey Omnex” or “Hey Mochi” · local only</span><div class="x-row">${btn("Test it", { pri: true, icon: "play", cls: "lg" })}${btn("Hide for 1 hour", { cls: "lg", icon: "pause" })}</div></div></div>
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;flex:1;min-height:0">
        ${panel("Look and place", `<div class="x-row">${C.setSeg("svg")}</div>${C.picker("mochi", { set: "svg", cols: 5, size: 32, nums: false })}<div class="x-small">Where it lives</div>${C.opts(C.WHERE, 0, { tight: true, subs: false })}<div class="x-small">When it shows</div>${C.opts(C.WHEN, 0, { tight: true, subs: false })}`, { icon: "smile", bstyle: "gap:6px" })}
        ${panel("Talk", `${C.checks([["Wake word: “Hey Mochi”", "", "voice", true], ["Push-to-talk key", "", "kbd", true], ["Click on it", "", "cursor", true], ["Type to it", "", "type", true]], { tight: true, subs: false })}${C.row("Personality", "", `<span class="x-sel sm" style="height:28px">Playful${I("chevD", 13)}</span>`, { dense: true })}${C.row("Speech bubble", "Said · answer · dots · captions", `<span class="x-link">4 on</span>`, { dense: true })}${C.row("Voice", "", `<span class="x-sel sm" style="height:28px">British Assistant${I("chevD", 13)}</span>`, { dense: true })}${C.row("Speak as it writes", "", tog(true), { dense: true })}${C.row("Speed", "", C.slider(50, "1.0×", 110), { dense: true })}`, { icon: "voice", bstyle: "gap:6px" })}
        ${panel("Smarts", `${C.row("Brain", "Local only", `<span class="x-sel sm" style="height:28px">Auto by task${I("chevD", 13)}</span>`, { dense: true })}${C.row("Vision", "", `<span class="x-sel sm" style="height:28px">When I say “look”${I("chevD", 13)}</span>`, { dense: true })}${C.row("Point and click for me", "", tog(true), { dense: true })}${C.row("Skills", "PC · web · write and code · Omnex", `<span class="x-link">4 on</span>`, { dense: true })}${C.row("Asks first", "", `<span class="x-small">Only risky things</span>`, { dense: true })}${C.row("Speaks up", "Reminders · events · tips", tog(true), { dense: true })}${C.row("Remembers me", "", tog(true), { dense: true })}${C.row("Self-improve", "", tog(true), { dense: true })}${C.row("Voice pill", "Only when Mochi is hidden", tog(true), { dense: true })}`, { icon: "brain", bstyle: "gap:0" })}
      </div>`, "comp");

  // =============== Look 5: Card grid ===============
  const card = (title, icon, body, o = {}) => `<div class="cc-card" style="${o.style ?? ""}"><div class="h">${J(icon, 14)}${title}${o.right ? `<span class="r">${o.right}</span>` : ""}</div>${body}</div>`;
  const mini = (list, on, o = {}) => `<div class="cc-mini">${list.map((t, i) => `<div class="${(o.multi ? on.includes(i) : i === on) ? "on" : ""}">${o.multi ? window.K.cb(on.includes(i)) : rd(i === on)}${t}</div>`).join("")}</div>`;
  const head5 = () => head({ icon: `<span class="cc-ti">${C.gimg("hoot", 32)}</span>`, sub: "Hoot · every option is a card · local only · Windows + Mac", right: btn("Lessons (126)", { icon: "library" }) + onBtn() + testBtn() });

  S.p5a = () => `
    ${head5()}
    <div class="ic-body" style="padding-top:16px;display:grid;grid-template-columns:repeat(4,1fr);grid-template-rows:repeat(3,1fr);gap:12px">
      ${card("Character", "smile", `<div class="x-row" style="gap:12px">${C.gimg("hoot", 74)}<div style="display:flex;flex-direction:column;gap:4px"><b style="font-size:16px">Hoot</b><span class="x-small">Pixel owl · Gemini set</span>${btn("Change", { sm: true })}</div></div><div class="x-row" style="gap:5px">${["foxy", "drago", "spark", "vio", "robo"].map((k) => C.gimg(k, 38)).join("")}</div><div class="x-row" style="gap:5px">${["penguin", "redpanda", "lantern", "wizard", "comet"].map((k) => C.gimg(k, 38)).join("")}</div>`, { right: `<span class="x-link">All 40</span>` })}
      ${card("Moods", "activity", `${C.states("nyx", "listening", { size: 52, style: "grid-template-columns:1fr 1fr;gap:6px" })}<span class="x-small" style="margin-top:auto">React to what I do</span>`, { right: tog(true) })}
      ${card("Where it lives", "move", `${C.wherePic(0, 228, 64)}${mini(C.WHERE.map((w) => w[0]), 0)}`)}
      ${card("When it shows", "eye", mini(C.WHEN.map((w) => w[0]), 0) + `<span class="x-small" style="margin-top:auto">Voice pill shows only while Hoot is hidden.</span>`)}
      ${card("Personality", "smile", mini(C.PERS.map((w) => w[0]), 0) + `<div class="cc-txt ph" style="margin-top:auto">Custom text…</div>`)}
      ${card("How to call it", "voice", mini(["Wake word: “Hey Hoot”", "Push-to-talk: Ctrl Shift Space", "Click on it", "Type to it"], [0, 1, 2, 3], { multi: true }) + `<span class="x-small" style="margin-top:auto">“Hey Omnex” always works too.</span>`)}
      ${card("Speech bubble", "chat", mini(C.BUB.map((b) => b[0]), [0, 1, 2, 3], { multi: true }) + `<div class="x-row" style="margin-top:auto"><span class="x-small">Hide after</span>${C.segx(["5 s", "10 s", "Stay"], "10 s")}</div>`)}
      ${card("Screen vision", "eye", mini(C.VISION.map((w) => w[0]), 2) + `<div class="x-row" style="margin-top:auto"><span class="x-small" style="flex:1">Point and click for me</span>${tog(true)}</div>`)}
      ${card("Voice", "speaker", `${C.row("Voice", "", `<span class="x-small" style="color:var(--text)">British Assistant</span>`, { dense: true })}${C.row("Quick replies", "", tog(true), { dense: true })}${C.row("Speak as it writes", "", tog(true), { dense: true })}${C.row("Speed", "", C.slider(50, "1.0×", 100), { dense: true })}`, { style: "gap:0" })}
      ${card("Brain", "brain", `<div class="cc-chips">${C.BRAIN.map((b, i) => chip(b, { on: i === 0 })).join("")}</div><span class="x-small">Picks a local model for each task. Local only for now.</span><div class="x-row" style="margin-top:auto"><span class="x-small" style="flex:1">Remembers me</span>${tog(true)}</div>`)}
      ${card("Skills and manners", "bolt", mini(["Control the PC", "Browse and research", "Write and code", "Run Omnex"], [0, 1, 2, 3], { multi: true }) + `<span class="x-small">Speaks up: reminders, events, tips</span><span class="x-small" style="margin-top:auto">Asks first: only risky things</span>`)}
      ${card("Lessons and knowledge", "library", `<div class="x-row" style="gap:14px"><div class="cc-stat"><small>Lessons</small><b>126</b></div><div class="cc-stat"><small>Wiki</small><b>109 GB</b></div><div class="cc-stat"><small>Your files</small><b>On</b></div></div><span class="x-small">3 min · auto pacing · quiz when asked · made live · source line on</span><div class="x-row" style="margin-top:auto">${btn("Open lessons", { sm: true, pri: true })}${btn("Knowledge", { sm: true })}</div>`)}
    </div>`;

  S.p5b = () => `
    <div class="ic-head" style="padding-top:18px"><div class="x-grow"><div class="ic-crumb" style="margin:0">Companion ${I("chevR", 12)} Lessons ${I("chevR", 12)} <b>The solar system to scale</b></div></div><div class="x-acts">${C.exportBtns()}${btn("Pop out", { icon: "popout" })}</div></div>
    <div class="ic-body" style="padding-top:14px;display:grid;grid-template-columns:1fr 300px;gap:12px">
      <div style="display:flex;flex-direction:column;gap:12px;min-height:0">
        ${C.lessonWin({ char: "nyx", title: "The solar system to scale", step: 4, of: 9, len: "10 min", popped: true, cls: "flat", style: "flex:1;min-height:0", visual: C.planetsBig(780, 390), tag: "Live simulation · speed ×1,000,000", tagIcon: "sim", text: "Mars is about <mark>1.5 times</mark> farther from the Sun than Earth. A year there lasts 687 days.", srcText: "Wikipedia: Solar System (offline)" })}
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;flex:none">
          ${panel("Try it", `<span class="x-small">Drag the speed. Click a planet to zoom in.</span>${C.slider(70, "×1 M", 200)}`, { icon: "sim" })}
          ${panel("Sources", `${C.srcLine("Wikipedia: Solar System (offline)").replace('class="cc-srcl"', 'class="cc-srcl" style="margin:0"')}${C.srcLine("Learned page: NASA planet facts").replace('class="cc-srcl"', 'class="cc-srcl" style="margin:0"')}`, { icon: "wiki" })}
          ${panel("This lesson", `${C.row("Length", "", C.segx(["5", "10 min", "Deep"], "10 min"), { dense: true })}`, { icon: "settings", bstyle: "gap:0" })}
        </div>
      </div>
      <div style="display:flex;flex-direction:column;gap:12px;min-height:0">
        ${panel("Steps", ["The Sun", "Mercury and Venus", "Earth and the Moon", "Mars", "The asteroid belt", "Jupiter", "Saturn's rings", "Ice giants", "How far is far?"].map((t, i) => `<div class="vc-li"><span class="cc-play" style="width:22px;height:22px;${i < 3 ? "background:var(--accent-deep);color:var(--accent-soft);border-color:#3b2f63" : i === 3 ? "background:var(--accent);border-color:var(--accent);color:#fff" : ""}">${i < 3 ? I("check", 10) : `<small style="font-size:10px">${i + 1}</small>`}</span><div class="t"><b style="${i === 3 ? "color:var(--accent-soft)" : ""}">${t}</b></div></div>`).join(""), { icon: "listv", bstyle: "gap:0" })}
        ${panel("Ask Hoot", `<div style="display:flex;gap:8px;align-items:flex-end">${art("nyx", "listening", 52)}<div class="cc-txt" style="flex:1">Why is Mars red?</div></div>${btn("Quiz me", { sm: true, icon: "quiz" })}<span class="x-small">Quiz only when you ask. Say “pause”, “go back” or “zoom in” any time.</span>`, { icon: "chat", style: "flex:1" })}
      </div>
    </div>`;

  window.SCREENS = S;
})();
