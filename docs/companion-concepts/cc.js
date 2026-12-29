// Companion page concepts: shared mock data and pieces. Uses window.K (docs/page-layouts/gen-c/kit.js),
// window.VC (docs/voice-page-concepts/vc.js) and window.CHARS (chars.js).
// Real values from src/lib/voice/engines.ts: wake phrase "Hey Omnex", hotkey Ctrl+Shift+Space, Orpheus clone
// server on 127.0.0.1:8095, Kokoro (af_heart) for quick replies, speed 0.5 to 2. The Gemini set (gemini/*.png) is
// cropped from the owner's Gemini sheet. Everything else (lessons, counts, times, sizes) is a sample value.
(() => {
  const { I, btn, badge, dot, tog, cb, rd } = window.K;
  const V = window.VC;
  const CH = window.CHAR;

  // ---- extra line icons ----
  const EX = {
    cursor: '<path d="M5 3l14 7-6 2-2 6z"/>',
    smile: '<circle cx="12" cy="12" r="9"/><path d="M8.5 14a4 4 0 0 0 7 0M9 9.5h.01M15 9.5h.01"/>',
    cube: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5"/>',
    slides: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
    sim: '<circle cx="12" cy="12" r="2.5"/><ellipse cx="12" cy="12" rx="9" ry="4"/><ellipse cx="12" cy="12" rx="9" ry="4" transform="rotate(60 12 12)"/>',
    diagram: '<rect x="3" y="3" width="7" height="6" rx="1"/><rect x="14" y="15" width="7" height="6" rx="1"/><path d="M6.5 9v4a2 2 0 0 0 2 2H14"/>',
    quiz: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.5v.7M12 17h.01"/>',
    wiki: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 21V5"/><path d="M9 8l1.5 5 1.5-4 1.5 4L15 8"/>',
    kbd: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
    type: '<path d="M4 7V5h16v2M9 19h6M12 5v14"/>',
    popout: '<rect x="3" y="7" width="13" height="13" rx="2"/><path d="M14 3h7v7M21 3l-9 9"/>',
    popin: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M10 14l-4 4M6 14h4v4"/>',
    zoomin: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5M8 11h6M11 8v6"/>',
    zoomout: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5M8 11h6"/>',
    move: '<path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/>',
    prev: '<path d="M18 6L9 12l9 6zM6 6v12"/>',
    library: '<path d="M4 4h4v16H4zM10 4h4v16h-4zM16 5l3.5-1 3 15.5-3.5 1z"/>',
    wand: '<path d="M4 20L15 9M14 4l1 2 2 1-2 1-1 2-1-2-2-1 2-1zM19 11l.7 1.3L21 13l-1.3.7L19 15l-.7-1.3L17 13l1.3-.7z"/>',
    file: '<path d="M6 3h9l4 4v14H6zM14 3v5h5"/>',
    video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3z"/>',
    send: '<path d="M4 12l16-8-6 16-2-6z"/>',
    pointer: '<path d="M9 11V5a2 2 0 0 1 4 0v5M13 10V8a2 2 0 0 1 4 0v5c0 4-2.5 7-6 7-2.5 0-4-1-5.5-3L3 13.5a1.5 1.5 0 0 1 2.5-1.6L9 15"/>',
    pill: '<rect x="3" y="8" width="18" height="8" rx="4"/><path d="M8 12h.01M11 12h5"/>',
  };
  const J = (n, s = 16, extra = "") => EX[n] ? `<svg class="i ${extra}" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${EX[n]}</svg>` : V.J(n, s, extra);

  const B = (label, o = {}) => btn(label, { ...o, icon: null }).replace(/^(<span class="[^"]*">)/, `$1${o.icon ? J(o.icon, o.sm ? 13 : 14) : ""}`);
  const art = (id, state, size) => CH(id).svg(state, size);
  const STATE_LBL = { idle: "Idle", listening: "Listening", thinking: "Thinking", talking: "Talking" };
  const stDot = (s) => s === "talking" ? `<i class="x-dot" style="background:var(--accent-soft)"></i>` : dot({ idle: "", listening: "ok", thinking: "warn" }[s]);
  const stateSeg = (active, o = {}) => `<span class="x-seg cc-seg ${o.sm ? "sm" : ""}">${window.CHARS.STATES.map((s) => `<span class="${s === active ? "on" : ""}">${stDot(s)}${STATE_LBL[s]}</span>`).join("")}</span>`;
  const states = (id, active, o = {}) => `<div class="cc-states" ${o.style ? `style="${o.style}"` : ""}>${window.CHARS.STATES.map((s) => `<div class="cc-st ${s === active ? "on" : ""}">${art(id, s, o.size ?? 64)}<span>${stDot(s)}${STATE_LBL[s]}</span></div>`).join("")}</div>`;

  // ---- the Gemini set (owner's sheet), mapped to the animated SVG design of the same kind ----
  const GEM = [
    ["foxy", "Foxy", "Pixel fox", null], ["hoot", "Hoot", "Pixel owl", "nyx"], ["drago", "Drago", "Dragon", null], ["spark", "Spark", "Teal orb", "wisp"], ["vio", "Vio", "Violet orb", "nova"],
    ["robo", "Robo", "Robot", "sona"], ["boxy", "Boxy", "Box robot", "byte"], ["wisp", "Wisp", "Ghost", "mochi"], ["aero", "Aero", "Paper plane", "glide"], ["scout", "Scout", "Drone", "zip"],
    ["axolotl", "Axolotl", "Axolotl", "axo"], ["redpanda", "Red Panda", "Red panda", null], ["astronaut", "Astronaut", "Astronaut", null], ["jellyfish", "Jellyfish", "Jellyfish", null], ["cactus", "Cactus", "Cactus", null],
    ["cloud", "Cloud", "Cloud", null], ["crtbot", "CRT Bot", "Screen robot", null], ["mushroom", "Mushroom", "Mushroom", null], ["crystal", "Crystal", "Crystal", null], ["penguin", "Penguin", "Penguin", null],
    ["bunny", "Bunny", "Bunny", null], ["sloth", "Sloth", "Sloth", null], ["mecha", "Mecha", "Mecha", null], ["lantern", "Lantern", "Lantern", null], ["coffee", "Coffee", "Coffee cup", null],
    ["hedgehog", "Hedgehog", "Hedgehog", null], ["wizard", "Wizard", "Wizard", null], ["holocube", "Holo Cube", "Holo cube", null], ["octopus", "Octopus", "Octopus", null], ["comet", "Comet", "Comet", null],
  ];
  const gimg = (k, s) => `<img src="gemini/${k}.png" width="${s}" height="${Math.round(s * 106 / 111)}" style="border-radius:8px;display:block" alt="">`;
  const gemName = (svgId) => (GEM.find((g) => g[3] === svgId) ?? [])[1];

  // ---- speech bubble ----
  const YOU = "Hey Omnex, show me how the heart pumps.";
  const ANS = "Sure. Here's a 3-minute lesson with a 3D heart. Say “next” or “pause” any time.";
  const bubble = (o = {}) => `<div class="cc-bub ${o.tail ?? "tl"} ${o.sm ? "sm" : ""}" style="${o.style ?? ""}">${o.you === false ? "" : `<div class="you">${I("voice", 12)}<span>${o.you ?? YOU}</span></div>`}<div class="ans">${J("speaker", 13)}<span>${o.ans ?? ANS}</span></div></div>`;
  const thinkBub = (style) => `<div class="cc-bub think tl" style="${style}"><i></i><i style="opacity:.7"></i><i style="opacity:.4"></i></div>`;

  // ---- live stage (a dim desktop) ----
  const stage = (o = {}) => {
    const w = o.w ?? 440, h = o.h ?? 320, sz = o.size ?? 150, st = o.state ?? "talking";
    const cx = o.cx ?? Math.round(w * 0.06), cy = o.cy ?? (h - sz - 34);
    const wins = o.wins ?? [[0.55, 0.12, 0.4, 0.36], [0.06, 0.1, 0.36, 0.28]];
    return `<div class="cc-stage" style="width:${w}px;height:${h}px;${o.style ?? ""}">
      ${wins.map(([x, y, ww, hh]) => `<div class="w" style="left:${Math.round(x * w)}px;top:${Math.round(y * h)}px;width:${Math.round(ww * w)}px;height:${Math.round(hh * h)}px"><i style="top:30px;width:60%"></i><i style="top:42px;width:45%"></i><i style="top:54px;width:52%"></i></div>`).join("")}
      <div class="tb"><i class="o"></i><i></i><i></i><i></i><i></i></div>
      ${o.label === false ? "" : `<span class="lbl">${I("eye", 12)}${o.label ?? "Live preview"}</span>`}
      ${o.ctl === false ? "" : `<span class="ctl"><span>${J("move", 13)}</span><span>${J("expand", 13)}</span></span>`}
      <span class="cc-ch" style="left:${cx}px;top:${cy}px">${art(o.char ?? "nova", st, sz)}</span>
      ${o.cursor === false ? "" : `<span class="cur" style="left:${o.curX ?? cx + sz - 14}px;top:${o.curY ?? cy + sz - 30}px">${J("cursor", 18)}</span>`}
      ${o.bubble === false ? "" : st === "thinking" ? thinkBub(`left:${cx + sz - 8}px;top:${cy + 4}px`) : bubble({ tail: "tl", style: `left:${o.bx ?? cx + sz + 2}px;top:${o.by ?? cy + 4}px;${o.bw ? `width:${o.bw}px` : ""}`, you: o.you, ans: o.ans, sm: o.sm })}
    </div>`;
  };

  // ---- character picker: Gemini set (default in most looks) or the animated SVG set ----
  const setSeg = (on) => `<span class="x-seg sm"><span class="${on === "gem" ? "on" : ""}">Gemini (30)</span><span class="${on === "svg" ? "on" : ""}">Animated (10)</span></span>`;
  const picker = (sel, o = {}) => {
    const cols = o.cols ?? 5, size = o.size ?? 52, max = o.max ?? 10;
    const cell = (on, i, img, name, kind) => `<div class="cc-pk ${on ? "on" : ""}">${o.nums === false ? "" : `<em>${typeof i === "string" ? i : i + 1}</em>`}${on ? `<span class="ck">${I("check", 9)}</span>` : ""}${img}<span>${name}</span>${o.kind ? `<small>${kind}</small>` : ""}</div>`;
    const items = o.set === "svg"
      ? window.CHARS.slice(0, max).map((c, i) => cell(c.id === sel, "S" + (i + 1), c.svg(o.state ?? "idle", size), c.name, c.kind))
      : GEM.slice(o.from ?? 0, (o.from ?? 0) + max).map(([k, n, kind], i) => cell(k === sel, "G" + (i + 1 + (o.from ?? 0)), gimg(k, size), n, kind));
    return `<div class="cc-pick" style="grid-template-columns:repeat(${cols},1fr)">${items.join("")}${o.add ? `<div class="cc-pk add">${J("wand", 18)}<span>Make my own</span><small>describe it</small></div>` : ""}</div>`;
  };

  // ---- options ----
  const WHERE = [["Follows the mouse", "Floats near your cursor, keeps out of the way"], ["Sits in a corner", "Bottom right; drag it to any corner"], ["Taskbar edge", "Sits on top of the taskbar"], ["Only when called", "Hidden until you call it"]];
  const WHEN = [["Always, hide in games", "Hides in full-screen games and videos"], ["Only while voice is on", "Shows when the mic is on"], ["Only after the wake word", "Pops up on “Hey Omnex”, leaves after 10 s"], ["Always", "Never hides"]];
  const PERS = [["Friendly buddy", "Warm and casual, a joke now and then"], ["Calm assistant", "Short and clear, no small talk"], ["Playful", "Lots of energy, silly sounds"], ["Custom", "Write your own"]];
  const CALL = (name = "Vio") => [["Wake word", `“Hey Omnex” or “Hey ${name}”`, "voice", true], ["Push-to-talk key", "Hold Ctrl Shift Space", "kbd", true], ["Click on it", "Click to talk, right-click for menu", "cursor", true], ["Type to it", "Double-click opens a text box", "type", true]];
  const BUB = [["Show what I said", "", "", true], ["Show its answer", "", "", true], ["Show “thinking…” dots", "", "", true], ["Show lesson captions", "", "", true]];
  const VISION = [["Off", "Never looks at your screen"], ["Ask each time", "“Can I look at your screen?”"], ["When I say “look”", "One screenshot of the active window"], ["Always allowed", "Looks whenever it needs to"]];
  const SKILLS = [["Control the PC", "Open apps, windows, files, settings", "monitor", true], ["Browse and research", "Search, read pages, sum up", "globe", true], ["Write and code", "Drafts, edits, code in Omnex", "code", true], ["Run Omnex", "Chats, installs, voice, every page", "sparkle", true]];
  const SPEAK = [["Reminders and timers", "", "bell", true], ["Omnex events", "Downloads done, updates, sync", "activity", true], ["Helpful tips", "Now and then, never in games", "sparkle", true]];
  const opts = (list, on, o = {}) => `<div class="${o.grid ? "cc-optg" : "cc-opts"}">${list.map(([t, s], i) => `<div class="cc-opt ${i === on ? "on" : ""} ${o.tight ? "tight" : ""}">${rd(i === on)}<div class="t"><b>${t}</b>${o.subs === false || !s ? "" : `<small>${s}</small>`}</div></div>`).join("")}</div>`;
  const checks = (list, o = {}) => `<div class="${o.grid ? "cc-optg" : "cc-opts"}">${list.map(([t, s, ic, on]) => `<div class="cc-opt ${on ? "on" : ""} ${o.tight ? "tight" : ""}">${cb(on)}${ic && o.icons !== false ? J(ic, 14, "t-dim") : ""}<div class="t"><b>${t}</b>${o.subs === false || !s ? "" : `<small>${s}</small>`}</div></div>`).join("")}</div>`;

  // tiny screen pictograms for "Where it lives"
  const wherePic = (i, w = 92, h = 56) => {
    const d = (x, y, r = 5) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#a78bfa"/><circle cx="${x}" cy="${y}" r="${r + 3}" fill="#a78bfa" opacity=".25"/>`;
    const scr = `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="5" fill="#101318" stroke="#3a3f4a"/><rect x="1" y="${h - 9}" width="${w - 2}" height="8" rx="2" fill="#1f232b"/><rect x="10" y="9" width="${w * 0.45}" height="${h * 0.38}" rx="2" fill="#1a1e26" stroke="#2b303a"/>`;
    const cur = (x, y) => `<path d="M${x} ${y} l9 4.5 -4 1.2 -1.2 4z" fill="#fff"/>`;
    const body = [
      `${d(w * 0.55, h * 0.45)}${cur(w * 0.62, h * 0.5)}`,
      `${d(w - 12, h - 17)}`,
      `${d(w * 0.72, h - 14, 4.5)}`,
      `<text x="${w / 2}" y="${h / 2 - 1}" text-anchor="middle" font-size="9" font-weight="700" fill="#b49cfb" font-family="PJS, Segoe UI, sans-serif">“Hey Omnex”</text><circle cx="${w / 2}" cy="${h / 2 + 10}" r="5" fill="none" stroke="#a78bfa" stroke-dasharray="2 2"/>`,
    ][i];
    return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${scr}${body}</svg>`;
  };
  const whereTiles = (on, o = {}) => `<div class="cc-wh" style="grid-template-columns:repeat(${o.cols ?? 2},1fr)">${WHERE.map(([t], i) => `<div class="cc-w ${i === on ? "on" : ""}">${wherePic(i, o.w ?? 92, o.h ?? 52)}<b>${rd(i === on)}${t}</b></div>`).join("")}</div>`;

  const row = (t, s, c, o = {}) => `<div class="cc-row ${o.dense ? "dense" : ""}"><div class="t"><b>${t}</b>${s ? `<small>${s}</small>` : ""}</div><div class="c">${c}</div></div>`;
  const kbd = (t) => `<span class="cc-kbd">${t}</span>`;
  const slider = (pct, val, w = 150) => `<span style="width:${w}px;display:inline-flex">${V.slider(pct, val)}</span>`;
  const sh = (t, icon, right = "") => `<div class="cc-sh">${icon ? J(icon, 13) : ""}${t}${right ? `<span class="r">${right}</span>` : ""}</div>`;
  const segx = (opts, on, o = {}) => `<span class="x-seg ${o.sm === false ? "" : "sm"}">${opts.map((x) => `<span class="${x === on ? "on" : ""}">${x}</span>`).join("")}</span>`;

  // ---- brain, voice, platform ----
  const BRAIN = ["Auto by task", "Faster", "Smarter", "Smaller", "Larger"];
  const brainRow = (o = {}) => row("Brain", o.sub ?? "Local only · picks a model for each task", segx(o.short ? ["Auto by task", "Faster", "Smarter"] : BRAIN, "Auto by task"), o);
  const platRow = (o = {}) => row("Runs on", "Same companion and settings on both", `${badge(`${I("monitor", 11)}Windows PC`, "acc")}${badge(`${I("laptop", 11)}Mac`, "acc")}`, o);
  const ENGINE = "British Assistant · Orpheus (:8095)";
  const voiceRows = (o = {}) => [
    row("Voice", "Main voice on this PC", `<span class="x-sel sm" style="height:30px">${o.short ? "British Assistant" : ENGINE}${I("chevD", 13)}</span>`, o),
    row("Quick replies", "Kokoro (af_heart) says short answers at once", tog(true), o),
    row("Speak as it writes", "Starts talking after the first sentence", tog(true), o),
    row("Speed", "0.5× to 2×", slider(50, "1.0×", o.sw ?? 130), o),
  ].join("");

  // ---- knowledge ----
  const KNOW = [["wiki", "Downloaded wikis", "Wikipedia (Kiwix) · 6.9 M articles · 109 GB", true], ["folder", "Your own files", "Documents, Desktop, Projects", true], ["globe", "Learned web pages", "412 pages saved from research", true], ["cpu", "Model's own knowledge", "Used last; sources win when they disagree", true]];
  const DL = [["Full Wikipedia", "109 GB", "ok"], ["Wikipedia, top articles", "12 GB", ""], ["Science and how-to wikis", "38 GB", ""], ["Ask me per topic", "", ""]];
  const NOSRC = ["Use the AI's own knowledge (marked)", "Search the web (asks first)", "Ask me what to do", "Say it doesn't know"];
  const srcRow = ([ic, t, s, on], o = {}) => `<div class="cc-src"><span class="cc-sic">${J(ic, 14)}</span><div class="t"><b>${t}</b><small>${s}</small></div>${o.ctl ?? tog(on)}</div>`;
  const indexRow = (o = {}) => row("Full-text + meaning index", o.sub ?? "Finds the right paragraph, not just titles · 14 GB", tog(true), o);

  // ---- lessons ----
  const VIS = [["Animated diagrams", "", "diagram", true], ["3D models", "", "cube", true], ["Slides with pictures", "", "slides", true], ["Live simulations", "", "sim", true]];
  const DURING = [["Buttons", "Back, pause, next", "play", true], ["Voice control", "“next”, “pause”, “zoom in”", "voice", true], ["Ask follow-ups", "Stops, answers, goes on", "quiz", true], ["Zoom and click parts", "Click the left ventricle", "zoomin", true]];
  const MODELS = [["pkg", "Built-in starter pack", "48 models: heart, engine, planets, DNA…", true], ["globe", "Search free sites", "Free-license models only (e.g. NASA 3D)", true], ["wand", "AI builds simple shapes", "Gears, molecules, boxes from parts", true], ["gpu", "Local 3D generator", "Runs on your GPU · not installed", false]];
  const LENGTHS = ["1 min", "3 min", "5 min", "10 min", "Deep dive"];
  const PACE = ["Auto", "Wait for “next”", "Pause for questions"];
  const QUIZ = ["Only when asked", "After every lesson", "Never"];
  const PREP = ["Made live", "Prepare ahead"];
  const EXPORT = [["video", "Video"], ["globe", "Web page"], ["send", "Send to phone or Mac"]];
  const exportBtns = (o = {}) => EXPORT.map(([ic, t]) => B(o.short && t.startsWith("Send") ? "Send" : t, { sm: true, icon: ic, ghost: o.ghost })).join("");
  const LESSONS = [
    { t: "How the heart pumps", k: "3D model", a: "heart", len: "3 min", when: "Today 10:42", steps: 6, src: "Wikipedia: Heart" },
    { t: "Why the sky is blue", k: "Animated diagram", a: "prism", len: "1 min", when: "Yesterday", steps: 3, src: "Wikipedia: Rayleigh scattering" },
    { t: "How a car engine works", k: "3D model", a: "engine", len: "5 min", when: "Dec 22", steps: 8, src: "Wikipedia: Four-stroke engine" },
    { t: "The solar system to scale", k: "Live simulation", a: "planets", len: "10 min", when: "Dec 21", steps: 9, src: "Wikipedia: Solar System" },
    { t: "Photosynthesis", k: "Slides", a: "leaf", len: "3 min", when: "Dec 20", steps: 5, src: "Wikipedia: Photosynthesis" },
    { t: "How Wi-Fi works", k: "Animated diagram", a: "wifi", len: "3 min", when: "Dec 19", steps: 5, src: "Learned page" },
    { t: "Your PDF: Q4 budget", k: "Slides", a: "leaf", len: "5 min", when: "Dec 18", steps: 6, src: "Your file: Budget-Q4.pdf", mine: true },
    { t: "What DNA does", k: "3D model", a: "dna", len: "5 min", when: "Dec 16", steps: 7, src: "Wikipedia: DNA" },
  ];
  const KIND_IC = { "3D model": "cube", "Animated diagram": "diagram", "Live simulation": "sim", Slides: "slides" };

  // lesson art (viewBox 160 x 100)
  const BG = { heart: ["#2a1418", "#14090b"], prism: ["#122238", "#0a1220"], engine: ["#1e2228", "#0e1013"], planets: ["#0f1024", "#05060f"], leaf: ["#12261a", "#08130c"], wifi: ["#141a2e", "#0a0d18"], volcano: ["#2a1810", "#120a06"], dna: ["#1a1430", "#0b0818"] };
  const ARTS = {
    heart: (u) => `<defs><radialGradient id="${u}h" cx=".4" cy=".35" r=".7"><stop offset="0" stop-color="#ff9a9a"/><stop offset=".55" stop-color="#d4404a"/><stop offset="1" stop-color="#6e1520"/></radialGradient></defs>
      <path d="M86 26 C86 12 104 8 108 20" fill="none" stroke="#c2414b" stroke-width="7" stroke-linecap="round"/><path d="M70 30 L70 12" stroke="#4a7bd0" stroke-width="6" stroke-linecap="round"/>
      <path d="M80 88 C58 74 44 60 47 44 C50 30 64 26 73 34 C77 37 79 40 80 43 C81 40 83 37 87 34 C96 26 110 30 113 44 C116 60 102 74 80 88 Z" fill="url(#${u}h)"/>
      <path d="M80 44 L80 80" stroke="#6e1520" stroke-width="1.5" opacity=".7"/><ellipse cx="64" cy="42" rx="7" ry="4" fill="#fff" opacity=".35" transform="rotate(-30 64 42)"/>`,
    prism: () => `<path d="M10 50 L66 50" stroke="#fff" stroke-width="2.5"/><polygon points="66,24 92,74 40,74" fill="rgba(180,200,255,.18)" stroke="#cfe0ff" stroke-width="1.5"/>
      ${["#ff5a5a", "#ffa63d", "#ffe14d", "#5ee08f", "#4da3ff", "#8b6cff"].map((c, i) => `<path d="M78 52 L152 ${30 + i * 9}" stroke="${c}" stroke-width="2.4"/>`).join("")}`,
    engine: () => `<rect x="58" y="14" width="44" height="52" rx="3" fill="#2b313c" stroke="#8a95a8" stroke-width="1.5"/><rect x="62" y="30" width="36" height="16" rx="2" fill="#aab4c4"/><path d="M80 46 L92 74" stroke="#cfd6e0" stroke-width="4" stroke-linecap="round"/>
      <circle cx="80" cy="76" r="14" fill="none" stroke="#8a95a8" stroke-width="3"/><circle cx="92" cy="74" r="3" fill="#ffb547"/><path d="M80 14 V6 M72 8 h16" stroke="#ffb547" stroke-width="2.5"/>`,
    planets: () => `<circle cx="14" cy="50" r="22" fill="#ffb547"/><circle cx="14" cy="50" r="30" fill="#ffb547" opacity=".15"/>
      ${[[50, 3, "#bdbdbd"], [70, 4, "#e8c27a"], [92, 4.5, "#4da3ff"], [114, 3.5, "#e0653a"], [140, 8, "#d9b38c"]].map(([x, r, c]) => `<path d="M${x} 6 Q${x + 8} 50 ${x} 94" fill="none" stroke="#2a2c4a" stroke-width="1"/><circle cx="${x + 5.5}" cy="50" r="${r}" fill="${c}"/>`).join("")}`,
    leaf: () => `<path d="M40 82 C40 40 80 18 128 20 C126 64 98 86 40 82 Z" fill="#3fae5a"/><path d="M40 82 C70 62 96 44 124 24" stroke="#bff0c8" stroke-width="2" fill="none"/><circle cx="132" cy="16" r="9" fill="#ffd34d"/>
      ${[0, 1, 2].map((i) => `<path d="M${118 - i * 8} ${30 + i * 4} l-8 8" stroke="#ffd34d" stroke-width="1.5"/>`).join("")}`,
    wifi: () => `<rect x="20" y="62" width="34" height="14" rx="3" fill="#2b313c" stroke="#8a95a8"/><path d="M28 62 V48 M46 62 V48" stroke="#8a95a8" stroke-width="2"/>
      ${[16, 30, 44].map((r, i) => `<path d="M${37 + r} ${50 - r * 0.3} A${r} ${r} 0 0 1 ${37 + r * 1.1} ${50 + r * 0.6}" fill="none" stroke="#4da3ff" stroke-width="2.5" opacity="${1 - i * 0.25}"/>`).join("")}<rect x="116" y="40" width="26" height="40" rx="4" fill="#1b1f27" stroke="#8a95a8"/><rect x="120" y="45" width="18" height="26" rx="1" fill="#4da3ff" opacity=".35"/>`,
    volcano: () => `<path d="M20 90 L66 34 L94 34 L140 90 Z" fill="#5a3a2a"/><path d="M66 34 L94 34 L86 46 L74 46 Z" fill="#ff6a2a"/><path d="M80 46 C76 60 84 70 78 90" stroke="#ff8a3a" stroke-width="4" fill="none"/><circle cx="72" cy="20" r="9" fill="#6b6b6b" opacity=".6"/><circle cx="88" cy="14" r="11" fill="#7a7a7a" opacity=".5"/>`,
    dna: () => `${Array.from({ length: 9 }, (_, i) => { const y = 10 + i * 10, s = Math.sin(i * 0.8) * 26; return `<line x1="${80 - s}" y1="${y}" x2="${80 + s}" y2="${y}" stroke="${i % 2 ? "#5ee08f" : "#ff6b9a"}" stroke-width="2.5"/><circle cx="${80 - s}" cy="${y}" r="3.5" fill="#a78bfa"/><circle cx="${80 + s}" cy="${y}" r="3.5" fill="#4da3ff"/>`; }).join("")}`,
  };
  let un = 0;
  const lt = (a, w = 64, h = 40, style = "") => { const u = "la" + (++un); const [c1, c2] = BG[a]; return `<span class="cc-lt" style="width:${w}px;height:${h}px;${style}"><svg width="${w}" height="${h}" viewBox="0 0 160 100" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="${u}b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs><rect width="160" height="100" fill="url(#${u}b)"/>${ARTS[a](u)}</svg></span>`; };
  const lesRow = (L, o = {}) => `<div class="cc-les ${o.sel ? "sel" : ""}">${lt(L.a, o.tw ?? 56, o.th ?? 36)}<div class="t"><b>${L.t}</b><small>${o.noKind ? "" : `${L.k} · `}${L.len} · ${o.src ? L.src : `${L.steps} steps · ${L.when}`}</small></div>${o.right ?? `<span class="cc-play ${o.sel ? "pri" : ""}" title="Replay">${I("play", 11)}</span>`}</div>`;
  const lesCard = (L, o = {}) => `<div class="cc-lcard ${o.on ? "on" : ""}"><div class="lt">${lt(L.a, o.w ?? 200, o.h ?? 110, "border:0;border-radius:0")}${badge(`${J(KIND_IC[L.k], 11)}${L.k}`, "")}</div><div class="b"><b>${L.t}</b><small>${L.len} · ${L.when}</small><small>From ${L.src}</small><div class="x-row" style="margin-top:4px">${B("Replay", { sm: true, icon: "play", pri: o.on })}<span style="flex:1"></span>${J("video", 14, "t-dim")}${J("send", 14, "t-dim")}${I("more", 15, "t-dim")}</div></div></div>`;

  // big heart diagram with labels (viewBox 400 x 260)
  const heartBig = (w = 400, h = 260, o = {}) => { const u = "hb" + (++un); return `<svg width="${w}" height="${h}" viewBox="0 0 400 260"><defs><radialGradient id="${u}g" cx=".42" cy=".36" r=".72"><stop offset="0" stop-color="#ff9e9e"/><stop offset=".5" stop-color="#d4404a"/><stop offset="1" stop-color="#5e1019"/></radialGradient><linearGradient id="${u}a" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#b83a45"/><stop offset="1" stop-color="#e0656e"/></linearGradient></defs>
    <path d="M214 70 C214 26 268 14 280 48" fill="none" stroke="url(#${u}a)" stroke-width="18" stroke-linecap="round"/>
    <path d="M168 66 L168 18" stroke="#4a7bd0" stroke-width="15" stroke-linecap="round"/><path d="M246 64 C252 40 290 40 300 58" fill="none" stroke="#5b86d6" stroke-width="10" stroke-linecap="round" opacity=".9"/>
    <path d="M200 236 C124 190 76 142 84 96 C92 54 142 44 170 68 C184 80 194 92 200 102 C206 92 216 80 230 68 C258 44 308 54 316 96 C324 142 276 190 200 236 Z" fill="url(#${u}g)"/>
    <path d="M200 104 L198 222" stroke="#5e1019" stroke-width="3" opacity=".7"/><path d="M104 128 Q200 142 296 126" stroke="#5e1019" stroke-width="2" fill="none" stroke-dasharray="5 4" opacity=".7"/>
    <ellipse cx="128" cy="92" rx="22" ry="11" fill="#fff" opacity=".28" transform="rotate(-28 128 92)"/>
    ${o.hi ? `<path d="M206 136 C230 140 270 140 292 132 C284 168 250 196 206 222 Z" fill="#ffd34d" opacity=".28" stroke="#ffd34d" stroke-width="2"/>` : ""}
    <g fill="none" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M140 104 l0 22 M134 120 l6 7 6 -7" stroke="#7fb0ff"/><path d="M258 112 l0 22 M252 128 l6 7 6 -7" stroke="#ffb0b0"/></g>
    <g font-family="PJS, Segoe UI, sans-serif" font-size="12" font-weight="600" fill="#e6e0fa">
      <text x="6" y="100">Right atrium</text><line x1="82" y1="96" x2="126" y2="104" stroke="#8a84a8"/>
      <text x="322" y="100">Left atrium</text><line x1="320" y1="96" x2="284" y2="106" stroke="#8a84a8"/>
      <text x="6" y="176">Right ventricle</text><line x1="96" y1="172" x2="156" y2="166" stroke="#8a84a8"/>
      <text x="312" y="176" ${o.hi ? 'fill="#ffd34d"' : ""}>Left ventricle</text><line x1="310" y1="172" x2="254" y2="170" stroke="#8a84a8"/>
      <text x="292" y="30">Aorta</text><text x="104" y="22">Vena cava</text></g></svg>`; };

  const srcLine = (s = "Wikipedia: Heart (offline)") => `<span class="cc-srcl">${J("wiki", 11)}From ${s}</span>`;
  const narr = (o = {}) => `<div class="cc-lw-n">${J("speaker", 13)}<span>${o.text ?? "Blood with no oxygen comes back into the <mark>right atrium</mark>, then drops into the right ventricle, which pushes it to the lungs."}${o.src === false ? "" : `<br>${srcLine(o.srcText)}`}</span></div>`;
  const ctrls = (o = {}) => `<div class="cc-lw-c"><span class="btn sm">${J("prev", 13)}</span>${btn("Pause", { sm: true, icon: "pause" })}${btn("Next", { sm: true, icon: "fwd" })}<span class="cc-dots" style="margin:0 4px">${Array.from({ length: o.of ?? 6 }, (_, i) => `<i class="${i < (o.step ?? 2) - 1 ? "d" : i === (o.step ?? 2) - 1 ? "on" : ""}"></i>`).join("")}</span><span class="sp"></span>${o.say === false ? "" : `<span class="cc-say">${I("voice", 12)}Say <q>next</q> <q>zoom in</q></span>`}${o.compact ? "" : btn("1.0×", { sm: true, ghost: true })}${B("Ask", { sm: true, icon: "chat" })}${o.quiz === false ? "" : B("Quiz me", { sm: true, icon: "quiz", ghost: true })}</div>`;
  const lessonWin = (o = {}) => `<div class="cc-lw ${o.cls ?? ""}" style="${o.style ?? ""}">
    <div class="cc-lw-h">${art(o.char ?? "nova", "talking", 26)}<b>${o.title ?? "How the heart pumps"}</b><span class="x-small">${o.compact ? `${o.step ?? 2}/${o.of ?? 6}` : `Step ${o.step ?? 2} of ${o.of ?? 6} · ${o.len ?? "3 min"}`}</span><span class="sp"></span>${o.exp ? `<span class="btn sm x-ghost">${J("video", 13)}</span><span class="btn sm x-ghost">${J("send", 13)}</span>` : ""}${o.popped ? B("Pop out", { sm: true, icon: "popout" }) : B(o.compact ? "Pop in" : "Pop into Omnex", { sm: true, icon: "popin" })}${I("x", 14, "t-dim")}</div>
    <div class="cc-lw-v" style="${o.vstyle ?? ""}">${o.visual ?? heartBig(o.vw ?? 400, o.vh ?? 260, { hi: o.hi })}<span class="tag">${J(o.tagIcon ?? "cube", 12)}${o.tag ?? "3D model · drag to turn"}</span><span class="zm"><span>${J("zoomin", 13)}</span><span>${J("zoomout", 13)}</span><span>${I("refresh", 13)}</span></span>${o.tip ? `<span class="tip" style="${o.tip}"><b>Left ventricle</b><br>The strongest room. It pushes blood to the whole body.</span>` : ""}</div>
    ${o.narr === false ? "" : narr(o)}
    ${ctrls(o)}
  </div>`;

  // solar system simulation (viewBox 600 x 300)
  const planetsBig = (w = 600, h = 300) => `<svg width="${w}" height="${h}" viewBox="0 0 600 300"><defs><radialGradient id="sunG"><stop offset="0" stop-color="#fff3c4"/><stop offset=".5" stop-color="#ffb547"/><stop offset="1" stop-color="#ff7a1a"/></radialGradient></defs>
    ${Array.from({ length: 60 }, (_, i) => `<circle cx="${(i * 97) % 600}" cy="${(i * 53) % 300}" r="${i % 7 === 0 ? 1.2 : 0.7}" fill="#fff" opacity="${0.25 + (i % 5) * 0.1}"/>`).join("")}
    <circle cx="300" cy="150" r="34" fill="#ffb547" opacity=".18"/><circle cx="300" cy="150" r="24" fill="url(#sunG)"/>
    ${[[50, 18, 0.5, 3, "#bdbdbd", "Mercury"], [78, 28, 2.2, 5, "#e8c27a", "Venus"], [108, 38, 4.1, 5.5, "#4da3ff", "Earth"], [140, 49, 5.3, 4.5, "#e0653a", "Mars"], [196, 68, 1.2, 11, "#d9b38c", "Jupiter"], [262, 92, 3.0, 9, "#e8d49a", "Saturn"]].map(([rx, ry, t, r, c, n]) => { const x = 300 + rx * Math.cos(t), y = 150 + ry * Math.sin(t); return `<ellipse cx="300" cy="150" rx="${rx}" ry="${ry}" fill="none" stroke="#2f3252" stroke-width="1"/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="${c}"/>${n === "Saturn" ? `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="${r + 7}" ry="3" fill="none" stroke="#e8d49a" stroke-width="1.5" opacity=".8"/>` : ""}<text x="${(x + r + 4).toFixed(1)}" y="${(y + 4).toFixed(1)}" font-size="11" fill="#b9b4d4" font-family="PJS, sans-serif" font-weight="600">${n}</text>`; }).join("")}</svg>`;

  window.CC = { J, B, art, stateSeg, states, stDot, STATE_LBL, GEM, gimg, gemName, bubble, thinkBub, YOU, ANS, stage, setSeg, picker, WHERE, WHEN, PERS, CALL, BUB, VISION, SKILLS, SPEAK, opts, checks, wherePic, whereTiles, row, kbd, slider, sh, segx, BRAIN, brainRow, platRow, ENGINE, voiceRows, KNOW, DL, NOSRC, srcRow, indexRow, VIS, DURING, MODELS, LENGTHS, PACE, QUIZ, PREP, EXPORT, exportBtns, LESSONS, KIND_IC, lt, lesRow, lesCard, heartBig, srcLine, narr, ctrls, lessonWin, planetsBig };
})();
