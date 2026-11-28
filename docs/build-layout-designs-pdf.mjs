// Builds docs/Omnex_50_Layout_Designs.pdf: fifty theme + layout concepts for the Omnex main screen.
// Deterministic, no network, no AI. Same method as docs/build-login-designs-pdf.mjs: Node writes a
// standalone 1280x800 HTML mockup per design, headless Microsoft Edge screenshots each one to PNG,
// the PNGs are embedded (base64) in an HTML report and Edge prints it to PDF.
// Read-only on every project source file.
//
//   node docs/build-layout-designs-pdf.mjs                 -> writes the PDF
//   node docs/build-layout-designs-pdf.mjs --keep DIR      -> also copies the PNGs to DIR
//   node docs/build-layout-designs-pdf.mjs --only 1,7,22   -> renders only those PNGs (no PDF)

import { execFile } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "Omnex_50_Layout_Designs.pdf");
const logo = `data:image/png;base64,${readFileSync(join(here, "..", "src", "assets", "omnex-logo.png")).toString("base64")}`;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const edge = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
].find(existsSync);
if (!edge) throw new Error("Microsoft Edge not found");
const work = mkdtempSync(join(tmpdir(), "omnex-layout-designs-"));

// ---------------------------------------------------------------------------------------------
// Shared content. Same data on every screen so the layouts are what changes.
// ---------------------------------------------------------------------------------------------
// Hex mark path from src/components/HexMark.tsx.
const hex = (size, stroke = "currentColor", sw = 3, extra = "") =>
  `<svg width="${size}" height="${size}" viewBox="0 0 32 32" ${extra}><path d="M16 3.5 26.8 9.75v12.5L16 28.5 5.2 22.25V9.75z" fill="none" style="stroke:${stroke}" stroke-width="${sw}" stroke-linejoin="round"/></svg>`;
const NAV = [
  ["Overview", "◧", "Overview"], ["AI Chat", "✦", "Chat"], ["Messages", "✉", "Messages"], ["Projects", "▣", "Projects"],
  ["Automation", "⟳", "Automate"], ["Local Models", "⬢", "Models"], ["Connections", "⇄", "Connect"], ["Analytics", "▥", "Analytics"],
  ["Storage", "▤", "Storage"], ["Settings", "⚙", "Settings"], ["What's New", "★", "New"],
];
const CONVS = [
  ["Refactor sync engine", "Claude Opus 5.5", "2m"], ["Lisbon trip plan", "GPT-5", "1h"], ["Local RAG test", "Ollama llama3.3", "3h"],
  ["Release notes 4.6", "Claude Opus 5.5", "Yest"], ["SQL index tuning", "GPT-5", "Mon"], ["Grant proposal outline", "Claude Opus 5.5", "Sun"],
];
const MSGS = [
  ["u", "You", "Can you summarize what changed in the sync engine this week?"],
  ["a", "Claude Opus 5.5", "Three changes landed: conflict-free merges for project notes, retry with backoff when the server is offline, and encrypted key backup. Want a changelog draft?"],
  ["u", "You", "Yes. Queue a task to post it at 9:00 AM."],
  ["a", "Claude Opus 5.5", "Done. Task #14 is queued for 9:00 AM. It falls back to GPT-5 if Claude hits the usage limit."],
  ["u", "You", "Show me the draft first."],
  ["a", "Claude Opus 5.5", "Sync: conflict-free merges for notes. Offline: automatic retry with backoff. Security: encrypted key backup. Ready to post at 9:00 AM."],
];
const QUEUE = [["#14 Post changelog", "9:00 AM"], ["#15 Nightly backup", "2:00 AM"], ["#16 Summarize inbox", "7:30 AM"]];

const brand = (s = 22) => `<div class="brand">${hex(s, "var(--acc)", 3)}<span>OMNEX</span></div>`;
const nav = (cls = "", o = {}) => `<nav class="nav ${cls}">${NAV.map(([l, i, sh], k) =>
  `<a class="ni${k === 1 ? " on" : ""}"><i>${i}</i><span>${o.short ? sh : l}</span>${o.badge && k === 2 ? "<em>3</em>" : ""}${o.after || ""}</a>`).join("")}</nav>`;
const convs = (n = 5, cls = "") => `<div class="convs ${cls}">${CONVS.slice(0, n).map(([t, m, w], k) =>
  `<div class="cv${k === 0 ? " on" : ""}"><b>${t}</b><small>${m} · ${w}</small></div>`).join("")}</div>`;
const thread = (n = 6, cls = "") => `<div class="thread ${cls}">${MSGS.slice(0, n).map(([r, w, t]) =>
  `<div class="msg ${r}"><div class="av">${r === "u" ? "Y" : hex(14, "currentColor", 3.4)}</div><div class="bw"><div class="meta">${w}</div><div class="bb">${t}</div></div></div>`).join("")}</div>`;
const model = (cls = "") => `<span class="chip model ${cls}"><i class="md"></i>Claude Opus 5.5 <u>▾</u></span>`;
const modelMenu = (cls = "") => `<div class="mmenu ${cls}"><div class="mi on"><i class="md"></i>Claude Opus 5.5<span class="sp"></span>✓</div><div class="mi"><i class="md" style="background:#10a37f"></i>GPT-5</div><div class="mi"><i class="md" style="background:#8a8a8a"></i>Ollama llama3.3 · local</div></div>`;
const offline = (cls = "") => `<span class="chip offsw ${cls}"><span class="tg"><i></i></span><b>Online</b></span>`;
const sync = (cls = "") => `<span class="chip sync ${cls}"><i class="dot"></i>Synced</span>`;
const auto = (cls = "") => `<span class="chip auto ${cls}">⟳ 3 queued · limit resets 1h 12m</span>`;
const composer = (o = {}) => `<div class="comp ${o.cls || ""}"><div class="ta">${o.ph || "Message Claude Opus 5.5…   type / for templates"}</div><div class="crow"><span class="btn">+ Attach</span><span class="btn">▤ Templates</span>${o.model ? model() : ""}<span class="sp"></span><span class="btn send">Send ➤</span></div></div>`;
const chead = (right = model(), title = "Refactor sync engine", sub = "Project · Omnex 4.7") =>
  `<div class="chead"><div class="ct"><b>${title}</b><small>${sub}</small></div><div class="chips">${right}</div></div>`;
const usage = () => `<div class="lim"><span>Claude usage</span><b>72%</b></div><div class="bar"><i style="width:72%"></i></div><small class="mut">Limit resets in 1h 12m</small>`;
const autoCard = (cls = "") => `<div class="acard ${cls}"><div class="k">Automation queue</div>${QUEUE.map(([a, b]) => `<div class="q"><span>${a}</span><span>${b}</span></div>`).join("")}${usage()}</div>`;
const bars = (h = 70) => `<div class="bars" style="height:${h}px">${[40, 62, 35, 80, 55, 92, 70, 48, 85, 66, 74, 58].map((v) => `<i style="height:${v}%"></i>`).join("")}</div>`;
const search = (t = "⌕  Search chats") => `<div class="search">${t}</div>`;

// ---------------------------------------------------------------------------------------------
// Base CSS. Every design sets the variables; layouts set structure; designs add style flourishes.
// ---------------------------------------------------------------------------------------------
const BASE = `
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { width: 1280px; height: 800px; overflow: hidden; }
:root { --bg:#fff; --fg:#111; --mut:#666; --pan:#f4f4f4; --pan2:#e9e9e9; --bd:#ddd; --acc:#8b3df0; --onacc:#fff; --ub:var(--acc); --uf:var(--onacc); --ab:var(--pan2); --af:var(--fg); --r:10px; --fs:13px; --font:"Segoe UI",Arial,sans-serif; --ok:#22a55a; --bw:1px; --sh:none; --mono:Consolas,"Cascadia Mono",monospace; }
body { background: var(--bg); color: var(--fg); font: var(--fs)/1.4 var(--font); position: relative; }
i, em, u { font-style: normal; text-decoration: none; }
b { font-weight: 650; }
.mut { color: var(--mut); }
.pan { background: var(--pan); border: var(--bw) solid var(--bd); border-radius: var(--r); box-shadow: var(--sh); }
.brand { flex: none; display: flex; align-items: center; gap: 8px; font-weight: 800; letter-spacing: 3px; font-size: 15px; white-space: nowrap; }
.nav { display: flex; flex-direction: column; gap: 2px; }
.ni { display: flex; align-items: center; gap: 9px; padding: 6px 10px; border-radius: calc(var(--r) * .7); color: var(--mut); white-space: nowrap; position: relative; }
.ni i { width: 16px; text-align: center; flex: none; }
.ni.on { background: var(--acc); color: var(--onacc); }
.ni em { margin-left: auto; background: var(--acc); color: var(--onacc); font-size: 10px; padding: 0 6px; border-radius: 8px; }
.nav.h { flex-direction: row; }
.nav.ic .ni span { display: none; }
.nav.stack .ni { flex-direction: column; gap: 2px; font-size: 10px; padding: 6px 2px; }
.nav.stack .ni i { font-size: 17px; width: auto; }
.convs { display: flex; flex-direction: column; gap: 2px; }
.cv { padding: 7px 10px; border-radius: calc(var(--r) * .7); min-width: 0; }
.cv b { display: block; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cv small { color: var(--mut); font-size: .85em; white-space: nowrap; }
.cv.on { background: var(--pan2); }
.thread { flex: 1; min-height: 0; overflow: hidden; display: flex; flex-direction: column; justify-content: flex-end; gap: 12px; padding: 14px 16px; }
.msg { display: flex; gap: 9px; align-items: flex-start; }
.msg.u { flex-direction: row-reverse; }
.av { width: 26px; height: 26px; border-radius: 50%; flex: none; display: grid; place-items: center; font-size: 11px; font-weight: 700; background: var(--pan2); color: var(--fg); }
.msg.a .av { background: var(--acc); color: var(--onacc); }
.bw { max-width: 76%; min-width: 0; }
.msg.u .bw { text-align: right; }
.meta { font-size: .8em; color: var(--mut); margin: 0 2px 3px; }
.bb { padding: 8px 12px; border-radius: var(--r); text-align: left; line-height: 1.45; }
.msg.u .bb { background: var(--ub); color: var(--uf); }
.msg.a .bb { background: var(--ab); color: var(--af); }
.comp { background: var(--pan); border: var(--bw) solid var(--bd); border-radius: var(--r); padding: 8px 10px; }
.ta { color: var(--mut); padding: 4px 2px 9px; }
.crow { display: flex; align-items: center; gap: 6px; }
.sp { flex: 1; }
.btn { display: inline-flex; align-items: center; gap: 5px; padding: 4px 10px; border-radius: calc(var(--r) * .6); border: var(--bw) solid var(--bd); background: var(--pan2); color: var(--fg); font-size: .88em; white-space: nowrap; }
.send { background: var(--acc); color: var(--onacc); border-color: var(--acc); font-weight: 700; }
.chip { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px; border: var(--bw) solid var(--bd); background: var(--pan); color: var(--fg); font-size: .88em; white-space: nowrap; }
.chip u { color: var(--mut); }
.dot { width: 8px; height: 8px; border-radius: 50%; background: var(--ok); display: inline-block; flex: none; }
.md { width: 8px; height: 8px; border-radius: 50%; background: #d97757; display: inline-block; flex: none; }
.tg { width: 28px; height: 16px; border-radius: 9px; background: var(--ok); position: relative; flex: none; display: inline-block; }
.tg i { position: absolute; right: 2px; top: 2px; width: 12px; height: 12px; border-radius: 50%; background: #fff; }
.chips { display: flex; gap: 6px; align-items: center; }
.k { font-size: .74em; font-weight: 700; letter-spacing: 1.2px; text-transform: uppercase; color: var(--mut); }
.bar { height: 6px; border-radius: 3px; background: var(--pan2); overflow: hidden; margin: 4px 0 3px; }
.bar i { display: block; height: 100%; background: var(--acc); }
.lim { display: flex; justify-content: space-between; margin-top: 8px; font-size: .9em; }
.acard small { font-size: .82em; }
.q { display: flex; justify-content: space-between; gap: 8px; padding: 5px 0; border-bottom: 1px solid var(--bd); font-size: .9em; }
.q span:last-child { color: var(--mut); }
.chat { display: flex; flex-direction: column; min-height: 0; min-width: 0; }
.chead { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 16px; border-bottom: var(--bw) solid var(--bd); }
.ct b { display: block; font-size: 1.1em; }
.ct small { color: var(--mut); font-size: .85em; }
.cwrap { padding: 0 14px 14px; }
.mmenu { background: var(--pan); border: var(--bw) solid var(--bd); border-radius: var(--r); padding: 4px; }
.mi { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: calc(var(--r) * .6); white-space: nowrap; }
.mi.on { background: var(--pan2); font-weight: 600; }
.search { padding: 7px 10px; border: var(--bw) solid var(--bd); border-radius: var(--r); color: var(--mut); background: var(--pan); }
.bars { display: flex; align-items: flex-end; gap: 4px; }
.bars i { flex: 1; background: var(--acc); border-radius: 2px 2px 0 0; opacity: .85; }
`;

// ---------------------------------------------------------------------------------------------
// Structural layouts (30). Each: name, desc (where things are), where (button locations), css, html(d).
// ---------------------------------------------------------------------------------------------
const L = {};

L.classic3 = {
  name: "Left sidebar + three panes",
  desc: "Labelled navigation runs down the left edge, the conversation list sits beside it, the thread fills the middle and an inspector on the right holds the model list, automation queue and usage limit.",
  where: { nav: "Left sidebar, full labels, brand on top.", composer: "Bottom of the center thread.", model: "Chat header (top right of thread) and the right inspector list.", offline: "Bottom of the left sidebar.", sync: "Bottom of the left sidebar, under the offline switch.", settings: "Left sidebar, second to last item." },
  css: `body { display: grid; grid-template-columns: 200px 240px 1fr 240px; }
.side { display: flex; flex-direction: column; gap: 14px; padding: 16px 12px; border-right: var(--bw) solid var(--bd); background: var(--pan); }
.side .foot { margin-top: auto; display: flex; flex-direction: column; gap: 6px; }
.list { padding: 14px 10px; border-right: var(--bw) solid var(--bd); display: flex; flex-direction: column; gap: 10px; }
.main { display: flex; flex-direction: column; min-width: 0; }
.insp { border-left: var(--bw) solid var(--bd); padding: 16px 14px; display: flex; flex-direction: column; gap: 12px; background: var(--pan); }
.note { font-size: .9em; color: var(--mut); }`,
  html: () => `<aside class="side">${brand()}${nav("", { badge: 1 })}<div class="foot">${offline()}${sync()}</div></aside>
<section class="list">${search()}<div class="k">Today</div>${convs(6)}</section>
<main class="main chat">${chead()}${thread()}<div class="cwrap">${composer()}</div></main>
<aside class="insp"><div class="k">Model</div>${modelMenu()}${autoCard()}<div class="k">Project</div><div class="note">Omnex 4.7 · 12 files · 3 memories</div></aside>`,
};

L.rightnav = {
  name: "Right-hand navigation",
  desc: "Everything is mirrored: navigation lives in a column on the right edge, conversations on the left and the thread in the middle. A top bar carries the brand, the model picker and every status chip.",
  where: { nav: "Right column, labels aligned to the right edge.", composer: "Bottom of the center thread.", model: "Top bar, center, and in the chat header.", offline: "Top bar, far right.", sync: "Top bar, right, next to the offline switch.", settings: "Right column, second to last." },
  css: `body { display: grid; grid-template-rows: 54px 1fr; grid-template-columns: 260px 1fr 210px; }
.top { grid-column: 1 / -1; display: flex; align-items: center; gap: 10px; padding: 0 18px; border-bottom: var(--bw) solid var(--bd); background: var(--pan); }
.list { padding: 14px 10px; border-right: var(--bw) solid var(--bd); display: flex; flex-direction: column; gap: 10px; min-height: 0; }
.main { min-height: 0; }
.rnav { border-left: var(--bw) solid var(--bd); padding: 16px 12px; display: flex; flex-direction: column; gap: 10px; background: var(--pan); }
.rnav .ni { flex-direction: row-reverse; }
.rnav .k { text-align: right; }`,
  html: () => `<header class="top">${brand()}<span class="sp"></span>${model()}<span class="sp"></span>${auto()}${sync()}${offline()}</header>
<section class="list">${search()}<div class="k">Conversations</div>${convs(6)}</section>
<main class="main chat">${chead("")}${thread()}<div class="cwrap">${composer()}</div></main>
<aside class="rnav"><div class="k">Go to</div>${nav()}</aside>`,
};

L.topbar = {
  name: "Top navigation bar + status bar",
  desc: "A single top bar holds the brand, all eleven destinations as text links and the offline switch. Conversations sit on the left, the thread on the right, and a thin status bar along the bottom reports sync and automation.",
  where: { nav: "Top bar, text links in one row.", composer: "Bottom of the thread.", model: "Chat header, right side.", offline: "Top bar, far right.", sync: "Bottom status bar, left.", settings: "Top bar link, plus a gear at the right of the status bar." },
  css: `body { display: grid; grid-template-rows: 56px 1fr 30px; grid-template-columns: 250px 1fr; }
.top { grid-column: 1 / -1; display: flex; align-items: center; gap: 12px; padding: 0 16px; border-bottom: var(--bw) solid var(--bd); }
.top .nav { flex: 1; flex-direction: row; gap: 0; justify-content: center; }
.top .ni { padding: 6px 7px; font-size: .92em; }
.top .ni i { display: none; }
.list { padding: 14px 10px; border-right: var(--bw) solid var(--bd); display: flex; flex-direction: column; gap: 10px; }
.main { min-height: 0; }
.status { grid-column: 1 / -1; display: flex; align-items: center; gap: 22px; padding: 0 16px; border-top: var(--bw) solid var(--bd); font-size: .85em; color: var(--mut); background: var(--pan); }
.status span { display: flex; align-items: center; gap: 6px; }`,
  html: () => `<header class="top">${brand()}${nav()}${offline()}</header>
<section class="list">${search()}<div class="k">Recent</div>${convs(6)}</section>
<main class="main chat">${chead()}${thread()}<div class="cwrap">${composer()}</div></main>
<footer class="status"><span><i class="dot"></i>Synced</span><span>⟳ 3 tasks queued</span><span>Claude limit resets in 1h 12m</span><span class="sp"></span><span>⚙ Settings</span></footer>`,
};

L.dock = {
  name: "Bottom dock + single column",
  desc: "A floating dock along the bottom edge holds all eleven destinations as large icons with labels. The chat is one centered column, open conversations appear as a row of tabs above it, and status chips float in the top right corner.",
  where: { nav: "Floating dock, bottom center.", composer: "Bottom of the center column, just above the dock.", model: "Inside the composer row.", offline: "Top right corner chip.", sync: "Top right corner chip.", settings: "Dock, second icon from the right." },
  css: `.tl { position: absolute; left: 24px; top: 20px; }
.tr { position: absolute; right: 22px; top: 16px; }
.col { position: absolute; left: 50%; transform: translateX(-50%); top: 62px; bottom: 120px; width: 800px; display: flex; flex-direction: column; gap: 10px; }
.tabs { display: flex; flex-direction: row; gap: 6px; }
.tabs .cv { border: var(--bw) solid var(--bd); background: var(--pan); padding: 5px 12px; flex: none; }
.tabs .cv.on { background: var(--acc); color: var(--onacc); border-color: var(--acc); }
.tabs .cv small { display: none; }
.col .chat { flex: 1; }
.col .thread { padding: 16px 18px; }
.dock { flex-direction: row; position: absolute; bottom: 16px; left: 50%; transform: translateX(-50%); display: flex; gap: 2px; padding: 8px 10px; background: var(--pan); border: var(--bw) solid var(--bd); border-radius: 22px; box-shadow: var(--sh); }
.dock .ni { flex-direction: column; gap: 4px; font-size: 10.5px; padding: 2px; width: 72px; color: var(--fg); }
.dock .ni i { width: 40px; height: 40px; border-radius: 12px; display: grid; place-items: center; background: var(--pan2); font-size: 18px; }
.dock .ni.on { background: none; color: var(--fg); font-weight: 700; }
.dock .ni.on i { background: var(--acc); color: var(--onacc); }`,
  html: () => `<div class="tl">${brand()}</div><div class="tr chips">${auto()}${sync()}${offline()}</div>
<div class="col">${convs(5, "tabs")}<div class="chat pan">${chead("")}${thread()}<div class="cwrap">${composer({ model: 1 })}</div></div></div>
${nav("dock")}`,
};

