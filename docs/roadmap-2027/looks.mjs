// Ten new Omnex looks, each rendered for Windows, Mac and the phone, plus the
// Omnex Mobile 2.0 screens. Same real Omnex content on every screen (like
// docs/build-layout-designs-pdf.mjs); only placement and style change.
// Deterministic: system fonts only, no network.

// Hex mark path from src/components/HexMark.tsx. The logo stays purple in every look.
const hexMark = (s = 22) => `<svg width="${s}" height="${s}" viewBox="0 0 32 32"><defs><linearGradient id="lg${s}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c9a6ff"/><stop offset="1" stop-color="#7c2cff"/></linearGradient></defs><path d="M16 3.5 26.8 9.75v12.5L16 28.5 5.2 22.25V9.75z" fill="none" stroke="url(#lg${s})" stroke-width="4.2" stroke-linejoin="round"/><path d="M16 9.5 21.6 12.75v6.5L16 22.5 10.4 19.25v-6.5z" fill="none" stroke="#6a1fd8" stroke-width="2" stroke-linejoin="round" opacity=".55"/></svg>`;

export const NAV = [
  ["Overview", "◧"], ["AI Chat", "✦"], ["Messages", "✉"], ["Projects", "▣"], ["Automation", "⟳"], ["Usage", "⧗"], ["Local AI Center", "⬢"],
  ["Connections", "⇄"], ["Installs", "⤓"], ["Developer Studio", "⌨"], ["GitHub & skills", "⌘"], ["Analytics", "▥"], ["Settings", "⚙"],
];
const CONVS = [
  ["Refactor sync engine", "Claude Opus 5.5", "2m"], ["Lisbon trip plan", "GPT-5", "1h"], ["Local RAG test", "Qwen 3 8B · local", "3h"],
  ["Release notes 5.2", "Claude Opus 5.5", "Yest"], ["SQL index tuning", "GPT-5", "Mon"], ["Grant proposal outline", "Claude Sonnet 5.5", "Sun"],
];
const MSGS = [
  ["u", "Can you summarize what changed in the sync engine this week?"],
  ["a", "Three changes landed: conflict-free merges for project notes, retry with backoff when the server is offline, and encrypted key backup. Want a changelog draft?"],
  ["u", "Yes. Queue a task to post it at 9:00 AM."],
  ["a", "Done. Task #14 is queued for 9:00 AM. It falls back to GPT-5 if Claude hits the usage limit."],
];
const QUEUE = [["#14 Post changelog", "9:00 AM"], ["#15 Nightly backup", "2:30 AM"], ["#16 Summarize inbox", "7:30 AM"]];
const LIMITS = [["Claude", 62, "2h 14m"], ["ChatGPT", 95, "Wed 11:06 PM"], ["Local", 0, "no limit"]];

const BASE = `
*{box-sizing:border-box;margin:0;padding:0} html,body{width:100%;height:100%;overflow:hidden}
body{background:var(--desk,var(--bg));color:var(--fg);font:var(--fs,13px)/1.42 var(--font);}
i,em{font-style:normal}
.mut{color:var(--mut)} .mono{font-family:var(--mono,Consolas,monospace)}
.pan{background:var(--pan);border:var(--bw,1px) solid var(--bd);border-radius:var(--r);box-shadow:var(--sh,none)}
.brand{display:flex;align-items:center;gap:8px;font-weight:800;letter-spacing:3px;font-size:14px;white-space:nowrap;font-family:var(--hfont,var(--font))}
.nav{display:flex;flex-direction:column;gap:2px}
.ni{display:flex;align-items:center;gap:10px;padding:6px 10px;border-radius:calc(var(--r)*.7);color:var(--mut);white-space:nowrap;position:relative}
.ni i{width:18px;text-align:center;font-size:14px}
.ni.on{background:var(--navon,var(--acc));color:var(--navonf,var(--onacc))}
.cv{padding:8px 10px;border-radius:calc(var(--r)*.7)} .cv b{display:block;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cv small{color:var(--mut);font-size:.86em} .cv.on{background:var(--pan2)}
.msgs{display:flex;flex-direction:column;gap:14px}
.msg{display:flex;gap:10px;align-items:flex-start;max-width:86%} .msg.u{align-self:flex-end;flex-direction:row-reverse}
.av{width:26px;height:26px;border-radius:50%;flex:none;display:grid;place-items:center;font-size:11px;font-weight:700;background:var(--pan2)}
.msg.a .av{background:transparent}
.bb{padding:9px 13px;border-radius:var(--r);line-height:1.5}
.msg.u .bb{background:var(--ub,var(--acc));color:var(--uf,var(--onacc))} .msg.a .bb{background:var(--ab,var(--pan2));color:var(--af,var(--fg))}
.meta{font-size:.78em;color:var(--mut);margin:0 2px 3px}
.comp{background:var(--pan);border:var(--bw,1px) solid var(--bd);border-radius:var(--r);padding:10px 12px}
.comp .ta{color:var(--mut);padding:2px 2px 10px}
.row{display:flex;align-items:center;gap:8px}
.btn{display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:calc(var(--r)*.7);border:var(--bw,1px) solid var(--bd);background:var(--pan2);color:var(--fg);font-size:12px;white-space:nowrap}
.btn.pri{background:var(--acc);color:var(--onacc);border-color:transparent;font-weight:600}
.chip{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:99px;border:var(--bw,1px) solid var(--bd);background:var(--pan);font-size:12px;white-space:nowrap}
.dot{width:7px;height:7px;border-radius:50%;background:var(--ok,#3ecf8e);display:inline-block}
.sw{width:26px;height:15px;border-radius:9px;background:var(--acc);position:relative;display:inline-block}.sw:after{content:"";position:absolute;right:2px;top:2px;width:11px;height:11px;border-radius:50%;background:var(--onacc)}
.bar{height:6px;border-radius:4px;background:var(--pan2);overflow:hidden}.bar i{display:block;height:100%;background:var(--acc)}
.h{font-family:var(--hfont,var(--font));font-weight:var(--hw,700)}
.lbl{font-size:10.5px;letter-spacing:1.2px;text-transform:uppercase;color:var(--mut);font-weight:600}
`;

