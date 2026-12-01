// 10 designs for the left menu + the AI Chat list (owner request, 2026-11-30). Each image pairs menu N with
// chat list N on the real Aurora Glass shell so they can be judged in context (and mixed: menu 3 + list 7).
// Run: node designs.cjs  (Playwright on NODE_PATH) → design-01.png … design-10.png + sheet.png
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const OUT = __dirname;

const pts = (r) => [0, 1, 2, 3, 4, 5].map((k) => { const a = (Math.PI / 180) * (60 * k - 90); return `${(50 + r * Math.cos(a)).toFixed(2)},${(50 + r * Math.sin(a)).toFixed(2)}`; });
const hex = (r) => "M" + pts(r).join(" L") + "Z";
let gid = 0;
const ring = (s) => { const i = "g" + gid++; return `<svg width="${s}" height="${s}" viewBox="0 0 100 100" class="ring"><defs><linearGradient id="${i}a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a78bfa"/><stop offset=".5" stop-color="#f472b6"/><stop offset="1" stop-color="#2dd4bf"/></linearGradient><radialGradient id="${i}b" cx=".4" cy=".35" r=".7"><stop offset="0" stop-color="rgba(255,255,255,.45)"/><stop offset="1" stop-color="rgba(167,139,250,.12)"/></radialGradient></defs><path d="${hex(42)}" fill="url(#${i}b)" stroke="url(#${i}a)" stroke-width="11" stroke-linejoin="round"/><path d="${hex(47)}" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="1"/><path d="M22 30 Q38 14 56 12" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".65" fill="none"/></svg>`; };

const NAV = [["◈", "Overview"], ["✦", "AI Chat"], ["✉", "Messages"], ["▤", "Projects"], ["✎", "Documents"], ["⟳", "Automation"], ["▥", "Usage & Stats"], ["⇄", "AI & Setup"], ["⤓", "Installs"], ["⌨", "Developer"], ["◉", "Accounts"], ["⚙", "Settings"]];
const CHATS = [
  { t: "Plan the 5.6 launch post", m: "Claude Opus 5.5", c: "#a78bfa", when: "2m", g: "Today", pin: true, snip: "Three big things landed: AI teams, documents…", proj: "Launch" },
  { t: "Fix flaky login test", m: "Codex · GPT-5.5", c: "#2dd4bf", when: "1h", g: "Today", snip: "The race is in the token refresh; add a lock…", proj: "Website" },
  { t: "Weekend trip to Lisbon", m: "GPT-5.5", c: "#2dd4bf", when: "3h", g: "Today", snip: "Day 1: Alfama walk, then the tram 28…", proj: "Personal" },
  { t: "Local RAG test", m: "qwen3:8b", c: "#fbbf24", when: "Yesterday", g: "Yesterday", snip: "Chunk size 512 with 64 overlap scored best…", proj: "Research" },
  { t: "SQL index tuning", m: "Claude Sonnet 5.5", c: "#a78bfa", when: "Yesterday", g: "Yesterday", pin: true, snip: "Add a composite index on (user_id, created_at)…", proj: "Website" },
  { t: "Grant proposal outline", m: "GPT-5.5", c: "#2dd4bf", when: "Thu", g: "Previous 7 days", snip: "1. Problem 2. Approach 3. Budget…", proj: "Research" },
  { t: "Newsletter #12 draft", m: "Claude Opus 5.5", c: "#a78bfa", when: "Wed", g: "Previous 7 days", snip: "This week in Omnex: the glass ring…", proj: "Launch" },
];
const PROJ = [["Launch", "#f472b6", 6], ["Website", "#2dd4bf", 9], ["Research", "#fbbf24", 4], ["Personal", "#a78bfa", 3]];
const groups = () => [...new Set(CHATS.map((c) => c.g))];