const ring = (cx, cy, r, items, start = -90) => items.map((it, k) => {
  const a = ((start + (360 / items.length) * k) * Math.PI) / 180;
  return { ...it, x: Math.round(cx + r * Math.cos(a)), y: Math.round(cy + r * Math.sin(a)) };
});
L.radial = {
  name: "Floating radial menu",
  desc: "Navigation is a circular menu that blooms around a hub on the right side of the window, so every destination is the same short mouse move away. Conversations float on the left, the chat sits between them and status chips line the top.",
  where: { nav: "Radial ring around the hub button, right side.", composer: "Bottom of the chat panel.", model: "Chat header.", offline: "Top bar chip, right.", sync: "Top bar chip, right.", settings: "On the ring, ten o'clock position." },
  css: `.top { position: absolute; left: 24px; right: 24px; top: 16px; display: flex; align-items: center; gap: 8px; }
.list { position: absolute; left: 24px; top: 70px; bottom: 24px; width: 230px; padding: 12px 10px; display: flex; flex-direction: column; gap: 10px; }
.cp { position: absolute; left: 272px; top: 70px; bottom: 24px; width: 590px; }
.ringbg { position: absolute; left: 1065px; top: 440px; width: 380px; height: 380px; margin: -190px 0 0 -190px; border-radius: 50%; border: 2px dashed var(--bd); }
.hub { position: absolute; left: 1065px; top: 440px; width: 96px; height: 96px; margin: -48px 0 0 -48px; border-radius: 50%; background: var(--acc); color: var(--onacc); display: grid; place-items: center; box-shadow: 0 0 0 10px rgba(124,92,255,.18), var(--sh); font-weight: 800; letter-spacing: 2px; font-size: 11px; text-align: center; }
.rb { position: absolute; width: 90px; margin-left: -45px; margin-top: -25px; display: flex; flex-direction: column; align-items: center; gap: 4px; font-size: 11px; color: var(--fg); }
.rb i { width: 50px; height: 50px; border-radius: 50%; display: grid; place-items: center; background: var(--pan); border: var(--bw) solid var(--bd); font-size: 19px; }
.rb.on i { background: var(--acc); color: var(--onacc); border-color: var(--acc); }`,
  html: () => `<div class="top">${brand()}<span class="sp"></span>${auto()}${sync()}${offline()}</div>
<section class="list pan">${search()}<div class="k">Chats</div>${convs(6)}</section>
<main class="cp chat pan">${chead()}${thread()}<div class="cwrap">${composer()}</div></main>
<div class="ringbg"></div><div class="hub"><div>${hex(30, "currentColor", 3)}<br>MENU</div></div>
${ring(1065, 440, 170, NAV.map(([l, i], k) => ({ l, i, on: k === 1 }))).map((b) => `<div class="rb${b.on ? " on" : ""}" style="left:${b.x}px;top:${b.y}px"><i>${b.i}</i><span>${b.l}</span></div>`).join("")}`,
};

L.command = {
  name: "Command bar only",
  desc: "There is no visible navigation at all: a command bar in the title area (Ctrl K) opens a palette that jumps to any page or runs an action, including going offline. The rest of the window is just conversations and the thread.",
  where: { nav: "Command palette from the top-center bar (Ctrl K).", composer: "Bottom of the thread.", model: "Chat header, and “Switch model” inside the palette.", offline: "Top right switch, and “Go offline” in the palette.", sync: "Top right chip.", settings: "Palette entry (type “set”)." },
  css: `body { display: grid; grid-template-rows: 54px 1fr; grid-template-columns: 240px 1fr; }
.top { grid-column: 1 / -1; display: flex; align-items: center; justify-content: space-between; padding: 0 16px; border-bottom: var(--bw) solid var(--bd); }
.cmd { width: 460px; padding: 7px 12px; border: var(--bw) solid var(--acc); border-radius: var(--r); background: var(--pan); color: var(--mut); display: flex; justify-content: space-between; }
.cmd kbd, .pal kbd { font-family: var(--mono); font-size: .85em; border: 1px solid var(--bd); border-radius: 4px; padding: 0 5px; color: var(--mut); }
.list { padding: 14px 10px; border-right: var(--bw) solid var(--bd); display: flex; flex-direction: column; gap: 10px; }
.main { min-height: 0; }
.scrim { position: absolute; left: 0; right: 0; top: 54px; bottom: 0; background: rgba(0,0,0,.28); }
.pal { position: absolute; left: 50%; top: 66px; transform: translateX(-50%); width: 620px; background: var(--pan); border: var(--bw) solid var(--bd); border-radius: var(--r); box-shadow: 0 30px 80px rgba(0,0,0,.45); overflow: hidden; }
.pal .in { padding: 13px 16px; border-bottom: var(--bw) solid var(--bd); font-size: 1.15em; }
.pal .in b { color: var(--acc); }
.pal .grp { padding: 8px 10px 10px; }
.pal .k { padding: 4px 6px; }
.pal .nav { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 2px; }
.pal .act { display: flex; justify-content: space-between; padding: 6px 10px; border-radius: calc(var(--r) * .6); }
.pal .act:first-of-type { background: var(--pan2); }`,
  html: () => `<header class="top">${brand()}<div class="cmd"><span>⌕  Jump to a page, chat or action…</span><kbd>Ctrl K</kbd></div><div class="chips">${sync()}${offline()}</div></header>
<section class="list">${search("⌕  Filter chats")}<div class="k">Chats</div>${convs(6)}</section>
<main class="main chat">${chead(model() + auto())}${thread()}<div class="cwrap">${composer()}</div></main>
<div class="scrim"></div>
<div class="pal"><div class="in">› <b>go</b> to_</div><div class="grp"><div class="k">Pages</div>${nav()}</div>
<div class="grp" style="border-top:var(--bw) solid var(--bd)"><div class="k">Actions</div>
<div class="act"><span>⏻ Go offline (emergency switch)</span><kbd>Ctrl Shift O</kbd></div><div class="act"><span>✦ Switch model → GPT-5</span><kbd>Ctrl M</kbd></div><div class="act"><span>＋ New chat from template</span><kbd>Ctrl N</kbd></div></div></div>`,
};

L.titletabs = {
  name: "Tabs in the title bar",
  desc: "Every destination is a browser-style tab in the window's title bar, so switching pages feels like switching tabs. A toolbar under it doubles as an address bar for the current model, and conversations sit in a list on the right.",
  where: { nav: "Title-bar tabs across the very top.", composer: "Bottom of the thread.", model: "Toolbar “address bar” under the tabs.", offline: "Toolbar, right end.", sync: "Toolbar, right end, next to offline.", settings: "Title-bar tab, second to last." },
  css: `body { display: grid; grid-template-rows: 40px 46px 1fr 26px; grid-template-columns: 1fr 260px; }
.tbar { grid-column: 1 / -1; display: flex; align-items: flex-end; gap: 2px; padding: 0 8px; background: var(--pan2); }
.tbar .logo { align-self: center; margin: 0 8px 0 4px; display: flex; }
.tbar .nav { flex-direction: row; gap: 2px; align-items: flex-end; }
.tbar .ni { border-radius: 8px 8px 0 0; padding: 8px 9px; font-size: .84em; gap: 6px; }
.tbar .ni i { display: none; }
.tbar .ni.on { background: var(--bg); color: var(--fg); font-weight: 600; }
.tbar .ni i { width: auto; }
.win { margin-left: auto; align-self: center; color: var(--mut); letter-spacing: 12px; font-size: 12px; }
.tool { grid-column: 1 / -1; display: flex; align-items: center; gap: 8px; padding: 0 12px; border-bottom: var(--bw) solid var(--bd); }
.addr { flex: 1; display: flex; align-items: center; gap: 8px; padding: 6px 12px; border-radius: 999px; background: var(--pan2); color: var(--mut); }
.addr b { color: var(--fg); font-weight: 600; }
.main { min-height: 0; }
.list { border-left: var(--bw) solid var(--bd); padding: 14px 10px; display: flex; flex-direction: column; gap: 10px; }
.status { grid-column: 1 / -1; display: flex; gap: 20px; align-items: center; padding: 0 12px; font-size: .82em; color: var(--mut); border-top: var(--bw) solid var(--bd); background: var(--pan); }`,
  html: () => `<div class="tbar"><span class="logo">${hex(20, "var(--acc)", 3.2)}</span>${nav()}<span class="win">–▢✕</span></div>
<div class="tool"><span class="btn">◀</span><span class="btn">▶</span><span class="btn">⟳</span><div class="addr"><i class="md"></i><b>Claude Opus 5.5</b> omnex://chat/refactor-sync-engine <span class="sp"></span><u>▾ change model</u></div>${sync()}${offline()}</div>
<main class="main chat">${chead("")}${thread()}<div class="cwrap">${composer()}</div></main>
<aside class="list">${search()}<div class="k">Open chats</div>${convs(6)}</aside>
<footer class="status"><span>⟳ 3 queued</span><span>Claude limit resets in 1h 12m</span><span class="sp"></span><span>Omnex 4.6.1</span></footer>`,
};

L.splitdash = {
  name: "Split screen: chat | nav strip | dashboard",
  desc: "The window splits vertically into two working halves: chat on the left and a live dashboard on the right. A narrow navigation strip runs down the seam between them, so either half can be swapped without losing the other.",
  where: { nav: "Vertical strip down the middle seam.", composer: "Bottom of the left (chat) half.", model: "Chat header, left half.", offline: "Dashboard header, top right.", sync: "Dashboard header, top right.", settings: "Middle strip, near the bottom." },
  css: `body { display: grid; grid-template-columns: 560px 84px 1fr; }
.left { border-right: var(--bw) solid var(--bd); min-height: 0; }
.strip { display: flex; flex-direction: column; align-items: stretch; padding: 12px 6px; gap: 2px; background: var(--pan2); border-right: var(--bw) solid var(--bd); }
.strip .logo { display: flex; justify-content: center; margin-bottom: 8px; }
.dash { padding: 18px 20px; display: grid; grid-template-columns: 1fr 1fr; grid-template-rows: auto auto auto 1fr; gap: 12px; min-height: 0; }
.dh { grid-column: 1 / -1; display: flex; align-items: center; justify-content: space-between; }
.dh h2 { font-size: 20px; }
.tile { background: var(--pan); border: var(--bw) solid var(--bd); border-radius: var(--r); padding: 12px 14px; box-shadow: var(--sh); min-height: 0; overflow: hidden; }
.tile .big { font-size: 28px; font-weight: 800; color: var(--acc); }
.span2 { grid-column: 1 / -1; }`,
  html: () => `<main class="left chat">${chead(model(), "Refactor sync engine ▾", "Switch chat from the title")}${thread()}<div class="cwrap">${composer()}</div></main>
<div class="strip"><span class="logo">${hex(26, "var(--acc)", 3)}</span>${nav("stack", { short: 1 })}</div>
<section class="dash"><div class="dh"><h2>Overview</h2><div class="chips">${sync()}${offline()}</div></div>
<div class="tile">${autoCard()}</div><div class="tile"><div class="k">Recent chats</div>${convs(4)}</div>
<div class="tile"><div class="k">Local models</div><div class="q"><span>llama3.3 8B</span><span>● running</span></div><div class="q"><span>qwen2.5 14B</span><span>idle</span></div><div class="q"><span>mistral 7B</span><span>idle</span></div></div>
<div class="tile"><div class="k">Messages today</div><div class="big">42</div><small class="mut">across 3 providers</small></div>
<div class="tile span2"><div class="k">Analytics · tokens per day</div>${bars(110)}</div></section>`,
};

const arc = (items, r, a0, a1, ox = 22, oy = 22) => items.map((it, k) => {
  const a = ((a0 + ((a1 - a0) * k) / Math.max(1, items.length - 1)) * Math.PI) / 180;
  return { ...it, x: Math.round(ox + r * Math.cos(a)), y: Math.round(oy + r * Math.sin(a)) };
});
L.corner = {
  name: "Corner launcher",
  desc: "A launcher in the top left corner fans the destinations out in two arcs, like a quarter-circle menu. The chat takes the right two thirds of the window, conversations fill the free bottom-left corner and status sits underneath them.",
  where: { nav: "Quarter-circle fan from the top-left corner button.", composer: "Bottom of the chat card.", model: "Chat header.", offline: "Bottom left, under the conversation list.", sync: "Bottom left, next to the offline switch.", settings: "Outer arc, near the bottom of the fan." },
  css: `.quarter { position: absolute; left: -400px; top: -400px; width: 800px; height: 800px; border-radius: 50%; background: radial-gradient(circle, var(--pan2) 0, var(--pan2) 94%, transparent 95%); }
.hubc { position: absolute; left: 0; top: 0; width: 104px; height: 104px; border-radius: 0 0 104px 0; background: var(--acc); color: var(--onacc); display: flex; align-items: flex-start; justify-content: flex-start; padding: 18px; }
.fan { position: absolute; transform: translate(-50%, -50%); display: flex; flex-direction: column; align-items: center; gap: 3px; font-size: 11px; width: 92px; text-align: center; }
.fan i { width: 44px; height: 44px; border-radius: 50%; background: var(--pan); border: var(--bw) solid var(--bd); display: grid; place-items: center; font-size: 18px; box-shadow: var(--sh); }
.fan.on i { background: var(--acc); color: var(--onacc); border-color: var(--acc); }
.card { position: absolute; left: 420px; right: 24px; top: 24px; bottom: 24px; }
.card .tabsrow { display: flex; gap: 6px; padding: 12px 16px 0; }
.card .tabsrow .cv { padding: 4px 10px; border: var(--bw) solid var(--bd); }
.card .tabsrow .cv small { display: none; }
.lower { position: absolute; left: 24px; top: 430px; width: 370px; bottom: 70px; padding: 12px; display: flex; flex-direction: column; gap: 8px; }
.stat { position: absolute; left: 24px; bottom: 24px; display: flex; gap: 6px; }`,
  html: () => `<div class="quarter"></div><div class="hubc">${hex(34, "currentColor", 3)}</div>
${[...arc(NAV.slice(0, 4).map(([l, i], k) => ({ l, i, on: k === 1 })), 190, 14, 76), ...arc(NAV.slice(4).map(([l, i]) => ({ l, i })), 335, 8, 82)]
  .map((f) => `<div class="fan${f.on ? " on" : ""}" style="left:${f.x}px;top:${f.y}px"><i>${f.i}</i><span>${f.l}</span></div>`).join("")}
<main class="card chat pan">${chead(model() + auto())}${thread()}<div class="cwrap">${composer()}</div></main>
<section class="lower pan"><div class="k">Conversations</div>${convs(5)}</section>
<div class="stat">${offline()}${sync()}</div>`,
};

L.edge = {
  name: "Hidden edge drawer",
  desc: "Navigation stays out of sight behind a thin glowing strip on the left edge and slides out only while the pointer rests there (shown revealed here). The chat gets nearly the full window, with conversations in a right-hand column and status floating top right.",
  where: { nav: "Left-edge drawer, revealed on hover.", composer: "Bottom of the center thread.", model: "Chat header.", offline: "Top right floating chips.", sync: "Top right floating chips.", settings: "Inside the edge drawer, bottom." },
  css: `body { display: grid; grid-template-columns: 1fr 260px; grid-template-rows: 56px 1fr; }
.top { grid-column: 1 / -1; display: flex; align-items: center; justify-content: space-between; padding: 0 20px 0 30px; }
.main { padding-left: 250px; min-height: 0; }
.list { padding: 0 14px 14px; display: flex; flex-direction: column; gap: 10px; }
.strip { position: absolute; left: 0; top: 0; bottom: 0; width: 6px; background: var(--acc); box-shadow: 0 0 18px var(--acc); }
.drawer { position: absolute; left: 6px; top: 64px; bottom: 18px; width: 220px; padding: 14px 10px; display: flex; flex-direction: column; gap: 10px; background: var(--pan2); border: var(--bw) solid var(--bd); border-left: 0; border-radius: 0 var(--r) var(--r) 0; box-shadow: 18px 0 50px rgba(0,0,0,.45); backdrop-filter: blur(12px); }
.drawer .hint { margin-top: auto; font-size: .8em; color: var(--mut); border-top: var(--bw) solid var(--bd); padding-top: 8px; }
.cursor { position: absolute; left: 2px; top: 360px; }`,
  html: () => `<header class="top">${brand()}<div class="chips">${auto()}${sync()}${offline()}</div></header>
<main class="main chat">${chead()}${thread()}<div class="cwrap">${composer()}</div></main>
<aside class="list">${search()}<div class="k">Conversations</div>${convs(6)}</aside>
<div class="strip"></div><div class="drawer"><div class="k">Navigate</div>${nav()}<div class="hint">Shown while the pointer rests on the left edge. Pin with Ctrl B.</div></div>
<svg class="cursor" width="22" height="30" viewBox="0 0 22 30"><path d="M2 2 L2 24 L8 18 L12 28 L16 26 L12 17 L20 17 Z" fill="#fff" stroke="#000" stroke-width="1.6"/></svg>`,
};

L.terminal = {
  name: "Full terminal (TUI)",
  desc: "The whole app is a text user interface: a status line on top, boxed panes for conversations and the thread, a shell-style prompt as the composer and a function-key bar at the bottom for navigation, like classic file managers.",
  where: { nav: "Function-key bar along the bottom (F1–F11).", composer: "Prompt line above the key bar.", model: "Radio list at the bottom of the left pane, and shown in the prompt.", offline: "Status line, top (F12 toggles).", sync: "Status line, top.", settings: "F10 on the key bar." },
  css: `body { display: grid; grid-template-rows: 26px 1fr 40px 28px; font-family: var(--mono); }
.sl { display: flex; gap: 0; align-items: center; background: var(--acc); color: var(--onacc); font-weight: 700; }
.sl span { padding: 0 12px; border-right: 1px solid var(--onacc); }
.panes { display: grid; grid-template-columns: 300px 1fr; gap: 10px; padding: 14px 10px 6px; min-height: 0; }
.box { border: 1px solid var(--fg); position: relative; padding: 16px 12px 10px; min-height: 0; }
.box > .tt { position: absolute; top: -10px; left: 12px; background: var(--bg); padding: 0 6px; font-weight: 700; }
.ln { white-space: pre; overflow: hidden; text-overflow: ellipsis; padding: 2px 0; }
.ln.on { background: var(--fg); color: var(--bg); }
.tl { padding: 4px 0 10px; line-height: 1.5; }
.tl .who { font-weight: 700; }
.prompt { display: flex; align-items: center; gap: 10px; padding: 0 12px; border-top: 1px solid var(--fg); }
.cur { display: inline-block; width: 9px; height: 17px; background: var(--fg); vertical-align: -3px; }
.fk { display: grid; grid-template-columns: repeat(12, 1fr); }
.fk div { display: flex; align-items: center; white-space: nowrap; overflow: hidden; }
.fk b { color: var(--fg); padding: 0 4px; }
.fk span { background: var(--acc); color: var(--onacc); flex: 1; padding: 0 4px; height: 100%; display: flex; align-items: center; margin-right: 4px; }
.fk .on span { background: var(--fg); color: var(--bg); }`,
  html: () => `<div class="sl"><span>OMNEX 4.6.1</span><span>● ONLINE  [F12 = go offline]</span><span>● SYNCED</span><span>QUEUE 3</span><span>CLAUDE LIMIT RESETS 01:12:00</span></div>
<div class="panes"><div class="box"><span class="tt">[ chats ]</span>${CONVS.map(([t, , w], k) => `<div class="ln${k === 0 ? " on" : ""}">${k === 0 ? "▸" : " "} ${t.padEnd(24, " ")} ${w}</div>`).join("")}
<div class="ln" style="margin-top:14px">── model ──────────────</div><div class="ln">(•) claude-opus-5.5</div><div class="ln">( ) gpt-5</div><div class="ln">( ) ollama/llama3.3  local</div>
<div class="ln" style="margin-top:14px">── queue ──────────────</div>${QUEUE.map(([a, b]) => `<div class="ln">${a.padEnd(22, " ")} ${b}</div>`).join("")}</div>
<div class="box"><span class="tt">[ refactor-sync-engine · claude-opus-5.5 ]</span>${MSGS.map(([r, , t], k) => `<div class="tl"><span class="who">[09:1${k}] ${r === "u" ? "you" : "claude-opus-5.5"} ›</span> ${t}</div>`).join("")}<div class="tl" style="opacity:.75">[09:14] system › task #14 queued for 09:00 · fallback gpt-5</div></div></div>
<div class="prompt"><span>you@omnex [claude-opus-5.5] › draft the changelog<span class="cur"></span></span><span class="sp"></span><span>^A attach · ^T templates · ⏎ send</span></div>
<div class="fk">${NAV.map(([, , sh], k) => `<div class="${k === 1 ? "on" : ""}"><b>${k + 1}</b><span>${sh}</span></div>`).join("")}<div><b>12</b><span>Offline</span></div></div>`,
};