// ---------------------------------------------------------------- parts
const nav = (o = {}) => `<nav class="nav ${o.cls || ""}">${NAV.map(([l, ic], k) => `<div class="ni${k === 1 ? " on" : ""}"><i>${ic}</i>${o.icons ? "" : `<span>${o.short && l.length > 12 ? l.split(" ")[0] : l}</span>`}</div>`).join("")}</nav>`;
const convs = (n = 6) => `<div class="convs">${CONVS.slice(0, n).map(([t, m, w], k) => `<div class="cv${k === 0 ? " on" : ""}"><b>${t}</b><small>${m} · ${w}</small></div>`).join("")}</div>`;
const thread = () => `<div class="msgs">${MSGS.map(([r, t]) => `<div class="msg ${r}"><div class="av">${r === "u" ? "A" : hexMark(18)}</div><div><div class="meta">${r === "u" ? "You" : "Claude Opus 5.5"}</div><div class="bb">${t}</div></div></div>`).join("")}</div>`;
const model = () => `<span class="chip model"><i class="dot" style="background:#d97757"></i>Claude Opus 5.5 ▾</span>`;
const composer = (extra = "") => `<div class="comp ${extra}"><div class="ta">Message Claude Opus 5.5… type / for templates</div><div class="row"><span class="btn">＋ Attach</span><span class="btn">☰ Templates</span><span class="btn">Voice</span><span style="flex:1"></span><span class="btn pri">Send ➤</span></div></div>`;
const online = () => `<span class="chip"><span class="sw"></span>Online</span>`;
const sync = () => `<span class="chip"><i class="dot"></i>Synced</span>`;
const settingsBtn = () => `<span class="btn">⚙ Settings</span>`;
const limits = () => LIMITS.map(([n, p, w]) => `<div style="margin:8px 0"><div class="row" style="justify-content:space-between"><b style="font-weight:600">${n}</b><span class="mut" style="font-size:11px">${p ? p + "% · " : ""}${w}</span></div><div class="bar"><i style="width:${p}%"></i></div></div>`).join("");
const queue = () => QUEUE.map(([t, w]) => `<div class="row" style="justify-content:space-between;padding:6px 0;border-top:1px solid var(--bd)"><span>${t}</span><span class="mut">${w}</span></div>`).join("");
const ring = (p, label, sub) => `<div style="text-align:center"><svg width="86" height="86" viewBox="0 0 36 36"><circle cx="18" cy="18" r="15" fill="none" stroke="var(--pan2)" stroke-width="3.6"/><circle cx="18" cy="18" r="15" fill="none" stroke="var(--acc)" stroke-width="3.6" stroke-linecap="round" stroke-dasharray="${(p / 100) * 94.2} 94.2" transform="rotate(-90 18 18)"/><text x="18" y="20.5" text-anchor="middle" font-size="8" font-weight="700" fill="var(--fg)">${p}%</text></svg><div style="font-weight:600">${label}</div><div class="mut" style="font-size:11px">${sub}</div></div>`;
const chatHead = () => `<div class="row chat-head" style="justify-content:space-between;padding:12px 18px;border-bottom:1px solid var(--bd)"><div><div class="h" style="font-size:16px">Refactor sync engine</div><div class="mut" style="font-size:11px">Project · Omnex 5.2</div></div><div class="row">${model()}<span class="seg"><b>✦ Chat</b><span>⁂ Multi-AI</span></span></div></div>`;