const chatArea = `<main class="chat"><header class="ch-head"><b>New chat</b><span class="ch-tools"><i>⇉ Ask another AI</i><i>☰</i><i>›_</i><i>±</i><i>◍</i><i>▭</i><i>⋯</i></span></header>
<div class="ch-mid">${ring(64)}<h2>Good evening, Alex</h2><p>What should we work on today?</p>
<div class="ch-box"><span>Ask anything…</span><div class="ch-bar"><i>＋</i><i>☰</i><i>◍</i><span class="ch-model">Claude Opus 5.5 ▾</span><span class="ch-acct">P 38%</span><span class="ch-send">↑</span></div></div></div></main>`;

// ---------- 10 menus ----------
const MENUS = [
  // 1 Glass grouped
  () => `<nav class="m m1"><div class="brand">${ring(30)}<b>OMNEX</b><span class="m-collapse">«</span></div>
    ${[["WORK", [0, 1, 3, 4]], ["RUN", [5, 6, 7, 8]], ["YOU", [10, 11]]].map(([h, ix]) => `<div class="m-h">${h}</div>${ix.map((i) => `<div class="m-i${i === 1 ? " on" : ""}"><span>${NAV[i][0]}</span>${NAV[i][1]}</div>`).join("")}`).join("")}
    <div class="m-foot"><div class="m-me"><span class="av">A</span><div><b>Alex</b><small>Online · v5.6.10</small></div><span>⚙</span></div></div></nav>`,
  // 2 Slim icon rail with tooltip
  () => `<nav class="m m2">${ring(30)}${NAV.slice(0, 11).map((n, i) => `<div class="m-i${i === 1 ? " on" : ""}" title="${n[1]}"><span>${n[0]}</span>${i === 1 ? `<em>AI Chat</em>` : ""}</div>`).join("")}<div class="grow"></div><div class="m-i"><span>⚙</span></div><span class="av">A</span></nav>`,
  // 3 Workspace switcher (Notion-like)
  () => `<nav class="m m3"><div class="ws"><span class="av sq">A</span><div><b>Alex's Omnex</b><small>Claude · Personal ▾</small></div></div>
    <div class="m-search">⌕ Search or jump to… <kbd>Ctrl K</kbd></div>
    ${NAV.slice(0, 6).map((n, i) => `<div class="m-i${i === 1 ? " on" : ""}"><span>${n[0]}</span>${n[1]}</div>`).join("")}
    <div class="m-h">MORE <span>▾</span></div>${NAV.slice(6, 12).map((n) => `<div class="m-i dim"><span>${n[0]}</span>${n[1]}</div>`).join("")}
    <div class="m-foot"><div class="m-i"><span>✉</span>Feedback</div><div class="m-i"><span>«</span>Collapse</div></div></nav>`,
  // 4 Colored spaces (Arc-like)
  () => `<nav class="m m4"><div class="brand">${ring(28)}<b>Omnex</b></div>
    <div class="spaces">${[["✦", "#8b6cf6"], ["▤", "#f472b6"], ["⟳", "#2dd4bf"], ["▥", "#fbbf24"]].map(([ic, c], i) => `<span class="sp${i === 0 ? " on" : ""}" style="--c:${c}">${ic}</span>`).join("")}</div>
    ${NAV.map((n, i) => `<div class="m-i${i === 1 ? " on" : ""}" style="--c:${["#a78bfa", "#8b6cf6", "#60a5fa", "#f472b6", "#fb923c", "#2dd4bf", "#fbbf24", "#34d399", "#c084fc", "#94a3b8", "#5eead4", "#cbd5e1"][i]}"><span>${n[0]}</span>${n[1]}</div>`).join("")}</nav>`,
  // 5 Dense keyboard (Linear-like)
  () => `<nav class="m m5"><div class="brand">${ring(22)}<b>Omnex</b><span class="kb">⌘K</span></div>
    ${NAV.map((n, i) => `<div class="m-i${i === 1 ? " on" : ""}"><span>${n[0]}</span>${n[1]}<kbd>${i < 9 ? i + 1 : ""}</kbd>${i === 2 ? `<em class="dot">3</em>` : ""}</div>`).join("")}
    <div class="m-foot small">● Online · Claude 38% · ChatGPT 12%</div></nav>`,
  // 6 Cards with descriptions
  () => `<nav class="m m6"><div class="brand">${ring(30)}<b>OMNEX</b></div>
    ${[[1, "Talk to every AI"], [3, "Memory + instructions"], [5, "Queue & workflows"], [6, "Plans, limits, spend"], [10, "Claude, ChatGPT, GitHub"], [11, "Look & privacy"]].map(([i, d]) => `<div class="card-i${i === 1 ? " on" : ""}"><span>${NAV[i][0]}</span><div><b>${NAV[i][1]}</b><small>${d}</small></div></div>`).join("")}</nav>`,
  // 7 Icon grid dock (merged)
  () => `<nav class="m m7"><div class="brand">${ring(28)}<b>OMNEX</b><span class="m-collapse">«</span></div>
    <div class="grid">${NAV.slice(0, 12).map((n, i) => `<div class="g-i${i === 1 ? " on" : ""}"><span>${n[0]}</span><small>${n[1].split(" ")[0]}</small></div>`).join("")}</div></nav>`,
  // 8 Menu with live usage widgets
  () => `<nav class="m m8"><div class="brand">${ring(30)}<b>OMNEX</b><span class="m-collapse">«</span></div>
    ${NAV.slice(0, 9).map((n, i) => `<div class="m-i${i === 1 ? " on" : ""}"><span>${n[0]}</span>${n[1]}</div>`).join("")}
    <div class="m-foot"><div class="w-u"><small>Claude · 5-hour</small><div class="bar"><i style="width:38%"></i></div></div><div class="w-u"><small>ChatGPT · weekly</small><div class="bar warn"><i style="width:84%"></i></div></div><div class="m-i"><span>◉</span>Accounts</div><div class="m-i"><span>⚙</span>Settings</div></div></nav>`,
  // 9 Command-first
  () => `<nav class="m m9"><div class="brand">${ring(26)}<b>Omnex</b></div><div class="cmd">⌕ Type a command or search<kbd>Ctrl K</kbd></div>
    <div class="m-h">PINNED</div>${[1, 3, 6].map((i) => `<div class="m-i${i === 1 ? " on" : ""}"><span>${NAV[i][0]}</span>${NAV[i][1]}</div>`).join("")}
    <div class="m-h">ALL</div><div class="chips">${NAV.filter((_, i) => ![1, 3, 6].includes(i)).map((n) => `<span>${n[0]} ${n[1]}</span>`).join("")}</div></nav>`,
  // 10 Accounts-first
  () => `<nav class="m m10"><div class="brand">${ring(30)}<b>OMNEX</b><span class="m-collapse">«</span></div>
    <div class="acct-cards">${[["C", "Claude · Personal", 38, "#a78bfa"], ["G", "ChatGPT · Work", 12, "#2dd4bf"]].map(([l, n, p, c]) => `<div class="ac"><span class="ringp" style="--p:${p};--c:${c}"><b>${l}</b></span><div><b>${n}</b><small>${p}% of 5-hour</small></div><span>▾</span></div>`).join("")}</div>
    ${NAV.slice(0, 10).map((n, i) => `<div class="m-i${i === 1 ? " on" : ""}"><span>${n[0]}</span>${n[1]}</div>`).join("")}</nav>`,
];