L.timeline = {
  name: "Vertical timeline",
  desc: "The conversation is drawn as a vertical timeline down the center: your messages branch to the left, answers to the right, each pinned to a time node. Navigation is an icon row in the top right, the chat index sits on the left and status cards sit on the right.",
  where: { nav: "Top right icon row with labels.", composer: "Floating pill at the bottom center.", model: "Inside the floating composer.", offline: "Right column, top card.", sync: "Right column, top card.", settings: "Top right icon row." },
  css: `.top { position: absolute; left: 24px; right: 24px; top: 14px; display: flex; align-items: center; justify-content: space-between; }
.top .nav .ni { width: 62px; }
.idx { position: absolute; left: 24px; top: 96px; width: 210px; bottom: 24px; display: flex; flex-direction: column; gap: 8px; }
.tline { position: absolute; left: 260px; right: 270px; top: 92px; bottom: 112px; overflow: hidden; display: flex; flex-direction: column; justify-content: flex-end; padding-top: 10px; }
.tline::before { content: ""; position: absolute; left: 50%; top: 0; bottom: 0; width: 2px; margin-left: -1px; background: var(--bd); }
.ev { position: relative; display: flex; margin-bottom: 14px; flex: none; }
.ev .node { position: absolute; left: 50%; top: 12px; width: 14px; height: 14px; margin-left: -7px; border-radius: 50%; background: var(--bg); border: 3px solid var(--acc); }
.ev .tm { position: absolute; left: 50%; top: -6px; transform: translateX(-50%); font-size: .75em; color: var(--mut); background: var(--bg); padding: 0 4px; }
.ev .bb { width: calc(50% - 26px); }
.ev .meta { margin-bottom: 4px; }
.ev.u { justify-content: flex-start; }
.ev.a { justify-content: flex-end; }
.ev.u .bb { background: var(--ub); color: var(--uf); }
.ev.a .bb { background: var(--ab); color: var(--af); }
.rcol { position: absolute; right: 24px; top: 96px; width: 226px; display: flex; flex-direction: column; gap: 12px; }
.rcol .pan { padding: 12px; display: flex; flex-direction: column; gap: 8px; }
.fcomp { position: absolute; left: 260px; right: 270px; bottom: 26px; border-radius: 999px; padding: 10px 12px 10px 22px; display: flex; align-items: center; gap: 8px; box-shadow: var(--sh); }
.fcomp .ta { padding: 0; flex: 1; }`,
  html: () => `<div class="top">${brand()}${nav("h stack", { short: 1 })}</div>
<aside class="idx"><div class="k">Today</div>${convs(3)}<div class="k">This week</div>${CONVS.slice(3).map(([t, m]) => `<div class="cv"><b>${t}</b><small>${m}</small></div>`).join("")}</aside>
<section class="tline">${MSGS.map(([r, w, t], k) => `<div class="ev ${r}"><span class="tm">09:1${k}</span><span class="node"></span><div class="bb"><div class="meta">${w}</div>${t}</div></div>`).join("")}</section>
<aside class="rcol"><div class="pan"><div class="k">Status</div>${offline()}${sync()}</div><div class="pan">${autoCard()}</div></aside>
<div class="fcomp comp"><span class="ta">Add to the timeline…</span><span class="btn">+ Attach</span><span class="btn">▤ Templates</span>${model()}<span class="btn send">Send ➤</span></div>`,
};

L.canvas = {
  name: "Infinite canvas / whiteboard",
  desc: "Messages are cards on an infinite canvas, joined by connectors, so you can branch a conversation and compare answers spatially. A floating tool palette on the left is the navigation, a layers panel on the right lists conversations and the composer floats at the bottom.",
  where: { nav: "Floating vertical tool palette, left.", composer: "Floating bar, bottom center.", model: "In the composer, and on each card's header.", offline: "Top bar, right.", sync: "Top bar, right.", settings: "Tool palette, near the bottom." },
  css: `body { background-image: radial-gradient(var(--grid, rgba(0,0,0,.18)) 1.2px, transparent 1.3px); background-size: 22px 22px; }
.top { position: absolute; left: 16px; right: 16px; top: 12px; display: flex; align-items: center; gap: 10px; padding: 8px 14px; }
.top .t { font-weight: 600; }
.tools { position: absolute; left: 16px; top: 76px; width: 156px; padding: 8px; }
.tools .ni { padding: 5px 8px; }
.cardm { position: absolute; padding: 10px 12px; background: var(--pan); border: var(--bw) solid var(--bd); border-radius: var(--r); box-shadow: var(--sh); line-height: 1.45; }
.cardm .meta { display: flex; justify-content: space-between; }
.cardm.u { background: var(--ub); color: var(--uf); border-color: var(--ub); }
.cardm.u .meta { color: inherit; opacity: .8; }
.lines { position: absolute; left: 0; top: 0; }
.layers { position: absolute; right: 16px; top: 76px; width: 220px; padding: 10px; display: flex; flex-direction: column; gap: 6px; }
.mini { position: absolute; right: 16px; bottom: 16px; width: 220px; height: 120px; padding: 8px; }
.mini i { position: absolute; background: var(--acc); opacity: .5; border-radius: 2px; }
.fc { position: absolute; left: 230px; right: 290px; bottom: 22px; box-shadow: var(--sh); }`,
  html: () => `<div class="top pan">${brand()}<span class="t">· Board: Sync engine refactor</span><span class="sp"></span>${auto()}${sync()}${offline()}</div>
<div class="tools pan"><div class="k" style="padding:2px 6px 6px">Tools</div>${nav()}</div>
<svg class="lines" width="1280" height="800"><g fill="none" stroke="var(--acc)" stroke-width="2" stroke-dasharray="6 5"><path d="M520 150 C 560 150, 560 140, 600 140"/><path d="M760 250 C 760 300, 450 280, 420 360"/><path d="M560 420 C 600 420, 600 400, 640 400"/><path d="M800 520 C 800 560, 820 560, 820 580"/></g></svg>
<div class="cardm u" style="left:220px;top:96px;width:300px"><div class="meta"><span>You</span><span>09:10</span></div>${MSGS[0][2]}</div>
<div class="cardm" style="left:600px;top:92px;width:330px"><div class="meta"><span>✦ Claude Opus 5.5</span><span>09:11</span></div>${MSGS[1][2]}</div>
<div class="cardm u" style="left:260px;top:362px;width:300px"><div class="meta"><span>You</span><span>09:12</span></div>${MSGS[2][2]}</div>
<div class="cardm" style="left:640px;top:350px;width:320px"><div class="meta"><span>✦ Claude Opus 5.5</span><span>09:13</span></div>${MSGS[3][2]}</div>
<div class="cardm" style="left:690px;top:580px;width:270px;border-style:dashed"><div class="meta"><span>⑂ Branch · GPT-5</span><span>09:14</span></div>Alternative: a five-bullet changelog for the release post.</div>
<div class="layers pan"><div class="k">Conversations</div>${convs(5)}</div>
<div class="mini pan"><div class="k">Minimap</div><i style="left:20px;top:40px;width:50px;height:18px"></i><i style="left:90px;top:38px;width:56px;height:22px"></i><i style="left:30px;top:74px;width:46px;height:16px"></i><i style="left:100px;top:72px;width:52px;height:18px"></i><i style="left:120px;top:98px;width:40px;height:12px"></i></div>
<div class="fc">${composer({ model: 1, ph: "Drop a new card…   type / for templates" })}</div>`,
};

L.kanban = {
  name: "Kanban board + chat drawer",
  desc: "Conversations and automation tasks are cards on a board with Active, Queued and Done columns, so work in progress is visible at a glance. The selected chat opens in a drawer on the right; destinations are a pill row under the top bar.",
  where: { nav: "Pill row under the top bar.", composer: "Bottom of the right-hand chat drawer.", model: "Drawer header, and a badge on every card.", offline: "Top bar, right.", sync: "Top bar, right.", settings: "Pill row, second to last." },
  css: `body { display: grid; grid-template-rows: 52px 46px 1fr; grid-template-columns: minmax(0, 1fr) 420px; }
.top { grid-column: 1 / -1; display: flex; align-items: center; gap: 10px; padding: 0 16px; border-bottom: var(--bw) solid var(--bd); background: var(--pan); }
.pills { grid-column: 1 / -1; display: flex; align-items: center; padding: 0 14px; }
.pills .nav { gap: 6px; }
.pills .ni { border: var(--bw) solid var(--bd); border-radius: 999px; padding: 4px 11px; background: var(--pan); }
.pills .ni.on { border-color: var(--acc); background: var(--acc); color: var(--onacc); }
.board { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; padding: 4px 14px 14px; min-height: 0; }
.colm { background: var(--pan2); border-radius: var(--r); padding: 10px; display: flex; flex-direction: column; gap: 8px; min-height: 0; overflow: hidden; }
.colm h4 { display: flex; justify-content: space-between; font-size: .95em; }
.kc { background: var(--pan); border: var(--bw) solid var(--bd); border-radius: calc(var(--r) * .8); padding: 9px 10px; box-shadow: var(--sh); }
.kc b { display: block; margin-bottom: 4px; }
.kc .tagm { display: inline-block; font-size: .78em; padding: 1px 7px; border-radius: 999px; background: var(--pan2); margin-right: 4px; }
.kc.sel { outline: 2px solid var(--acc); }
.drawer { grid-row: 3; grid-column: 2; border-left: var(--bw) solid var(--bd); background: var(--pan); min-height: 0; }`,
  html: () => {
    const kc = (t, m, w, extra = "", sel = "") => `<div class="kc ${sel}"><b>${t}</b><span class="tagm">${m}</span><span class="tagm">${w}</span>${extra}</div>`;
    return `<header class="top">${brand()}<span class="sp"></span>${auto()}${sync()}${offline()}</header>
<div class="pills">${nav("h", { short: 1 })}</div>
<section class="board"><div class="colm"><h4>Active chats <span class="mut">3</span></h4>${kc("Refactor sync engine", "Claude Opus 5.5", "2m", "", "sel")}${kc("Lisbon trip plan", "GPT-5", "1h")}${kc("Local RAG test", "Ollama llama3.3", "3h")}</div>
<div class="colm"><h4>Queued tasks <span class="mut">3</span></h4>${QUEUE.map(([a, b]) => kc(a, "Automation", b)).join("")}<div class="kc">${usage()}</div></div>
<div class="colm"><h4>Done <span class="mut">2</span></h4>${kc("Release notes 4.6", "Claude Opus 5.5", "Yest")}${kc("SQL index tuning", "GPT-5", "Mon")}</div></section>
<aside class="drawer chat">${chead(model())}${thread(4)}<div class="cwrap">${composer()}</div></aside>`;
  },
};

L.miller = {
  name: "Miller columns",
  desc: "Cascading columns read left to right like a file browser: destination, then project, then chat, then the thread. A breadcrumb bar across the top always shows the full path, and a status bar sits at the bottom.",
  where: { nav: "First column on the left, with › chevrons.", composer: "Bottom of the last column (thread).", model: "Thread header.", offline: "Breadcrumb bar, right.", sync: "Bottom status bar.", settings: "First column, second to last." },
  css: `body { display: grid; grid-template-rows: 46px 1fr 28px; grid-template-columns: 190px 180px 230px 1fr; }
.crumb { grid-column: 1 / -1; display: flex; align-items: center; gap: 10px; padding: 0 14px; border-bottom: var(--bw) solid var(--bd); background: var(--pan); }
.crumb .path { color: var(--mut); }
.crumb .path b { color: var(--fg); }
.c { border-right: var(--bw) solid var(--bd); padding: 10px 8px; display: flex; flex-direction: column; gap: 2px; min-height: 0; overflow: hidden; }
.c .ni::after, .c .pj::after { content: "›"; margin-left: auto; opacity: .6; }
.pj { display: flex; padding: 7px 10px; border-radius: calc(var(--r) * .7); }
.pj.on { background: var(--pan2); font-weight: 600; }
.main { min-height: 0; }
.status { grid-column: 1 / -1; display: flex; gap: 20px; align-items: center; padding: 0 14px; border-top: var(--bw) solid var(--bd); font-size: .82em; color: var(--mut); background: var(--pan); }
.status span { display: flex; gap: 6px; align-items: center; }`,
  html: () => `<div class="crumb">${brand(18)}<span class="path">AI Chat › Projects › Omnex 4.7 › <b>Refactor sync engine</b></span><span class="sp"></span>${offline()}</div>
<div class="c"><div class="k" style="padding:4px 10px">Omnex</div>${nav()}</div>
<div class="c"><div class="k" style="padding:4px 10px">Projects</div><div class="pj on">Omnex 4.7</div><div class="pj">Lisbon trip</div><div class="pj">Research</div><div class="pj">Grants</div><div class="pj">Home lab</div></div>
<div class="c"><div class="k" style="padding:4px 10px">Chats</div>${convs(6)}</div>
<main class="main chat">${chead(model())}${thread()}<div class="cwrap">${composer()}</div></main>
<footer class="status"><span><i class="dot"></i>Synced</span><span>⟳ 3 queued</span><span>Claude limit resets in 1h 12m</span><span class="sp"></span><span>6 chats · 5 projects</span></footer>`,
};

L.dashchat = {
  name: "Dashboard with chat sidebar",
  desc: "The main area is a dashboard of tiles (automation, usage, analytics, local models) and the chat lives in a docked sidebar, so the assistant is always one glance away from the numbers. Navigation is a single row along the top.",
  where: { nav: "Top row across the window.", composer: "Bottom of the chat sidebar.", model: "Chat sidebar header.", offline: "Dashboard header, right.", sync: "Dashboard header, right.", settings: "Top row, second to last." },
  css: `body { display: grid; grid-template-rows: 54px 1fr; grid-template-columns: 1fr 390px; }
body.flip { grid-template-columns: 390px 1fr; }
.top { grid-column: 1 / -1; display: flex; align-items: center; gap: 14px; padding: 0 16px; border-bottom: var(--bw) solid var(--bd); background: var(--pan); }
.top .nav { flex-direction: row; gap: 2px; }
.top .ni { padding: 5px 7px; font-size: .92em; }
.top .ni i { display: none; }
.dash { padding: 16px 18px; display: grid; grid-template-columns: repeat(3, 1fr); grid-template-rows: auto auto 1fr 1fr; gap: 12px; min-height: 0; }
.flip .dash { order: 2; }
.dh { grid-column: 1 / -1; display: flex; align-items: center; justify-content: space-between; }
.dh h2 { font-size: 20px; }
.tile { background: var(--pan); border: var(--bw) solid var(--bd); border-radius: var(--r); padding: 12px 14px; box-shadow: var(--sh); min-height: 0; overflow: hidden; }
.kpi .big { font-size: 30px; font-weight: 800; }
.span2 { grid-column: span 2; }
.side { border-left: var(--bw) solid var(--bd); background: var(--pan); min-height: 0; }
.flip .side { border-left: 0; border-right: var(--bw) solid var(--bd); order: 1; }
.side .sel { margin: 10px 14px 0; }
.gauge { display: flex; align-items: center; gap: 14px; }`,
  html: () => `<header class="top">${brand()}${nav()}</header>
<section class="dash"><div class="dh"><h2>Overview</h2><div class="chips">${auto()}${sync()}${offline()}</div></div>
<div class="tile kpi"><div class="k">Chats today</div><div class="big">42</div></div><div class="tile kpi"><div class="k">Tokens this week</div><div class="big">1.2M</div></div><div class="tile kpi"><div class="k">Tasks queued</div><div class="big">3</div></div>
<div class="tile span2">${autoCard()}</div>
<div class="tile"><div class="k">Usage limit</div><div class="gauge"><svg width="86" height="86" viewBox="0 0 36 36"><circle cx="18" cy="18" r="15" fill="none" stroke="var(--pan2)" stroke-width="4"/><circle cx="18" cy="18" r="15" fill="none" stroke="var(--acc)" stroke-width="4" stroke-dasharray="68 94" transform="rotate(-90 18 18)"/></svg><div><b style="font-size:20px">72%</b><br><small class="mut">resets in 1h 12m</small></div></div></div>
<div class="tile span2"><div class="k">Analytics · messages per day</div>${bars(96)}</div>
<div class="tile"><div class="k">Local models</div><div class="q"><span>llama3.3</span><span>● running</span></div><div class="q"><span>qwen2.5</span><span>idle</span></div></div></section>
<aside class="side chat">${chead(model(), "Assistant", "Refactor sync engine ▾")}${thread()}<div class="cwrap">${composer()}</div></aside>`,
};

L.searchtop = {
  name: "Composer on top, answers below",
  desc: "The composer is a big search-style box at the top of the page, with model toggles that send one prompt to several models at once. Answers arrive as side-by-side cards underneath; recent chats run along the bottom and navigation is a slim icon rail on the left.",
  where: { nav: "Slim icon rail with captions, left edge.", composer: "Large box at the top of the page.", model: "Toggle chips inside the top composer (multi-select).", offline: "Top right chips.", sync: "Top right chips.", settings: "Icon rail, near the bottom." },
  css: `body { display: grid; grid-template-columns: 78px 1fr; }
.rail { display: flex; flex-direction: column; padding: 14px 6px; gap: 2px; border-right: var(--bw) solid var(--bd); background: var(--pan); }
.rail .logo { display: flex; justify-content: center; margin-bottom: 10px; }
.main { padding: 22px 30px; display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.hi { display: flex; align-items: center; justify-content: space-between; }
.hi h2 { font-size: 22px; font-weight: 700; }
.big { border-radius: var(--r); padding: 16px 18px; border: 2px solid var(--acc); background: var(--pan); box-shadow: var(--sh); }
.big .ta { font-size: 1.2em; color: var(--fg); padding: 2px 2px 14px; }
.tog { display: inline-flex; gap: 6px; align-items: center; padding: 4px 10px; border-radius: 999px; background: var(--pan2); font-size: .88em; }
.tog.on { background: var(--acc); color: var(--onacc); }
.asked { align-self: flex-end; }
.answers { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; flex: 1; min-height: 0; }
.ans { background: var(--pan); border: var(--bw) solid var(--bd); border-radius: var(--r); padding: 14px; display: flex; flex-direction: column; gap: 8px; box-shadow: var(--sh); line-height: 1.5; overflow: hidden; }
.ans h4 { display: flex; align-items: center; gap: 8px; }
.ans .f { margin-top: auto; display: flex; justify-content: space-between; color: var(--mut); font-size: .85em; }
.rec { display: flex; gap: 8px; align-items: center; }
.rec .cv { border: var(--bw) solid var(--bd); background: var(--pan); flex: 1; }`,
  html: () => `<aside class="rail"><span class="logo">${hex(28, "var(--acc)", 3)}</span>${nav("stack", { short: 1 })}</aside>
<main class="main"><div class="hi"><h2>Ask once, compare every model</h2><div class="chips">${auto()}${sync()}${offline()}</div></div>
<div class="big"><div class="ta">Summarize what changed in the sync engine this week</div><div class="crow"><span class="btn">+ Attach</span><span class="btn">▤ Templates</span><span class="tog on"><i class="md"></i>Claude Opus 5.5 ✓</span><span class="tog on"><i class="md" style="background:#10a37f"></i>GPT-5 ✓</span><span class="tog"><i class="md" style="background:#8a8a8a"></i>Ollama llama3.3</span><span class="sp"></span><span class="btn send">Ask ➤</span></div></div>
<div class="msg u asked"><div class="bw"><div class="bb">${MSGS[0][2]}</div></div></div>
<div class="answers"><div class="ans"><h4><i class="md"></i>Claude Opus 5.5</h4><div>${MSGS[1][2]}</div><div class="f"><span>1.8 s</span><span>Continue →</span></div></div>
<div class="ans"><h4><i class="md" style="background:#10a37f"></i>GPT-5</h4><div>This week brought automatic merge-conflict resolution, offline retries with backoff and a backup of encrypted keys.</div><div class="f"><span>2.1 s</span><span>Continue →</span></div></div>
<div class="ans"><h4><i class="md" style="background:#8a8a8a"></i>Ollama llama3.3 · local</h4><div>Changes: CRDT merge for notes, retry logic for offline sync, encrypted key backup. Ran fully on this PC.</div><div class="f"><span>0.9 s</span><span>Continue →</span></div></div></div>
<div class="rec"><span class="k">Recent</span>${CONVS.slice(1, 5).map(([t, m]) => `<div class="cv"><b>${t}</b><small>${m}</small></div>`).join("")}</div></main>`,
};