// ---------------------------------------------------------------- desktop layouts
const L = {
  // 1. nav | conversations | chat | inspector
  sidebar3: (k) => `<div class="L main ${k.flip ? "flip" : ""}">
    <aside class="side" style="width:220px;padding:14px 10px;display:flex;flex-direction:column;gap:12px;border-right:1px solid var(--bd);background:var(--side,var(--pan))"><div class="brand">${hexMark()}OMNEX</div>${nav()}<div style="flex:1"></div><div style="display:flex;flex-direction:column;gap:6px">${online()}${sync()}</div></aside>
    <section style="width:250px;padding:14px 10px;border-right:1px solid var(--bd)"><div class="row" style="justify-content:space-between;margin-bottom:10px"><span class="lbl">Chats</span><span class="btn">＋ New</span></div><div class="chip" style="width:100%;margin-bottom:10px">⌕ Search chats</div>${convs()}</section>
    <main style="flex:1;display:flex;flex-direction:column;min-width:0">${chatHead()}<div style="flex:1;padding:18px 22px;overflow:hidden">${thread()}</div><div style="padding:12px 18px">${composer()}</div></main>
    <aside style="width:280px;padding:14px;border-left:1px solid var(--bd);background:var(--side,var(--pan));display:flex;flex-direction:column;gap:14px"><div><div class="lbl">Model</div><div style="margin-top:6px">${model()}</div><div class="mut" style="font-size:11px;margin-top:6px">200K context · $15 / $75 per 1M</div></div><div><div class="lbl">Usage limits</div>${limits()}</div><div><div class="lbl">Queue</div>${queue()}</div><div style="flex:1"></div>${settingsBtn()}</aside></div>`,

  // 2. top nav + centered chat column + side panel
  topnav: (k) => `<header class="row" style="padding:12px 22px;gap:22px;border-bottom:1px solid var(--bd);background:var(--side,var(--pan))"><div class="brand">${hexMark()}OMNEX</div><div class="row tabs" style="gap:4px;flex:1">${NAV.slice(0, 9).map(([l], i) => `<span class="ni${i === 1 ? " on" : ""}" style="padding:6px 10px">${l}</span>`).join("")}<span class="ni">More ▾</span></div>${online()}${sync()}${settingsBtn()}</header>
    <div class="L main ${k.flip ? "flip" : ""}"><section style="width:240px;padding:16px 12px;border-right:1px solid var(--bd)"><div class="row" style="justify-content:space-between;margin-bottom:10px"><span class="lbl">Chats</span><span class="btn">＋</span></div>${convs()}</section>
    <main style="flex:1;display:flex;justify-content:center;min-width:0"><div style="width:100%;max-width:760px;display:flex;flex-direction:column"><div class="row" style="justify-content:space-between;padding:18px 0 10px"><div class="h" style="font-size:22px">Refactor sync engine</div>${model()}</div><div style="flex:1;overflow:hidden">${thread()}</div><div style="padding:14px 0 20px">${composer()}</div></div></main>
    <aside style="width:290px;padding:16px;border-left:1px solid var(--bd);display:flex;flex-direction:column;gap:14px"><div class="pan" style="padding:14px"><div class="lbl">Usage limits</div>${limits()}</div><div class="pan" style="padding:14px"><div class="lbl">Queue · 3 tasks</div>${queue()}</div></aside></div>`,

  // 3. icon rail | conversations | chat | ring tiles
  rail: (k) => `<div class="L main ${k.flip ? "flip" : ""}"><aside style="width:76px;padding:14px 8px;display:flex;flex-direction:column;align-items:center;gap:14px;background:var(--side,var(--pan));border-right:1px solid var(--bd)">${hexMark(30)}${nav({ icons: true, cls: "railnav" })}<div style="flex:1"></div><span class="sw" title="Online"></span><i class="dot" title="Synced"></i><span style="font-size:18px">⚙</span></aside>
    <section style="width:260px;padding:18px 12px;border-right:1px solid var(--bd)"><div class="h" style="font-size:20px;margin-bottom:12px">Chats</div><div class="chip" style="width:100%;margin-bottom:10px">⌕ Search</div>${convs()}</section>
    <main style="flex:1;display:flex;flex-direction:column;min-width:0">${chatHead()}<div style="flex:1;padding:20px 24px;overflow:hidden">${thread()}</div><div style="padding:12px 20px 18px">${composer()}</div></main>
    <aside style="width:300px;padding:16px;display:grid;gap:14px;align-content:start;border-left:1px solid var(--bd)"><div class="pan" style="padding:14px;display:flex;justify-content:space-around">${ring(62, "Claude", "2h 14m")}${ring(95, "ChatGPT", "Wed 11:06 PM")}</div><div class="pan" style="padding:14px"><div class="lbl">This month</div><div class="h" style="font-size:26px;margin:4px 0">$11.40 <span class="mut" style="font-size:13px">of $40</span></div><div class="bar"><i style="width:28%"></i></div></div><div class="pan" style="padding:14px"><div class="lbl">Queue</div>${queue()}</div></aside></div>`,

  // 4. floating pill nav, floating cards, floating composer
  pill: (k) => `<div class="pillnav row" style="position:absolute;left:50%;top:18px;transform:translateX(-50%);gap:4px;padding:6px;border-radius:99px;z-index:2" >${NAV.slice(0, 8).map(([l, ic], i) => `<span class="ni${i === 1 ? " on" : ""}" style="border-radius:99px;padding:7px 12px"><i>${ic}</i>${({ "AI Chat": "Chat", "Local AI Center": "Local AI" })[l] || l}</span>`).join("")}<span class="ni" style="border-radius:99px">⋯</span></div>
    <div class="brand" style="position:absolute;left:24px;top:28px">${hexMark(26)}OMNEX</div><div class="row" style="position:absolute;right:24px;top:24px">${online()}${sync()}<span class="btn">⚙</span></div>
    <div class="L main ${k.flip ? "flip" : ""}" style="padding:86px 24px 24px;gap:20px"><section class="pan float" style="width:250px;padding:14px"><div class="lbl" style="margin-bottom:8px">Chats</div>${convs()}</section>
    <main style="flex:1;display:flex;flex-direction:column;min-width:0;max-width:820px;margin:0 auto"><div class="row" style="justify-content:space-between;margin-bottom:14px"><div class="h" style="font-size:22px">Refactor sync engine</div>${model()}</div><div style="flex:1;overflow:hidden">${thread()}</div>${composer("float pillcomp")}</main>
    <aside style="width:260px;display:flex;flex-direction:column;gap:14px"><div class="pan float" style="padding:14px"><div class="lbl">Usage</div>${limits()}</div><div class="pan float" style="padding:14px"><div class="lbl">Queue</div>${queue()}</div></aside></div>`,

  // 5. command strip + list + chat + status bar meters
  command: (k) => `<header class="row" style="padding:10px 16px;gap:14px;border-bottom:1px solid var(--bd);background:var(--side,var(--pan))"><div class="brand">${hexMark()}OMNEX</div><div class="cmd" style="flex:1;max-width:620px;margin:0 auto;padding:7px 14px;border:1px solid var(--bd);border-radius:var(--r);background:var(--bg);color:var(--mut)">⌕ Search or run a command…  <span style="float:right" class="mono">Ctrl K</span></div>${model()}${settingsBtn()}</header>
    <div class="L main ${k.flip ? "flip" : ""}"><aside style="width:200px;padding:12px 8px;border-right:1px solid var(--bd)">${nav({ short: true })}</aside><section style="width:250px;padding:12px 10px;border-right:1px solid var(--bd)"><div class="lbl" style="margin:2px 0 8px">Chats</div>${convs()}</section>
    <main style="flex:1;display:flex;flex-direction:column;min-width:0">${chatHead()}<div style="flex:1;padding:18px 22px;overflow:hidden">${thread()}</div><div style="padding:10px 18px 14px">${composer()}</div></main></div>
    <footer class="row statusbar mono" style="height:30px;padding:0 14px;gap:18px;border-top:1px solid var(--bd);background:var(--side,var(--pan));font-size:11.5px"><span>● Online</span><span>⟳ Synced 12:04</span><span>Claude <span class="mbar"><i style="width:62%"></i></span> 62%</span><span>ChatGPT <span class="mbar"><i style="width:95%"></i></span> 95%</span><span>Queue 3</span><span style="flex:1"></span><span>$11.40 / $40</span></footer>`,

  // 6. Fluent navigation pane + chat + tabbed inspector
  fluent: (k) => `<div class="L main ${k.flip ? "flip" : ""}"><aside style="width:250px;padding:10px 8px;display:flex;flex-direction:column;gap:6px;background:var(--side,transparent)"><div class="row" style="padding:6px 8px;gap:12px"><span style="font-size:16px">☰</span><div class="brand">${hexMark()}Omnex</div></div><div class="chip" style="margin:6px 6px 8px">⌕ Search</div>${nav({ cls: "fluentnav" })}<div style="flex:1"></div><div class="row" style="padding:6px 10px">${online()}</div><div class="row" style="padding:0 10px 8px">${sync()}</div></aside>
    <main class="pan" style="flex:1;display:flex;flex-direction:column;min-width:0;margin:8px 0 8px;border-radius:var(--r)">${chatHead()}<div style="display:flex;flex:1;min-height:0"><section style="width:240px;padding:12px 10px;border-right:1px solid var(--bd)">${convs()}</section><div style="flex:1;display:flex;flex-direction:column"><div style="flex:1;padding:18px 22px;overflow:hidden">${thread()}</div><div style="padding:10px 18px 16px">${composer()}</div></div></div></main>
    <aside style="width:290px;padding:14px;display:flex;flex-direction:column;gap:12px"><div class="row seg2" style="gap:4px"><span class="btn pri">Model</span><span class="btn">Usage</span><span class="btn">Queue</span></div><div class="pan" style="padding:14px">${model()}<div class="mut" style="font-size:11px;margin-top:8px">200K context · fallback GPT-5</div></div><div class="pan" style="padding:14px"><div class="lbl">Usage limits</div>${limits()}</div><div class="pan" style="padding:14px"><div class="lbl">Queue</div>${queue()}</div><div style="flex:1"></div>${settingsBtn()}</aside></div>`,
};

