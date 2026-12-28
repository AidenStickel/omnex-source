// Omnex overhaul, round 2: lays out docs/Omnex_Overhaul_Finalists.pdf (run by build.mjs --r2 inside headless Edge).
// Every screen is the live HTML/CSS from preview/ (r2-*.js, r2-*.css), so the PDF stays vector and matches the preview.
(() => {
  const OX = window.OX;
  const { I, HUBS, MAP, V, FAMS } = OX;
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const pages = [];
  const add = (html, cls = "", id = "") => pages.push(`<section class="pp ${cls}" ${id ? `id="${id}"` : ""}>${html}<span class="pno">{{N}}</span></section>`);
  const thumb = (q, s, link) => `<div class="tn" style="width:${1440 * s}px;height:${900 * s}px"><div class="tn-in" style="transform:scale(${s})">${OX.vscreen(q)}</div>${link ? `<a class="tn-a" href="${link}"></a>` : ""}</div>`;
  const lightQ = (v) => ({ v: v.id, h: v.light, t: "light", ...(v.lightQ || {}) });
  const famOf = (id) => FAMS.find((f) => f.id === id);
  const NOTE = {
    home: "Home in Simple mode: what to continue, what waits for you and tonight.",
    chat: "Simple mode shows Chat, Multi-AI, Images and History. Advanced adds ChatGPT, Slack and Messages.",
    argus: "The kept Companion Live Stage with Argus and its HUD panels, plus calling, personality and protocols.",
    camera: "Live with the Gestures guide: profile, activities, reliability, practice and Show and ask.",
    code: "One coding session with its steps, diff and permission prompt. Advanced adds Schedules, GitHub and Developer.",
    library: "Projects, notes, documents, PDFs and the offline Library share one search.",
    ai: "Opens with the new one-press “Best models for this PC”. Advanced adds AI skills, AI status and Build itself.",
    system: "PC guardian, your server, downloads and storage. Advanced adds New PC setup and Developer tools.",
    settings: "One Settings hub with search and 8 categories. Appearance holds the theme, the look and the motion setting.",
  };
  const R = { spec: "[1]", r1: "[2]", hubs: "[3]–[5]", dl: "[6]", stage: "[7]", hud: "[8]", ai: "[9]", data: "[10]", bar: "[11]" };
  const tocAt = {};

  // ---------- 1. Cover ----------
  add(`<div class="cover"><div class="cv-top">${OX.logo(64)}<div><small class="pk">Omnex design proposal · round 2 · December 27, 2026</small><h1>Omnex Overhaul: The 3 Finalists, 3 Versions Each</h1><p class="lede">Clean Slate, Launcher and Orbit, each in three clearly different versions. Every version redraws all 9 hubs in its own layout.</p></div></div>
    <div class="cv-box"><b>Purpose:</b> Show the owner three improved versions of each finalist look, so the owner can pick one version to build.</div>
    <div class="cv-box"><b>EX:</b> There are 9 versions: Clean Slate A, B and C, Launcher A, B and C, and Orbit A, B and C. Each version has its own navigation, Home and hub layouts, drawn as 9 real Omnex screens plus a light sample. Clean Slate, the owner's favorite, comes first and keeps its greeting, single ask box, centered pill tabs and soft look.</div>
    <div class="cv-cols"><div><h3>Contents</h3><ol class="toc">{{TOC}}</ol></div>
      <div><h3>How to read it</h3><ul class="how"><li>Each finalist has a short intro. Each version then gets an intro page, its 9 hub screens and a light sample.</li><li>“Hub by hub” puts the same hub from all 9 versions on one page.</li><li>Every screen is in Simple mode. Tabs marked A show only in Advanced mode.</li><li>Click a hub in any screen to jump to that hub in the same version.</li><li>The clickable preview is docs/overhaul-looks/preview/finalists.html.</li></ul></div></div>
    <div class="cv-thumbs">${["CS-A", "CS-B", "LA-B", "OR-A", "OR-C"].map((id) => thumb({ v: id, h: "home" }, 0.183, `#var-${id}`)).join("")}</div></div>`, "p-cover");

  // ---------- 2. What the owner asked + assumptions ----------
  const asked = [
    ["From Clean Slate", "Keep the big greeting with one ask box, the centered pill tabs on top and the soft, minimal look. Density stays balanced, not extra-empty."],
    ["From Launcher and Orbit", "Skipped twice by the owner. Assumed: Launcher keeps its bottom dock, big hub tiles and Continue card; Orbit keeps the ring around Argus and the calm sci-fi glow."],
    ["Hub screens", "Fully different per version. Round 1 shared the hub bodies across looks; now every hub is redrawn in each version's own layout."],
    ["Variation", "Clearly different. The 3 versions of a finalist differ in layout and organization, and each stays recognizably that look."],
    ["Blend", "Keep each look pure. No version borrows Clean Slate's greeting or ask box, Launcher's dock or Orbit's ring from another finalist."],
  ];
  add(`<div class="ch"><small class="pk">Chapter 1 · The brief</small><h2>What the owner asked for in round 2</h2><p class="lede">The owner picked three finalists from the 10 looks ${R.r1} and answered five questions ${R.spec}. Clean Slate is the favorite, so it gets the most care.</p></div>
    <table class="cmp ask2"><thead><tr><th>Topic</th><th>Decision</th></tr></thead><tbody>${asked.map(([t, d]) => `<tr><td><b>${t}</b></td><td>${d}</td></tr>`).join("")}</tbody></table>
    <div class="assume"><b>Assumptions.</b> (1) What Launcher and Orbit keep is the coordinator's call, because the owner skipped that question. (2) Sample data are realistic examples from the owner's setup ${R.data}, not live values. (3) The one-press “Best models for this PC” follows the owner's five answers on local AI ${R.ai}; its model sizes and fit bars are estimates. (4) Only each hub's first tab is drawn.</div>
    <div class="must r2must">${[
      ["Simple / Advanced switch", "On every screen. Simple is the default.", "sliders"], ["A gear on every hub", "Opens that hub's own Settings category.", "gear"],
      ["One Settings hub", "Search plus 8 categories.", "search"], ["Motion setting", "Subtle (default), Rich or None, in Appearance.", "wave"],
      ["Downloads bar", `Kept on every screen, restyled per version ${R.dl}.`, "dl"], ["Live Stage and HUD panels", `Kept, restyled per version ${R.stage}, ${R.hud}.`, "eye"],
      ["Near-black + Argus cyan", "#2fe6ff on near-black, plus a light sample per version.", "moon"], ["Real Omnex content", "Real hubs, models, sessions and settings, no metaphors.", "check"],
    ].map(([t, d, ic]) => `<div class="mu">${I(ic, 20)}<div><b>${t}</b><p>${d}</p></div></div>`).join("")}</div>`, "p-text");

  // ---------- 3. Hub map (same as round 1) ----------
  const simpleTabs = (h) => h.tabs.filter((t) => !t[2]).map((t) => t[1]);
  const advTabs = (h) => h.tabs.filter((t) => t[2]).map((t) => t[1]);
  tocAt.map = pages.length + 1;
  add(`<div class="ch sm"><small class="pk">Chapter 1 · The hub map</small><h2>The same 9 hubs in every version</h2><p class="lede">Round 1's map stays ${R.r1}. The 5.12 menu lists 23 hubs and pages ${R.hubs}; the new menu has 9 hubs, and each old page becomes a tab inside one hub.</p></div>
    <div class="hubgrid">${HUBS.map((h) => `<div class="hubc"><div class="hubc-h">${I(h.icon, 20)}<b>${h.label}</b><kbd>Ctrl ${h.key}</kbd></div><p>${h.desc}.</p>${h.id === "settings" ? `<div class="tl2"><span>Categories</span>${OX.SET.map((c) => `<em>${c.label}</em>`).join("")}</div>` : `<div class="tl2"><span>Simple</span>${simpleTabs(h).map((t) => `<em>${t}</em>`).join("")}</div>${advTabs(h).length ? `<div class="tl2 adv"><span>Advanced adds</span>${advTabs(h).map((t) => `<em>${t}</em>`).join("")}</div>` : ""}`}</div>`).join("")}</div>`, "p-text");
  const rows = MAP.map(([id, name, where, hub, tab]) => `<tr><td><b>${esc(name)}</b><small>${esc(id)}</small></td><td>${esc(where)}</td><td>${hub === "—" ? "—" : `<span class="hubtag">${OX.hub(hub).label}</span>`}</td><td>${esc(tab)}</td></tr>`);
  const q4 = Math.ceil(rows.length / 4);
  const tbl = (r) => `<table class="map"><thead><tr><th>Old page</th><th>5.12 menu</th><th>New hub</th><th>Tab or section</th></tr></thead><tbody>${r.join("")}</tbody></table>`;
  for (let k = 0; k < 2; k++) add(`<div class="ch sm"><small class="pk">Chapter 1 · The hub map${k ? " (continued)" : ""}</small><h2>Every old page and where it goes</h2><p class="lede">${k ? "The rest of the pages, from Code to Settings." : `Nothing is lost. Each row is a page id from the app ${R.hubs} or a part of a page that moves.`}</p></div><div class="maps">${tbl(rows.slice(2 * k * q4, (2 * k + 1) * q4))}${tbl(rows.slice((2 * k + 1) * q4, (2 * k + 2) * q4))}</div>`, "p-text");

  // ---------- 4. Overview ----------
  tocAt.ov = pages.length + 1;
  add(`<div class="ch xs"><small class="pk">Overview</small><h2>The 9 versions at a glance</h2><p class="lede">Each thumbnail is that version's Home. One row per finalist. Click one to open its chapter.</p></div>
    <div class="ovg3">${V.map((v) => `<div class="ov">${thumb({ v: v.id, h: "home" }, 0.23, `#var-${v.id}`)}<b>${v.name}</b><small>${v.hubIdea}</small></div>`).join("")}</div>`, "p-text");

  // ---------- 5. Finalists and their versions ----------
  for (const F of FAMS) {
    const vs = V.filter((v) => v.fam === F.id);
    tocAt[F.id] = pages.length + 1;
    add(`<div class="ch sm"><small class="pk">Finalist ${FAMS.indexOf(F) + 1} of 3${F.fav ? " · the owner's favorite" : ""}</small><h2>${F.name}: three versions</h2><p class="lede">Round 1 Look ${F.round1}. Every version keeps: ${F.keeps}</p></div>
      <div class="fam3">${vs.map((v) => `<div class="famc">${thumb({ v: v.id, h: "home" }, 0.288, `#var-${v.id}`)}<small class="pk">${v.letter} · ${v.sub}</small><h3>${v.name}</h3><p>${v.idea}</p><dl><dt>Menu</dt><dd>${v.nav}</dd><dt>Hubs</dt><dd>${v.hubIdea}</dd><dt>Best for</dt><dd>${v.best}</dd></dl></div>`).join("")}</div>`, "p-text", `fam-${F.id}`);
    for (const v of vs) {
      tocAt[v.id] = pages.length + 1;
      const strip = HUBS.filter((h) => h.id !== "home").map((h) => `<div class="mini">${thumb({ v: v.id, h: h.id }, 0.118, `#v${v.id}-${h.id}`)}<small>${h.label}</small></div>`).join("") +
        `<div class="mini">${thumb(lightQ(v), 0.118, `#v${v.id}-light`)}<small>Light · ${OX.hub(v.light).label}</small></div>`;
      add(`<div class="li"><div class="li-l"><small class="pk">${F.name} · version ${v.letter}</small><h2>${v.name}</h2><p class="idea">${v.idea}</p>
          <div class="facts">${[["Menu", v.nav], ["Home", v.homeName], ["Hub layout", v.hubIdea], ["Best for", v.best]].map(([k, val]) => `<div><small>${k}</small><b>${val}</b></div>`).join("")}</div>
          <h3>Where things are</h3><ul>${v.where.map((w) => `<li>${w}</li>`).join("")}</ul><h3>Better than round 1</h3><ul class="imp2">${v.improved.map((w) => `<li>${w}</li>`).join("")}</ul></div>
        <div class="li-r">${thumb({ v: v.id, h: "home" }, 0.52, `#v${v.id}-home`)}<div class="strip">${strip}</div></div></div>`, "p-look r2look", `var-${v.id}`);
      for (const h of HUBS) {
        add(`<header class="sh"><div><small class="pk">${v.name}</small><h3>${h.label}</h3></div><p><b class="best">Best here:</b> ${v.bestAt[h.id]}. ${NOTE[h.id]}</p><span class="sh-tag">Dark · Simple mode</span></header><div class="shot">${OX.vscreen({ v: v.id, h: h.id })}</div>`, "p-shot", `v${v.id}-${h.id}`);
      }
      add(`<header class="sh"><div><small class="pk">${v.name}</small><h3>Light version · ${OX.hub(v.light).label}</h3></div><p>The same version in the light theme: white surfaces, deep cyan text and the same Argus cyan accent.</p><span class="sh-tag lt">Light · Simple mode</span></header><div class="shot">${OX.vscreen(lightQ(v))}</div>`, "p-shot", `v${v.id}-light`);
    }
  }

  // ---------- 6. Hub by hub ----------
  tocAt.hub = pages.length + 1;
  for (const h of HUBS) {
    add(`<div class="ch xs"><small class="pk">Hub by hub · ${HUBS.indexOf(h) + 1} of 9</small><h2>${h.label} in all 9 versions</h2></div>
      <div class="hub9">${V.map((v) => `<div class="ov">${thumb({ v: v.id, h: h.id }, 0.262, `#v${v.id}-${h.id}`)}<b>${v.name}</b><small>${v.bestAt[h.id]}</small></div>`).join("")}</div>`, "p-text p-hub9", `hub-${h.id}`);
  }

  // ---------- 7. Comparison + best per hub ----------
  tocAt.cmp = pages.length + 1;
  add(`<div class="ch sm"><small class="pk">Comparison</small><h2>The 9 versions side by side</h2><p class="lede">All 9 share the hub map, Simple / Advanced, the gears, the Settings hub, the motion setting and the kept pieces.</p></div>
    <table class="cmp c9"><thead><tr><th>Version</th><th>Menu</th><th>Home</th><th>Hub layout</th><th>Best for</th></tr></thead><tbody>${V.map((v) => `<tr class="${v.letter === "A" && v.fam !== "cs" ? "fam-top" : ""}"><td><a href="#var-${v.id}"><b>${v.name}</b></a></td><td>${v.nav}</td><td>${v.homeName}</td><td>${v.hubIdea}</td><td>${v.best}</td></tr>`).join("")}</tbody></table>`, "p-text");
  add(`<div class="ch xs"><small class="pk">Comparison</small><h2>What each version does best, hub by hub</h2><p class="lede">Read across a row to compare one hub. Read down a column to see one version's strengths.</p></div>
    <table class="best9"><thead><tr><th></th>${V.map((v) => `<th><a href="#var-${v.id}">${v.id.replace("CS", "Clean Slate").replace("LA", "Launcher").replace("OR", "Orbit").replace("-", " ")}</a><small>${v.sub}</small></th>`).join("")}</tr></thead>
      <tbody>${HUBS.map((h) => `<tr><td><b>${I(h.icon, 14)} ${h.label}</b></td>${V.map((v) => `<td><a href="#v${v.id}-${h.id}">${v.bestAt[h.id]}</a></td>`).join("")}</tr>`).join("")}</tbody></table>`, "p-text");

  // ---------- 8. Next steps + references ----------
  tocAt.next = pages.length + 1;
  add(`<div class="ch sm"><small class="pk">Next steps</small><h2>Open the preview, then pick a version</h2></div>
    <div class="next"><div><h3>Clickable preview</h3><ul><li>Run node docs/overhaul-looks/serve.mjs and open http://localhost:4175/docs/overhaul-looks/preview/finalists.html.</li><li>One screen opens at finalist.html?v=CS-A&amp;h=chat. Add &amp;t=light for the light theme or &amp;m=adv for Advanced.</li><li>Every hub link, gear and Settings category works. The ← and → keys change the version.</li><li>Rebuild this PDF with node docs/overhaul-looks/build.mjs --r2 (set PLAYWRIGHT_CORE first).</li></ul></div>
      <div><h3>After the pick</h3><ul><li>The picked version becomes one design system: tokens, components and the hub shell.</li><li>Hub layouts from the picked version become the real pages. Page ids stay the same, so links, voice commands and Ctrl+number keep working.</li><li>Single hub layouts can be swapped in from a sibling version of the same finalist, if the owner wants, without blending finalists.</li><li>The one-press “Best models for this PC” is built as its own AI feature.</li></ul></div></div>
    <h3 class="refh">References</h3><ol class="refs">
      <li>Omnex project, “Omnex full visual overhaul: 10 whole-app looks” (round 2 section), docs/superpowers/specs/2026-12-27-full-overhaul-looks.md, Dec. 27, 2026.</li>
      <li>Omnex project, <i>Omnex Overhaul: 10 Whole-App Looks</i>, docs/Omnex_Overhaul_10_Looks.pdf, Dec. 27, 2026.</li>
      <li>Omnex project, “Pages grouped into hubs,” src/lib/hubs.ts, 2026.</li>
      <li>Omnex project, “Seven places menu layout,” src/lib/places.ts, 2026.</li>
      <li>Omnex project, “Page ids and the sidebar,” src/components/Sidebar.tsx and src/pages/, 2026.</li>
      <li>Omnex project, “Downloads bar (Steam Strip),” src/components/DownloadsBar.tsx, 2026.</li>
      <li>Omnex project, “Live Stage,” src/components/companion/StagePreview.tsx, 2026.</li>
      <li>Omnex project, “Argus HUD panels,” src/lib/argus/talk/hud.ts, 2026.</li>
      <li>Owner, answers to five questions on the one-press local AI setup (built-in list plus online check; estimate, then real test; drive and budget; monthly check that asks), private communication, Dec. 27, 2026.</li>
      <li>Omnex project, “Overhaul looks sample data,” docs/overhaul-looks/preview/data.js and r2-core.js, Dec. 2026.</li>
      <li>Omnex project, “50 layout designs,” docs/Omnex_50_Layout_Designs.pdf, Nov. 2026.</li>
      <li>IEEE Standards Association, <i>IEEE SA - IEEE Style Manual</i>. Piscataway, NJ, USA: IEEE, 2021.</li></ol>`, "p-text");

  let html = pages.map((p, i) => p.replace("{{N}}", String(i + 1))).join("");
  const toc = [["The brief and the hub map", 2, "#"], ["The 9 versions at a glance", tocAt.ov, "#"],
    ...FAMS.flatMap((F) => [[`Finalist: ${F.name}`, tocAt[F.id], `#fam-${F.id}`], ...V.filter((v) => v.fam === F.id).map((v) => [`· ${v.name}`, tocAt[v.id], `#var-${v.id}`])]),
    ["Hub by hub (9 pages)", tocAt.hub, "#hub-home"], ["Comparison and best per hub", tocAt.cmp, "#"], ["Next steps and references", tocAt.next, "#"]];
  html = html.replace("{{TOC}}", toc.map(([t, p, a]) => `<li class="${t.startsWith("·") ? "sub" : ""}"><a href="${a}">${t}</a><span>${p}</span></li>`).join(""));
  document.body.insertAdjacentHTML("beforeend", html);
})();