L.hud = {
  name: "HUD with four corner panels",
  desc: "A heads-up display: the chat sits in a bracketed frame in the center and four corner panels surround it, each with one job (navigation, systems, automation, channels). Nothing scrolls away; every status is always on screen.",
  where: { nav: "Top-left corner panel.", composer: "Bottom of the center frame.", model: "Center frame header.", offline: "Top-right panel, large toggle.", sync: "Top-right panel.", settings: "Top-left panel list." },
  css: `.frame { position: absolute; left: 300px; right: 300px; top: 28px; bottom: 28px; display: flex; flex-direction: column; border: 1px solid var(--bd); }
.frame::before, .frame::after, .frame > .b1, .frame > .b2 { content: ""; position: absolute; width: 22px; height: 22px; border-color: var(--acc); border-style: solid; }
.frame::before { left: -2px; top: -2px; border-width: 3px 0 0 3px; }
.frame::after { right: -2px; top: -2px; border-width: 3px 3px 0 0; }
.frame > .b1 { left: -2px; bottom: -2px; border-width: 0 0 3px 3px; }
.frame > .b2 { right: -2px; bottom: -2px; border-width: 0 3px 3px 0; }
.hp { position: absolute; width: 262px; padding: 12px 14px; border: 1px solid var(--bd); background: var(--pan); }
.hp .k { color: var(--acc); margin-bottom: 6px; }
.tl { left: 20px; top: 28px; }
.tr { right: 20px; top: 28px; }
.bl { left: 20px; bottom: 28px; }
.br { right: 20px; bottom: 28px; }
.hp .ni { padding: 4px 8px; }
.bigsw { display: flex; align-items: center; justify-content: space-between; padding: 10px 12px; border: 1px solid var(--acc); margin-bottom: 8px; font-weight: 700; }
.bigsw .tg { width: 44px; height: 24px; border-radius: 12px; }
.bigsw .tg i { width: 20px; height: 20px; }
.count { font-size: 34px; font-weight: 700; font-family: var(--mono); color: var(--acc); }
.rowk { display: flex; justify-content: space-between; padding: 3px 0; }`,
  html: () => `<div class="hp tl"><div class="k">◤ Navigation</div>${nav()}</div>
<div class="hp tr"><div class="k">◥ Systems</div><div class="bigsw"><span>⏻ ONLINE</span><span class="tg"><i></i></span></div><div class="rowk"><span>Sync</span><span><i class="dot"></i> Synced</span></div><div class="rowk"><span>Server</span><span>self-hosted · 38 ms</span></div><div class="rowk"><span>Keys</span><span>encrypted</span></div></div>
<div class="hp bl"><div class="k">◣ Automation</div>${QUEUE.map(([a, b]) => `<div class="q"><span>${a}</span><span>${b}</span></div>`).join("")}<div class="rowk" style="margin-top:8px"><span>Claude limit resets in</span></div><div class="count">01:12:00</div></div>
<div class="hp br"><div class="k">◢ Channels</div>${convs(5)}</div>
<main class="frame chat"><span class="b1"></span><span class="b2"></span>${chead(model())}${thread()}<div class="cwrap">${composer()}</div></main>`,
};

L.newspaper = {
  name: "Newspaper front page",
  desc: "The screen reads like a broadsheet: a masthead with the date and status, a section bar for navigation, the current conversation as the lead story and other chats as side columns. The composer is a “letters to the editor” box at the foot of the lead column.",
  where: { nav: "Section bar under the masthead.", composer: "Foot of the lead (left) column.", model: "Kicker line above the lead headline, and the “Models” box on the right.", offline: "Masthead top line, right.", sync: "Masthead top line, right.", settings: "Section bar, second to last." },
  css: `body { padding: 14px 30px 16px; display: flex; flex-direction: column; }
.topline { display: flex; justify-content: space-between; align-items: center; font-size: .85em; border-bottom: 1px solid var(--fg); padding-bottom: 6px; }
.mast { text-align: center; padding: 6px 0 4px; }
.mast h1 { font-family: "Old English Text MT", "Times New Roman", serif; font-size: 52px; font-weight: 400; line-height: 1; }
.mast small { font-style: italic; color: var(--mut); }
.sec { border-top: 3px double var(--fg); border-bottom: 3px double var(--fg); padding: 4px 0; display: flex; justify-content: center; }
.sec .nav { flex-direction: row; gap: 0; }
.sec .ni { padding: 2px 10px; border-right: 1px solid var(--bd); border-radius: 0; text-transform: uppercase; font-size: .8em; letter-spacing: 1px; color: var(--fg); }
.sec .ni i { display: none; }
.sec .ni.on { background: var(--fg); color: var(--bg); }
.cols { display: grid; grid-template-columns: 2.1fr 1fr 1fr; gap: 24px; flex: 1; min-height: 0; padding-top: 12px; }
.cols > div { min-height: 0; overflow: hidden; display: flex; flex-direction: column; }
.cols > div + div { border-left: 1px solid var(--bd); padding-left: 20px; }
.kick { font-size: .78em; letter-spacing: 1.5px; text-transform: uppercase; font-weight: 700; display: flex; gap: 8px; align-items: center; }
.lead h2 { font-size: 34px; line-height: 1.05; margin: 4px 0 8px; }
.para { column-count: 2; column-gap: 18px; line-height: 1.5; text-align: justify; flex: none; }
.para p { margin-bottom: 8px; }
.para p b { font-variant: small-caps; }
.para p:first-child::first-letter { float: left; font-size: 44px; line-height: .9; padding-right: 6px; font-weight: 700; }
.fig { border-top: 1px solid var(--fg); padding-top: 6px; margin-top: 6px; flex: 1; min-height: 90px; display: flex; flex-direction: column; }
.fig .bars { flex: 1; height: auto !important; }
.fig .bars i { background: var(--fg); opacity: .75; }
.letters { border: 1px solid var(--fg); padding: 8px 10px; margin-top: 8px; }
.side h3 { font-size: 15px; border-bottom: 1px solid var(--fg); padding-bottom: 3px; margin-bottom: 6px; }
.side .cv { border-bottom: 1px dotted var(--bd); border-radius: 0; padding: 6px 0; }
.side .cv.on { background: none; }
.side .mmenu { background: none; border: 1px solid var(--fg); border-radius: 0; margin-top: 10px; }`,
  html: () => `<div class="topline"><span>Vol. 4 · No. 6.1 · Friday, November 27, 2026</span><span class="chips">${sync()}${offline()}</span></div>
<div class="mast"><h1>The Omnex Dispatch</h1><small>Every AI. One destination.</small></div>
<div class="sec">${nav()}</div>
<div class="cols"><div class="lead"><div class="kick">AI Chat · Lead story · ${model()}</div><h2>Refactor sync engine</h2>
<div class="para">${MSGS.map(([r, w, t]) => `<p><b>${w}:</b> ${t}</p>`).join("")}<p><b>Desk note:</b> the changelog draft will run in tomorrow's edition at 9:00 AM.</p></div>
<div class="fig"><div class="kick">Chart · sync retries per day, this week</div>${bars(70)}</div><div class="letters">${composer({ ph: "Letters to the editor: write to Claude Opus 5.5…" })}</div></div>
<div class="side"><h3>Other conversations</h3>${convs(6)}</div>
<div class="side"><h3>Automation desk</h3>${autoCard()}<h3 style="margin-top:12px">Models</h3>${modelMenu()}</div></div>`,
};

L.retroos = {
  name: "Retro desktop with windows",
  desc: "Omnex as a whole desktop operating system: the chat is a window with a menu bar, the start menu is the navigation, a second small window shows the task scheduler and the system tray carries online, sync and queue status.",
  where: { nav: "Start menu, bottom left (plus desktop icons).", composer: "Bottom of the chat window.", model: "Drop-down in the chat window toolbar.", offline: "Toolbar check box, and the system tray.", sync: "System tray, bottom right.", settings: "Start menu, near the bottom." },
  css: `.bev { border: 2px solid; border-color: #fff #404040 #404040 #fff; box-shadow: inset -1px -1px #808080, inset 1px 1px #dfdfdf; background: var(--pan); }
.ins { border: 2px solid; border-color: #808080 #fff #fff #808080; box-shadow: inset 1px 1px #404040; background: #fff; }
.icons { position: absolute; left: 14px; top: 14px; display: flex; flex-direction: column; gap: 16px; }
.ico { width: 76px; text-align: center; color: #fff; font-size: 12px; }
.ico i { display: block; font-size: 30px; line-height: 38px; }
.win { position: absolute; display: flex; flex-direction: column; padding: 3px; }
.wt { background: linear-gradient(90deg, var(--acc), #1084d0); color: #fff; font-weight: 700; padding: 3px 6px; display: flex; align-items: center; gap: 6px; }
.wt .x { margin-left: auto; display: flex; gap: 2px; }
.wt .x span { width: 18px; height: 16px; background: var(--pan); color: #000; font-size: 11px; display: grid; place-items: center; border: 1px solid; border-color: #fff #404040 #404040 #fff; }
.mb { display: flex; gap: 14px; padding: 3px 6px; }
.tb { display: flex; gap: 6px; align-items: center; padding: 4px 6px; border-top: 1px solid #808080; }
.wb { flex: 1; display: grid; grid-template-columns: 200px 1fr; gap: 6px; padding: 6px; min-height: 0; }
.wb .ins { overflow: hidden; }
.wb .cv { border-radius: 0; padding: 4px 6px; }
.wb .cv.on { background: var(--acc); color: #fff; }
.wb .cv.on small { color: #ddd; }
.thread { padding: 10px; gap: 8px; }
.msg.a .av { background: var(--acc); }
.btn { border-radius: 0; border: 2px solid; border-color: #fff #404040 #404040 #fff; background: var(--pan); color: #000; }
.comp { border-radius: 0; margin: 0 6px 6px; }
.sel { display: inline-flex; gap: 6px; align-items: center; background: #fff; border: 2px solid; border-color: #808080 #fff #fff #808080; padding: 1px 4px; }
.task { position: absolute; left: 0; right: 0; bottom: 0; height: 34px; display: flex; align-items: center; gap: 6px; padding: 2px 4px; }
.start { font-weight: 800; display: flex; gap: 6px; align-items: center; padding: 3px 8px; }
.tray { margin-left: auto; display: flex; gap: 12px; align-items: center; padding: 3px 10px; }
.sm { position: absolute; left: 2px; bottom: 34px; width: 240px; display: flex; }
.sm .band { width: 30px; background: linear-gradient(0deg, var(--acc), #1084d0); color: #fff; writing-mode: vertical-rl; transform: rotate(180deg); font-weight: 800; font-size: 18px; padding: 8px 4px; }
.sm .nav { flex: 1; padding: 4px; }
.sm .ni { color: #000; border-radius: 0; padding: 5px 8px; }
.sm .ni.on { background: var(--acc); color: #fff; }`,
  html: () => `<div class="icons"><div class="ico"><i>▣</i>Projects</div><div class="ico"><i>▤</i>Storage</div><div class="ico"><i>⬢</i>Local Models</div><div class="ico"><i>▥</i>Analytics</div></div>
<div class="win bev" style="left:260px;top:18px;width:740px;height:700px"><div class="wt">${hex(14, "#fff", 4)} AI Chat · Omnex<span class="x"><span>_</span><span>□</span><span>✕</span></span></div>
<div class="mb"><span><u style="text-decoration:underline">F</u>ile</span><span><u style="text-decoration:underline">E</u>dit</span><span><u style="text-decoration:underline">V</u>iew</span><span><u style="text-decoration:underline">M</u>odel</span><span><u style="text-decoration:underline">H</u>elp</span></div>
<div class="tb">Model: <span class="sel"><i class="md"></i>Claude Opus 5.5 ▾</span><span class="btn">☑ Online</span><span class="sp"></span>⟳ 3 queued</div>
<div class="wb"><div class="ins">${convs(6)}</div><div class="ins chat">${thread()}</div></div>${composer()}</div>
<div class="win bev" style="left:1012px;top:18px;width:256px;height:250px"><div class="wt">⟳ Task Scheduler<span class="x"><span>✕</span></span></div><div style="padding:8px">${autoCard()}</div></div>
<div class="sm bev"><div class="band">Omnex 95</div>${nav()}</div>
<div class="task bev"><span class="start bev">${hex(14, "var(--acc)", 4)} Start</span><span class="btn">AI Chat · Omnex</span><span class="btn">Task Scheduler</span><span class="tray ins" style="background:var(--pan)">● Online  <i class="dot"></i> Synced  ⟳3  9:14 AM</span></div>`,
};

L.metro = {
  name: "Live tiles + chat",
  desc: "Navigation is a wall of live tiles on the left: each destination is a tile sized by importance, and some tiles show live data (queue, usage, sync). The right side is a two-pane chat with its own conversation list.",
  where: { nav: "Tile grid, left 45% of the window.", composer: "Bottom of the right chat pane.", model: "Chat header.", offline: "Top bar, right.", sync: "Top bar, right, and on the Storage tile.", settings: "Tile in the bottom row." },
  css: `body { display: grid; grid-template-columns: 560px 1fr; grid-template-rows: 64px 1fr; }
.top { grid-column: 1 / -1; display: flex; align-items: center; gap: 10px; padding: 0 22px; }
.top .brand { font-size: 22px; }
.tiles { padding: 0 18px 18px 22px; display: grid; grid-template-columns: repeat(4, 1fr); grid-auto-rows: 1fr; gap: 8px; min-height: 0; }
.tile { padding: 12px; display: flex; flex-direction: column; justify-content: space-between; color: #fff; position: relative; overflow: hidden; border-radius: var(--r); }
.tile i { font-size: 30px; line-height: 1; }
.tile b { font-size: 14px; }
.tile .live { font-size: 12px; opacity: .92; }
.w2 { grid-column: span 2; }
.tile.on { outline: 3px solid var(--fg); outline-offset: -3px; }
.right { display: grid; grid-template-columns: 220px 1fr; border-left: var(--bw) solid var(--bd); min-height: 0; margin-bottom: 18px; margin-right: 18px; background: var(--pan); border-radius: var(--r); }
.right .list { padding: 12px 8px; border-right: var(--bw) solid var(--bd); display: flex; flex-direction: column; gap: 8px; }
.right .chat { min-height: 0; }`,
  html: (d) => {
    const C = d.tiles || ["#0078d7", "#e81123", "#00a300", "#ff8c00", "#6b2fbb", "#00aba9", "#d13438", "#2d7d9a", "#486860", "#5c2d91", "#ca5010"];
    const live = { 0: "4 projects · 42 chats today", 1: "Refactor sync engine", 2: "3 unread", 4: "3 queued · next 9:00 AM", 7: "Tokens ▲ 12%", 8: "● Synced · 2.1 GB" };
    const wide = new Set([0, 1, 4, 7]);
    return `<header class="top">${brand()}<span class="sp"></span>${auto()}${sync()}${offline()}</header>
<section class="tiles">${NAV.map(([l, i], k) => `<div class="tile${wide.has(k) ? " w2" : ""}${k === 1 ? " on" : ""}" style="background:${C[k]}"><i>${i}</i><div>${live[k] ? `<div class="live">${live[k]}</div>` : ""}<b>${l}</b></div></div>`).join("")}</section>
<section class="right"><div class="list">${search()}${convs(5)}</div><main class="chat">${chead(model())}${thread()}<div class="cwrap">${composer()}</div></main></section>`;
  },
};

L.bottompanel = {
  name: "IDE layout with bottom panel",
  desc: "Laid out like a code editor: open chats are editor tabs, conversations sit in an explorer on the left and a bottom panel holds the navigation as panel tabs with live automation output. A colored status bar at the very bottom carries sync, online and model.",
  where: { nav: "Bottom panel tabs (OVERVIEW · AI CHAT · …).", composer: "Inline at the end of the thread.", model: "Top center of the menu bar, and the status bar.", offline: "Status bar, bottom.", sync: "Status bar, bottom left.", settings: "Bottom panel tab, and a gear at the right of the status bar." },
  css: `body { display: grid; grid-template-rows: 34px 1fr 214px 24px; grid-template-columns: 240px 1fr; }
.menu { grid-column: 1 / -1; display: flex; align-items: center; gap: 16px; padding: 0 12px; background: var(--pan); border-bottom: var(--bw) solid var(--bd); font-size: .9em; }
.menu .center { margin: 0 auto; }
.exp { background: var(--pan); border-right: var(--bw) solid var(--bd); padding: 8px 6px; display: flex; flex-direction: column; gap: 4px; min-height: 0; }
.ed { display: flex; flex-direction: column; min-height: 0; }
.etabs { display: flex; background: var(--pan); border-bottom: var(--bw) solid var(--bd); }
.etabs span { padding: 7px 14px; border-right: var(--bw) solid var(--bd); color: var(--mut); white-space: nowrap; }
.etabs span.on { background: var(--bg); color: var(--fg); border-top: 2px solid var(--acc); }
.ed .thread { padding: 12px 20px; gap: 10px; }
.ed .cwrap { padding: 0 20px 10px; }
.panel { grid-column: 1 / -1; border-top: var(--bw) solid var(--bd); display: flex; flex-direction: column; background: var(--bg); min-height: 0; }
.ptabs .nav { flex-direction: row; gap: 0; padding: 0 8px; }
.ptabs .ni { border-radius: 0; text-transform: uppercase; font-size: .78em; letter-spacing: .8px; padding: 8px 10px; }
.ptabs .ni i { display: none; }
.ptabs .ni.on { background: none; color: var(--fg); border-bottom: 2px solid var(--acc); }
.pbody { flex: 1; display: grid; grid-template-columns: 1.4fr 1fr; gap: 20px; padding: 8px 18px; font-family: var(--mono); font-size: .9em; min-height: 0; overflow: hidden; }
.pbody .q { border-bottom: 0; padding: 2px 0; }
.status { grid-column: 1 / -1; background: var(--acc); color: var(--onacc); display: flex; align-items: center; gap: 18px; padding: 0 10px; font-size: .85em; }`,
  html: () => `<div class="menu">${brand(16)}<span>File</span><span>Edit</span><span>View</span><span>Chat</span><span>Help</span><span class="center">${model()}</span><span>⚙</span></div>
<aside class="exp"><div class="k" style="padding:4px 8px">Conversations</div>${convs(6)}<div class="k" style="padding:8px 8px 0">Projects</div><div class="cv"><b>▸ Omnex 4.7</b></div><div class="cv"><b>▸ Research</b></div></aside>
<main class="ed"><div class="etabs"><span class="on">✦ Refactor sync engine</span><span>Lisbon trip plan</span><span>Local RAG test</span></div>${thread()}<div class="cwrap">${composer()}</div></main>
<section class="panel"><div class="ptabs">${nav()}</div><div class="pbody"><div><div class="k">Automation output</div><div>[09:14:02] task #14 queued · post changelog · 09:00</div><div>[09:14:02] fallback model: gpt-5</div><div>[02:00:00] task #15 nightly backup · scheduled</div><div>[07:30:00] task #16 summarize inbox · scheduled</div></div><div>${usage()}</div></div></section>
<footer class="status"><span>● Synced</span><span>⏻ Online</span><span>✦ Claude Opus 5.5</span><span>⟳ 3 queued</span><span>limit 1h 12m</span><span class="sp"></span><span>⚙</span></footer>`,
};