const LAYOUT_CSS = `.L{display:flex;flex:1;min-height:0}.L.flip{flex-direction:row-reverse}.L.flip>aside,.L.flip>section{border-left:1px solid var(--bd);border-right:0!important}
.seg{display:inline-flex;gap:2px;padding:3px;border-radius:calc(var(--r)*.8);background:var(--pan2);font-size:12px}.seg>*{padding:3px 9px;border-radius:calc(var(--r)*.6)}.seg b{background:var(--acc);color:var(--onacc)}
.railnav .ni{padding:8px;justify-content:center}.railnav .ni i{font-size:17px}
.mbar{display:inline-block;width:70px;height:6px;border-radius:3px;background:var(--pan2);vertical-align:middle;overflow:hidden}.mbar i{display:block;height:100%;background:var(--acc)}`;

// ---------------------------------------------------------------- platform chrome
function desktop(look, platform) {
  const mac = platform === "mac";
  const font = mac ? `"SF Pro Text","Helvetica Neue",Helvetica,Arial,sans-serif` : look.font;
  const chrome = mac
    ? `<div class="tb row" style="height:40px;padding:0 14px;gap:8px;position:relative;background:var(--chrome,var(--side,var(--pan)));border-bottom:1px solid var(--bd)"><i style="width:12px;height:12px;border-radius:50%;background:#ff5f57"></i><i style="width:12px;height:12px;border-radius:50%;background:#febc2e"></i><i style="width:12px;height:12px;border-radius:50%;background:#28c840"></i><span style="position:absolute;left:50%;transform:translateX(-50%);font-weight:600;font-size:13px">Omnex — Refactor sync engine</span></div>`
    : `<div class="tb row" style="height:32px;padding-left:12px;gap:8px;background:var(--chrome,var(--side,var(--pan)));border-bottom:1px solid var(--bd);font-size:12px">${hexMark(16)}<span>Omnex</span><span style="flex:1"></span><span class="wc">—</span><span class="wc">▢</span><span class="wc">✕</span></div>`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>${BASE}${LAYOUT_CSS}
:root{${look.vars};--font:${font}}
.win{position:absolute;inset:${mac ? "18px" : "0"};display:flex;flex-direction:column;background:var(--bg);overflow:hidden;${mac ? "border-radius:12px;box-shadow:0 24px 60px rgba(0,0,0,.45);" : ""}}
.wc{width:44px;text-align:center;opacity:.8}
body{background:${mac ? look.wallpaper || "linear-gradient(135deg,#2b1d4e,#0f0c1c)" : "var(--bg)"}}
${look.css || ""}</style></head><body><div class="win">${chrome}<div style="flex:1;display:flex;flex-direction:column;min-height:0;position:relative">${L[look.layout](look)}</div></div></body></html>`;
}

// ---------------------------------------------------------------- phone (Mobile 2.0 home)
const phoneNavItems = [["⌂", "Home"], ["✦", "Chat"], ["☑", "Tasks"], ["▥", "Stats"], ["⬢", "PC"]];
function phoneNav(kind, on = 0) {
  if (kind === "top") return `<div class="row ptabs" style="gap:4px;padding:6px 14px 10px;overflow:hidden">${phoneNavItems.map(([, l], i) => `<span class="ptab${i === on ? " on" : ""}">${l}</span>`).join("")}</div>`;
  const items = phoneNavItems.map(([ic, l], i) => `<div class="pni${i === on ? " on" : ""}"><i>${ic}</i><span>${l}</span></div>`).join("");
  if (kind === "pill") return `<div class="pbar pill row">${items}</div>`;
  return `<div class="pbar row">${items}</div>`;
}
const PHONE_CSS = `.phone{position:absolute;inset:0;display:flex;flex-direction:column;background:var(--bg)}
.status{height:30px;padding:0 20px;display:flex;align-items:center;justify-content:space-between;font-size:12px;font-weight:600}
.appbar{padding:6px 18px 10px;display:flex;align-items:center;justify-content:space-between}
.pbody{flex:1;overflow:hidden;padding:4px 16px;display:flex;flex-direction:column;gap:12px}
.pcard{background:var(--pan);border:var(--bw,1px) solid var(--bd);border-radius:var(--r);padding:14px;box-shadow:var(--sh,none)}
.pbar{justify-content:space-around;padding:8px 6px 14px;border-top:1px solid var(--bd);background:var(--side,var(--pan))}
.pbar.pill{margin:0 14px 16px;border-radius:99px;border:1px solid var(--bd);padding:6px}
.pni{display:flex;flex-direction:column;align-items:center;gap:2px;font-size:10.5px;color:var(--mut);padding:4px 10px;border-radius:14px}.pni i{font-size:17px}
.pni.on{color:var(--acc)}.pni.on i{background:var(--pnion,transparent);border-radius:12px;padding:0 10px}
.ptab{padding:6px 12px;border-radius:99px;color:var(--mut);font-size:13px}.ptab.on{background:var(--acc);color:var(--onacc)}
.ask{display:flex;align-items:center;gap:8px;padding:10px 12px;border-radius:calc(var(--r)*1.2);border:1px solid var(--bd);background:var(--pan2);color:var(--mut)}
.ask b{margin-left:auto;background:var(--acc);color:var(--onacc);border-radius:99px;width:30px;height:30px;display:grid;place-items:center}
.trow{display:flex;align-items:center;gap:10px;padding:8px 0;border-top:1px solid var(--bd)}.trow:first-of-type{border-top:0}`;

function phoneHome(look) {
  const k = look.phoneNav || "bottom";
  return `<div class="phone"><div class="status"><span>9:41</span><span>▲ ◆ ▮▮▮ 86%</span></div>
  <div class="appbar"><div class="brand">${hexMark(24)}OMNEX</div><div class="row"><span class="chip" style="font-size:11px"><i class="dot"></i>PC online</span></div></div>
  ${k === "top" ? phoneNav("top") : ""}
  <div class="pbody">
    <div><div class="h" style="font-size:24px">Good evening</div><div class="mut">Everything synced 2 min ago</div></div>
    <div class="ask">✦ Ask any model…<span class="chip" style="font-size:10.5px;padding:2px 8px">Qwen 3 8B · local</span><b>➤</b></div>
    <div class="pcard"><div class="row" style="justify-content:space-between"><span class="lbl">Usage limits</span><span class="mut" style="font-size:11px">live</span></div>${look.phoneRings ? `<div class="row" style="justify-content:space-around;margin-top:6px">${ring(62, "Claude", "2h 14m")}${ring(95, "ChatGPT", "Wed 11:06 PM")}</div>` : limits()}</div>
    <div class="row" style="gap:12px"><div class="pcard" style="flex:1"><div class="lbl">This month</div><div class="h" style="font-size:22px">$11.40</div><div class="mut" style="font-size:11px">of $40 · forecast $27</div></div><div class="pcard" style="flex:1"><div class="lbl">Tokens · 7 days</div><div class="h" style="font-size:22px">81.7k</div><svg width="100%" height="22" viewBox="0 0 100 22" preserveAspectRatio="none"><polyline points="0,18 15,14 30,16 45,9 60,11 75,5 100,7" fill="none" stroke="var(--acc)" stroke-width="2"/></svg></div></div>
    <div class="pcard"><div class="lbl" style="margin-bottom:4px">Tasks</div>${[["Post changelog", "Queued · 9:00 AM", "var(--acc)"], ["Summarize inbox", "Waiting for usage reset", "#e3a008"], ["Nightly tests", "Done · 2 answers", "#3ecf8e"]].map(([t, s, c]) => `<div class="trow"><i class="dot" style="background:${c}"></i><div style="flex:1"><b style="font-weight:600">${t}</b><div class="mut" style="font-size:11px">${s}</div></div><span class="mut">›</span></div>`).join("")}</div>
  </div>${k !== "top" ? phoneNav(k) : ""}</div>`;
}
export function phone(look, screen = phoneHome) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>${BASE}${LAYOUT_CSS}${PHONE_CSS}
:root{${look.vars};--font:${look.phoneFont || `Roboto,"Segoe UI",Arial,sans-serif`}}
html{zoom:2}body{background:var(--bg)}${look.css || ""}${look.phoneCss || ""}</style></head><body>${screen(look)}</body></html>`;
}
export const renderDesktop = desktop;

