// 10 Studio (src/pages/ImagesPage.tsx + CreativeStudio, VoiceStudioPage.tsx): pictures made locally,
// in the cloud or free online; edit and upscale; ElevenLabs voices, sound effects and music; Sora video.
(() => {
  const K = window.K;
  const { I, btn, chip, badge, seg, search, select, input, area, kv, table, check, ib, cal, meter, toggle, tabs, thumb, art, wave, slider, field, prov } = K;

  const IMG = [
    { f: "reading-nook-watercolor.png", k: 8, eng: "Local", e2: "Stable Diffusion Forge", size: "Square", px: "1024 × 1024", when: "Today 2:12 PM", cost: "Free", t: "38 s", p: "A cozy reading nook with a purple armchair, soft morning light, watercolor style" },
    { f: "misty-pines-sunrise.png", k: 1, eng: "Free online", e2: "Pollinations", size: "Landscape", px: "1536 × 1024", when: "Today 1:40 PM", cost: "Free", t: "9 s", p: "Misty pine forest at sunrise, soft fog, muted greens" },
    { f: "neon-city-rain.png", k: 2, eng: "Cloud", e2: "OpenAI", size: "Portrait", px: "1024 × 1536", when: "Today 11:05 AM", cost: "$0.04", t: "14 s", p: "Neon city street at night in the rain, reflections" },
    { f: "dunes-at-dusk.png", k: 3, eng: "Local", e2: "Stable Diffusion Forge", size: "Landscape", px: "1536 × 1024", when: "Yesterday", cost: "Free", t: "41 s", p: "Sand dunes at dusk, warm light, minimal" },
    { f: "lake-cabin-winter.png", k: 4, eng: "Local", e2: "Edited picture", size: "Landscape", px: "1536 × 1024", when: "Yesterday", cost: "Free", t: "52 s", p: "Make it a winter evening with snow on the windows" },
    { f: "orbit-station.png", k: 5, eng: "Cloud", e2: "OpenAI", size: "Square", px: "1024 × 1024", when: "Dec 3", cost: "$0.04", t: "12 s", p: "A small space station orbiting a blue planet" },
    { f: "lavender-field.png", k: 6, eng: "Free online", e2: "Pollinations", size: "Landscape", px: "1536 × 1024", when: "Dec 2", cost: "Free", t: "8 s", p: "Lavender field at sunset, rows to the horizon" },
    { f: "ocean-waves-4x.png", k: 7, eng: "Local", e2: "Upscaled 4×", size: "Landscape", px: "6144 × 4096", when: "Dec 1", cost: "Free", t: "1 min 10 s", p: "Upscaled 4× with Real-ESRGAN" },
    { f: "sunrise-ridge.png", k: 0, eng: "Local", e2: "Stable Diffusion Forge", size: "Landscape", px: "1536 × 1024", when: "Nov 30", cost: "Free", t: "40 s", p: "Mountain ridge at sunrise, layered purple hills" },
  ];
  const VOICE = [
    { t: "Welcome to RovePlay", v: "Warm Narrator", len: "0:24", when: "Today 1:10 PM", chars: 312, seed: 1.2 },
    { t: "Podcast intro", v: "Alex's voice (cloned)", len: "0:41", when: "Yesterday", chars: 540, seed: 2.6 },
    { t: "Door creak", v: "Sound effect", len: "0:04", when: "Yesterday", chars: 0, seed: 4.1 },
  ];
  const MUSIC = [
    { t: "Calm lo-fi beat with soft piano and rain, 80 BPM", len: "0:30", when: "Today 1:55 PM", seed: 3.3 },
    { t: "Upbeat bed for the launch video", len: "1:00", when: "Dec 3", seed: 5.4 },
  ];
  const engBadge = (e) => badge(e === "Local" ? "⌂ Local" : e === "Cloud" ? "☁ OpenAI" : "Free online", e === "Local" ? "" : e === "Cloud" ? "info" : "");
  const player = (seed, len, played = 0.35, o = {}) => `<div class="row" style="gap:12px;padding:${o.pad ?? "10px 12px"};border:1px solid var(--line);border-radius:10px;background:#151515"><span style="width:${o.b ?? 32}px;height:${o.b ?? 32}px;border-radius:50%;background:var(--accent);color:#fff;display:grid;place-items:center;flex:none">${I(o.playing ? "pause" : "play", 14)}</span><div class="grow" style="min-width:0;overflow:hidden">${wave(seed, o.n ?? 64, { w: o.w ?? 256, h: o.h ?? 28, played })}</div><span class="t12 mut nowrap">${o.pos ?? "0:08"} / ${len}</span>${o.dl !== false ? I("download", 15, "mut") : ""}</div>`;
  const variant = (k, f, w, h) => `<span class="k-thumb" style="width:${w}px;height:${h}px;filter:${f}">${art(k)}</span>`;
  const studioHub = (on) => seg([`${I("image", 13)}Images`, `${I("mic", 13)}Voice`, `${I("musicf", 13)}Music`, `${I("video", 13)}Video`], on, { sm: true });
  const engSeg = (on = 0) => seg([`${I("house", 13)}Local · ready`, `${I("cloud", 13)}Cloud (OpenAI) · ready`, `${I("globe", 13)}Free online · ready`], on);
  const credits = (o = {}) => `<div class="k-mrow"><div class="row"><span class="grow">23,410 of 100,000 characters this period · resets Dec 18</span><span class="pct">23%</span></div>${meter(23, "", o.h ?? "")}</div>`;

  window.PAGES["10"] = {
    title: "Studio",
    manifest: [
      ["Medium tabs sit above the title; Open folder and the primary New image are top right, and each tool card has its own Generate or Make button.", "Starting any kind of creation from one page and seeing what was made recently."],
      ["The search and medium chips sit above the creations list; Edit picture, Upscale, Use in chat and Open folder sit under the selected picture.", "Going through recent creations one by one and acting on each."],
      ["Open folder and elevenlabs.io are top right; the big generator tile holds the primary Generate, and every other tile has its own action.", "A creative dashboard: generate a picture while voice, music and video jobs run."],
      ["Medium tabs sit under the title; search, engine, size and sort are in the toolbar, and the primary Generate is top right.", "Browsing a large picture library by engine, size or date."],
      ["Zoom and compare sit above the picture; Creative studio (Edit picture, Upscale, Music, Video) with the primary Edit button is in the right inspector.", "Editing and upscaling one picture with words."],
      ["The primary New image is top right; each column (Images, Voice, Music, Video) shows jobs in progress first and adds at the bottom.", "Watching several creative jobs at once, grouped by medium."],
      ["Search and the primary Generate are top right; filter chips sit above the bulk bar (Open folder, Upscale, Delete) and the table.", "Sorting, cleaning up and exporting many creations at once."],
      ["Back is top left; the voice, model, speed and the primary Generate speech button float at the bottom.", "Writing a voice-over and generating speech without distractions."],
      ["Medium filter and the primary New image are top right; the calendar and type and engine filters are in the right rail.", "Looking back at what was made, with which engine and what it cost."],
      ["Every Studio tool is in the left tree; Text to speech with the primary Generate speech is in the middle, and voice settings and the player sit in the right pane.", "Long voice sessions: trying voices and settings side by side."],
    ],
    L: {
      // 1. Command header
      1: () => ({
        eyebrow: studioHub(0),
        title: "Studio",
        summary: "Describe a picture, a voice, a piece of music or a short video and Omnex makes it. Choose for each one where it's made: on this PC, in the cloud or free online.",
        actions: btn("Open folder", { icon: "folder", out: true }) + btn("New image", { icon: "plus", pri: true }),
        stats: [["Images", "128", "46 this month"], ["Voice characters", "23,410", "of 100,000 · resets Dec 18"], ["Music", "12", "clips from ElevenLabs Music"], ["Video", "3", "1 rendering on Sora", "warn"], ["Spent", "$1.84", "OpenAI images and video"]],
        body: K.sec("Make something", `<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:16px">${[
          ["image", "Picture", "Local · Stable Diffusion", "A cozy reading nook with a purple armchair, soft morning light", "Generate"],
          ["mic", "Voice", "ElevenLabs · Warm Narrator", "Welcome to RovePlay. Plan your routes, save places offline…", "Generate speech"],
          ["musicf", "Music", "ElevenLabs Music · 30 s", "Calm lo-fi beat with soft piano and rain, 80 BPM", "Make"],
          ["video", "Video", "OpenAI Sora · Landscape", "A slow drone shot over a misty pine forest at sunrise", "Make"],
        ].map(([ic, t, e, p, b]) => `<div class="k-card" style="display:flex;flex-direction:column;gap:12px;height:212px"><div class="row" style="gap:10px">${ib(ic, "acc")}<div class="grow" style="min-width:0"><b>${t}</b><div class="t12 mut ell">${e}</div></div></div>${area(p, { style: "flex:1;font-size:12.5px" })}<div class="row"><span class="sp"></span>${btn(b, { sm: true, icon: ic === "mic" ? "play" : "sparkle" })}</div></div>`).join("")}</div>`) +
          K.sec("Recent", `<div style="display:grid;grid-template-columns:repeat(6,1fr);gap:16px">${IMG.slice(0, 6).map((x, i) => `<div class="col" style="gap:8px;min-width:0"><span class="k-thumb" style="width:100%;height:218px;${i === 0 ? "box-shadow:0 0 0 2px var(--accent)" : ""}">${art(x.k)}</span><span class="t12 ell" style="font-weight:600">${x.f}</span><span class="t11 dim">${x.eng === "Cloud" ? "OpenAI" : x.eng} · ${x.when}</span></div>`).join("")}</div>`, { n: "128 pictures", extra: `<span class="k-link">Open folder</span>` }) +
          K.sec("Engines", `<div class="row" style="gap:12px">${[["house", "Stable Diffusion Forge", "Local · ready"], ["cloud", "OpenAI images and Sora", "Your key · ready"], ["globe", "Pollinations", "Free online · ready"], ["mic", "ElevenLabs", "Creator plan · connected"]].map(([ic, a, b]) => `<div class="k-card tight row grow" style="gap:10px">${ib(ic, "sm", 14)}<div class="grow" style="min-width:0"><div class="t12 ell" style="font-weight:600">${a}</div><div class="t11 dim">${b}</div></div>${K.dot("run")}</div>`).join("")}</div>`, { extra: `<span class="k-link">Settings</span>` }),
      }),

      // 2. List and detail
      2: () => ({
        listHead: `<div class="row"><span class="k-title">Studio</span><span class="dim t12">189</span><span class="sp"></span>${btn("New image", { sm: true, icon: "plus", pri: true })}</div>${search("Search prompts and file names")}<div class="row" style="gap:6px">${chip("All", { on: true })}${chip("Images", { n: 128 })}${chip("Voice", { n: 46 })}${chip("Music", { n: 12 })}</div>`,
        items: IMG.slice(0, 5).map((x, i) => `<div class="l2-it ${i === 0 ? "on" : ""}" style="align-items:center">${thumb(x.k, 52, 52)}<div class="grow" style="min-width:0"><div class="t">${x.f}</div><div class="s">${x.e2} · ${x.size}</div><div class="m" style="margin-top:3px">${x.when}${x.cost !== "Free" ? ` · ${x.cost}` : ""}</div></div></div>`).join("") +
          VOICE.slice(0, 2).map((v) => `<div class="l2-it" style="align-items:center"><span class="k-ib" style="width:52px;height:52px">${I("mic", 18)}</span><div class="grow" style="min-width:0"><div class="t">${v.t}</div><div class="s">${v.v} · ${v.len}</div><div class="m" style="margin-top:3px">${v.when}</div></div></div>`).join("") +
          `<div class="l2-it" style="align-items:center"><span class="k-ib" style="width:52px;height:52px">${I("musicf", 18)}</span><div class="grow" style="min-width:0"><div class="t">Calm lo-fi beat</div><div class="s">ElevenLabs Music · 0:30</div><div class="m" style="margin-top:3px">Today 1:55 PM</div></div></div>`,
        listFoot: `${I("folder", 13)}<span class="grow">Saved in Pictures\\Omnex</span><span class="k-link">Open folder</span>`,
        detailHead: `<header class="k-bar" style="padding:0 32px"><b class="t15">reading-nook-watercolor.png</b>${engBadge("Local")}<span class="sp"></span>${btn("Copy prompt", { sm: true, ghost: true, icon: "copy" })}${btn("Open folder", { sm: true, ghost: true, icon: "folder" })}${btn("", { sm: true, ghost: true, icon: "trash" })}</header>`,
        detail: `<div class="row" style="gap:20px;align-items:stretch;height:440px"><span class="k-thumb" style="width:560px;height:440px;border-radius:12px">${art(8)}</span><div class="col grow" style="gap:16px;min-width:0"><div class="col" style="gap:6px"><span class="k-cap">Prompt</span><p class="t14" style="line-height:1.55">${IMG[0].p}</p></div>${kv([["Made with", "Stable Diffusion Forge"], ["Where", "This PC · free and private"], ["Size", "Square · 1024 × 1024"], ["Time", "38 s"], ["Made", "Today 2:12 PM"]])}<span class="sp"></span><div class="col" style="gap:8px">${btn("Edit picture", { icon: "wand", style: "justify-content:center" })}${btn("Upscale 2×", { icon: "expand", style: "justify-content:center" })}${btn("Use in a chat", { icon: "chat", ghost: true, style: "justify-content:center" })}</div></div></div>
          <div class="col" style="gap:10px"><div class="row"><span class="k-cap grow">Versions</span><span class="t12 dim">4</span></div><div class="row" style="gap:12px">${variant(8, "none", 140, 104).replace('k-thumb"', 'k-thumb" data-x="1"').replace("filter:none", "filter:none;box-shadow:0 0 0 2px var(--accent)")}${variant(8, "hue-rotate(28deg) saturate(.9)", 140, 104)}${variant(8, "brightness(.72) hue-rotate(190deg)", 140, 104)}${variant(8, "sepia(.35) saturate(1.2)", 140, 104)}<div class="col" style="gap:4px;justify-content:center;padding-left:8px"><span class="t12" style="font-weight:600">Winter evening</span><span class="t11 dim">Edited · 45% change</span><span class="t11 dim">Warmer light · Original</span></div></div></div>
          <div class="k-card" style="display:flex;flex-direction:column;gap:10px"><div class="row"><span class="k-cap grow">Change it with words</span><span class="t12 dim">Creative studio</span></div><div class="row">${input("Make it a rainy afternoon with a cat on the armchair", { style: "flex:1" })}${select("⌂ Local", { sm: true })}${btn("Edit", { sm: true, icon: "wand" })}</div><span class="t11 dim">Runs on your local Stable Diffusion (free, private) or with OpenAI (your key).</span></div>`,
        detailStyle: "gap:24px",
      }),

      // 3. Bento
      3: () => ({
        head: `<div class="col" style="gap:4px"><span class="k-h2">Studio</span><span class="k-sub">Local engine ready. The Sora video is 64% rendered.</span></div>`,
        right: btn("elevenlabs.io", { icon: "link", ghost: true }) + btn("Open folder", { icon: "folder", out: true }),
        cols: "repeat(4, 1fr)", rows: "1.25fr 1fr 0.8fr",
        tiles: [
          { c: "1 / 3", r: "1 / 3", title: "Picture", icon: "image", extra: engSeg(0).replace('class="k-seg', 'class="k-seg sm'), html: `${area(IMG[0].p, { style: "font-size:13px;height:64px" })}<div class="row" style="margin:12px 0">${select("Square", { sm: true })}<span class="sp"></span>${btn("ChatGPT (your plan)", { sm: true, ghost: true })}${btn("Generate", { sm: true, pri: true, icon: "sparkle" })}</div><div style="display:grid;grid-template-columns:1.4fr 1fr;grid-template-rows:1fr 1fr;gap:10px;flex:1;min-height:0"><span class="k-thumb" style="grid-row:1/3;width:100%;height:100%">${art(8)}</span>${variant(8, "hue-rotate(28deg)", "100%", "100%").replace("width:100%px", "width:100%").replace("height:100%px", "height:100%")}${variant(8, "brightness(.75) hue-rotate(190deg)", "100%", "100%").replace("width:100%px", "width:100%").replace("height:100%px", "height:100%")}</div>` },
          { c: "3 / 5", r: "1 / 2", title: "Voice", icon: "mic", extra: `<span class="t12 dim">Warm Narrator</span>`, html: `<p class="t13" style="line-height:1.6;color:#dcdcdc">Welcome to RovePlay. Plan your routes, save places offline and share trips with friends in one tap.</p><div class="row" style="gap:6px;margin:12px 0;flex:1;align-items:flex-start">${chip("Stability 50%")}${chip("Similarity 75%")}${chip("Speed 1.0")}${chip("Speaker boost")}</div>${player(1.2, "0:24", 0.42, { w: 420, pos: "0:10" })}<div class="row t12 mut" style="margin-top:12px"><span class="grow">312 characters · Multilingual v3</span><span class="k-link">Open Voice Studio</span></div>` },
          { c: "3 / 4", r: "2 / 3", title: "Music", icon: "musicf", html: `<b class="t13" style="line-height:1.4">Calm lo-fi beat with soft piano and rain</b><span class="t12 mut" style="margin:2px 0 10px">80 BPM · 30 s · ElevenLabs Music</span><span class="sp"></span>${player(3.3, "0:30", 0, { w: 160, n: 36, pos: "0:00", dl: false })}` },
          { c: "4 / 5", r: "2 / 3", title: "Video", icon: "video", extra: badge("Rendering", "warn"), html: `<span class="k-thumb" style="width:100%;flex:1;min-height:0;position:relative">${art(1)}<span style="position:absolute;inset:0;background:rgba(0,0,0,.45);display:grid;place-items:center;font-weight:700;font-size:20px">64%</span></span><div class="row t12 mut" style="margin-top:10px;gap:8px">${meter(64, "acc", "grow")}<span>about 2 min left</span></div>` },
          { c: "1 / 2", r: "3 / 4", title: "Voice credits", html: `<div style="font-size:26px;font-weight:700;letter-spacing:-.02em">76,590</div><span class="t12 mut">characters left · Creator plan</span><span class="sp"></span>${meter(23)}<span class="t11 dim" style="margin-top:6px">23% used · resets Dec 18</span>` },
          { c: "2 / 4", r: "3 / 4", title: "Recent", extra: `<span class="k-link">All 189</span>`, html: `<div style="display:grid;grid-template-columns:repeat(6,1fr);gap:8px;flex:1">${IMG.slice(1, 7).map((x) => `<span class="k-thumb" style="width:100%;height:100%">${art(x.k)}</span>`).join("")}</div>` },
          { c: "4 / 5", r: "3 / 4", title: "Engines", html: `<div class="col" style="gap:8px;flex:1;justify-content:center">${[["Stable Diffusion", "ready"], ["OpenAI and Sora", "ready"], ["Pollinations", "ready"]].map(([a, b]) => `<div class="row t12" style="gap:8px">${K.dot("run")}<span class="grow">${a}</span><span class="dim">${b}</span></div>`).join("")}</div>` },
        ],
      }),

      // 4. Tabs and toolbar
      4: () => ({
        head: `<div class="col" style="gap:4px"><span class="k-h2">Studio</span><span class="k-sub">128 pictures, saved in Pictures\\Omnex. Pick where each one is made.</span></div>`,
        right: btn("Open folder", { icon: "folder", out: true }) + btn("Generate", { icon: "sparkle", pri: true }),
        tabs: tabs([{ l: "Images", i: "image", n: 128 }, { l: "Voice", i: "mic", n: 46 }, { l: "Music", i: "musicf", n: 12 }, { l: "Video", i: "video", n: 3 }], 0),
        toolbar: search("Search prompts and file names", { w: 320 }) + select("Any engine", { icon: "cpu" }) + select("Any size", { icon: "expand" }) + `<span class="sp"></span>` + chip("Edited", {}) + chip("Upscaled", {}) + select("Newest", { pre: "Sort:" }) + seg([I("grid", 14), I("list", 14)], 0),
        cols: "repeat(4, 1fr)", gridStyle: "grid-template-rows:1fr 1fr",
        body: IMG.slice(0, 8).map((x, i) => `<div class="k-card tight ${i === 0 ? "sel" : ""}" style="display:flex;flex-direction:column;gap:10px"><span class="k-thumb" style="width:100%;flex:1;min-height:0">${art(x.k)}</span><div class="row"><b class="grow ell">${x.f}</b></div><div class="row t12 mut" style="gap:6px">${engBadge(x.eng)}<span class="grow ell">${x.size}</span><span class="dim">${x.when}</span></div></div>`).join(""),
      }),

      // 5. Inspector (edit picture)
      5: () => ({
        bar: `<span class="k-crumb">Studio<span class="sl">/</span>Images<span class="sl">/</span><b>lake-cabin-winter.png</b></span>${engBadge("Local")}<span class="sp"></span>${seg(["Edited", "Original", "Side by side"], 0, { sm: true })}${btn("", { sm: true, ghost: true, icon: "zoomout" })}<span class="t12 mut">Fit</span>${btn("", { sm: true, ghost: true, icon: "zoomin" })}`,
        mainStyle: "align-items:center;justify-content:center;background:#0e0e0e;gap:16px",
        main: `<span class="k-thumb" style="width:820px;height:547px;border-radius:12px;box-shadow:0 20px 60px rgba(0,0,0,.5)">${art(4)}</span><div class="row" style="gap:10px">${[4, 4, 4, 0].map((k, i) => `<span class="k-thumb" style="width:84px;height:56px;${i === 0 ? "box-shadow:0 0 0 2px var(--accent)" : ""};filter:${["none", "brightness(1.15) saturate(.8)", "hue-rotate(-20deg)", "grayscale(.2)"][i]}">${art(k)}</span>`).join("")}<span class="t12 dim" style="margin-left:6px">4 versions · 1536 × 1024</span></div>`,
        insp: `<div class="l5-ih"><div class="row"><b class="t14 grow">Creative studio</b></div></div>
          <div class="l5-is">${seg(["Edit picture", "Upscale", "Music", "Video"], 0, { sm: true })}<span class="t12 mut" style="line-height:1.5">Change a picture with words: on your local Stable Diffusion (free, private) or with OpenAI (your key).</span></div>
          <div class="l5-is">${field("What to change", area("Make it a winter evening with snow on the windows and warm light inside the cabin", { h: 76, style: "font-size:12.5px" }))}<div class="row">${select("⌂ Local", { sm: true })}<span class="sp"></span><span class="t12 mut">Change</span></div>${slider("How much to change", "45%", 45)}${btn("Edit", { pri: true, icon: "wand", style: "justify-content:center" })}</div>
          <div class="l5-is"><span class="k-cap">Upscale</span><div class="row">${seg(["2×", "4×"], 0, { sm: true })}<span class="t12 mut grow">Real-ESRGAN on this PC</span>${btn("Upscale", { sm: true, icon: "expand" })}</div></div>
          <div class="l5-is"><span class="k-cap">File</span>${kv([["Made", "Yesterday, 6:12 PM"], ["From", "dunes-at-dusk.png"], ["Size", "1536 × 1024 · 2.4 MB"], ["Folder", "Pictures\\Omnex"]])}</div>
          <div class="l5-if">${btn("Open folder", { sm: true, icon: "folder" })}${btn("Use in a chat", { sm: true, ghost: true, icon: "chat" })}</div>`,
      }),

      // 6. Columns
      6: () => ({
        head: `<div class="col" style="gap:4px"><span class="k-h2">Studio</span><span class="k-sub">Everything you make, by medium. Jobs still running stay on top.</span></div>`,
        right: search("Search", { w: 200 }) + btn("New image", { icon: "plus", pri: true }),
        cols: [
          { title: "Images", n: 128, lead: I("image", 14, "mut"), cards: IMG.slice(0, 4).map((x) => `<div class="l6-k"><span class="k-thumb" style="width:100%;height:104px">${art(x.k)}</span><span class="t ell">${x.f}</span><div class="f"><span class="grow">${x.e2}</span><span>${x.when}</span></div></div>`).join(""), add: "New image" },
          { title: "Voice", n: 46, lead: I("mic", 14, "mut"), cards: VOICE.map((v) => `<div class="l6-k"><div class="row"><span class="t grow ell">${v.t}</span><span class="t11 dim">${v.len}</span></div><div class="f">${v.v} · ${v.when}</div>${player(v.seed, v.len, 0, { w: 150, n: 34, pos: "0:00", dl: false, b: 26, h: 24, pad: "6px 8px" })}</div>`).join("") + `<div class="l6-k"><span class="t">Alex's voice</span><div class="f">Instant clone · 3 samples · 4 of 30 voice slots used</div><div class="row">${btn("Speak with it", { xs: true })}${btn("Preview", { xs: true, ghost: true, icon: "play" })}</div></div><div class="l6-k"><div class="row"><span class="t grow ell">Rain on a tent</span><span class="t11 dim">0:06</span></div><div class="f">Sound effect · Dec 3</div>${player(5.9, "0:06", 0, { w: 150, n: 34, pos: "0:00", dl: false, b: 26, h: 24, pad: "6px 8px" })}</div>`, add: "Generate speech" },
          { title: "Music", n: 12, lead: I("musicf", 14, "mut"), cards: `<div class="l6-k" style="border-color:#47387a"><div class="row">${badge("Composing", "acc")}<span class="sp"></span><span class="t11 dim">60 s</span></div><span class="t">Gentle acoustic guitar for a travel video</span>${meter(40, "acc")}<div class="f">ElevenLabs Music · started 2:20 PM</div></div>` + MUSIC.map((m) => `<div class="l6-k"><span class="t">${m.t}</span><div class="f">${m.len} · ${m.when}</div>${player(m.seed, m.len, 0, { w: 150, n: 34, pos: "0:00", dl: false, b: 26, h: 24, pad: "6px 8px" })}</div>`).join("") + `<div class="l6-k"><span class="t">Ambient forest loop with birdsong</span><div class="f">2:00 · Nov 29</div>${player(6.6, "2:00", 0, { w: 150, n: 34, pos: "0:00", dl: false, b: 26, h: 24, pad: "6px 8px" })}</div>`, add: "Make music" },
          { title: "Video", n: 3, lead: I("video", 14, "mut"), cards: `<div class="l6-k" style="border-color:#47387a"><div class="row">${badge("Rendering", "warn")}<span class="sp"></span><span class="t11 dim">64%</span></div><span class="k-thumb" style="width:100%;height:124px;position:relative">${art(1)}<span style="position:absolute;inset:0;background:rgba(0,0,0,.35)"></span></span><span class="t">A slow drone shot over a misty pine forest at sunrise</span>${meter(64, "acc")}<div class="f">OpenAI Sora · Landscape · about 2 min left</div></div><div class="l6-k"><span class="k-thumb" style="width:100%;height:124px">${art(2)}</span><span class="t">Phone on a desk at night, slow push in</span><div class="f"><span class="grow">Sora · 0:06 · $0.60</span><span>Dec 3</span></div></div><div class="l6-k"><span class="k-thumb" style="width:100%;height:124px">${art(7)}</span><span class="t">Waves rolling in at golden hour</span><div class="f"><span class="grow">Sora · 0:08 · $0.80</span><span>Nov 27</span></div></div>`, add: "Make video" },
        ],
      }),

      // 7. Table first
      7: () => {
        const sel = [0, 3, 4];
        const rows = IMG.map((x, i) => ({ sel: sel.includes(i), c: [check(sel.includes(i)), thumb(x.k, 40, 30), `<b class="ell">${x.f}</b>`, "Image", engBadge(x.eng), x.px, x.cost, x.when] }));
        rows.push(...VOICE.map((v) => ({ c: [check(false), `<span class="k-ib" style="width:40px;height:30px">${I("mic", 14)}</span>`, `<b class="ell">${v.t}</b>`, v.chars ? "Voice" : "Sound effect", badge("ElevenLabs"), v.len, v.chars ? `${v.chars} chars` : "–", v.when] })));
        rows.push(...MUSIC.map((m) => ({ c: [check(false), `<span class="k-ib" style="width:40px;height:30px">${I("musicf", 14)}</span>`, `<b class="ell">${m.t}</b>`, "Music", badge("ElevenLabs"), m.len, "–", m.when] })));
        return {
          head: `<span class="k-h2">Studio</span>${badge("189", "solid")}${studioHub(0)}`,
          right: search("Search prompts and names", { w: 260 }) + btn("Generate", { icon: "sparkle", pri: true }),
          chips: chip("All types", { caret: true }) + chip("Made this month", { on: true, x: true }) + chip("Any engine", { caret: true }) + chip("Paid only", {}) + chip("Filter", { icon: "plus" }) + `<span class="sp"></span><span class="t12 mut">$1.84 spent this month</span>`,
          bulk: `${check(true)}<b>3 selected</b>${btn("Open folder", { sm: true, icon: "folder" })}${btn("Upscale 2×", { sm: true, icon: "expand" })}${btn("Copy prompts", { sm: true, icon: "copy" })}${btn("Delete", { sm: true, danger: true, icon: "trash" })}<span class="sp"></span>${btn("Clear selection", { sm: true, ghost: true })}`,
          table: table([{ h: check(false, true), w: "44px" }, { h: "", w: "64px" }, { h: "Name" }, { h: "Type", w: "120px" }, { h: "Engine", w: "140px" }, { h: "Size or length", w: "140px" }, { h: "Cost", w: "100px" }, { h: "Made", w: "130px" }], rows.slice(0, 14), { cls: "roomy" }),
          foot: `<span class="grow">Showing 1–14 of 189</span>${btn("", { sm: true, icon: "chevL", ghost: true })}<span>Page 1 of 14</span>${btn("", { sm: true, icon: "chevR", ghost: true })}`,
        };
      },

      // 8. Focus (Voice Studio, Speak)
      8: () => ({
        top: `${btn("", { icon: "back", ghost: true })}<span class="k-crumb">Studio<span class="sl">/</span>Voice<span class="sl">/</span><b>Speak</b></span><span class="sp"></span><span class="row t12 mut" style="gap:8px;width:220px">${meter(23, "", "grow")}<span>23,410 / 100,000 chars</span></span>`,
        style: "width:700px;padding-top:40px;gap:24px",
        body: `<div class="col" style="gap:6px"><span style="font-size:28px;font-weight:700;letter-spacing:-.02em">Welcome to RovePlay</span><span class="t13 mut">Text to speech · 412 characters · about 28 seconds</span></div>
          <div style="font-size:19px;line-height:1.75;color:#e4e4e4">Welcome to RovePlay. Plan your routes the night before, save the places you love for when there's no signal, and share the whole trip with friends in one tap.<br><br>Ready when you are. <span style="background:rgba(139,92,246,.25);border-radius:3px">Let's find your next favorite trail.</span></div>
          ${player(1.2, "0:28", 0.36, { w: 540, n: 120, h: 40, pos: "0:10", b: 40, pad: "14px 16px", playing: true })}
          <div class="col" style="gap:10px"><span class="k-cap">Earlier takes</span>${[["Take 2", "Calm Guide · 0:27", 2.2], ["Take 1", "Warm Narrator · speed 0.9 · 0:31", 3.7]].map(([a, b, s]) => `<div class="row" style="gap:12px"><b class="t12" style="width:48px">${a}</b><span class="t12 mut" style="width:200px">${b}</span><div class="grow">${player(s, b.slice(-4), 0, { w: 300, n: 80, h: 22, pos: "0:00", b: 26, pad: "6px 10px" })}</div></div>`).join("")}</div><div class="row t12 mut" style="gap:16px">${I("check", 13)}<span>Last generated 1:10 PM</span><span class="dim">·</span><span>Saved to the voice folder</span><span class="sp"></span><span class="k-link">Make this my default voice</span></div>`,
        fab: `${select("Warm Narrator", { icon: "mic" })}${select("Multilingual v3", {})}<span class="tb">Speed 1.0</span><span class="tb">Stability 50%</span><span class="sep"></span>${btn("Generate speech", { pri: true, icon: "play" })}`,
      }),

      // 9. Timeline
      9: () => {
        const ev = (tm, dotc, ico, t, s, extra = "") => `<div class="k-ev"><span class="tm">${tm}</span><span class="ln"><i class="${dotc}"></i></span><div class="bd"><div class="bx">${ib(ico, "sm", 14)}<div class="grow" style="min-width:0"><div class="t">${t}</div><div class="s">${s}</div>${extra}</div></div></div></div>`;
        return {
          head: `<div class="col" style="gap:4px"><span class="k-h2">Studio</span><span class="k-sub">Everything you made, with the engine and the cost.</span></div>`,
          right: studioHub(0).replace('class="k-seg sm"', 'class="k-seg"') + btn("New image", { icon: "plus", pri: true }),
          feed: `<div class="k-day">Today<span class="n">Fri, Dec 5</span></div>
            ${ev("2:12 PM", "acc", "image", "Made reading-nook-watercolor.png", "Local · Stable Diffusion Forge · Square · 38 s · free", `<div class="row" style="gap:8px;margin-top:10px">${thumb(8, 120, 90)}${variant(8, "hue-rotate(28deg)", 120, 90)}</div>`)}
            ${ev("1:55 PM", "acc", "musicf", "Composed a 30-second music clip", "Calm lo-fi beat with soft piano and rain, 80 BPM · ElevenLabs Music", `<div style="margin-top:10px;width:420px">${player(3.3, "0:30", 0, { w: 280, n: 70, pos: "0:00" })}</div>`)}
            ${ev("1:30 PM", "warn", "video", "Started a video on Sora", "A slow drone shot over a misty pine forest · 64% rendered", `<div class="row" style="gap:8px;margin-top:8px;width:420px">${meter(64, "acc", "grow")}<span class="t11 dim">about 2 min left</span></div>`)}
            ${ev("11:05 AM", "", "cloud", "Made neon-city-rain.png in the cloud", "OpenAI · Portrait · $0.04 · the privacy firewall checked the prompt first")}
            <div class="k-day" style="margin-top:12px">Yesterday<span class="n">Thu, Dec 4</span></div>
            ${ev("6:12 PM", "ok", "wand", "Edited dunes-at-dusk.png into lake-cabin-winter.png", "Local · 45% change · 52 s")}
            ${ev("3:40 PM", "ok", "mic", "Cloned a voice: Alex's voice", "Instant clone from 3 samples · 4 of 30 voice slots used")}
            <div class="k-day" style="margin-top:12px">Wednesday<span class="n">Dec 3</span></div>
            ${ev("8:15 PM", "", "video", "Made a video: Phone on a desk at night", "OpenAI Sora · 6 s · $0.60")}
            ${ev("4:02 PM", "", "cloud", "Made orbit-station.png in the cloud", "OpenAI · Square · $0.04")}`,
          rail: cal({ ev: { 1: true, 2: true, 3: "a", 4: "a", 5: "a" } }) +
            `<div class="col" style="gap:10px"><span class="k-cap">Show</span>${[["Pictures", 46, true], ["Edits and upscales", 9, true], ["Voice and sound", 18, true], ["Music", 4, true], ["Video", 3, true]].map(([t, n, on]) => `<div class="row t13">${check(on)}<span class="grow">${t}</span><span class="dim t12">${n}</span></div>`).join("")}</div>` +
            `<div class="col" style="gap:10px"><span class="k-cap">This month</span>${kv([["Local", "Free · 31 pictures"], ["OpenAI", "$1.24 · 9 pictures"], ["Sora", "$0.60 · 1 video"]])}</div>`,
        };
      },

      // 10. Workspace (Voice Studio)
      10: () => ({
        top: `<span class="k-crumb">${I("mic", 14)}Studio<span class="sl">/</span>Voice<span class="sl">/</span><b>Text to speech</b></span><span class="sp"></span><span class="row t12 mut" style="gap:8px;width:230px">${meter(23, "", "grow")}<span>23,410 / 100,000 chars</span></span>${btn("elevenlabs.io", { sm: true, ghost: true, icon: "link" })}${btn("Open voice folder", { sm: true, ghost: true, icon: "folder" })}`,
        tree: `<div class="tr-g">Images</div>${[["sparkle", "Generate"], ["wand", "Edit picture"], ["expand", "Upscale"]].map(([ic, t]) => `<div class="tr-i">${I(ic, 14)}<span>${t}</span></div>`).join("")}
          <div class="tr-g">Voice · ElevenLabs</div>${[["mic", "Speak", 1], ["user", "My voices"], ["sparkle", "Voice Design"], ["copy", "Clone a voice"], ["grid", "Voice Library"], ["swap", "Voice changer & tools"], ["speaker", "Sound effects"], ["clock", "History"]].map(([ic, t, on]) => `<div class="tr-i ${on ? "on" : ""}">${I(ic, 14)}<span>${t}</span></div>`).join("")}
          <div class="tr-g">Music and video</div>${[["musicf", "Music"], ["video", "Video"]].map(([ic, t]) => `<div class="tr-i">${I(ic, 14)}<span>${t}</span></div>`).join("")}`,
        main: `<div class="col" style="padding:24px 32px;gap:16px;flex:1">
          <div class="row"><b class="t15 grow">Text to speech</b>${badge("Creator plan", "acc")}</div>
          ${area("Welcome to RovePlay. Plan your routes the night before, save the places you love for when there's no signal, and share the whole trip with friends in one tap.<br><br>Ready when you are. Let's find your next favorite trail.<br><br>New this spring: offline maps for every national park, and trip plans the whole family can edit together.", { style: "flex:1;font-size:15px;line-height:1.7;padding:18px 20px" })}
          <div class="row t12 mut"><span class="grow">412 characters</span><span>Warm Narrator</span></div>
          <div class="row">${btn("Generate speech", { pri: true, icon: "play" })}${btn("Make this my default voice", { ghost: true })}<span class="sp"></span><span class="t12 dim">Used for Read aloud in AI Chat</span></div>
          ${player(1.2, "0:28", 0.36, { w: 560, n: 130, h: 36, pos: "0:10", b: 38, pad: "12px 14px", playing: true })}
          <div class="col" style="gap:8px"><span class="k-cap">History</span>${VOICE.map((v) => `<div class="row t12" style="gap:10px;height:30px">${I(v.chars ? "mic" : "speaker", 14, "mut")}<b class="grow ell">${v.t}</b><span class="mut" style="width:160px">${v.v}</span><span class="dim" style="width:40px">${v.len}</span><span class="dim" style="width:100px;text-align:right">${v.when}</span></div>`).join("")}</div></div>`,
        preview: `<div class="l10-ph"><b class="grow">Voice and settings</b>${btn("Reset", { xs: true, ghost: true })}</div>
          <div class="col" style="padding:16px;gap:16px;flex:1">
            ${field("Voice", `<div class="row">${select("Warm Narrator", { full: true, icon: "mic" })}${btn("", { sm: true, icon: "play" })}</div>`)}
            ${field("Model", select("Multilingual v3", { full: true }))}
            ${slider("Stability", "50%", 50, "Lower: more expressive; higher: steadier")}
            ${slider("Similarity", "75%", 75, "How closely to match the original voice")}
            ${slider("Style exaggeration", "0%", 0, "More style, slower generation")}
            ${slider("Speed", "1.0", 60, "0.7 to 1.2")}
            <div class="row t13"><span class="grow">Speaker boost</span>${toggle(true)}</div>
            <span class="sp"></span>${btn("Save as this voice's defaults", { sm: true, style: "justify-content:center" })}
            <div class="k-card tight col" style="gap:6px"><div class="row t12"><span class="grow mut">Voice slots</span><b>4 of 30</b></div><div class="row t12"><span class="grow mut">Instant cloning</span><b>Included</b></div></div></div>`,
      }),
    },
  };
})();