// ---------- 10 chat lists ----------
const search = (cls = "") => `<div class="l-search ${cls}">⌕ Search chats <kbd>Ctrl K</kbd></div>`;
const rows = (fn) => groups().map((g) => `<div class="l-h">${g.toUpperCase()}</div>${CHATS.filter((c) => c.g === g).map(fn).join("")}`).join("");
const LISTS = [
  // 1 Clean grouped with new chat button
  () => `<aside class="l l1">${search()}<div class="l-new">✎ New chat <kbd>Ctrl N</kbd></div><div class="seg"><span class="on">Chats</span><span>Projects</span></div>
    <div class="l-h">PINNED</div>${CHATS.filter((c) => c.pin).map((c, i) => `<div class="r${i === 0 ? " on" : ""}">📌 ${c.t}</div>`).join("")}${rows((c) => `<div class="r"><b>${c.t}</b><small>${c.m} · ${c.when}</small></div>`)}</aside>`,
  // 2 Model avatars
  () => `<aside class="l l2">${search()}<div class="l-new">＋ New chat</div>${rows((c, i) => `<div class="r av-r${c.t.startsWith("Plan") ? " on" : ""}"><span class="mav" style="background:${c.c}">${c.m[0]}</span><div><b>${c.t}</b><small>${c.m}</small></div><em>${c.when}</em></div>`)}</aside>`,
  // 3 Project tree
  () => `<aside class="l l3">${search()}<div class="l-new">✎ New chat</div>${PROJ.map(([p, c, n], i) => `<div class="tree"><div class="tp"><span style="color:${c}">${i < 2 ? "▾" : "▸"} ■</span> ${p} <em>${n}</em></div>${i < 2 ? CHATS.filter((x) => x.proj === p).map((x) => `<div class="tc${x.t.startsWith("Plan") ? " on" : ""}">${x.t}</div>`).join("") : ""}</div>`).join("")}<div class="l-h">NO PROJECT</div><div class="tc">Quick question about CSS</div></aside>`,
  // 4 Pinned tiles grid
  () => `<aside class="l l4">${search()}<div class="tiles">${CHATS.slice(0, 6).map((c, i) => `<div class="tile${i === 0 ? " on" : ""}" style="--c:${c.c}"><span>${c.m[0]}</span><b>${c.t}</b></div>`).join("")}</div><div class="l-h">RECENT</div>${CHATS.map((c) => `<div class="r one">${c.t}<em>${c.when}</em></div>`).join("")}</aside>`,
  // 5 Dense single-line
  () => `<aside class="l l5">${search("tight")}${rows((c) => `<div class="r one${c.t.startsWith("Plan") ? " on" : ""}"><i style="background:${c.c}"></i>${c.t}<em>${c.m.split(" ")[0]}</em></div>`)}<div class="l-foot">7 chats · 2 pinned</div></aside>`,
  // 6 Preview cards
  () => `<aside class="l l6">${search()}${CHATS.slice(0, 5).map((c, i) => `<div class="pc${i === 0 ? " on" : ""}"><div class="row"><b>${c.t}</b><em>${c.when}</em></div><p>${c.snip}</p><span class="chip" style="--c:${c.c}">${c.m}</span></div>`).join("")}</aside>`,
  // 7 Filter chips + list
  () => `<aside class="l l7">${search()}<div class="chips">${["All", "Claude", "ChatGPT", "Local", "Pinned"].map((x, i) => `<span class="${i === 0 ? "on" : ""}">${x}</span>`).join("")}</div>${rows((c) => `<div class="r${c.t.startsWith("Plan") ? " on" : ""}"><b>${c.t}</b><small><i style="background:${c.c}"></i>${c.m} · ${c.when}</small></div>`)}</aside>`,
  // 8 Timeline
  () => `<aside class="l l8">${search()}<div class="tl">${rows((c) => `<div class="tl-r${c.t.startsWith("Plan") ? " on" : ""}"><span class="tl-dot" style="--c:${c.c}"></span><div><b>${c.t}</b><small>${c.when} · ${c.m}</small></div></div>`)}</div></aside>`,
  // 9 Big search + recents with keyboard
  () => `<aside class="l l9"><div class="l-search big">⌕ Search all chats and messages</div><div class="recent-q">${["launch post", "SQL", "Lisbon"].map((q) => `<span>${q}</span>`).join("")}</div>${rows((c, i) => `<div class="r${c.t.startsWith("Plan") ? " on" : ""}"><b>${c.t}</b><small>${c.proj} · ${c.when}</small></div>`)}</aside>`,
  // 10 Color-coded project folders + chats
  () => `<aside class="l l10">${search()}<div class="folders">${PROJ.map(([p, c, n]) => `<span style="--c:${c}">■ ${p} <em>${n}</em></span>`).join("")}</div><div class="l-new">✎ New chat in <b>Launch</b></div>${rows((c) => `<div class="r${c.t.startsWith("Plan") ? " on" : ""}" style="--c:${PROJ.find((p) => p[0] === c.proj)[1]}"><b>${c.t}</b><small>${c.proj} · ${c.when}</small></div>`)}</aside>`,
];