// ---------------------------------------------------------------- the ten looks
const where = (nav, composer, modelP, onl, syn, set) => ({ nav, composer, model: modelP, online: onl, sync: syn, settings: set });
export const LOOKS = [
  {
    slug: "mica-violet", name: "Mica Violet", style: "Windows 11 Fluent, dark Mica", layout: "fluent",
    font: `"Segoe UI Variable Text","Segoe UI",Arial,sans-serif`,
    vars: "--bg:#1f1d24;--desk:#1f1d24;--side:transparent;--pan:#2a2830;--pan2:#34313b;--bd:#3b3843;--fg:#f3f2f6;--mut:#a9a6b3;--acc:#b794ff;--onacc:#1b1030;--r:8px;--navon:rgba(255,255,255,.06);--navonf:#f3f2f6",
    css: `.win{background:radial-gradient(1200px 600px at 10% 0%,#3a2a5c 0%,#1f1d24 55%)}.fluentnav .ni.on:before{content:"";position:absolute;left:0;top:8px;bottom:8px;width:3px;border-radius:3px;background:var(--acc)}main.pan{background:rgba(42,40,48,.85)}`,
    phoneNav: "bottom", phoneCss: `:root{--pnion:rgba(183,148,255,.22)}`,
    desc: "Feels like a built-in Windows 11 app: a translucent Mica background tinted violet, a navigation pane with a small accent bar on the selected page, and a card that holds the conversation. A tabbed inspector on the right switches between Model, Usage and Queue.",
    where: where("Left navigation pane with a ☰ collapse button and search", "Bottom of the chat card", "Chat header and the inspector's Model tab", "Bottom of the navigation pane", "Under the online switch, bottom of the pane", "Bottom of the inspector"),
    best: "People who want Omnex to look native on Windows 11",
    platforms: { windows: "Mica tint and Segoe UI Variable, rounded 8 px corners like Settings and File Explorer.", mac: "Becomes a translucent sidebar with the traffic lights above it.", phone: "Material You style: tonal cards, a pill behind the selected tab." },
  },
  {
    slug: "graphite-pro", name: "Graphite Pro", style: "Dense pro tool, graphite with violet", layout: "sidebar3",
    font: `Inter,"Segoe UI",Arial,sans-serif`,
    vars: "--bg:#17181b;--pan:#1e1f23;--pan2:#26282d;--side:#141518;--bd:#2c2e34;--fg:#e6e6ea;--mut:#8c8f99;--acc:#8b5cf6;--onacc:#fff;--r:6px;--fs:12.5px;--ab:#1e1f23",
    css: `.msg.a .bb{border:1px solid var(--bd)}.ni{padding:5px 9px}`,
    phoneNav: "top",
    desc: "Built for long working sessions: four columns, small type and tight spacing, like a design or audio app. Navigation, chats, the conversation and a permanent inspector are all visible at once, so nothing needs a click to find.",
    where: where("Left column, labels always visible", "Bottom of the center column", "Chat header and top of the right inspector", "Bottom of the left column", "Under the online switch", "Bottom of the right inspector"),
    best: "Power users who keep Omnex open all day on a big screen",
    platforms: { windows: "Compact title bar; every panel fits a 1080p screen without scrolling.", mac: "Unified title bar; the inspector can be toggled with ⌘⌥I.", phone: "Dense lists with tabs along the top instead of a bottom bar." },
  },
  {
    slug: "sand-ink", name: "Sand & Ink", style: "Warm light paper, plum ink, serif headings", layout: "topnav",
    font: `"Segoe UI",Arial,sans-serif`,
    vars: "--bg:#f4efe6;--pan:#fbf8f2;--pan2:#efe7da;--side:#f8f3ea;--bd:#e2d7c5;--fg:#2b1d3a;--mut:#7a6b80;--acc:#5b2a86;--onacc:#fff;--r:14px;--hfont:Georgia,'Times New Roman',serif;--hw:700;--ab:#fbf8f2;--sh:0 1px 2px rgba(60,40,20,.06)",
    css: `.msg.a .bb{border:1px solid var(--bd)}.brand{letter-spacing:4px}`,
    phoneNav: "bottom",
    desc: "A calm, light look for reading and writing: warm paper colors, deep plum ink and serif headings. Navigation runs along the top, and the conversation is a comfortable centered column with chats on the left and usage on the right.",
    where: where("Top bar with the first nine pages and a More menu", "Under the centered conversation", "Right of the conversation title", "Top bar, right side", "Top bar, next to Online", "Top bar, far right"),
    best: "Writing, research and reading long answers",
    platforms: { windows: "Light title bar that matches the paper color.", mac: "Feels like a document app; the serif headings use New York or Georgia.", phone: "Big serif titles and roomy cards." },
  },
  {
    slug: "holo-foil", name: "Holo Foil", style: "Near-black with iridescent edges", layout: "pill",
    font: `"Segoe UI",Arial,sans-serif`,
    vars: "--bg:#09090c;--pan:#121217;--pan2:#1b1b22;--side:#121217;--bd:#262632;--fg:#f0eefc;--mut:#a3a0b8;--acc:#c4a7ff;--onacc:#140b26;--r:16px",
    css: `.win{background:radial-gradient(900px 500px at 80% 110%,rgba(140,90,255,.18),transparent),radial-gradient(700px 400px at 0% 0%,rgba(90,200,255,.10),transparent),#09090c}
.float,.pillnav,.comp.float{border:1px solid transparent!important;background:linear-gradient(#121217,#121217) padding-box,conic-gradient(from 120deg,#7cd4ff,#c79bff,#ffb6e1,#9ff0d4,#7cd4ff) border-box!important}
.pillcomp{border-radius:22px!important;margin-top:12px}.pillnav .ni.on{background:linear-gradient(90deg,#9f7bff,#ff9ad5);color:#140b26}`,
    phoneNav: "pill", phoneCss: `.pcard,.pbar.pill,.ask{border:1px solid transparent!important;background:linear-gradient(#121217,#121217) padding-box,conic-gradient(from 120deg,#7cd4ff,#c79bff,#ffb6e1,#9ff0d4,#7cd4ff) border-box!important}`,
    desc: "Dark and striking: every card, the floating navigation pill and the composer have a thin iridescent edge that shifts from blue to violet to pink. Everything floats over a deep black background, with chats on the left and usage cards on the right.",
    where: where("Floating pill at the top center", "Floating pill at the bottom of the conversation", "Right of the conversation title", "Top right corner", "Top right, next to Online", "Top right gear"),
    best: "A showpiece look for demos and night use",
    platforms: { windows: "Dark title bar blends into the black background.", mac: "Full-height content with the traffic lights floating over it.", phone: "A floating pill tab bar and foil-edged cards." },
  },
  {
    slug: "terracotta", name: "Terracotta", style: "Warm earthy dark with clay accents", layout: "rail",
    font: `"Segoe UI",Arial,sans-serif`,
    vars: "--bg:#231816;--pan:#2e201d;--pan2:#3a2824;--side:#1c1311;--bd:#4a332d;--fg:#f6e9de;--mut:#c3a594;--acc:#e07a5f;--onacc:#1e100c;--r:18px;--hw:800",
    phoneNav: "bottom", phoneRings: true,
    desc: "Warm instead of cold: clay and terracotta tones with cream text and soft, round shapes. A slim icon rail saves space for the conversation, and the right column shows usage as big ring gauges you can read at a glance.",
    where: where("Icon rail on the far left (names on hover)", "Bottom of the conversation", "Chat header", "Rail, near the bottom", "Rail, under the online switch", "Rail, bottom gear"),
    best: "Evening use and anyone who finds blue-black themes harsh",
    platforms: { windows: "Rounded 18 px cards; the rail collapses further below 1280 px.", mac: "The rail sits under the traffic lights like a Mac sidebar.", phone: "Ring gauges on the home screen." },
  },
  {
    slug: "mono-signal", name: "Mono Signal", style: "Black and white with one violet signal", layout: "topnav", flip: true,
    font: `"Helvetica Neue",Helvetica,Arial,sans-serif`,
    vars: "--bg:#ffffff;--pan:#ffffff;--pan2:#f2f2f2;--side:#ffffff;--bd:#111111;--fg:#0a0a0a;--mut:#6b6b6b;--acc:#7c3aed;--onacc:#fff;--r:0px;--bw:1.5px;--ub:#0a0a0a;--uf:#fff;--ab:#fff;--navon:#0a0a0a;--navonf:#fff",
    css: `.msg.a .bb{border:1.5px solid #111}.lbl{color:#0a0a0a}.h{text-transform:uppercase;letter-spacing:1px}`,
    phoneNav: "top",
    desc: "Strict and graphic: pure black and white, hard edges and thick rules. Violet is used for one thing only, whatever needs attention right now: the Send button, a limit that is almost out, an unread badge.",
    where: where("Top bar", "Under the centered conversation", "Right of the title", "Top bar, right side", "Top bar, next to Online", "Top bar, far right"),
    best: "Minimalists and bright rooms",
    platforms: { windows: "White title bar with black rules.", mac: "No translucency; crisp black and white.", phone: "Text tabs along the top." },
  },
  {
    slug: "sakura-plum", name: "Sakura Plum", style: "Soft pink and plum, bubbly and friendly", layout: "sidebar3", flip: true,
    font: `"Segoe UI",Arial,sans-serif`,
    vars: "--bg:#fff4f7;--pan:#ffffff;--pan2:#fde6ee;--side:#fff9fb;--bd:#f6cfdc;--fg:#3d1f33;--mut:#9a6b85;--acc:#c0428a;--onacc:#fff;--r:20px;--sh:0 6px 18px rgba(192,66,138,.08)",
    css: `.bb{border-radius:18px}`,
    phoneNav: "bottom",
    desc: "Friendly and light: soft pink backgrounds, plum text and very round shapes with gentle shadows. The layout is mirrored, so navigation is on the right and the inspector on the left.",
    where: where("Right column, labels always visible", "Bottom of the conversation", "Chat header and the left inspector", "Bottom of the right column", "Under the online switch", "Bottom of the left inspector"),
    best: "A cheerful daily driver; left-handed mouse users",
    platforms: { windows: "Pale pink title bar.", mac: "Rounded window with a soft shadow.", phone: "Round cards and a bubbly tab bar." },
  },
  {
    slug: "glacier", name: "Glacier", style: "Icy light glass with indigo", layout: "fluent", flip: true,
    font: `"Segoe UI",Arial,sans-serif`,
    vars: "--bg:#eaf1fb;--pan:rgba(255,255,255,.72);--pan2:#dde8f7;--side:transparent;--bd:#cbd9ee;--fg:#14243a;--mut:#5d6f88;--acc:#5160e8;--onacc:#fff;--r:12px;--navon:rgba(81,96,232,.12);--navonf:#14243a;--sh:0 8px 24px rgba(40,70,120,.08)",
    css: `.win{background:linear-gradient(160deg,#f3f8ff,#e3ecfa 60%,#dfe5fb)}.fluentnav .ni.on:before{content:"";position:absolute;right:0;top:8px;bottom:8px;width:3px;border-radius:3px;background:var(--acc)}`,
    phoneNav: "top",
    desc: "Cool and clean: frosted white glass over an icy blue background with indigo accents. The navigation pane moves to the right and the inspector to the left, so the conversation stays central.",
    where: where("Right navigation pane with search", "Bottom of the conversation card", "Chat header and the left inspector", "Bottom of the right pane", "Under the online switch", "Bottom of the left inspector"),
    best: "Daytime work and bright offices",
    platforms: { windows: "Light Mica-like glass.", mac: "Vibrant translucent panels like Finder.", phone: "Frosted cards with tabs along the top." },
  },
  {
    slug: "velvet-night", name: "Velvet Night", style: "Deep plum velvet with rose", layout: "rail", flip: true,
    font: `"Segoe UI",Arial,sans-serif`,
    vars: "--bg:#1a0b1f;--pan:rgba(255,255,255,.05);--pan2:rgba(255,255,255,.09);--side:rgba(0,0,0,.18);--bd:rgba(255,190,220,.16);--fg:#fbe9f3;--mut:#c9a3bb;--acc:#ff7eb6;--onacc:#2a0f2e;--r:16px;--hfont:Georgia,serif",
    css: `.win{background:radial-gradient(1000px 700px at 30% 10%,#3b1440,#1a0b1f 65%)}`,
    phoneNav: "pill", phoneRings: true, phoneCss: `.phone{background:radial-gradient(500px 500px at 30% 0%,#3b1440,#1a0b1f 70%)}`,
    desc: "Rich and calm: a deep plum background with a soft velvet glow, rose accents and serif titles. The icon rail moves to the right edge, with chats and usage rings on the left.",
    where: where("Icon rail on the far right", "Bottom of the conversation", "Chat header", "Rail, near the bottom", "Rail, under the online switch", "Rail, bottom gear"),
    best: "Late nights and a more personal feel",
    platforms: { windows: "Dark title bar with a plum tint.", mac: "Glow continues behind the traffic lights.", phone: "Floating pill tab bar and ring gauges." },
  },
  {
    slug: "copper-circuit", name: "Copper Circuit", style: "Charcoal with copper, technical", layout: "command",
    font: `"Segoe UI",Arial,sans-serif`,
    vars: "--bg:#121314;--pan:#1a1b1d;--pan2:#232427;--side:#16171a;--bd:#2c2d30;--fg:#e8e6e3;--mut:#8f8b85;--acc:#e0864a;--onacc:#1a0f08;--r:4px;--mono:'Cascadia Mono',Consolas,monospace",
    css: `.lbl{font-family:var(--mono)}.statusbar span{color:var(--mut)}`,
    phoneNav: "top",
    desc: "Technical and efficient: charcoal panels, copper accents and monospaced numbers. A command bar at the top searches and runs anything with Ctrl K, and a status bar along the bottom shows usage, sync, the queue and spend all the time.",
    where: where("Left column under the command bar", "Bottom of the conversation", "Top bar, next to the command box", "Status bar, bottom left", "Status bar, next to Online", "Top bar, right side"),
    best: "Keyboard users and anyone who wants live numbers in view",
    platforms: { windows: "Status bar like a code editor.", mac: "The command bar sits in the unified toolbar.", phone: "Terminal-style cards and top tabs." },
  },
];