L.ribbon = {
  name: "Ribbon toolbar",
  desc: "An office-suite ribbon: destinations are ribbon tabs and the active tab shows big grouped buttons for the most common actions (new chat, attach, model, go offline, queue). Below it, a two-pane chat and a status bar.",
  where: { nav: "Ribbon tabs across the top.", composer: "Bottom of the thread.", model: "Large ribbon drop-down in the “Model” group.", offline: "Big ribbon button in the “Connection” group.", sync: "Title bar, right, and the status bar.", settings: "Ribbon tab, second to last." },
  css: `body { display: grid; grid-template-rows: 32px 34px 96px 1fr 26px; grid-template-columns: 250px 1fr; }
.title { grid-column: 1 / -1; display: flex; align-items: center; gap: 10px; padding: 0 12px; background: var(--acc); color: var(--onacc); font-size: .9em; }
.title .c { margin: 0 auto; }
.title .chip { background: transparent; color: var(--onacc); border-color: rgba(255,255,255,.5); }
.rtabs { grid-column: 1 / -1; display: flex; align-items: flex-end; padding: 0 8px; background: var(--acc); }
.rtabs .nav { flex-direction: row; gap: 0; }
.rtabs .ni { color: var(--onacc); border-radius: 4px 4px 0 0; padding: 7px 10px; font-size: .9em; }
.rtabs .ni i { display: none; }
.rtabs .ni.on { background: var(--pan); color: var(--acc); font-weight: 700; }
.rbody { grid-column: 1 / -1; display: flex; padding: 6px 8px 4px; background: var(--pan); border-bottom: var(--bw) solid var(--bd); }
.grp { display: flex; flex-direction: column; padding: 0 12px; border-right: 1px solid var(--bd); }
.grp .gb { display: flex; gap: 6px; flex: 1; align-items: flex-start; }
.grp .gl { text-align: center; font-size: .75em; color: var(--mut); }
.bigb { display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 4px 8px; font-size: .85em; border-radius: 4px; }
.bigb i { font-size: 24px; line-height: 30px; }
.bigb.hot { background: var(--pan2); }
.smb { display: flex; flex-direction: column; gap: 3px; font-size: .85em; }
.list { padding: 12px 8px; border-right: var(--bw) solid var(--bd); display: flex; flex-direction: column; gap: 8px; }
.main { min-height: 0; }
.status { grid-column: 1 / -1; display: flex; align-items: center; gap: 18px; padding: 0 12px; background: var(--pan); border-top: var(--bw) solid var(--bd); font-size: .82em; color: var(--mut); }`,
  html: () => `<div class="title">${hex(16, "currentColor", 3.6)}<span>⎌ ↻</span><span class="c">Refactor sync engine · Omnex</span>${sync()}</div>
<div class="rtabs">${nav()}</div>
<div class="rbody"><div class="grp"><div class="gb"><div class="bigb hot"><i>✎</i>New chat</div><div class="smb"><span>+ Attach file</span><span>▤ Templates</span><span>⑂ Branch</span></div></div><div class="gl">Chat</div></div>
<div class="grp"><div class="gb"><div class="bigb"><i>✦</i>Claude Opus 5.5 ▾</div><div class="smb"><span>GPT-5</span><span>Ollama llama3.3</span><span>Compare…</span></div></div><div class="gl">Model</div></div>
<div class="grp"><div class="gb"><div class="bigb hot"><i>⏻</i>Go offline</div><div class="bigb"><i>⟲</i>Sync now</div></div><div class="gl">Connection</div></div>
<div class="grp"><div class="gb"><div class="bigb"><i>⟳</i>Queue (3)</div><div class="smb"><span>Schedule…</span><span>Limit: 1h 12m</span><span>Fallback: GPT-5</span></div></div><div class="gl">Automation</div></div></div>
<section class="list">${search()}${convs(6)}</section>
<main class="main chat">${thread()}<div class="cwrap">${composer()}</div></main>
<footer class="status"><span>● Synced</span><span>Online</span><span>3 tasks queued</span><span class="sp"></span><span>100%</span></footer>`,
};

L.zen = {
  name: "Zen single column",
  desc: "Almost nothing but the conversation: one narrow, generously spaced column in the center. Navigation is a column of dots on the right edge with faint labels, earlier chats are a quiet list on the left and all status lives in one ticker line at the bottom.",
  where: { nav: "Dot column on the right edge.", composer: "Bottom of the center column, underline style.", model: "Composer row.", offline: "Bottom ticker line.", sync: "Bottom ticker line.", settings: "Dot column, second to last." },
  css: `.br { position: absolute; left: 34px; top: 28px; opacity: .8; }
.col { position: absolute; left: 50%; transform: translateX(-50%); top: 70px; bottom: 64px; width: 620px; display: flex; flex-direction: column; }
.col .thread { gap: 26px; padding: 10px 0; }
.col .msg.a .bb { background: none; padding: 0; }
.col .msg .av { display: none; }
.col .bw { max-width: 90%; }
.zc { border-bottom: 2px solid var(--fg); padding: 8px 0; display: flex; align-items: center; gap: 8px; }
.zc .ta { flex: 1; padding: 0; }
.zc .btn { background: none; border: 0; color: var(--mut); }
.zc .send { color: var(--acc); background: none; }
.prev { position: absolute; left: 34px; top: 140px; width: 190px; }
.prev .cv { padding: 6px 0; color: var(--mut); }
.prev .cv.on { background: none; color: var(--fg); }
.prev .cv small { display: none; }
.dots { position: absolute; right: 34px; top: 50%; transform: translateY(-50%); display: flex; flex-direction: column; gap: 10px; align-items: flex-end; }
.dots .ni { padding: 0; background: none; color: var(--mut); gap: 12px; font-size: .85em; flex-direction: row-reverse; }
.dots .ni i { width: 10px; height: 10px; border-radius: 50%; border: 1.5px solid var(--mut); font-size: 0; }
.dots .ni.on { background: none; color: var(--fg); }
.dots .ni.on i { background: var(--acc); border-color: var(--acc); }
.tick { position: absolute; left: 0; right: 0; bottom: 0; height: 40px; display: flex; justify-content: center; gap: 30px; align-items: center; font-size: .85em; color: var(--mut); border-top: 1px solid var(--bd); }
.tick span { display: flex; gap: 6px; align-items: center; }`,
  html: () => `<div class="br">${brand(18)}</div>
<aside class="prev"><div class="k" style="margin-bottom:6px">Earlier</div>${convs(6)}</aside>
<main class="col chat">${thread()}<div class="zc"><span class="ta">Continue the thought…</span><span class="btn">+ Attach</span><span class="btn">▤ Templates</span>${model()}<span class="btn send">Send ➤</span></div></main>
${nav("dots")}
<div class="tick"><span><i class="dot"></i>Synced</span><span><span class="tg"><i></i></span>Online</span><span>⟳ 3 tasks queued</span><span>Claude limit resets in 1h 12m</span></div>`,
};

L.islands = {
  name: "Floating islands",
  desc: "Every part of the interface is a separate floating island over a full-bleed background: brand, navigation pill, status pill, conversations, thread, automation and composer. The islands can be dragged and docked anywhere (assumption for the real build).",
  where: { nav: "Floating pill, top center.", composer: "Floating island, bottom center.", model: "Right island (model list) and the composer.", offline: "Status island, top right.", sync: "Status island, top right.", settings: "Navigation pill." },
  css: `.is { position: absolute; background: var(--pan); border: var(--bw) solid var(--bd); border-radius: var(--r); box-shadow: var(--sh); backdrop-filter: blur(16px); }
.ib { left: 20px; top: 18px; padding: 10px 16px; }
.inav { left: 50%; transform: translateX(-50%); top: 16px; padding: 5px; border-radius: 999px; }
.inav .ni { padding: 5px 9px; border-radius: 999px; gap: 5px; font-size: .88em; }
.inav .ni i { display: none; }
.ist { right: 20px; top: 18px; padding: 6px; display: flex; gap: 6px; border-radius: 999px; }
.ist .chip { border: 0; }
.icv { left: 20px; top: 84px; bottom: 20px; width: 240px; padding: 12px 10px; display: flex; flex-direction: column; gap: 8px; }
.ith { left: 280px; right: 280px; top: 84px; bottom: 132px; }
.iau { right: 20px; top: 84px; width: 240px; padding: 12px; display: flex; flex-direction: column; gap: 10px; }
.ico { left: 280px; right: 280px; bottom: 22px; padding: 0; }
.ico .comp { background: transparent; border: 0; }`,
  html: () => `<div class="is ib">${brand()}</div><div class="is inav">${nav("h", { short: 1 })}</div><div class="is ist">${sync()}${offline()}</div>
<div class="is icv">${search()}<div class="k">Chats</div>${convs(6)}</div>
<main class="is ith chat">${chead(model())}${thread()}</main>
<div class="is iau"><div class="k">Model</div>${modelMenu()}${autoCard()}</div>
<div class="is ico">${composer({ model: 1 })}</div>`,
};

L.sidecomposer = {
  name: "Side composer panel",
  desc: "The composer is promoted to a full-height panel on the right, with the model, templates, attachments and parameters laid out like a studio. The thread reads on the left with open chats as tabs above it; navigation is a captioned icon rail.",
  where: { nav: "Captioned icon rail, far left.", composer: "Full-height panel on the right.", model: "Top of the right composer panel.", offline: "Bottom status bar.", sync: "Bottom status bar.", settings: "Icon rail, near the bottom." },
  css: `body { display: grid; grid-template-columns: 74px 1fr 380px; grid-template-rows: 1fr 26px; }
.rail { display: flex; flex-direction: column; padding: 12px 5px; gap: 1px; background: var(--pan2); border-right: var(--bw) solid var(--bd); }
.rail .logo { display: flex; justify-content: center; margin-bottom: 8px; }
.main { min-height: 0; }
.ctabs { display: flex; flex-direction: row; gap: 4px; padding: 10px 12px 0; border-bottom: var(--bw) solid var(--bd); }
.ctabs .cv { border: var(--bw) solid var(--bd); border-bottom: 0; border-radius: var(--r) var(--r) 0 0; padding: 6px 12px; background: var(--pan); }
.ctabs .cv.on { background: var(--acc); color: var(--onacc); border-color: var(--acc); }
.ctabs .cv.on small { color: inherit; opacity: .8; }
.side { border-left: var(--bw) solid var(--bd); background: var(--pan); padding: 16px; display: flex; flex-direction: column; gap: 10px; min-height: 0; }
.side h3 { font-size: 16px; }
.tpl { display: flex; flex-wrap: wrap; gap: 6px; }
.tpl span { padding: 4px 10px; border-radius: 999px; border: var(--bw) solid var(--bd); background: var(--pan2); font-size: .85em; }
.big { flex: 1; border: var(--bw) solid var(--acc); border-radius: var(--r); padding: 12px; background: var(--bg); line-height: 1.5; min-height: 0; }
.drop { border: 1.5px dashed var(--bd); border-radius: var(--r); padding: 10px; text-align: center; color: var(--mut); font-size: .9em; }
.slider { display: flex; align-items: center; gap: 10px; font-size: .85em; }
.slider .bar { flex: 1; }
.sendbig { padding: 11px; text-align: center; border-radius: var(--r); background: var(--acc); color: var(--onacc); font-weight: 700; font-size: 1.05em; }
.status { grid-column: 1 / -1; display: flex; align-items: center; gap: 18px; padding: 0 12px; border-top: var(--bw) solid var(--bd); font-size: .82em; color: var(--mut); background: var(--pan); }
.status span { display: flex; gap: 6px; align-items: center; }`,
  html: () => `<aside class="rail"><span class="logo">${hex(26, "var(--acc)", 3)}</span>${nav("stack", { short: 1 })}</aside>
<main class="main chat">${convs(4, "ctabs")}${thread()}</main>
<aside class="side"><h3>Compose</h3><div class="k">Model</div>${modelMenu()}<div class="k">Templates</div><div class="tpl"><span>Changelog</span><span>Summarize</span><span>Code review</span><span>Email reply</span></div>
<div class="big">Draft the 4.6.2 changelog from this week's merged work. Keep it under 120 words and group by Sync, Security and UI.</div>
<div class="drop">+ Attach files (drop here) · sync-notes.md attached</div><div class="slider">Creativity<div class="bar"><i style="width:35%"></i></div>0.35</div><div class="sendbig">Send ➤</div></aside>
<footer class="status"><span><i class="dot"></i>Synced</span><span><span class="tg"><i></i></span>Online</span><span>⟳ 3 queued</span><span>Claude limit resets in 1h 12m</span></footer>`,
};

L.spines = {
  name: "Vertical spines + ticker",
  desc: "Destinations are tall vertical spines along the left, read like books on a shelf; the active spine is pulled forward. A ticker across the top streams status, and the rest is a conversation list beside the thread.",
  where: { nav: "Vertical spines, left third.", composer: "Bottom of the thread.", model: "Chat header.", offline: "Top ticker, right end switch.", sync: "Top ticker, left.", settings: "Spine, second from the right." },
  css: `body { display: grid; grid-template-columns: auto 1fr; grid-template-rows: 36px 1fr; }
.tick { grid-column: 1 / -1; display: flex; align-items: center; gap: 22px; padding: 0 16px; background: var(--acc); color: var(--onacc); font-size: .85em; letter-spacing: 1.2px; text-transform: uppercase; white-space: nowrap; overflow: hidden; }
.tick .chip { text-transform: none; letter-spacing: 0; }
.shelf { display: flex; gap: 5px; padding: 14px 12px 14px 14px; align-items: stretch; border-right: var(--bw) solid var(--bd); }
.shelf .ni { writing-mode: vertical-rl; transform: rotate(180deg); width: 34px; justify-content: space-between; padding: 14px 0; border-radius: 4px; font-weight: 600; color: var(--sf, #fff); letter-spacing: 1px; }
.shelf .ni i { transform: rotate(90deg); }
.shelf .ni.on { width: 48px; color: var(--onacc); box-shadow: 0 0 0 2px var(--fg); }
.main { display: grid; grid-template-columns: 230px 1fr; min-height: 0; }
.list { padding: 14px 10px; border-right: var(--bw) solid var(--bd); display: flex; flex-direction: column; gap: 8px; }
.main .chat { min-height: 0; }`,
  html: (d) => {
    const S = d.spines || ["#7a2e2e", "#c9a14a", "#2f4f3a", "#26405e", "#6b4b2e", "#5c2f4f", "#3c5a5a", "#7a5a2a", "#40404a", "#5a3a2a", "#2e4a6b"];
    return `<div class="tick">${hex(16, "currentColor", 3.6)} <b>Omnex</b><span>● Synced</span><span>·</span><span>3 tasks queued</span><span>·</span><span>Claude limit resets in 1h 12m</span><span>·</span><span>What's new: 4.6.1 self-hosted server</span><span class="sp"></span>${offline()}</div>
<div class="shelf">${NAV.map(([l, i], k) => `<a class="ni${k === 1 ? " on" : ""}" style="background:${k === 1 ? "var(--acc)" : S[k]}"><i>${i}</i><span>${l}</span></a>`).join("")}</div>
<div class="main"><section class="list">${search()}${convs(6)}</section><main class="chat">${chead(model())}${thread()}<div class="cwrap">${composer()}</div></main></div>`;
  },
};

const QA = [
  ["Claude Opus 5.5", "#d97757", "Three changes: conflict-free merges for notes, offline retry with backoff, encrypted key backup.", "Offline retry: edits made without a connection are never lost."],
  ["GPT-5", "#10a37f", "This week: automatic merge-conflict resolution, offline retries and a backup of encrypted keys.", "The conflict-free merges. They remove most manual fixes."],
  ["Ollama llama3.3 · local", "#8a8a8a", "CRDT merge for notes, retry logic when offline, encrypted key backup. Ran on this PC in 0.9 s.", "Encrypted key backup, since a lost key means lost access."],
  ["Gemini", "#5b8cff", "Summary: merges no longer conflict, sync retries offline, and keys are now backed up encrypted.", "Offline retry, for day-to-day reliability."],
];
L.quad = {
  name: "Quad multi-model grid",
  desc: "Four chat panes in a 2×2 grid, one per model, all answering the same prompt so you can compare them live. One shared composer along the bottom sends to all four; navigation is a compact text row on top and status sits in the left column.",
  where: { nav: "Compact text row along the top.", composer: "Shared bar along the bottom (sends to all four).", model: "Each pane header has its own picker.", offline: "Left column, bottom.", sync: "Left column, bottom.", settings: "Top row, second to last." },
  css: `body { display: grid; grid-template-rows: 46px 1fr 96px; grid-template-columns: 210px 1fr; }
.top { grid-column: 1 / -1; display: flex; align-items: center; gap: 14px; padding: 0 14px; border-bottom: var(--bw) solid var(--bd); }
.top .nav { flex-direction: row; gap: 0; }
.top .ni { padding: 5px 6px; font-size: .86em; }
.top .ni i { display: none; }
.left { grid-row: 2 / -1; border-right: var(--bw) solid var(--bd); padding: 12px 8px; display: flex; flex-direction: column; gap: 8px; }
.left .foot { margin-top: auto; display: flex; flex-direction: column; gap: 6px; }
.grid { display: grid; grid-template-columns: 1fr 1fr; grid-template-rows: 1fr 1fr; gap: 8px; padding: 8px; min-height: 0; }
.qp { border: var(--bw) solid var(--bd); border-radius: var(--r); display: flex; flex-direction: column; min-height: 0; overflow: hidden; background: var(--pan); }
.qp .chead { padding: 8px 12px; }
.qp .thread { padding: 10px 12px; gap: 8px; }
.qp .bw { max-width: 88%; }
.bot { padding: 0 8px 10px; }`,
  html: () => `<header class="top">${brand(18)}${nav()}</header>
<aside class="left"><div class="k">Chats</div>${convs(6)}<div class="foot">${auto()}${offline()}${sync()}</div></aside>
<section class="grid">${QA.map(([m, c, t, t2]) => `<div class="qp" style="border-top:3px solid ${c}"><div class="chead"><b>${m}</b><span class="chip"><i class="md" style="background:${c}"></i>${m.split(" ·")[0]} <u>▾</u></span></div><div class="thread"><div class="msg u"><div class="av">Y</div><div class="bw"><div class="bb">${MSGS[0][2]}</div></div></div><div class="msg a"><div class="av" style="background:${c};color:#fff">${hex(14, "currentColor", 3.4)}</div><div class="bw"><div class="bb">${t}</div></div></div><div class="msg u"><div class="av">Y</div><div class="bw"><div class="bb">Which change matters most?</div></div></div><div class="msg a"><div class="av" style="background:${c};color:#fff">${hex(14, "currentColor", 3.4)}</div><div class="bw"><div class="bb">${t2}</div></div></div></div></div>`).join("")}</section>
<div class="bot">${composer({ ph: "Send one prompt to all 4 models…   type / for templates" })}</div>`,
};