const NAMES = [
  ["Glass grouped", "Menu split into Work / Run / You with your profile at the bottom", "Pinned + date groups, Chats/Projects switch"],
  ["Slim icon rail", "Icons only with a floating label on the active item; most room for chat", "Model-colored avatars with times on the right"],
  ["Workspace switcher", "Your name + account at the top (like Notion), jump-to search, More folds away", "Chats shown inside their project folders"],
  ["Colored spaces", "Each section gets its own color, quick space dots at the top", "Pinned chats as tiles, then a compact recent list"],
  ["Dense keyboard", "Tight rows with number shortcuts, unread badges, live usage in the footer", "One line per chat with a model tag"],
  ["Cards", "Big cards with a one-line description for the main areas", "Preview cards with the last message"],
  ["Icon grid", "A 3×4 app-style grid instead of a list", "Filter chips: All, Claude, ChatGPT, Local, Pinned"],
  ["Live usage", "Menu with Claude and ChatGPT usage bars built in", "Timeline with colored dots per AI"],
  ["Command first", "A command bar at the top; pinned areas + chips for the rest", "Big search with recent searches"],
  ["Accounts first", "Claude and ChatGPT account cards with usage rings at the top", "Color-coded project folders, new chat goes into the chosen project"],
];

const CSS = `*{box-sizing:border-box;margin:0}body{width:1240px;height:860px;overflow:hidden;font:14px 'Plus Jakarta Sans','Segoe UI',sans-serif;color:#f4f2ff;background:radial-gradient(65% 65% at 55% 45%,rgba(60,38,110,.42),rgba(14,12,28,.96) 62%,#07060c 100%),#0c0a16}
.shell{display:flex;gap:14px;padding:18px;height:860px}.grow{flex:1}small{color:#a9a3c8;font-size:12px}em{font-style:normal;color:#a9a3c8;font-size:12px;margin-left:auto}kbd{font:11px 'Cascadia Mono',monospace;color:#a9a3c8;border:1px solid rgba(255,255,255,.14);border-radius:5px;padding:1px 5px;margin-left:auto}
.panel,.m,.l,.chat{border-radius:22px;border:1px solid rgba(255,255,255,.12);background:#16132b}
.m{width:230px;padding:14px 10px;display:flex;flex-direction:column;gap:3px;flex:none}.brand{display:flex;align-items:center;gap:10px;padding:4px 8px 12px;font-weight:800;letter-spacing:.14em}.ring{flex:none}
.m-i{display:flex;align-items:center;gap:12px;padding:9px 12px;border-radius:12px;color:#d9d4f3}.m-i span:first-child{width:18px;text-align:center;color:#5eead4}.m-i.on{background:linear-gradient(90deg,rgba(139,108,246,.38),rgba(45,212,191,.14));color:#fff}.m-i.dim{color:#a9a3c8}
.m-h{font-size:11px;font-weight:700;letter-spacing:.1em;color:#8f89b0;padding:12px 12px 4px;display:flex}.m-h span{margin-left:auto}.m-foot{margin-top:auto;border-top:1px solid rgba(255,255,255,.1);padding-top:10px;display:flex;flex-direction:column;gap:4px}.m-collapse{margin-left:auto;color:#a9a3c8;border:1px solid rgba(255,255,255,.14);border-radius:7px;padding:0 6px;font-size:12px;letter-spacing:0}
.av{width:34px;height:34px;border-radius:50%;display:grid;place-items:center;font-weight:800;background:linear-gradient(135deg,#8b6cf6,#2dd4bf);flex:none}.av.sq{border-radius:10px}.m-me{display:flex;align-items:center;gap:10px;padding:6px}.m-me div{display:flex;flex-direction:column}.m-me>span:last-child{margin-left:auto}
.l{width:290px;padding:14px 10px;display:flex;flex-direction:column;gap:3px;flex:none;overflow:hidden}.l-search{display:flex;align-items:center;gap:8px;padding:10px 12px;border-radius:12px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.04);color:#a9a3c8;margin-bottom:8px}.l-search.tight{padding:7px 10px;border-radius:9px}.l-search.big{padding:14px;font-size:15px;border-color:rgba(167,139,250,.5);box-shadow:0 0 0 3px rgba(167,139,250,.12)}
.l-new{padding:10px 12px;border-radius:12px;background:rgba(139,108,246,.22);display:flex;align-items:center;gap:8px;margin-bottom:6px;font-weight:600}.l-h{font-size:11px;font-weight:700;letter-spacing:.1em;color:#8f89b0;padding:12px 10px 4px}
.r{padding:8px 10px;border-radius:11px;display:flex;flex-direction:column;gap:2px}.r b{font-weight:600;font-size:13.5px}.r.on{background:rgba(167,139,250,.22);box-shadow:inset 0 0 0 1px rgba(167,139,250,.45)}.r.one{flex-direction:row;align-items:center;gap:8px;font-size:13px;padding:6px 10px}.r.one i{width:7px;height:7px;border-radius:50%;flex:none}
.chat{flex:1;display:flex;flex-direction:column;min-width:0}.ch-head{display:flex;align-items:center;padding:14px 18px;border-bottom:1px solid rgba(255,255,255,.08)}.ch-tools{margin-left:auto;display:flex;gap:10px;color:#a9a3c8;font-size:13px}.ch-tools i{font-style:normal}
.ch-mid{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:20px}.ch-mid h2{font-size:30px}.ch-mid p{color:#a9a3c8}.ch-box{width:min(560px,100%);margin-top:14px;border-radius:20px;border:1px solid rgba(94,234,212,.45);background:rgba(255,255,255,.04);padding:14px 16px;color:#8f89b0}.ch-bar{display:flex;gap:10px;align-items:center;margin-top:28px;font-size:13px}.ch-bar i{font-style:normal}.ch-model{margin-left:auto;padding:5px 12px;border-radius:99px;border:1px solid rgba(255,255,255,.14);color:#f4f2ff}.ch-acct{padding:5px 10px;border-radius:99px;border:1px solid rgba(94,234,212,.5);color:#f4f2ff}.ch-send{width:34px;height:34px;border-radius:11px;display:grid;place-items:center;background:linear-gradient(135deg,#8b6cf6,#2dd4bf);color:#fff}
.seg{display:flex;gap:4px;padding:3px;border-radius:10px;background:rgba(255,255,255,.05);margin-bottom:4px}.seg span{flex:1;text-align:center;padding:6px;border-radius:8px;color:#a9a3c8;font-size:13px}.seg .on{background:rgba(139,108,246,.4);color:#fff}
/* menu variants */
.m2{width:76px;align-items:center;gap:6px}.m2 .m-i{width:48px;height:44px;justify-content:center;padding:0;position:relative}.m2 .m-i em{position:absolute;left:60px;white-space:nowrap;background:#2a2450;color:#fff;padding:5px 10px;border-radius:8px;font-size:12px;box-shadow:0 8px 24px rgba(0,0,0,.4)}
.ws{display:flex;gap:10px;align-items:center;padding:8px;border-radius:12px;background:rgba(255,255,255,.05);margin-bottom:8px}.ws div{display:flex;flex-direction:column}.m-search{padding:8px 10px;border-radius:10px;border:1px solid rgba(255,255,255,.12);color:#a9a3c8;font-size:12.5px;display:flex;margin-bottom:8px}
.spaces{display:flex;gap:8px;padding:0 6px 10px}.sp{width:36px;height:36px;border-radius:11px;display:grid;place-items:center;background:color-mix(in srgb,var(--c) 22%,transparent);color:var(--c)}.sp.on{background:var(--c);color:#fff}.m4 .m-i span:first-child{color:var(--c)}.m4 .m-i.on{background:color-mix(in srgb,var(--c) 30%,transparent)}
.m5{width:210px;gap:0}.m5 .m-i{padding:6px 10px;font-size:13px;border-radius:7px}.m5 .m-i.on{background:rgba(255,255,255,.09)}.m5 .kb{margin-left:auto;font-size:11px;color:#a9a3c8;letter-spacing:0}.dot{background:#f472b6;color:#fff;border-radius:99px;padding:0 6px;margin-left:6px}.m-foot.small{font-size:11.5px;color:#a9a3c8;padding:10px}
.card-i{display:flex;gap:12px;align-items:center;padding:12px;border-radius:14px;border:1px solid rgba(255,255,255,.08);background:rgba(255,255,255,.03);margin-bottom:6px}.card-i>span{width:34px;height:34px;border-radius:10px;display:grid;place-items:center;background:rgba(139,108,246,.25);color:#5eead4;flex:none}.card-i div{display:flex;flex-direction:column}.card-i.on{border-color:rgba(94,234,212,.5);background:rgba(139,108,246,.2)}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.g-i{display:flex;flex-direction:column;align-items:center;gap:6px;padding:12px 4px;border-radius:14px;background:rgba(255,255,255,.04)}.g-i span{font-size:18px;color:#5eead4}.g-i small{font-size:11px;color:#d9d4f3}.g-i.on{background:linear-gradient(135deg,rgba(139,108,246,.5),rgba(45,212,191,.25))}
.w-u{padding:6px 10px}.bar{height:6px;border-radius:99px;background:rgba(255,255,255,.08);margin-top:4px;overflow:hidden}.bar i{display:block;height:100%;background:linear-gradient(90deg,#a78bfa,#2dd4bf)}.bar.warn i{background:linear-gradient(90deg,#fbbf24,#f59e0b)}
.cmd{display:flex;gap:6px;align-items:center;padding:12px;border-radius:14px;background:linear-gradient(90deg,rgba(139,108,246,.3),rgba(45,212,191,.15));font-size:13px;margin-bottom:6px}.chips{display:flex;flex-wrap:wrap;gap:6px;padding:4px 6px}.chips span{padding:5px 10px;border-radius:99px;border:1px solid rgba(255,255,255,.12);font-size:12px;color:#d9d4f3}.chips .on{background:rgba(139,108,246,.45);border-color:transparent;color:#fff}
.acct-cards{display:flex;flex-direction:column;gap:8px;margin-bottom:10px}.ac{display:flex;gap:10px;align-items:center;padding:10px;border-radius:14px;background:rgba(255,255,255,.05)}.ac div{display:flex;flex-direction:column;font-size:13px}.ac>span:last-child{margin-left:auto;color:#a9a3c8}.ringp{width:38px;height:38px;border-radius:50%;display:grid;place-items:center;background:conic-gradient(var(--c) calc(var(--p)*1%),rgba(255,255,255,.1) 0);flex:none;position:relative}.ringp b{width:30px;height:30px;border-radius:50%;background:#16132b;display:grid;place-items:center;font-size:12px}
/* list variants */
.av-r{flex-direction:row;align-items:center;gap:10px}.av-r div{display:flex;flex-direction:column;min-width:0}.mav{width:30px;height:30px;border-radius:50%;display:grid;place-items:center;font-weight:800;font-size:13px;color:#120f22;flex:none}
.tree{margin-bottom:4px}.tp{padding:8px 10px;font-weight:700;display:flex;gap:6px}.tc{padding:6px 10px 6px 30px;border-radius:9px;font-size:13px;color:#d9d4f3}.tc.on{background:rgba(167,139,250,.22)}
.tiles{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:4px}.tile{padding:10px;border-radius:14px;background:color-mix(in srgb,var(--c) 14%,transparent);border:1px solid color-mix(in srgb,var(--c) 30%,transparent);display:flex;flex-direction:column;gap:6px;height:84px}.tile span{width:24px;height:24px;border-radius:7px;background:var(--c);color:#120f22;display:grid;place-items:center;font-weight:800;font-size:12px}.tile b{font-size:12.5px;line-height:1.25}.tile.on{box-shadow:0 0 0 2px rgba(94,234,212,.6)}
.l5{width:250px}.l5 .r.one{padding:5px 8px}.l-foot{margin-top:auto;font-size:11.5px;color:#8f89b0;padding:8px}
.pc{padding:12px;border-radius:14px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.07);margin-bottom:8px;display:flex;flex-direction:column;gap:6px}.pc .row{display:flex}.pc p{color:#a9a3c8;font-size:12.5px;line-height:1.35}.chip{align-self:flex-start;font-size:11px;padding:2px 8px;border-radius:99px;background:color-mix(in srgb,var(--c) 20%,transparent);color:var(--c)}.pc.on{border-color:rgba(94,234,212,.5)}
.l7 .chips{padding:0 0 6px}.l7 .r small{display:flex;align-items:center;gap:6px}.l7 .r small i{width:7px;height:7px;border-radius:50%}
.tl{position:relative;padding-left:8px}.tl:before{content:"";position:absolute;left:15px;top:0;bottom:0;width:2px;background:rgba(255,255,255,.1)}.tl-r{display:flex;gap:12px;align-items:flex-start;padding:8px 6px;border-radius:11px;position:relative}.tl-r div{display:flex;flex-direction:column}.tl-dot{width:14px;height:14px;border-radius:50%;background:var(--c);box-shadow:0 0 0 4px #16132b;flex:none;margin-top:3px}.tl-r.on{background:rgba(167,139,250,.18)}
.recent-q{display:flex;gap:6px;padding:0 4px 6px}.recent-q span{font-size:12px;padding:3px 9px;border-radius:99px;background:rgba(255,255,255,.06);color:#d9d4f3}
.folders{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px}.folders span{padding:5px 10px;border-radius:10px;background:color-mix(in srgb,var(--c) 16%,transparent);color:#f4f2ff;font-size:12.5px}.folders span{border-left:3px solid var(--c)}.l10 .r{border-left:3px solid var(--c);border-radius:4px 11px 11px 4px}
.label{position:absolute;left:18px;bottom:16px;right:18px;display:flex;gap:12px;align-items:center;padding:10px 16px;border-radius:14px;background:rgba(10,8,20,.88);border:1px solid rgba(255,255,255,.14);font-size:13px}.label b{font-size:16px;color:#fff}.label .n{width:30px;height:30px;border-radius:9px;display:grid;place-items:center;background:linear-gradient(135deg,#8b6cf6,#2dd4bf);font-weight:800}`;