// ---------------------------------------------------------------- Omnex Mobile 2.0 screens (Omnex Dark)
export const MOBILE_LOOK = {
  slug: "mobile2", name: "Omnex Dark", phoneNav: "bottom",
  vars: "--bg:#0e0c16;--pan:#1a1726;--pan2:#252136;--side:#15121f;--bd:#2d2840;--fg:#f1eefa;--mut:#a29cb8;--acc:#b384f8;--onacc:#170b2b;--r:16px;--pnion:rgba(179,132,248,.22)",
};
const shell = (look, on, title, body, sub = "") => `<div class="phone"><div class="status"><span>9:41</span><span>▲ ◆ ▮▮▮ 86%</span></div>
  <div class="appbar"><div class="row">${hexMark(22)}<div><div class="h" style="font-size:18px">${title}</div>${sub ? `<div class="mut" style="font-size:11px">${sub}</div>` : ""}</div></div><span class="chip" style="font-size:11px"><i class="dot"></i>PC online</span></div>
  <div class="pbody">${body}</div>${phoneNav("bottom", on)}</div>`;
const bubble = (u, t) => `<div class="msg ${u ? "u" : "a"}" style="max-width:92%"><div class="bb" style="font-size:13px">${t}</div></div>`;
export const MOBILE_SCREENS = [
  {
    slug: "m2-home", title: "Home", on: 0,
    about: "Your day at a glance: ask any model, live usage limits with reset countdowns, this month's spend and tokens, and tasks that need you.",
    render: (k) => phoneHome(k),
  },
  {
    slug: "m2-chat", title: "Chat", on: 1,
    about: "Full chat from the phone with any model your PC can reach: local models in Ollama or LM Studio and your cloud connections. Replies stream through your PC; history syncs both ways.",
    render: (k) => shell(k, 1, "Release notes 5.2", `<div class="row" style="gap:6px"><span class="chip" style="font-size:11px">✦ Claude Opus 5.5 ▾</span><span class="chip" style="font-size:11px">via Live link</span></div>
      <div class="msgs" style="gap:10px">${bubble(1, "Draft three bullet points for the 5.2 release.")}${bubble(0, "1. Developer Studio: review every save as a diff.<br>2. Omnex Mobile: queue prompts from your phone.<br>3. Installs page: see what's installed and why it matters.")}${bubble(1, "Shorter, and mention the model browser.")}${bubble(0, "Studio, Mobile, Installs and a new model browser for local AI.▌")}</div>
      <div style="flex:1"></div><div class="ask">＋ Voice · Message…<b>➤</b></div>`, "Streaming from your PC"),
  },
  {
    slug: "m2-models", title: "Model picker", on: 1,
    about: "Every model your PC can use, grouped as Local, Subscriptions and API keys, with live status. Pick a connection mode: Live link (streams over Tailscale or home Wi-Fi) or Through the server (works whenever sync works).",
    render: (k) => shell(k, 1, "Choose a model", `${[["Local on your PC", [["Qwen 3 8B", "LM Studio · free · fits RAM", "#3ecf8e"], ["nomic-embed-text", "Ollama · embeddings", "#3ecf8e"]]], ["Subscriptions", [["Claude Opus 5.5", "Claude Max · 62% used · 2h 14m", "#e3a008"], ["GPT-5", "ChatGPT · 95% weekly · Wed", "#e3a008"]]], ["API keys", [["Gemini 4 Argon", "$3 / 1M · OmniRoute", "#3ecf8e"]]]].map(([g, ms]) => `<div class="lbl">${g}</div><div class="pcard" style="padding:4px 14px">${ms.map(([n, s, c], i) => `<div class="trow"><i class="dot" style="background:${c}"></i><div style="flex:1"><b style="font-weight:600">${n}</b><div class="mut" style="font-size:11px">${s}</div></div>${i === 0 && g === "Subscriptions" ? "✓" : ""}</div>`).join("")}</div>`).join("")}
      <div class="lbl">Connection</div><div class="row" style="gap:8px"><span class="chip" style="background:var(--acc);color:var(--onacc);border-color:transparent">⚡ Live link</span><span class="chip">☁ Through server</span></div>`),
  },
  {
    slug: "m2-stats", title: "Statistics", on: 3,
    about: "Every statistic from the desktop Analytics page: spend and month-end forecast, tokens by day, top models and projects, the when-you-use-AI heatmap and subscriptions. Filters for 7 days, 30 days, month and all time.",
    render: (k) => shell(k, 3, "Statistics", `<div class="row" style="gap:6px"><span class="ptab on">Month</span><span class="ptab">7 days</span><span class="ptab">30 days</span><span class="ptab">All</span></div>
      <div class="row" style="gap:10px"><div class="pcard" style="flex:1"><div class="lbl">Spent</div><div class="h" style="font-size:22px">$11.40</div><div class="mut" style="font-size:11px">forecast $27 of $40</div></div><div class="pcard" style="flex:1"><div class="lbl">Saved by local</div><div class="h" style="font-size:22px">$6.80</div><div class="mut" style="font-size:11px">41 requests</div></div></div>
      <div class="pcard"><div class="lbl">Daily tokens</div><svg width="100%" height="80" viewBox="0 0 140 60" preserveAspectRatio="none">${[8, 14, 10, 22, 18, 30, 26, 12, 34, 40, 28, 44, 36, 50].map((h, i) => `<rect x="${i * 10 + 1}" y="${58 - h}" width="7" height="${h}" rx="2" fill="var(--acc)" opacity="${i === 13 ? 1 : 0.55}"/>`).join("")}</svg></div>
      <div class="pcard"><div class="lbl">Top models</div>${[["Claude Opus 5.5", 54], ["GPT-5", 28], ["Qwen 3 8B (local)", 18]].map(([n, p]) => `<div style="margin:7px 0"><div class="row" style="justify-content:space-between;font-size:12px"><span>${n}</span><span class="mut">${p}%</span></div><div class="bar"><i style="width:${p}%"></i></div></div>`).join("")}</div>
      <div class="pcard"><div class="lbl">When you use AI</div><div style="display:grid;grid-template-columns:repeat(12,1fr);gap:3px;margin-top:6px">${Array.from({ length: 48 }, (_, i) => `<i style="height:10px;border-radius:2px;background:var(--acc);opacity:${[0.1, 0.25, 0.5, 0.85][(i * 7 + (i >> 2)) % 4]}"></i>`).join("")}</div></div>`),
  },
  {
    slug: "m2-tasks", title: "Tasks and queue", on: 2,
    about: "Queue prompts, see every task's state, approve tasks that wait for you, cancel or retry, and read answers. Waiting tasks show exactly when the usage limit resets.",
    render: (k) => shell(k, 2, "Tasks", `<div class="row" style="gap:6px"><span class="ptab on">All 6</span><span class="ptab">Waiting 2</span><span class="ptab">Done 3</span></div>
      <div class="pcard" style="border-color:var(--acc)"><div class="row" style="justify-content:space-between"><b>Approve: post changelog</b><span class="chip" style="font-size:10.5px">needs you</span></div><div class="mut" style="font-size:12px;margin:6px 0 10px">Claude Opus 5.5 · cost cap $0.50 · 9:00 AM</div><div class="row" style="gap:8px"><span class="btn pri" style="flex:1;justify-content:center">Approve</span><span class="btn" style="flex:1;justify-content:center">Cancel</span></div></div>
      <div class="pcard" style="padding:4px 14px">${[["Summarize inbox", "Waiting for ChatGPT · resets Wed 11:06 PM", "#e3a008"], ["Nightly tests", "Done · 2 min · $0.00 local", "#3ecf8e"], ["Release notes draft", "Running on Claude · 40%", "var(--acc)"], ["Price list refresh", "Failed · retry in 5 min", "#ff8a80"]].map(([t, s, c]) => `<div class="trow"><i class="dot" style="background:${c}"></i><div style="flex:1"><b style="font-weight:600">${t}</b><div class="mut" style="font-size:11px">${s}</div></div><span class="mut">›</span></div>`).join("")}</div>
      <div style="flex:1"></div><div class="btn pri" style="justify-content:center;padding:12px;border-radius:99px;font-size:14px">＋ Queue a prompt</div>`),
  },
  {
    slug: "m2-pc", title: "Models and PC control", on: 4,
    about: "Control your PC from the phone: pause or resume automation, start or stop the Ollama, LM Studio and OmniRoute servers, load models, and see the PC's memory, sync and server health.",
    render: (k) => shell(k, 4, "Your PC", `<div class="pcard"><div class="row" style="justify-content:space-between"><div><b>DESKTOP-O4RSLTS</b><div class="mut" style="font-size:11px">Omnex 5.4 · Tailscale · 14 GB RAM free</div></div><i class="dot"></i></div></div>
      <div class="pcard" style="padding:6px 14px">${[["Automation", "Running · 3 queued", true], ["Global dry run", "Off: tasks really send", false], ["Notifications", "Push via your server (ntfy)", true]].map(([n, s, on]) => `<div class="trow"><div style="flex:1"><b style="font-weight:600">${n}</b><div class="mut" style="font-size:11px">${s}</div></div><span class="sw" style="${on ? "" : "background:var(--pan2)"}"></span></div>`).join("")}</div>
      <div class="lbl">Local servers</div><div class="pcard" style="padding:6px 14px">${[["LM Studio", "Running · Qwen 3 8B loaded", "Stop"], ["Ollama", "Not installed", "Get"], ["OmniRoute", "Running · 426 models", "Stop"]].map(([n, s, b]) => `<div class="trow"><div style="flex:1"><b style="font-weight:600">${n}</b><div class="mut" style="font-size:11px">${s}</div></div><span class="btn">${b}</span></div>`).join("")}</div>
      <div class="lbl">Health</div><div class="row" style="gap:6px;flex-wrap:wrap"><span class="chip"><i class="dot"></i>Sync server</span><span class="chip"><i class="dot"></i>Docker</span><span class="chip"><i class="dot"></i>Backups 2:30 AM</span></div>`),
  },
];
export const mobileScreen = (s) => phone(MOBILE_LOOK, s.render);