L.fab = {
  name: "Navigation rail + floating action button",
  desc: "A Material-style navigation rail with captioned icons runs down the left; a top app bar holds search and status; conversations are cards in a list column and the thread fills the right. A floating action button starts a new chat from anywhere.",
  where: { nav: "Navigation rail with captions, left edge.", composer: "Bottom of the thread; the floating button starts a new chat.", model: "Thread header chip.", offline: "Top app bar, right.", sync: "Top app bar, right.", settings: "Rail, near the bottom." },
  css: `body { display: grid; grid-template-columns: 88px 330px 1fr; grid-template-rows: 64px 1fr; }
.rail { grid-row: 1 / -1; display: flex; flex-direction: column; align-items: stretch; padding: 12px 6px; gap: 0; background: var(--pan); }
.rail .menu { text-align: center; font-size: 20px; padding: 6px 0 12px; }
.rail .ni { flex-direction: column; gap: 3px; padding: 4px 0; font-size: 10.5px; background: none; color: var(--fg); }
.rail .ni i { width: 54px; height: 28px; border-radius: 14px; display: grid; place-items: center; font-size: 15px; }
.rail .ni.on { background: none; color: var(--fg); font-weight: 700; }
.rail .ni.on i { background: var(--pan2); color: var(--fg); }
.appbar { grid-column: 2 / -1; display: flex; align-items: center; gap: 10px; padding: 0 20px; }
.appbar .search { flex: 0 0 420px; border-radius: 999px; background: var(--pan2); border: 0; padding: 10px 18px; }
.list { padding: 0 12px 16px 12px; display: flex; flex-direction: column; gap: 8px; }
.list .cv { background: var(--pan); border-radius: var(--r); padding: 12px 14px; }
.list .cv.on { background: var(--pan2); }
.main { margin: 0 16px 16px 0; border-radius: calc(var(--r) * 1.5); background: var(--pan); min-height: 0; }
.main .chead { border-bottom: 0; }
.fabb { position: absolute; right: 36px; bottom: 120px; padding: 18px 22px; border-radius: 18px; background: var(--acc); color: var(--onacc); font-weight: 700; box-shadow: 0 8px 20px rgba(0,0,0,.25); }`,
  html: () => `<aside class="rail"><div class="menu">☰</div>${nav()}</aside>
<header class="appbar">${brand()}${search("⌕  Search chats, projects and messages")}<span class="sp"></span>${auto()}${sync()}${offline()}</header>
<section class="list"><div class="k" style="padding:4px 4px 0">Conversations</div>${convs(6)}</section>
<main class="main chat">${chead(model())}${thread()}<div class="cwrap">${composer()}</div></main>
<div class="fabb">✎  New chat</div>`,
};