(async () => {
  const b = await chromium.launch({ channel: "msedge" });
  const page = await b.newPage({ viewport: { width: 1240, height: 860 }, deviceScaleFactor: 1.5 });
  for (let i = 0; i < 10; i++) {
    const [name, m, l] = NAMES[i];
    const html = `<!doctype html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body><div class="shell">${MENUS[i]()}${LISTS[i]()}${chatArea}</div>
      <div class="label"><span class="n">${i + 1}</span><div><b>${name}</b><div><small>Menu: ${m} · Chat list: ${l}</small></div></div></div></body></html>`;
    await page.setContent(html);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: path.join(OUT, `design-${String(i + 1).padStart(2, "0")}.png`) });
  }
  // contact sheet
  const files = fs.readdirSync(OUT).filter((f) => /^design-\d+\.png$/.test(f)).sort();
  const sheet = await b.newPage({ viewport: { width: 2480, height: 400 } });
  await sheet.setContent(`<body style="margin:0;background:#07060c;display:grid;grid-template-columns:1fr 1fr;gap:10px;padding:10px">${files.map((f) => `<img src="data:image/png;base64,${fs.readFileSync(path.join(OUT, f)).toString("base64")}" style="width:100%">`).join("")}</body>`);
  await sheet.screenshot({ path: path.join(OUT, "sheet.png"), fullPage: true });
  await b.close();
  console.log("designs", files.length);
})();
