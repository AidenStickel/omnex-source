// Omnex overhaul looks: lays out docs/Omnex_Overhaul_10_Looks.pdf (run by build.mjs inside headless Edge).
// Every screen is the live HTML/CSS from preview/, so the PDF stays vector and matches the clickable preview.
(() => {
  const OX = window.OX;
  const { I, HUBS, MAP, LOOKS } = { ...OX, LOOKS: OX.LOOKS };
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const pages = [];
  const add = (html, cls = "", id = "") => pages.push(`<section class="pp ${cls}" ${id ? `id="${id}"` : ""}>${html}<span class="pno">{{N}}</span></section>`);
  const thumb = (q, s, link) => `<div class="tn" style="width:${1440 * s}px;height:${900 * s}px"><div class="tn-in" style="transform:scale(${s})">${OX.screen(q)}</div>${link ? `<a class="tn-a" href="${link}"></a>` : ""}</div>`;
  const NOTE = {
    home: "Home shows today first: briefing, what waits for you and what is next.",
    chat: "Chat in Simple mode: Chat, Multi-AI, Images and History. Advanced adds ChatGPT, Slack and Messages.",
    argus: "The Argus hub keeps the Companion Live Stage with Argus and its HUD panels. Its 25 settings cards become 3 in Simple mode.",
    camera: "Camera opens on Live with the Gestures guide: profile, activity groups, reliability and practice.",
    code: "Code sessions with one transcript, one permission prompt and one composer. Advanced adds Schedules, GitHub and Developer.",
    library: "Projects, notes, documents, PDFs and the offline Library share one search.",
    ai: "Local models first, then cloud AI, who answers and Improve. Advanced adds AI skills, AI status and Build itself.",
    system: "PC guardian, your server, downloads and storage in one place. Advanced adds New PC setup and Developer tools.",
    settings: "One Settings hub with search and 8 categories. Appearance holds the theme, the look and the motion setting.",
  };
  const DOC = {
    spec: "[1]", hubs: "[2]–[4]", dl: "[5]", stage: "[6]", hud: "[7]", cam: "[8]", comp: "[9]", bar: "[10]",
  };

  // ---------- 1. Cover: Purpose, EX, contents ----------
  const looksStart = {};
  add(`<div class="cover"><div class="cv-top">${OX.logo(64)}<div><small class="pk">Omnex design proposal · December 27, 2026</small><h1>Omnex Overhaul: 10 Whole-App Looks</h1><p class="lede">A fresh, more organized Omnex. Nine hubs instead of 23 menu entries. Ten complete looks, each drawn on every hub.</p></div></div>
    <div class="cv-box"><b>Purpose:</b> Show the owner 10 complete, organized looks for the new Omnex, so the owner can pick one to build.</div>
    <div class="cv-box"><b>EX:</b> The 39 pages merge into 9 hubs, and every old page keeps a place as a tab. Each of the 10 looks has its own navigation, Home and visual direction, drawn as real Omnex screens with a light sample. All looks share a Simple / Advanced switch, a gear per hub, one searchable Settings hub, a motion setting and the restyled Live Stage, Downloads bar and HUD panels.</div>
    <div class="cv-cols"><div><h3>Contents</h3><ol class="toc">{{TOC}}</ol></div>
      <div><h3>How to read it</h3><ul class="how"><li>Each look gets one chapter: the idea, where things are, who it suits, then one screen per hub and a light sample.</li><li>Every screen is in Simple mode, the default. Tabs marked A show only in Advanced mode.</li><li>Click a hub in any screen's menu to jump to that hub in the same look.</li><li>The clickable preview is in docs/overhaul-looks/preview/index.html.</li><li>Sample data are realistic examples from the owner's setup, not live values.</li></ul></div></div>
    <div class="cv-thumbs">${[1, 3, 4, 7, 9].map((n) => thumb({ l: n, h: "home" }, 0.183, `#look${n}`)).join("")}</div></div>`, "p-cover");

  // ---------- 2. Hub map ----------
  const simpleTabs = (h) => h.tabs.filter((t) => !t[2]).map((t) => t[1]);
  const advTabs = (h) => h.tabs.filter((t) => t[2]).map((t) => t[1]);
  add(`<div class="ch"><small class="pk">Chapter 1 · The hub map</small><h2>Nine hubs replace 23 menu entries</h2><p class="lede">Every look uses this same map. The 5.12 menu lists 23 hubs and pages ${DOC.hubs}. The new menu has 9 hubs, and each old page becomes a tab inside one hub.</p></div>
    <div class="hubgrid">${HUBS.map((h) => `<div class="hubc"><div class="hubc-h">${I(h.icon, 20)}<b>${h.label}</b><kbd>Ctrl ${h.key}</kbd></div><p>${h.desc}.</p>${h.id === "settings" ? `<div class="tl2"><span>Simple</span>${OX.SET.map((c) => `<em>${c.label}</em>`).join("")}</div>` : `<div class="tl2"><span>Simple</span>${simpleTabs(h).map((t) => `<em>${t}</em>`).join("")}</div>${advTabs(h).length ? `<div class="tl2 adv"><span>Advanced adds</span>${advTabs(h).map((t) => `<em>${t}</em>`).join("")}</div>` : ""}`}</div>`).join("")}</div>
    <div class="assume"><b>Assumptions.</b> Settings counts as one of the 9 hubs. “39 pages” is the owner's count; the code lists 46 page ids plus 5 helper screens, and all of them are mapped on the next page. The sign-in screen stays a start screen outside the hubs.</div>`, "p-text");
  const rows = MAP.map(([id, name, where, hub, tab]) => `<tr><td><b>${esc(name)}</b><small>${esc(id)}</small></td><td>${esc(where)}</td><td>${hub === "—" ? "—" : `<span class="hubtag">${OX.hub(hub).label}</span>`}</td><td>${esc(tab)}</td></tr>`);
  const q4 = Math.ceil(rows.length / 4);
  const tbl = (r) => `<table class="map"><thead><tr><th>Old page</th><th>5.12 menu</th><th>New hub</th><th>Tab or section</th></tr></thead><tbody>${r.join("")}</tbody></table>`;
  for (let k = 0; k < 2; k++) add(`<div class="ch sm"><small class="pk">Chapter 1 · The hub map${k ? " (continued)" : ""}</small><h2>Every old page and where it goes</h2><p class="lede">${k ? "The rest of the pages, from Code to Settings." : `Nothing is lost. Each row is a page id from the app ${DOC.hubs} or a part of a page that moves.`}</p></div><div class="maps">${tbl(rows.slice(2 * k * q4, (2 * k + 1) * q4))}${tbl(rows.slice((2 * k + 1) * q4, (2 * k + 2) * q4))}</div>`, "p-text");

  // ---------- 3. What every look has ----------
  const must = [
    ["Simple / Advanced switch", "On every hub. Simple hides advanced tabs and buttons app-wide; it is the default.", "sliders"],
    ["A gear on every hub", "Opens that hub's own Settings section, such as Camera → Camera & gestures.", "gear"],
    ["One Settings hub", "Search at the top and 8 categories: General, Appearance, Argus & voice, Camera & gestures, AI & models, Code & automation, Privacy & data, Accounts & sync.", "search"],
    ["Motion setting", "Settings → Appearance → Motion: Subtle (default), Rich JARVIS-style, or None.", "wave"],
    ["Downloads bar", `The Steam-like strip stays at the bottom of every screen: name, %, line, speed, time left and +N more ${DOC.dl}.`, "dl"],
    ["Companion Live Stage", `The mini desktop with Argus or CRT Bot, state chips and the size slider, now the top of the Argus hub ${DOC.stage}.`, "eye"],
    ["Argus HUD panels", `Small cyan panels beside Argus for briefings, timers, stats and lesson steps ${DOC.hud}.`, "layers"],
    ["Near-black + Argus cyan", "All looks use near-black with #2fe6ff, plus a light version. Each chapter ends with one light sample.", "moon"],
  ];
  const cnt = (adv) => HUBS.reduce((n, h) => n + h.tabs.filter((t) => adv || !t[2]).length, 0);
  add(`<div class="ch"><small class="pk">Chapter 1 · Shared rules</small><h2>What every look has</h2><p class="lede">These come from the owner's 15 answers ${DOC.spec}. The looks differ in navigation, Home, layout and style, never in these.</p></div>
    <div class="must">${must.map(([t, d, ic]) => `<div class="mu">${I(ic, 22)}<div><b>${t}</b><p>${d}</p></div></div>`).join("")}</div>
    <div class="stats">${[["23 → 9", "menu entries become hubs"], [`${cnt(false)} tabs`, "visible in Simple mode"], [`${cnt(true) - cnt(false)} more`, "tabs only in Advanced mode"], ["25 → 3", "Companion cards in Simple mode " + DOC.comp], ["8", "Settings categories with one search"]].map(([v, l]) => `<div><b>${v}</b><small>${l}</small></div>`).join("")}</div>`, "p-text");

  // ---------- 4. Overview grid ----------
  add(`<div class="ch sm"><small class="pk">Overview</small><h2>The 10 looks at a glance</h2><p class="lede">Each thumbnail is that look's Home. Click one to open its chapter.</p></div>
    <div class="ovg">${LOOKS.map((L) => `<div class="ov">${thumb({ l: L.n, h: "home" }, 0.226, `#look${L.n}`)}<b>${L.n} · ${L.name}</b><small>${L.nav} · ${L.homeName}</small></div>`).join("")}</div>`, "p-text");

  // ---------- 5. One chapter per look ----------
  for (const L of LOOKS) {
    looksStart[L.n] = pages.length + 1;
    const strip = HUBS.filter((h) => h.id !== "home").map((h) => `<div class="mini">${thumb({ l: L.n, h: h.id }, 0.118, `#l${L.n}-${h.id}`)}<small>${h.label}</small></div>`).join("") +
      `<div class="mini">${thumb({ l: L.n, h: L.light, t: "light", ...(L.lightQ || {}) }, 0.118, `#l${L.n}-light`)}<small>Light · ${OX.hub(L.light).label}</small></div>`;
    add(`<div class="li"><div class="li-l"><small class="pk">Look ${L.n} of 10</small><h2>${L.name}</h2><p class="idea">${L.idea}</p>
        <div class="facts">${[["Navigation", L.nav], ["Home", L.homeName], ["Direction", L.dir], ["Density", L.density]].map(([k, v]) => `<div><small>${k}</small><b>${v}</b></div>`).join("")}</div>
        <h3>Where things are</h3><ul>${L.where.map((w) => `<li>${w}</li>`).join("")}</ul><h3>Best for</h3><p class="best">${L.best}</p></div>
      <div class="li-r">${thumb({ l: L.n, h: "home" }, 0.52, `#l${L.n}-home`)}<div class="strip">${strip}</div></div></div>`, "p-look", `look${L.n}`);
    for (const h of HUBS) {
      add(`<header class="sh"><div><small class="pk">Look ${L.n} · ${L.name}</small><h3>${OX.hub(h.id).label}</h3></div><p>${NOTE[h.id]}</p><span class="sh-tag">Dark · Simple mode</span></header><div class="shot">${OX.screen({ l: L.n, h: h.id })}</div>`, "p-shot", `l${L.n}-${h.id}`);
    }
    add(`<header class="sh"><div><small class="pk">Look ${L.n} · ${L.name}</small><h3>Light version · ${OX.hub(L.light).label}</h3></div><p>The same look in the light theme: white surfaces, deep cyan text and the same Argus cyan accent.${L.lightQ && L.lightQ.menu ? " Here the Menu is open." : ""}</p><span class="sh-tag lt">Light · Simple mode</span></header><div class="shot">${OX.screen({ l: L.n, h: L.light, t: "light", ...(L.lightQ || {}) })}</div>`, "p-shot", `l${L.n}-light`);
  }

  // ---------- 6. Comparison ----------
  add(`<div class="ch sm"><small class="pk">Comparison</small><h2>The 10 looks side by side</h2><p class="lede">All 10 share the hub map, Simple / Advanced, the gears, the Settings hub, the motion setting and the three kept pieces.</p></div>
    <table class="cmp"><thead><tr><th>Look</th><th>Navigation</th><th>Home</th><th>Density</th><th>Direction</th><th>Best for</th></tr></thead><tbody>${LOOKS.map((L) => `<tr><td><a href="#look${L.n}"><b>${L.n} · ${L.name}</b></a></td><td>${L.nav}</td><td>${L.homeName}</td><td>${L.density}</td><td>${L.dir}</td><td>${L.best}</td></tr>`).join("")}</tbody></table>`, "p-text");

  // ---------- 7. Next steps + References ----------
  add(`<div class="ch sm"><small class="pk">Next steps</small><h2>Open the preview, then pick a look</h2></div>
    <div class="next"><div><h3>Clickable preview</h3><ul><li>Open docs/overhaul-looks/preview/index.html in Edge or Chrome, from disk or a local server.</li><li>Every hub link, gear and Settings category works. The Simple / Advanced switch shows the extra tabs.</li><li>“Light version” switches the theme. The ← and → keys change the look.</li><li>Rebuild this PDF with node docs/overhaul-looks/build.mjs (set PLAYWRIGHT_CORE first).</li></ul></div>
      <div><h3>After the pick</h3><ul><li>The picked look becomes one design system: tokens, components and the hub shell.</li><li>Pages move into the 9 hubs; page ids stay the same, so links, voice commands and Ctrl+number keep working.</li><li>Motion ships with all three levels; Subtle is the default.</li><li>Parts of other looks can be mixed in, such as Look 8's Argus pane or Look 2's command bar.</li></ul></div></div>
    <h3 class="refh">References</h3><ol class="refs">
      <li>Omnex project, “Omnex full visual overhaul: 10 whole-app looks (owner's 15 answers),” docs/superpowers/specs/2026-12-27-full-overhaul-looks.md, Dec. 27, 2026.</li>
      <li>Omnex project, “Pages grouped into hubs,” src/lib/hubs.ts, 2026.</li>
      <li>Omnex project, “Seven places menu layout,” src/lib/places.ts, 2026.</li>
      <li>Omnex project, “Page ids and the sidebar,” src/components/Sidebar.tsx and src/pages/, 2026.</li>
      <li>Omnex project, “Downloads bar (Steam Strip),” src/components/DownloadsBar.tsx, 2026.</li>
      <li>Omnex project, “Live Stage,” src/components/companion/StagePreview.tsx, 2026.</li>
      <li>Omnex project, “Argus HUD panels,” src/lib/argus/talk/hud.ts and src/lib/argus/talk/panels.ts, 2026.</li>
      <li>Omnex project, “Camera page tabs” and “Gestures hub guide,” src/lib/camera/pageTabs.ts and src/lib/camera/hub/guide.ts, 2026.</li>
      <li>Omnex project, “Companion page cards,” src/components/companion/p2/HomeP2.tsx, 2026.</li>
      <li>Omnex project, “50 layout designs,” docs/Omnex_50_Layout_Designs.pdf and docs/build-layout-designs-pdf.mjs, Nov. 2026.</li>
      <li>IEEE Standards Association, <i>IEEE SA - IEEE Style Manual</i>. Piscataway, NJ, USA: IEEE, 2021.</li></ol>`, "p-text");

  // Page numbers and the contents list.
  let html = pages.map((p, i) => p.replace("{{N}}", String(i + 1))).join("");
  const toc = [["The hub map and shared rules", 2, "#"], ["The 10 looks at a glance", 6, "#"], ...LOOKS.map((L) => [`Look ${L.n} · ${L.name}`, looksStart[L.n], `#look${L.n}`]), ["Comparison", pages.length - 1, "#"], ["Next steps and references", pages.length, "#"]];
  html = html.replace("{{TOC}}", toc.map(([t, p, a]) => `<li><a href="${a}">${t}</a><span>${p}</span></li>`).join(""));
  document.body.insertAdjacentHTML("beforeend", html);
})();