L.dense = {
  name: "Dense trading terminal",
  desc: "A dense, keyboard-first terminal: the composer is a command line at the very top, destinations are color-coded function keys, a ticker streams model latency and six panels tile the screen. Built for people who watch many things at once.",
  where: { nav: "Color-coded function-key row under the command line.", composer: "Command line at the very top (<GO>).", model: "Command line (MDL field) and the MODELS panel.", offline: "SYSTEM panel, bottom right.", sync: "SYSTEM panel and the bottom status line.", settings: "Function key F10." },
  css: `body { display: grid; grid-template-rows: 34px 28px 26px 1fr 24px; font-family: var(--mono); }
.cmd { display: flex; align-items: center; gap: 12px; padding: 0 10px; background: var(--pan2); }
.cmd .in { flex: 1; color: var(--fg); }
.cmd .go { background: var(--acc); color: var(--onacc); padding: 2px 10px; font-weight: 700; }
.keys { display: flex; gap: 3px; padding: 3px 4px; }
.keys span { flex: 1; text-align: center; font-weight: 700; font-size: .85em; color: #000; display: flex; align-items: center; justify-content: center; white-space: nowrap; }
.tk { display: flex; gap: 26px; align-items: center; padding: 0 10px; border-top: 1px solid var(--bd); border-bottom: 1px solid var(--bd); white-space: nowrap; overflow: hidden; }
.up { color: #3ddc84; } .dn { color: #ff4d4d; }
.g { display: grid; grid-template-columns: 1.7fr 1fr 1fr; grid-template-rows: 1fr 1fr; gap: 3px; padding: 3px; min-height: 0; }
.p { border: 1px solid var(--bd); background: var(--pan); padding: 6px 8px; overflow: hidden; min-height: 0; }
.p .h { background: var(--acc); color: var(--onacc); font-weight: 700; padding: 1px 6px; margin: -6px -8px 6px; display: flex; justify-content: space-between; }
.p .ln { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding: 1px 0; }
.p .ln.on { background: var(--fg); color: var(--bg); }
.th .tl { padding: 3px 0 8px; line-height: 1.45; }
.th .who { color: #fff; font-weight: 700; }
.st { display: flex; gap: 20px; align-items: center; padding: 0 10px; background: var(--pan2); font-size: .9em; }`,
  html: () => `<div class="cmd"><b>OMNEX&gt;</b><span class="in">SUMMARIZE SYNC ENGINE CHANGES THIS WEEK</span><span>[ATTACH]</span><span>[TMPL]</span><span>MDL: CLAUDE OPUS 5.5 ▾</span><span class="go">&lt;GO&gt;</span></div>
<div class="keys">${NAV.map(([, , sh], k) => `<span style="background:${["#ffd400", "#3ddc84", "#ffd400", "#ffd400", "#ff8c1a", "#ff8c1a", "#ff8c1a", "#4da3ff", "#4da3ff", "#ff4d4d", "#4da3ff"][k]};${k === 1 ? "outline:2px solid #fff" : ""}">F${k + 1} ${sh.toUpperCase()}</span>`).join("")}</div>
<div class="tk"><span>CLAUDE-OPUS-5.5 412ms <i class="up">▲0.8%</i></span><span>GPT-5 388ms <i class="dn">▼1.2%</i></span><span>LLAMA3.3 LOCAL 95ms <i class="up">▲</i></span><span>GEMINI 455ms <i class="dn">▼</i></span><span>TOKENS TODAY 182K</span><span>QUEUE 3</span><span>LIMIT 01:12:00</span></div>
<div class="g"><div class="p th" style="grid-row:span 2"><div class="h"><span>THREAD · REFACTOR SYNC ENGINE</span><span>1 &lt;GO&gt;</span></div>${MSGS.map(([r, , t], k) => `<div class="tl"><span class="who">09:1${k} ${r === "u" ? "YOU" : "CLAUDE"}</span> ${t}</div>`).join("")}</div>
<div class="p"><div class="h"><span>CONVERSATIONS</span><span>2</span></div>${CONVS.map(([t, , w], k) => `<div class="ln${k === 0 ? " on" : ""}">${t.toUpperCase()} · ${w}</div>`).join("")}</div>
<div class="p"><div class="h"><span>QUEUE</span><span>3</span></div>${QUEUE.map(([a, b]) => `<div class="ln">${a.toUpperCase()} ${b}</div>`).join("")}<div class="ln" style="margin-top:6px">CLAUDE USAGE 72% ▮▮▮▮▮▮▮▯▯▯</div><div class="ln">RESETS IN 01:12:00</div></div>
<div class="p"><div class="h"><span>MODELS</span><span>4</span></div><div class="ln on">► CLAUDE OPUS 5.5</div><div class="ln">  GPT-5</div><div class="ln">  OLLAMA LLAMA3.3 LOCAL</div><div class="ln">  GEMINI</div></div>
<div class="p"><div class="h"><span>SYSTEM</span><span>5</span></div><div class="ln">NETWORK  ● ONLINE  [F12 OFFLINE]</div><div class="ln">SYNC     ● SYNCED 09:14:02</div><div class="ln">SERVER   SELF-HOSTED 38MS</div><div class="ln">KEYS     ENCRYPTED</div></div></div>
<div class="st"><span>● SYNCED</span><span>ONLINE</span><span>CLAUDE OPUS 5.5</span><span class="sp"></span><span>09:14:22</span></div>`,
};

// ---------------------------------------------------------------------------------------------
// The 50 designs: layout key + palette/typography + style flourishes + copy.
// ---------------------------------------------------------------------------------------------
const V = (o) => Object.entries(o).map(([k, v]) => `--${k}:${v};`).join("");
const designs = [
  { name: "Paper Ledger", layout: "classic3", style: "Editorial paper", best: "Long reading and writing sessions",
    why: "Warm paper tones and a serif face make long threads feel like a well-set document rather than a chat app.",
    v: V({ bg: "#f5f0e6", fg: "#2a2118", mut: "#6f6150", pan: "#fbf8f1", pan2: "#ece4d4", bd: "#d8ccb6", acc: "#8a3b2b", onacc: "#fff", ub: "#2a2118", uf: "#fbf8f1", ab: "#fffdf8", r: "4px", font: "Georgia,'Times New Roman',serif" }),
    css: `.msg.a .bb { border: 1px solid var(--bd); } .brand { font-family: Georgia, serif; letter-spacing: 5px; } .ct b { font-style: italic; font-size: 1.3em; }` },
  { name: "Mirror Hall", layout: "rightnav", style: "Monochrome grayscale", best: "Right-handed mouse users, minimal setups",
    why: "Putting navigation on the right keeps it next to the scroll bar and mouse hand, and the pure grayscale palette lets the content carry all the color.",
    v: V({ bg: "#fafafa", fg: "#0a0a0a", mut: "#5c5c5c", pan: "#ffffff", pan2: "#ececec", bd: "#d0d0d0", acc: "#0a0a0a", onacc: "#fff", ab: "#efefef", r: "0px", ok: "#0a0a0a" }),
    css: `.ct b { font-size: 1.25em; letter-spacing: -.3px; } .brand { letter-spacing: 6px; }` },
  { name: "Swiss Grid", layout: "topbar", style: "Swiss / International grid", best: "Clarity-first teams and designers",
    why: "A strict grid, hard black rules, Helvetica-style type and a single red accent give an orderly, poster-like calm.",
    v: V({ bg: "#ffffff", fg: "#111111", mut: "#555555", pan: "#ffffff", pan2: "#f0f0f0", bd: "#111111", acc: "#e3000f", onacc: "#fff", ub: "#111", uf: "#fff", ab: "#f2f2f2", r: "0px", bw: "2px", font: "Arial,Helvetica,sans-serif" }),
    css: `.ct b { font-size: 24px; font-weight: 800; letter-spacing: -.5px; } .k { color: var(--acc); } .top .ni { font-weight: 700; color: var(--fg); } .top .ni.on { background: none; color: var(--acc); border-bottom: 3px solid var(--acc); border-radius: 0; } .cv.on { background: none; border-left: 4px solid var(--acc); border-radius: 0; }` },
  { name: "Harbor Dock", layout: "dock", style: "Frosted light, macOS-like", best: "Mac users and casual daily use",
    why: "A familiar dock and frosted panels make Omnex feel native on the Mac while keeping the whole screen free for the conversation.",
    v: V({ bg: "linear-gradient(160deg,#cfe0ff,#f3e6ff 60%,#ffe9f0)", fg: "#1c1c1e", mut: "#5b5b66", pan: "rgba(255,255,255,.72)", pan2: "rgba(0,0,0,.06)", bd: "rgba(0,0,0,.08)", acc: "#0a84ff", onacc: "#fff", ab: "rgba(255,255,255,.9)", r: "16px", sh: "0 12px 40px rgba(40,40,90,.18)" }),
    css: `.pan, .dock, .chip { backdrop-filter: blur(20px); }` },
  { name: "Orbit", layout: "radial", style: "Deep space", best: "Mouse-heavy users who like spatial menus",
    why: "The radial menu keeps every destination equidistant from the hub, and the starfield palette makes it feel like a control dial.",
    v: V({ bg: "radial-gradient(circle at 83% 55%,#2c1d63 0,#0b0920 55%,#06050f 100%)", fg: "#ecebff", mut: "#a9a5d0", pan: "rgba(22,18,50,.88)", pan2: "#2a2456", bd: "#3a3270", acc: "#7c5cff", onacc: "#fff", ab: "#1f1a44", r: "16px" }),
    css: `body::before { content: ""; position: absolute; inset: 0; background-image: radial-gradient(1px 1px at 12% 18%, #fff 50%, transparent 51%), radial-gradient(1px 1px at 72% 8%, #fff 50%, transparent 51%), radial-gradient(1.5px 1.5px at 92% 82%, #fff 50%, transparent 51%), radial-gradient(1px 1px at 68% 92%, #fff 50%, transparent 51%), radial-gradient(1px 1px at 97% 30%, #fff 50%, transparent 51%); opacity: .7; } .rb i { box-shadow: 0 0 16px rgba(124,92,255,.35); }` },
  { name: "Keystroke", layout: "command", style: "Graphite minimal", best: "Keyboard-first power users",
    why: "With navigation hidden behind Ctrl K, the screen stays almost empty, and the amber accent marks only what is actionable.",
    v: V({ bg: "#18181b", fg: "#e7e7ea", mut: "#9a9aa3", pan: "#202024", pan2: "#2c2c33", bd: "#34343c", acc: "#f5a524", onacc: "#18181b", ab: "#26262c", r: "8px" }),
    css: `.pal .ni { color: var(--fg); } .pal .ni.on { color: var(--onacc); }` },
  { name: "Tabstrip", layout: "titletabs", style: "Browser light", best: "People who live in browser tabs",
    why: "Tabs in the title bar borrow the most practiced gesture on any desktop, and the model shown as an address makes the current engine obvious.",
    v: V({ bg: "#ffffff", fg: "#1f1f1f", mut: "#5f6368", pan: "#ffffff", pan2: "#e8eaed", bd: "#dadce0", acc: "#1a73e8", onacc: "#fff", ab: "#f1f3f4", r: "10px" }),
    css: `.tbar .ni.on { box-shadow: 0 -1px 0 #dadce0; }` },
  { name: "Split Desk", layout: "splitdash", style: "Sage calm", best: "Multitaskers who watch automation while chatting",
    why: "Two equal working halves let the chat and the live dashboard share the screen without either one hiding the other.",
    v: V({ bg: "#eef2ec", fg: "#1f2a22", mut: "#56665a", pan: "#fbfcfa", pan2: "#dfe7dc", bd: "#cfd9cb", acc: "#3f7d5a", onacc: "#fff", ab: "#ffffff", r: "12px" }),
    css: `.strip .ni.on { border-radius: 10px; }` },
  { name: "Corner Bloom", layout: "corner", style: "Pastel soft", best: "A friendly, low-stress daily driver",
    why: "The fan-out launcher turns navigation into a playful gesture, and soft pastels keep the screen gentle on the eyes.",
    v: V({ bg: "#fdf6ff", fg: "#2d2440", mut: "#6f6489", pan: "#ffffff", pan2: "#f1e6ff", bd: "#e6d6ff", acc: "#9b6bff", onacc: "#fff", ub: "#ffd6e8", uf: "#4a2440", ab: "#e3f2ff", af: "#1f2d40", r: "20px", sh: "0 8px 24px rgba(155,107,255,.12)" }),
    css: `.quarter { background: radial-gradient(circle, #f6e9ff 0, #ffe9f3 60%, #e8f4ff 94%, transparent 95%); }` },
  { name: "Ghost Edge", layout: "edge", style: "Dark glass", best: "Focus with maximum chat space",
    why: "The navigation only exists while you need it, so the dark glass interface gives nearly every pixel to the conversation.",
    v: V({ bg: "linear-gradient(140deg,#0b0f17,#101a2b 60%,#0b0f17)", fg: "#e6ecf5", mut: "#8b97ad", pan: "rgba(255,255,255,.04)", pan2: "rgba(28,40,60,.92)", bd: "rgba(255,255,255,.12)", acc: "#5eead4", onacc: "#062b26", ab: "rgba(255,255,255,.07)", r: "12px" }),
    css: `` },
  { name: "Phosphor", layout: "terminal", style: "Green CRT terminal", best: "CLI natives and keyboard-only use",
    why: "A full text interface with function keys is fast to drive without a mouse, and the phosphor glow is a fun nod to classic terminals.",
    v: V({ bg: "#031a0a", fg: "#39ff7a", mut: "#25b856", pan: "#031a0a", pan2: "#0a2e14", bd: "#39ff7a", acc: "#39ff7a", onacc: "#031a0a", r: "0px", fs: "13px", font: "Consolas,'Cascadia Mono',monospace" }),
    css: `body { text-shadow: 0 0 4px rgba(57,255,122,.55); } body::after { content: ""; position: absolute; inset: 0; background: repeating-linear-gradient(0deg, rgba(0,0,0,.18) 0 1px, transparent 1px 3px); pointer-events: none; } .sl, .fk span, .ln.on { text-shadow: none; }` },
  { name: "Chronicle", layout: "timeline", style: "Cream & ink", best: "Reviewing how a conversation evolved",
    why: "A timeline makes the order of questions and answers visible at a glance, and ink-blue on cream reads like a journal.",
    v: V({ bg: "#f7f1e3", fg: "#22202a", mut: "#6e6656", pan: "#fffaf0", pan2: "#efe6d2", bd: "#dccfb4", acc: "#1d3a6e", onacc: "#fff", ab: "#fffaf0", r: "10px", font: "Cambria,Georgia,serif", sh: "0 6px 18px rgba(60,40,10,.08)" }),
    css: `.ev.a .bb { border: 1px solid var(--bd); } .top .ni.on { border-radius: 8px; }` },
  { name: "Whiteboard", layout: "canvas", style: "Marker whiteboard", best: "Brainstorming and branching answers",
    why: "Cards on a board invite branching and rearranging, and the marker style keeps it informal, like thinking out loud.",
    v: V({ bg: "#fbfbf8", fg: "#1b1b1b", mut: "#5d5d5d", pan: "#ffffff", pan2: "#f1f1ec", bd: "#1b1b1b", acc: "#e4572e", onacc: "#fff", ub: "#fff3b0", uf: "#1b1b1b", r: "6px", bw: "2px", grid: "rgba(0,0,0,.16)" }),
    css: `.cardm { border-radius: 255px 15px 225px 15px / 15px 225px 15px 255px; padding: 12px 16px; } .cardm.u { border-color: #1b1b1b; } .brand, .k, .cardm .meta { font-family: "Ink Free", "Segoe Print", "Segoe UI", sans-serif; } .tools .ni.on { border-radius: 255px 15px 225px 15px / 15px 225px 15px 255px; }` },
  { name: "Kanban Flow", layout: "kanban", style: "Clean blue board", best: "Project managers and task-driven work",
    why: "Seeing chats and queued automations as cards on one board turns Omnex into a lightweight work tracker.",
    v: V({ bg: "#f4f6fb", fg: "#172b4d", mut: "#5e6c84", pan: "#ffffff", pan2: "#ebecf0", bd: "#dfe1e6", acc: "#0c66e4", onacc: "#fff", ab: "#f1f2f4", r: "8px", sh: "0 1px 2px rgba(9,30,66,.15)" }),
    css: `` },
  { name: "Finder Columns", layout: "miller", style: "Neutral Mac-like", best: "Heavy project and file organizers",
    why: "Miller columns make deep project structures easy to browse without losing your place, and the breadcrumb always shows where you are.",
    v: V({ bg: "#ffffff", fg: "#1d1d1f", mut: "#6e6e73", pan: "#f6f6f6", pan2: "#e3e3e8", bd: "#d2d2d7", acc: "#007aff", onacc: "#fff", ab: "#f0f0f3", r: "6px" }),
    css: `.c .ni.on, .cv.on, .pj.on { background: var(--acc); color: #fff; } .cv.on small { color: #e6f0ff; }` },
  { name: "Control Room", layout: "dashchat", style: "Navy enterprise", best: "Admins and operations dashboards",
    why: "The dashboard leads and the assistant rides alongside, which suits people who mostly monitor and occasionally ask.",
    v: V({ bg: "#0d1b2a", fg: "#e0e8f2", mut: "#93a7bf", pan: "#13263b", pan2: "#1d3653", bd: "#23415f", acc: "#3d8bfd", onacc: "#fff", ab: "#1b3350", r: "8px" }),
    css: `` },
  { name: "Ask Anything", layout: "searchtop", style: "Clean white, very round", best: "Comparing models side by side",
    why: "A search-engine-style box at the top feels instantly familiar, and side-by-side answers make model comparison effortless.",
    v: V({ bg: "#ffffff", fg: "#202124", mut: "#5f6368", pan: "#ffffff", pan2: "#f1f3f4", bd: "#dadce0", acc: "#6c47ff", onacc: "#fff", r: "22px", sh: "0 2px 10px rgba(60,64,67,.12)" }),
    css: `.rail .ni.on { border-radius: 16px; }` },
  { name: "Night Cockpit", layout: "hud", style: "Amber avionics", best: "Night work and status-heavy monitoring",
    why: "Amber-on-black is easy on dark-adapted eyes, and fixed corner panels mean no status ever scrolls out of view.",
    v: V({ bg: "#050505", fg: "#ffb000", mut: "#c08a1a", pan: "rgba(255,176,0,.04)", pan2: "rgba(255,176,0,.12)", bd: "rgba(255,176,0,.45)", acc: "#ffb000", onacc: "#050505", ub: "#ffb000", uf: "#050505", ab: "rgba(255,176,0,.08)", r: "2px", ok: "#ffb000", font: "Bahnschrift,'Segoe UI',sans-serif" }),
    css: `body { text-shadow: 0 0 6px rgba(255,176,0,.35); } .k { letter-spacing: 2px; } .tg i { background: #050505; } .msg.u .bb, .ni.on, .send { text-shadow: none; }` },
  { name: "The Daily Omnex", layout: "newspaper", style: "Newsprint", best: "Readers who prefer prose over bubbles",
    why: "Treating the conversation as a lead story turns answers into readable prose, and the masthead gives the app a strong identity.",
    v: V({ bg: "#f4f1ea", fg: "#111111", mut: "#4f4f4f", pan: "#f4f1ea", pan2: "#e6e1d6", bd: "#9c968a", acc: "#111111", onacc: "#f4f1ea", r: "0px", font: "Georgia,'Times New Roman',serif" }),
    css: `.chip { background: transparent; border-color: var(--fg); } .lead h2 { font-family: Georgia, serif; } .side .mi.on { background: var(--pan2); }` },
  { name: "Omnex 95", layout: "retroos", style: "Retro Windows 95", best: "Nostalgia fans and playful branding",
    why: "Beveled windows, a start menu and a system tray are instantly readable to anyone who grew up with them, and the metaphor maps neatly onto Omnex.",
    v: V({ bg: "#008080", fg: "#000000", mut: "#3c3c3c", pan: "#c0c0c0", pan2: "#d4d4d4", bd: "#808080", acc: "#000080", onacc: "#fff", ub: "#000080", uf: "#fff", ab: "#efefef", r: "0px", fs: "12px", font: "Tahoma,'MS Sans Serif',Verdana,sans-serif" }),
    css: `.comp { background: var(--pan); border: 0; padding: 4px 0 0; } .ta { background: #fff; border: 2px solid; border-color: #808080 #fff #fff #808080; padding: 6px; margin-bottom: 6px; color: #444; } .send { background: var(--pan); color: #000; font-weight: 700; } .chip { border-radius: 0; }` },
  { name: "Live Tiles", layout: "metro", style: "Metro bold color", best: "Touchscreens and at-a-glance status",
    why: "Big flat tiles are easy targets for touch and mouse alike, and live text on the tiles surfaces status without opening anything.",
    v: V({ bg: "#1d1d1d", fg: "#ffffff", mut: "#c4c4c4", pan: "#2a2a2a", pan2: "#3a3a3a", bd: "#3d3d3d", acc: "#0078d7", onacc: "#fff", ab: "#333333", r: "0px", font: "'Segoe UI',sans-serif" }),
    css: `.top .brand { font-weight: 300; letter-spacing: 6px; }` },
  { name: "Workbench", layout: "bottompanel", style: "IDE dark", best: "Developers who already live in an editor",
    why: "Editor tabs, an explorer, a bottom panel and a blue status bar match the muscle memory of every code editor user.",
    v: V({ bg: "#1e1e1e", fg: "#d4d4d4", mut: "#9a9a9a", pan: "#252526", pan2: "#2d2d30", bd: "#3c3c3c", acc: "#007acc", onacc: "#fff", ub: "#264f78", uf: "#fff", ab: "#2d2d30", r: "3px", fs: "12.5px" }),
    css: `` },
  { name: "Ribbon", layout: "ribbon", style: "Office suite light", best: "Office users and discoverability",
    why: "The ribbon shows every key action as a labelled button, so nothing has to be memorized; ideal for less technical users.",
    v: V({ bg: "#ffffff", fg: "#252423", mut: "#605e5c", pan: "#f3f2f1", pan2: "#e1dfdd", bd: "#d2d0ce", acc: "#185abd", onacc: "#fff", ab: "#f3f2f1", r: "4px" }),
    css: `` },
  { name: "Zen Garden", layout: "zen", style: "Spacious calm", best: "Deep focus and writing",
    why: "Wide margins, large type and almost no chrome remove distractions; everything else stays one glance away at the edges.",
    v: V({ bg: "#f7f6f2", fg: "#33322e", mut: "#8a877e", pan: "#ffffff", pan2: "#ecebe5", bd: "#e1ded5", acc: "#5b7c6f", onacc: "#fff", ub: "#ecebe5", uf: "#33322e", r: "16px", fs: "15.5px", font: "'Segoe UI Semilight','Segoe UI',sans-serif" }),
    css: `.col .msg.a .bb { font-family: Georgia, serif; font-size: 1.08em; line-height: 1.65; }` },
  { name: "Archipelago", layout: "islands", style: "Glass on gradient", best: "Customizers who like to rearrange",
    why: "Separate islands make every region feel movable, and frosted glass over a vivid gradient keeps it light and modern.",
    v: V({ bg: "linear-gradient(135deg,#ff9a8b 0%,#c08cd9 45%,#6fd6e3 100%)", fg: "#1d1630", mut: "#4c4266", pan: "rgba(255,255,255,.58)", pan2: "rgba(255,255,255,.75)", bd: "rgba(255,255,255,.7)", acc: "#4b2bd1", onacc: "#fff", ab: "rgba(255,255,255,.85)", r: "22px", sh: "0 16px 40px rgba(60,20,90,.18)" }),
    css: `` },
  { name: "Prompt Studio", layout: "sidecomposer", style: "Studio dark teal", best: "Prompt engineers and long prompts",
    why: "Promoting the composer to a full panel gives long prompts, templates and parameters the room they deserve.",
    v: V({ bg: "#0f1716", fg: "#e3f1ee", mut: "#8fb0a9", pan: "#15201f", pan2: "#1f302e", bd: "#28433f", acc: "#2dd4bf", onacc: "#042f2a", ab: "#1a2a28", r: "10px" }),
    css: `` },
  { name: "Library Spines", layout: "spines", style: "Leather library", best: "Users who want a warm, characterful look",
    why: "Book-spine navigation is memorable and tactile, and the leather-and-brass palette sets Omnex apart from typical AI apps.",
    v: V({ bg: "#2b1d14", fg: "#f3e7d3", mut: "#c7b08f", pan: "#3a281b", pan2: "#4a3424", bd: "#5c4330", acc: "#c9a14a", onacc: "#2b1d14", ab: "#3a281b", r: "6px", font: "'Palatino Linotype','Book Antiqua',Georgia,serif" }),
    css: `.shelf { background: linear-gradient(180deg, #3a281b, #2b1d14); }` },
  { name: "Quad View", layout: "quad", style: "High-contrast dark neutral", best: "Benchmarking and model evaluation",
    why: "Four models answer side by side from one composer, which makes differences in quality and tone obvious immediately.",
    v: V({ bg: "#000000", fg: "#ffffff", mut: "#b8b8b8", pan: "#0f0f0f", pan2: "#1f1f1f", bd: "#3d3d3d", acc: "#ffffff", onacc: "#000", ab: "#1c1c1c", r: "6px" }),
    css: `` },
  { name: "Rail & FAB", layout: "fab", style: "Material You", best: "Android and Chromebook-familiar users",
    why: "The navigation rail and floating action button follow well-known Material patterns, with soft tonal surfaces.",
    v: V({ bg: "#fef7ff", fg: "#1d1b20", mut: "#49454f", pan: "#f7f2fa", pan2: "#e8def8", bd: "#e7e0ec", acc: "#6750a4", onacc: "#fff", ab: "#ece6f0", r: "16px" }),
    css: `` },
  { name: "Trading Floor", layout: "dense", style: "Bloomberg-style orange", best: "Power users watching many models",
    why: "Maximum information density with a command line on top suits people who monitor models like markets.",
    v: V({ bg: "#000000", fg: "#ffa028", mut: "#c98a3a", pan: "#0a0a0a", pan2: "#1c1c1c", bd: "#4a3410", acc: "#ffa028", onacc: "#000", r: "0px", fs: "12px", font: "Consolas,'Cascadia Mono',monospace" }),
    css: `` },
  { name: "Blueprint", layout: "canvas", style: "Blueprint drafting", best: "Planning and architecture sessions",
    why: "The canvas becomes a drafting table: white linework on blueprint blue suits technical planning and branching designs.",
    v: V({ bg: "#0b3d91", fg: "#eaf2ff", mut: "#b5cdf7", pan: "rgba(10,50,120,.92)", pan2: "rgba(255,255,255,.12)", bd: "rgba(220,235,255,.75)", acc: "#ffffff", onacc: "#0b3d91", ub: "rgba(255,255,255,.14)", uf: "#ffffff", ab: "rgba(255,255,255,.08)", r: "2px", grid: "rgba(255,255,255,.22)", font: "Bahnschrift,'Segoe UI',sans-serif" }),
    css: `body { background-image: linear-gradient(rgba(255,255,255,.08) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.08) 1px, transparent 1px), linear-gradient(rgba(255,255,255,.18) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.18) 1px, transparent 1px); background-size: 20px 20px, 20px 20px, 100px 100px, 100px 100px; } .cardm { border-style: dashed; } .cardm .meta, .k { font-family: Consolas, monospace; } .lines g { stroke: #fff; }` },
  { name: "Brutal Board", layout: "kanban", style: "Brutalist", best: "Bold brands and no-nonsense teams",
    why: "Thick black borders, hard shadows and loud type make every card and button unmistakable.",
    v: V({ bg: "#f4f4f0", fg: "#000000", mut: "#333333", pan: "#ffffff", pan2: "#ffe600", bd: "#000000", acc: "#0000ff", onacc: "#fff", ab: "#ffffff", r: "0px", bw: "3px", sh: "5px 5px 0 #000", font: "Arial,Helvetica,sans-serif" }),
    css: `.brand, .colm h4, .ct b { text-transform: uppercase; font-family: "Arial Black", Arial, sans-serif; } .colm { border: 3px solid #000; } .pills .ni { box-shadow: 3px 3px 0 #000; color: #000; font-weight: 700; } .pills .ni.on { color: #fff; } .kc .tagm { border: 2px solid #000; background: #fff; } .msg.a .bb { border: 3px solid #000; }` },
  { name: "Pixel Quest", layout: "bottompanel", style: "8-bit pixel", best: "Gamers and playful branding",
    why: "The bottom panel becomes an RPG menu, and chunky pixel borders and a game palette make everyday tasks feel like a quest.",
    v: V({ bg: "#1a1c2c", fg: "#f4f4f4", mut: "#94b0c2", pan: "#333c57", pan2: "#29366f", bd: "#f4f4f4", acc: "#ffcd75", onacc: "#1a1c2c", ub: "#38b764", uf: "#1a1c2c", ab: "#29366f", r: "0px", bw: "3px", fs: "12.5px", font: "'Lucida Console','Courier New',monospace", mono: "'Lucida Console',monospace", ok: "#38b764" }),
    css: `.comp, .chip, .btn, .bb { box-shadow: 0 0 0 3px #1a1c2c, 0 0 0 6px var(--bd); border: 0; } .bb { margin: 6px; } .av { border-radius: 0; } .panel { background: #29366f; border-top: 6px solid #f4f4f4; } .ptabs .ni.on { color: var(--acc); border-bottom: 4px solid var(--acc); } .ptabs .ni.on::before { content: "▶"; margin-right: 4px; } .status { font-weight: 700; } .cv.on { background: #5d275d; } .etabs span.on { border-top: 4px solid var(--acc); }` },
  { name: "Gilded Noir", layout: "rightnav", style: "Luxury dark gold", best: "Premium tier and executive users",
    why: "Black and brushed gold with spaced serif capitals reads as premium, and the right-side navigation feels like a concierge menu.",
    v: V({ bg: "#0c0b09", fg: "#efe6d2", mut: "#a99f8a", pan: "#14120e", pan2: "#221e16", bd: "#3a3222", acc: "#c9a24b", onacc: "#0c0b09", ub: "#c9a24b", uf: "#0c0b09", ab: "#1b1812", r: "2px", font: "'Bodoni MT',Didot,Georgia,serif" }),
    css: `.brand { letter-spacing: 8px; color: var(--acc); } .k { letter-spacing: 3px; color: var(--acc); } .ct b { letter-spacing: 1px; font-weight: 400; font-size: 1.35em; } .msg.a .bb { border: 1px solid var(--bd); } .rnav .ni { letter-spacing: 1.5px; text-transform: uppercase; font-size: .82em; }` },
  { name: "Soft Clay", layout: "dock", style: "Neumorphic", best: "Calm, tactile, low-contrast lovers",
    why: "Raised and pressed surfaces give buttons a physical feel, and the dock keeps controls within one soft row (watch contrast for accessibility).",
    v: V({ bg: "#e6e9ef", fg: "#2f3542", mut: "#5f6778", pan: "#e6e9ef", pan2: "#e6e9ef", bd: "transparent", acc: "#5b7cfa", onacc: "#fff", ab: "#e6e9ef", ub: "#5b7cfa", r: "20px", sh: "8px 8px 18px #c3c8d2, -8px -8px 18px #ffffff" }),
    css: `.msg.a .bb, .btn, .chip, .tabs .cv, .dock .ni i { box-shadow: 5px 5px 10px #c3c8d2, -5px -5px 10px #ffffff; } .comp { box-shadow: inset 4px 4px 8px #c3c8d2, inset -4px -4px 8px #ffffff; } .send { box-shadow: 4px 4px 10px rgba(91,124,250,.4); }` },
  { name: "Iso City", layout: "splitdash", style: "Isometric blocks", best: "Visual thinkers and onboarding demos",
    why: "Extruded, isometric-style tiles and cube icons make the dashboard feel like a little city of services next to the chat.",
    v: V({ bg: "#f0f4ff", fg: "#1e2440", mut: "#5d6488", pan: "#ffffff", pan2: "#e3e9ff", bd: "#c9d3f5", acc: "#ff6b4a", onacc: "#fff", ab: "#eef2ff", r: "6px", sh: "1px 1px 0 #b3c0ee,2px 2px 0 #b3c0ee,3px 3px 0 #b3c0ee,4px 4px 0 #b3c0ee,5px 5px 0 #b3c0ee,6px 6px 0 #b3c0ee" }),
    css: `.strip .ni i { width: 30px; height: 30px; display: grid; place-items: center; background: linear-gradient(135deg, #fff 50%, #dfe6ff 50%); border: 1px solid #b3c0ee; transform: rotate(45deg) scale(.82); } .strip .ni i::first-letter { } .strip .ni.on i { background: linear-gradient(135deg, #ff8a6e 50%, #e85a3a 50%); color: #fff; } .strip .ni.on { background: none; color: var(--fg); font-weight: 700; } .tile { transform: translate(-3px, -3px); }` },
  { name: "Contrast Max", layout: "topbar", style: "High-contrast accessibility", best: "Low vision and bright rooms (WCAG AAA)",
    why: "Large type, yellow-on-black, thick focus outlines and no reliance on color alone aim at WCAG AAA contrast for low-vision users [3].",
    v: V({ bg: "#000000", fg: "#ffffff", mut: "#e6e6e6", pan: "#000000", pan2: "#1a1a1a", bd: "#ffffff", acc: "#ffff00", onacc: "#000", ub: "#ffff00", uf: "#000", ab: "#000000", af: "#ffffff", r: "6px", bw: "2px", fs: "15px", ok: "#00ff66" }),
    css: `body { grid-template-rows: 104px 1fr 40px; grid-template-columns: 270px 1fr; } .top .nav { flex-wrap: wrap; justify-content: flex-start; row-gap: 4px; } .top .ni { color: #fff; text-decoration: underline; font-weight: 600; } .top .ni.on { text-decoration: none; } .msg.a .bb { border: 2px solid #fff; } .cv.on { outline: 3px solid var(--acc); } .comp { outline: 3px solid var(--acc); outline-offset: 2px; } .status { color: #fff; } .thread { gap: 10px; }` },
  { name: "Cyber HUD", layout: "hud", style: "Cyan cyber HUD", best: "Sci-fi fans and demo screens",
    why: "Clipped corners, cyan linework and a faint grid turn the four-corner HUD into a sci-fi console.",
    v: V({ bg: "#02060c", fg: "#c8f7ff", mut: "#6fb4c4", pan: "rgba(0,229,255,.05)", pan2: "rgba(0,229,255,.14)", bd: "rgba(0,229,255,.55)", acc: "#00e5ff", onacc: "#001018", ub: "rgba(0,229,255,.18)", uf: "#e8fdff", ab: "rgba(255,0,170,.10)", af: "#ffe3f6", r: "0px", font: "Bahnschrift,'Segoe UI',sans-serif", ok: "#00e5ff" }),
    css: `body { background-image: linear-gradient(rgba(0,229,255,.06) 1px, transparent 1px), linear-gradient(90deg, rgba(0,229,255,.06) 1px, transparent 1px); background-size: 32px 32px; } .hp { clip-path: polygon(0 0, calc(100% - 16px) 0, 100% 16px, 100% 100%, 16px 100%, 0 calc(100% - 16px)); } .msg.u .bb { border: 1px solid var(--acc); } .msg.a .bb { border: 1px solid rgba(255,0,170,.5); } .tg i { background: #001018; }` },
  { name: "Moss & Fern", layout: "timeline", style: "Organic nature", best: "Wellness, journaling and calm use",
    why: "Leaf-shaped bubbles, moss greens and soft curves make the timeline feel like a growing branch.",
    v: V({ bg: "#eef3e6", fg: "#22301f", mut: "#566a50", pan: "#f9fbf4", pan2: "#dde8d0", bd: "#c7d6b6", acc: "#4f7a3a", onacc: "#fff", ub: "#4f7a3a", uf: "#fff", ab: "#ffffff", r: "22px", font: "Candara,'Segoe UI',sans-serif" }),
    css: `.ev .bb { border-radius: 28px 6px 28px 6px; } .ev.a .bb { border-radius: 6px 28px 6px 28px; border: 1px solid var(--bd); } .tline::before { background: repeating-linear-gradient(180deg, var(--acc) 0 6px, transparent 6px 12px); opacity: .5; } .ev .node { border-radius: 50% 0; transform: rotate(45deg); }` },
  { name: "Crayon Box", layout: "metro", style: "Kids-simple", best: "Families, classrooms and first-time users",
    why: "Giant rounded tiles, cheerful colors and big friendly text make every destination obvious, even for young users.",
    tiles: ["#ff6b6b", "#4dabf7", "#51cf66", "#fcc419", "#845ef7", "#ff922b", "#22b8cf", "#f06595", "#94d82d", "#868e96", "#ffa94d"],
    v: V({ bg: "#fffbea", fg: "#222222", mut: "#555555", pan: "#ffffff", pan2: "#fff1c1", bd: "#f2e2a8", acc: "#ff5a5f", onacc: "#fff", ub: "#4dabf7", uf: "#fff", ab: "#fff1c1", r: "24px", fs: "14px", font: "'Comic Sans MS','Segoe UI',sans-serif" }),
    css: `.tile { border-radius: 24px; box-shadow: 0 6px 0 rgba(0,0,0,.15); } .tile b { font-size: 16px; } .tile i { font-size: 34px; } .tile.on { outline: 4px solid #222; } .tile .live { color: #fff; }` },
  { name: "Nordic Frost", layout: "classic3", style: "Nordic compact pro", best: "Pros who want maximum density",
    why: "A compact type scale and the cool Nord palette fit more conversations and status on screen without feeling cramped.",
    v: V({ bg: "#eceff4", fg: "#2e3440", mut: "#4c566a", pan: "#e5e9f0", pan2: "#d8dee9", bd: "#cfd6e2", acc: "#5e81ac", onacc: "#fff", ab: "#ffffff", r: "6px", fs: "12px" }),
    css: `.ni { padding: 4px 8px; } .thread { gap: 8px; }` },
  { name: "Vapor Mall", layout: "islands", style: "Vaporwave pastel", best: "Creative users and fun branding",
    why: "Vaporwave gradients and retro hard-shadow windows give the floating islands a nostalgic, playful mood.",
    v: V({ bg: "linear-gradient(180deg,#ff9ad5 0%,#b69bff 55%,#7fe0ff 100%)", fg: "#2a1450", mut: "#57407f", pan: "rgba(255,255,255,.78)", pan2: "#ffe0f4", bd: "#2a1450", acc: "#ff3d9a", onacc: "#fff", ab: "#f2ecff", r: "4px", bw: "2px", sh: "4px 4px 0 #2a1450", font: "'Trebuchet MS','Segoe UI',sans-serif" }),
    css: `body::before { content: ""; position: absolute; left: 50%; bottom: -260px; width: 700px; height: 700px; margin-left: -350px; border-radius: 50%; background: linear-gradient(180deg, #ffe66d, #ff3d9a); opacity: .45; } .brand { font-style: italic; }` },
  { name: "Sticky Wall", layout: "corner", style: "Cork board & sticky notes", best: "Visual planners and home use",
    why: "Sticky-note panels on a cork board feel hands-on and informal, and the corner fan becomes a bunch of pinned notes.",
    v: V({ bg: "#c79b6d", fg: "#2b2b2b", mut: "#555", pan: "#fffef8", pan2: "#fff59d", bd: "#d9c9a8", acc: "#e8483b", onacc: "#fff", ub: "#fff59d", uf: "#2b2b2b", ab: "#d7f0ff", r: "3px", sh: "2px 4px 10px rgba(0,0,0,.25)" }),
    css: `body { background-image: radial-gradient(rgba(0,0,0,.08) 1.5px, transparent 1.6px), radial-gradient(rgba(255,255,255,.12) 1px, transparent 1.1px); background-size: 9px 9px, 13px 13px; } .quarter { background: none; } .fan i { background: #fff59d; border-radius: 3px; transform: rotate(-4deg); box-shadow: 2px 3px 6px rgba(0,0,0,.3); } .fan span { background: #fffef8; padding: 0 5px; border-radius: 2px; } .fan.on i { background: var(--acc); } .lower { background: #fff59d; transform: rotate(-1.2deg); } .lower .k, .ct b { font-family: "Segoe Print", "Ink Free", sans-serif; } .card { transform: rotate(.4deg); } .card::before { content: ""; position: absolute; top: -8px; left: 50%; width: 16px; height: 16px; border-radius: 50%; background: #e8483b; box-shadow: 0 2px 3px rgba(0,0,0,.4); } .hubc { background: #e8483b; }` },
  { name: "Bauhaus", layout: "searchtop", style: "Bauhaus primary shapes", best: "Design-minded users and bold demos",
    why: "Primary red, yellow and blue blocks with geometric type make the ask-and-compare screen striking and easy to parse.",
    v: V({ bg: "#f2ede4", fg: "#111111", mut: "#444444", pan: "#ffffff", pan2: "#f5c400", bd: "#111111", acc: "#e63b2e", onacc: "#fff", r: "0px", bw: "2px", font: "'Century Gothic','Trebuchet MS',sans-serif" }),
    css: `.rail { background: #1f4e9c; } .rail .ni { color: #fff; } .rail .ni.on { background: #f5c400; color: #111; } .ans:nth-child(1) { border-top: 10px solid #e63b2e; } .ans:nth-child(2) { border-top: 10px solid #f5c400; } .ans:nth-child(3) { border-top: 10px solid #1f4e9c; } .hi h2 { font-size: 26px; text-transform: uppercase; letter-spacing: 1px; } body::after { content: ""; position: absolute; right: -60px; top: -60px; width: 160px; height: 160px; border-radius: 50%; background: #f5c400; z-index: -1; } .tog.on { color: #fff; }` },
  { name: "Sunrise Left", layout: "dashchat", flip: true, style: "Warm coral light", best: "Chat-first users who still want numbers",
    why: "The same dashboard-plus-assistant idea, flipped so the chat leads on the left in a warm, optimistic palette.",
    whereOverride: { composer: "Bottom of the chat sidebar on the left.", model: "Left chat sidebar header." },
    v: V({ bg: "#fff6f0", fg: "#3a2018", mut: "#7d5d52", pan: "#ffffff", pan2: "#ffe7da", bd: "#f3d3c2", acc: "#f05a28", onacc: "#fff", ab: "#fff1e9", r: "14px" }),
    css: `` },
  { name: "Sumi Ink", layout: "spines", style: "Japanese ink wash", best: "Minimalists who like quiet elegance",
    why: "Vertical spines suit vertical calligraphy; ink-wash grays and a single vermilion seal create quiet, deliberate elegance.",
    spines: ["#2b2b2b", "#3a3a3a", "#4a4a4a", "#565656", "#626262", "#3f3f3f", "#4d4d4d", "#5a5a5a", "#333333", "#474747", "#5f5f5f"],
    v: V({ bg: "#f4f1ea", fg: "#1a1a1a", mut: "#5e5a51", pan: "#faf8f3", pan2: "#ebe6db", bd: "#d6cfc0", acc: "#b3261e", onacc: "#fff", ub: "#1a1a1a", uf: "#faf8f3", ab: "#ffffff", r: "2px", font: "'Yu Mincho','MS Mincho',Georgia,serif" }),
    css: `.tick { background: #1a1a1a; } .shelf .ni { border-radius: 2px 2px 40% 40% / 2px 2px 6px 6px; } .msg.a .bb { border-left: 3px solid var(--acc); border-radius: 0; }` },
  { name: "Solar Prompt", layout: "command", style: "Solarized light", best: "Developers who like Solarized",
    why: "The command-bar-only layout in the Solarized palette is a calm, keyboard-centric workspace with low eye strain.",
    v: V({ bg: "#fdf6e3", fg: "#073642", mut: "#586e75", pan: "#eee8d5", pan2: "#e3dcc6", bd: "#d3cbb4", acc: "#268bd2", onacc: "#fff", ab: "#eee8d5", r: "6px", font: "'Segoe UI',sans-serif" }),
    css: `.pal .in, .cmd, .ct b { font-family: Consolas, monospace; } .pal .ni { color: var(--fg); } .pal .ni.on { color: #fff; }` },
  { name: "Tide Pool", layout: "sidecomposer", style: "Ocean gradient", best: "Writers drafting long prompts",
    why: "Deep ocean blues with a sunny accent make the studio-style composer panel feel relaxed rather than technical.",
    v: V({ bg: "linear-gradient(160deg,#03263b,#0a4d68 60%,#088395)", fg: "#e8fbff", mut: "#a7d3df", pan: "rgba(255,255,255,.07)", pan2: "rgba(255,255,255,.13)", bd: "rgba(255,255,255,.2)", acc: "#ffd166", onacc: "#03263b", ab: "rgba(255,255,255,.1)", r: "14px" }),
    css: `.big { background: rgba(0,0,0,.18); }` },
  { name: "Field Guide", layout: "ribbon", style: "Topographic map", best: "Outdoorsy brands and explorers",
    why: "Contour lines, trail orange and forest green turn the ribbon into a field guide, with every action labelled.",
    v: V({ bg: "#f3efe0", fg: "#2f3a2a", mut: "#5d6551", pan: "#faf7ec", pan2: "#e8e2cc", bd: "#c9c0a3", acc: "#3b5a3a", onacc: "#fff", ub: "#c2541b", uf: "#fff", ab: "#faf7ec", r: "4px", font: "'Franklin Gothic Medium',Arial,sans-serif" }),
    css: `.main, .list { background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='400' height='300'><g fill='none' stroke='%23d8cfae' stroke-width='1.2'><path d='M-20 60 C 80 20, 160 100, 260 50 S 420 80, 440 40'/><path d='M-20 100 C 90 60, 170 140, 270 90 S 420 120, 440 80'/><path d='M-20 150 C 100 110, 180 190, 280 140 S 420 170, 440 130'/><path d='M-20 200 C 110 160, 190 240, 290 190 S 420 220, 440 180'/><path d='M-20 250 C 120 210, 200 290, 300 240 S 420 270, 440 230'/></g></svg>"); } .bigb.hot { background: #c2541b; color: #fff; }` },
  { name: "Platinum", layout: "titletabs", style: "Retro Mac OS 9 platinum", best: "Classic Mac nostalgia",
    why: "Pinstriped title bar, platinum grays and beveled tabs revive the classic Mac look while keeping modern tabbed navigation.",
    v: V({ bg: "#dddddd", fg: "#000000", mut: "#3f3f3f", pan: "#eeeeee", pan2: "#c8c8c8", bd: "#8a8a8a", acc: "#5555bb", onacc: "#fff", ub: "#5555bb", uf: "#fff", ab: "#ffffff", r: "3px", fs: "12px", font: "Verdana,Geneva,sans-serif" }),
    css: `.tbar { background: repeating-linear-gradient(180deg, #e6e6e6 0 1px, #c4c4c4 1px 2px); } .tbar .ni { background: #d6d6d6; border: 1px solid #8a8a8a; border-bottom: 0; color: #222; } .tbar .ni.on { background: var(--bg); } .btn, .chip { box-shadow: inset 1px 1px #fff, inset -1px -1px #999; } .thread { background: #fff; margin: 8px; border: 1px solid #8a8a8a; box-shadow: inset 1px 1px #999; }` },
];
if (designs.length !== 50) throw new Error(`Expected 50 designs, found ${designs.length}`);

const page = (d) => {
  const lay = L[d.layout];
  if (!lay) throw new Error(`Unknown layout ${d.layout}`);
  return `<!doctype html><html><head><meta charset="utf-8"><style>${BASE}
${lay.css}
:root{${d.v}}
${d.css || ""}
</style></head><body class="${d.flip ? "flip" : ""}">${lay.html(d)}</body></html>`;
};

// ---------------------------------------------------------------------------------------------
// Render mockups with headless Edge (small worker pool, one profile per worker).
// ---------------------------------------------------------------------------------------------
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const keepDir = arg("--keep");
const only = arg("--only") ? new Set(arg("--only").split(",").map(Number)) : null;
if (keepDir) mkdirSync(keepDir, { recursive: true });
designs.forEach((d, i) => { d.n = i + 1; d.slug = `${String(i + 1).padStart(2, "0")}-${d.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-$/, "")}`; });
const todo = designs.filter((d) => !only || only.has(d.n));

const shoot = async (d, w) => {
  const h = join(work, `${d.slug}.html`);
  const png = join(work, `${d.slug}.png`);
  writeFileSync(h, page(d), "utf8");
  await run(edge, ["--headless", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1",
    `--user-data-dir=${join(work, `profile-${w}`)}`, "--window-size=1280,800", `--screenshot=${png}`, pathToFileURL(h).href],
  { windowsHide: true }).catch(() => {});
  if (!existsSync(png)) throw new Error(`Screenshot failed for ${d.slug}`);
  d.png = `data:image/png;base64,${readFileSync(png).toString("base64")}`;
  if (keepDir) copyFileSync(png, join(keepDir, `${d.slug}.png`));
  console.log(`Rendered ${d.slug}.png`);
};
const queue = [...todo];
await Promise.all([0, 1, 2, 3].map(async (w) => { while (queue.length) await shoot(queue.shift(), w); }));
if (only) process.exit(0);

// ---------------------------------------------------------------------------------------------
// PDF
// ---------------------------------------------------------------------------------------------
const WHERE = [["nav", "Navigation"], ["composer", "Composer"], ["model", "Model picker"], ["offline", "Online/Offline switch"], ["sync", "Sync status"], ["settings", "Settings"]];
const designPage = (d) => {
  const lay = L[d.layout];
  const where = { ...lay.where, ...(d.whereOverride || {}) };
  return `<section class="page">
  <div class="dhead"><div class="big">${d.n}</div><div><div class="label">DESIGN ${d.n} OF 50 · ${esc(lay.name.toUpperCase())}</div><h1>${esc(d.name)}</h1><div class="pair">Style: <b>${esc(d.style)}</b></div></div></div>
  <div class="body"><img class="shot" src="${d.png}" alt="${esc(d.name)} mockup">
  <div class="txt"><h3>Layout</h3><p>${esc(lay.desc)} ${esc(d.why)}</p>
  <h3>Where the buttons are</h3><ul>${WHERE.map(([k, t]) => `<li><b>${t}:</b> ${esc(where[k])}</li>`).join("")}</ul>
  <h3>Best for</h3><p>${esc(d.best)}.</p></div></div>
</section>`;
};
const half = (arr) => `<table><thead><tr><th>#</th><th>Name</th><th>Layout</th><th>Style</th><th>Best for</th></tr></thead><tbody>${arr.map((d) =>
  `<tr><td><b>${d.n}</b></td><td><b>${esc(d.name)}</b></td><td>${esc(L[d.layout].name)}</td><td>${esc(d.style)}</td><td>${esc(d.best)}</td></tr>`).join("")}</tbody></table>`;
const layoutCount = new Set(designs.map((d) => d.layout)).size;

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Omnex 50 Layout Designs</title>
<style>
@page { size: Letter landscape; margin: 0.4in 0.5in 0.45in; }
* { box-sizing: border-box; }
body { font-family: "Segoe UI", Arial, sans-serif; color: #1a1530; font-size: 9.4pt; line-height: 1.38; margin: 0; }
.page { break-after: page; }
.page:last-child { break-after: auto; }
.cover { height: 7.45in; border-radius: 18px; background: #0f0d17; color: #ece9f6; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; position: relative; overflow: hidden; padding: 0 .3in; }
.cover::before { content: ""; position: absolute; width: 700px; height: 700px; top: -300px; background: radial-gradient(circle, rgba(139,61,240,.45), transparent 65%); }
.cover * { position: relative; }
.cover h1 { font-size: 28pt; margin: 8px 0 2px; }
.cover p { color: #b0a9c9; font-size: 11pt; margin: 0; }
.cover .t { color: #b384f8; letter-spacing: 2px; text-transform: uppercase; font-weight: 700; margin-top: 8px; font-size: 9.5pt; }
.thumbs { display: grid; grid-template-columns: repeat(10, 1fr); gap: 7px 7px; margin-top: 16px; width: 100%; }
.thumbs div { font-size: 6.4pt; color: #ece9f6; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-align: left; }
.thumbs img { width: 100%; border-radius: 3px; border: 1px solid #2c2645; display: block; margin-bottom: 2px; }
.label { font-size: 7.5pt; font-weight: 700; letter-spacing: 1.4px; color: #8b3df0; }
h1 { font-size: 19pt; margin: 0; }
h2 { font-size: 12.5pt; margin: 12px 0 4px; }
h3 { font-size: 8.8pt; margin: 9px 0 2px; color: #3d3560; text-transform: uppercase; letter-spacing: .6px; }
p { margin: 2px 0 4px; }
ul { margin: 2px 0 4px; padding-left: 15px; }
li { margin: 1px 0 3px; }
.dhead { display: flex; align-items: center; gap: 14px; margin-bottom: 10px; }
.big { font-size: 26pt; font-weight: 900; color: #fff; background: #8b3df0; border-radius: 12px; width: 64px; height: 64px; display: flex; align-items: center; justify-content: center; flex: none; }
.pair { color: #5b5378; }
.body { display: grid; grid-template-columns: 6.7in 1fr; gap: 0.22in; align-items: start; }
.shot { display: block; width: 6.7in; border-radius: 6px; border: 1px solid #d8d0ea; box-shadow: 0 6px 18px rgba(20,10,40,.15); }
.txt h3:first-child { margin-top: 0; }
table { width: 100%; border-collapse: collapse; font-size: 6.9pt; line-height: 1.16; }
th, td { border-bottom: 1px solid #e8e2f5; padding: 1.8px 4px; text-align: left; vertical-align: top; }
th { background: #f3eefc; font-size: 6.8pt; text-transform: uppercase; color: #4a4366; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 0.2in; margin-top: 8px; }
.foot { font-size: 8.3pt; color: #4a4366; }
.short { display: grid; grid-template-columns: repeat(5, 1fr); gap: 10px; margin: 8px 0 6px; }
.short div { border: 1px solid #e0d8f0; border-radius: 8px; padding: 6px; font-size: 8pt; }
.short img { width: 100%; border-radius: 4px; display: block; margin-bottom: 4px; }
code { font-family: Consolas, monospace; font-size: .95em; background: #f3eefc; padding: 0 3px; border-radius: 3px; }
</style></head><body>
<section class="page"><div class="cover">
  ${hex(64, "#b384f8", 2.4, 'style="filter:drop-shadow(0 0 16px #8b3df0)"')}
  <h1>Omnex: 50 Layout Designs</h1>
  <p>Fifty theme + layout concepts for the main screen. Each one moves the buttons somewhere new. Say “build #N” to pick one.</p>
  <div class="t">Every AI. One destination.</div>
  <div class="thumbs">${designs.map((d) => `<div><img src="${d.png}" alt="">${d.n}. ${esc(d.name)}</div>`).join("")}</div>
</div></section>
<section class="page"><div class="label">INDEX</div><h1>All 50 at a glance</h1>
<p class="foot">${layoutCount} distinct structural layouts, each with its own palette, typography and shape language. Existing themes (Omnex Dark, Light, OLED, Aurora Glass, Bento Board, Synthwave Command) are deliberately not repeated.</p>
<div class="two">${half(designs.slice(0, 25))}${half(designs.slice(25))}</div></section>
${designs.map(designPage).join("")}
<section class="page"><div class="label">NEXT STEP</div><h1>How to pick</h1>
<p>Start from how you use Omnex most, then pick a layout; colors and type can be swapped later because every mockup is the same content on a different structure. A suggested shortlist that covers five very different ways of working:</p>
<div class="short">${[17, 22, 10, 16, 24].map((n) => designs[n - 1]).map((d) => `<div><img src="${d.png}" alt=""><b>#${d.n} ${esc(d.name)}</b><br>${esc(d.best)}</div>`).join("")}</div>
<ul>
<li><b>#17 Ask Anything</b> if comparing models is the main job (composer on top, answers side by side).</li>
<li><b>#22 Workbench</b> for developers: editor tabs, bottom panel, status bar.</li>
<li><b>#10 Ghost Edge</b> for maximum chat space with navigation hidden until hover.</li>
<li><b>#16 Control Room</b> if automation and analytics matter as much as chat.</li>
<li><b>#24 Zen Garden</b> for calm, distraction-free writing.</li>
</ul>
<p>Reply with <b>“build #N”</b> (for example “build #17”) and that layout can become a selectable Omnex theme. Mixing is fine too, for example “#6 layout with #34 colors”.</p>
<h2>Notes and assumptions</h2>
<ul class="foot">
<li>Mockups are static 1280 × 800 HTML renders from <code>docs/build-layout-designs-pdf.mjs</code> [1], made with the same Edge screenshot method as the login designs script [2]. Real screens will differ in spacing and copy.</li>
<li>Chat titles, model names (Claude Opus 5.5, GPT-5, Ollama llama3.3, Gemini), times and task numbers are placeholders.</li>
<li>The hex mark uses the path from <code>src/components/HexMark.tsx</code> [4]. The navigation list mirrors the app's current pages as given in the request (inference: no code was read to confirm the exact order).</li>
<li>Draggable islands (#25, #42), canvas branching (#13, #31) and hover reveal (#10) are concepts; they would need new interaction code beyond theming.</li>
<li>#35 Soft Clay (neumorphic) has inherently low contrast; #37 Contrast Max targets WCAG AAA [3] but has not been audited.</li>
</ul>
<h2>References</h2>
<p class="foot">[1] Omnex project, “build-layout-designs-pdf.mjs,” docs/build-layout-designs-pdf.mjs, Nov. 2026.<br>
[2] Omnex project, “build-login-designs-pdf.mjs,” docs/build-login-designs-pdf.mjs, Nov. 2026.<br>
[3] W3C, “Web Content Accessibility Guidelines (WCAG) 2.2,” W3C Recommendation, Oct. 2023 (not accessed while writing).<br>
[4] Omnex project, “HexMark.tsx,” src/components/HexMark.tsx, Nov. 2026.<br>
[5] IEEE Standards Association, <i>IEEE SA - IEEE Style Manual</i>, IEEE, 2021.</p>
<p class="foot">Rebuild with <code>node docs/build-layout-designs-pdf.mjs</code>. Add <code>--keep DIR</code> to save the PNGs.</p>
</section>
</body></html>`;

const htmlPath = join(work, "designs.html");
writeFileSync(htmlPath, html, "utf8");
await run(edge, ["--headless", "--disable-gpu", "--no-pdf-header-footer", `--user-data-dir=${join(work, "profile-0")}`,
  `--print-to-pdf=${out}`, pathToFileURL(htmlPath).href], { windowsHide: true, maxBuffer: 1 << 26 }).catch(() => {});
if (!existsSync(out)) throw new Error("PDF was not written");
console.log(`Wrote ${out}`);
