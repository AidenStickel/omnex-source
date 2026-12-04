// 10 popup designs + 10 page designs for pay-what-you-want, each on desktop and phone.
// Real Omnex contexts: the download page (before downloading), the Windows installer, the first
// launch of the desktop app, Omnex Mobile's first open, and in-app pages with the real sidebar.
// No supporter counts or totals are ever shown (nothing invented). Rendered by build20.mjs.
import { ic, sidebar } from "./screens.mjs";

export const CSS20 = `
.ctx{width:1440px;height:900px;position:relative;overflow:hidden;background:#0d0d0d}
.dim{position:absolute;inset:0;background:rgba(0,0,0,.62)}
.center{position:absolute;inset:0;display:grid;place-items:center}
.modal{background:#181818;border:1px solid #2a2a2a;border-radius:8px;box-shadow:0 30px 80px rgba(0,0,0,.6);position:relative}
.x{position:absolute;right:14px;top:14px;color:#8f8f8f}
.browser{position:absolute;inset:24px;border:1px solid #262626;border-radius:10px;overflow:hidden;background:#111}
.chrome{height:44px;background:#1a1a1a;border-bottom:1px solid #262626;display:flex;align-items:center;gap:10px;padding:0 14px}
.dots i{display:inline-block;width:11px;height:11px;border-radius:50%;background:#3a3a3a;margin-right:6px}
.url{flex:1;max-width:620px;margin:0 auto;background:#111;border:1px solid #262626;border-radius:6px;padding:6px 12px;color:#9a9a9a;font-size:12px}
.site{padding:60px 90px}
.site h1{font-size:44px;letter-spacing:-.02em;margin:18px 0 10px}
.dl{display:flex;gap:12px;margin-top:26px}
.dl span{border:1px solid #2f2f2f;border-radius:6px;padding:14px 20px;background:#181818;font-weight:600}
.dl span.p{background:#8b5cf6;border-color:#8b5cf6}
.win{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:760px;height:500px;background:#1c1c1c;border:1px solid #333;border-radius:8px;overflow:hidden;box-shadow:0 30px 80px rgba(0,0,0,.6)}
.wbar{height:34px;background:#202020;border-bottom:1px solid #2c2c2c;display:flex;align-items:center;padding:0 12px;font-size:12px;color:#bdbdbd;gap:8px}
.wfoot{position:absolute;left:0;right:0;bottom:0;height:58px;border-top:1px solid #2c2c2c;background:#1a1a1a;display:flex;align-items:center;justify-content:flex-end;gap:10px;padding:0 18px}
.desktopbg{position:absolute;inset:0;background:radial-gradient(circle at 30% 20%,#1d1b26,#0b0b0d 60%)}
.taskbar{position:absolute;left:0;right:0;bottom:0;height:46px;background:#141414;border-top:1px solid #262626}
.intro{position:absolute;inset:0;display:grid;place-items:center;background:#111}
.intro div{text-align:center}.intro img{width:110px;height:110px;border-radius:24px}
.k{font-size:10.5px;letter-spacing:.12em;text-transform:uppercase;color:#b49cfb;font-weight:600}
.big{font-size:44px;font-weight:700;letter-spacing:-.02em}
.list{display:flex;flex-direction:column;gap:8px;margin-top:10px}
.list div{display:flex;gap:8px;align-items:flex-start;color:#cfcfcf}
.list svg{color:#a3c9a8;flex:none;margin-top:2px}
.tier{border:1px solid #2a2a2a;border-radius:6px;padding:16px;background:#151515;flex:1}
.tier.on{border-color:#b49cfb;box-shadow:inset 0 0 0 1px #b49cfb}
.steps{display:flex;gap:6px}.steps i{width:22px;height:4px;border-radius:2px;background:#2a2a2a}.steps i.on{background:#b49cfb}
.toast{position:absolute;right:28px;bottom:28px;width:380px}
.ph-ctx{width:400px;height:860px}
.pnav{height:44px;display:flex;align-items:center;padding:0 16px;gap:8px;border-bottom:1px solid #222;background:#161616;font-size:12px;color:#9a9a9a}
.psheet{position:absolute;left:0;right:0;bottom:0;background:#181818;border-top:1px solid #2a2a2a;border-radius:22px 22px 0 0;padding:10px 18px 22px}
.pmodal{position:absolute;left:16px;right:16px;top:50%;transform:translateY(-50%);background:#181818;border:1px solid #2a2a2a;border-radius:16px;padding:20px}
.faq{border-top:1px solid #262626;padding:12px 0}.faq b{display:block;margin-bottom:3px}
.tl{display:flex;flex-direction:column;gap:0}.tl div{display:flex;gap:14px}.tl .dot{width:10px;height:10px;border-radius:50%;border:2px solid #b49cfb;margin-top:4px;flex:none}
.tl .line{width:2px;background:#2a2a2a;margin-left:4px}
table.cmp{width:100%;border-collapse:collapse;font-size:12.5px}table.cmp td,table.cmp th{border-bottom:1px solid #262626;padding:10px;text-align:left}table.cmp th{color:#a1a1a1;font-weight:500}
`;

// ---------- building blocks ----------
const amts = (list, sel, big = false) => `<div class="amts">${list.map((a) => `<div class="amt ${a === sel ? "on" : ""}" ${big ? 'style="min-width:78px;padding:12px"' : ""}>${a}</div>`).join("")}</div>`;
const amtsGrid = (list, sel) => `<div style="display:grid;grid-template-columns:repeat(${list.length},1fr);gap:8px">${list.map((a) => `<div class="amt ${a === sel ? "on" : ""}" style="min-width:0">${a}</div>`).join("")}</div>`;
const seg = (monthly = false, full = false) => `<div class="seg" ${full ? 'style="display:flex;width:100%"' : ""}><span class="${monthly ? "" : "on"}" ${full ? 'style="flex:1;text-align:center"' : ""}>One time</span><span class="${monthly ? "on" : ""}" ${full ? 'style="flex:1;text-align:center"' : ""}>Monthly</span></div>`;
const slider = (pct, ticks = ["$0", "$5", "$10", "$15", "$25+"]) => `<div class="slider"><div class="track"></div><div class="fill" style="width:${pct}%"></div><div class="knob" style="left:${pct}%"></div></div><div class="ticks">${ticks.map((t) => `<span>${t}</span>`).join("")}</div>`;
const pay = (main = "Ko-fi", amt = "$5") => `<div class="row wrap" style="gap:8px"><span class="btn primary">${ic(main === "GitHub" ? "github" : "cup", 15)}${main === "GitHub" ? "Sponsor" : "Ko-fi"} · ${amt} ${ic("external", 13)}</span>${main === "GitHub" ? `<span class="btn">${ic("cup", 15)}Ko-fi</span>` : `<span class="btn">${ic("github", 15)}GitHub Sponsors</span>`}<span class="btn">${ic("wallet", 15)}PayPal</span></div>`;
const ppay = (label) => `<div class="pbtn primary row" style="justify-content:center">${label}</div><div class="row" style="margin-top:8px;gap:8px"><div class="pbtn grow row" style="justify-content:center;padding:10px">${ic("github", 15)}Sponsors</div><div class="pbtn grow row" style="justify-content:center;padding:10px">${ic("wallet", 15)}PayPal</div></div>`;
const safe = `<div class="muted small">Opens in your browser. Omnex never sees your card.</div>`;
const free = `<div class="chip">${ic("sparkle", 12)} Every feature free · no paid tiers</div>`;
const heart = (s = 20) => `<span style="color:#b49cfb">${ic("heart", s)}</span>`;
const feats = ["Every AI in one place: Claude, ChatGPT, local models", "Live usage meters and reset times", "Agents, approvals and automation", "Notes and chats on every device"];
const featList = (n = 4) => `<div class="list">${feats.slice(0, n).map((f) => `<div>${ic("check", 15)}<span>${f}</span></div>`).join("")}</div>`;

// ---------- desktop contexts ----------
const downloadPage = (modal) => `<div class="ctx"><div class="browser"><div class="chrome"><span class="dots"><i></i><i></i><i></i></span><div class="url">github.com/AidenStickel/Omnex/releases/latest</div></div>
  <div class="site"><div class="row"><img src="LOGO" style="width:46px;height:46px;border-radius:10px"><b style="letter-spacing:.2em">OMNEX</b></div>
  <h1>Every AI. One destination.</h1><div class="muted" style="font-size:16px;max-width:640px">Omnex 5.8.4 for Windows, Mac and Android. Free for everyone.</div>
  <div class="dl"><span class="p">${ic("installs", 16)} Download for Windows</span><span>macOS (Apple Silicon)</span><span>macOS (Intel)</span><span>Android APK</span></div></div></div>
  <div class="dim"></div>${modal}</div>`;
const installer = (inner, buttons) => `<div class="ctx"><div class="desktopbg"></div><div class="taskbar"></div>
  <div class="win"><div class="wbar"><img src="LOGO" style="width:16px;height:16px;border-radius:3px">Omnex 5.8.4 Setup</div>${inner}<div class="wfoot">${buttons}</div></div></div>`;
const firstRun = (modal) => `<div class="ctx"><div class="intro"><div><img src="LOGO"><div style="margin-top:14px;letter-spacing:.3em;font-weight:700">OMNEX</div><div class="muted" style="margin-top:6px">Every AI. One destination.</div></div></div><div class="dim"></div>${modal}</div>`;
const appCtx = (modal, page = "overview") => `<div class="ctx"><div class="desk" style="position:absolute;inset:0">${sidebar(page)}<main class="main"><h1>Good evening</h1><div class="muted">Your AIs, usage and agents at a glance.</div>
  <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-top:18px">${["Claude · 41%", "ChatGPT · 12%", "Agents · 1 running", "Tasks · 2 waiting"].map((t) => `<div class="card" style="height:90px"><div class="muted small">${t.split(" · ")[0]}</div><b style="font-size:20px">${t.split(" · ")[1]}</b></div>`).join("")}</div>
  <div class="card" style="height:380px;margin-top:12px"></div></main></div>${modal}</div>`;

// ---------- phone contexts ----------
const phoneWrap = (inner) => `<div class="phone"><div class="scr"><div class="status"><span>9:41</span><span>●●● ▮</span></div>${inner}</div></div>`;
const phoneWelcome = (overlay) => phoneWrap(`<div style="flex:1;display:grid;place-items:center;text-align:center"><div><img src="LOGO" style="width:90px;height:90px;border-radius:20px"><div style="margin-top:12px;letter-spacing:.3em;font-weight:700">OMNEX</div><div class="muted" style="margin-top:4px">Every AI. One destination.</div></div></div><div class="dim"></div>${overlay}`);
const phoneBrowser = (overlay) => phoneWrap(`<div class="pnav">${ic("search", 13)} github.com/AidenStickel/Omnex</div><div style="padding:26px 20px"><div class="row"><img src="LOGO" style="width:36px;height:36px;border-radius:8px"><b style="letter-spacing:.2em">OMNEX</b></div><div style="font-size:28px;font-weight:700;margin:16px 0 8px">Every AI. One destination.</div><div class="muted">Free for everyone.</div><div class="pbtn primary" style="margin-top:20px">Download Omnex-Mobile.apk</div></div><div class="dim"></div>${overlay}`);
const phoneHome = (overlay) => phoneWrap(`<div class="appbar"><img src="LOGO" style="width:24px;height:24px;border-radius:5px"><span class="t" style="letter-spacing:.14em;font-size:15px">OMNEX</span></div><div class="pbody"><div class="pcard" style="height:70px"></div><div class="pcard" style="height:110px"></div><div class="pcard" style="height:90px"></div></div><div class="navbar"><div class="on"><span class="pill">${ic("home", 20)}</span>Home</div><div><span class="pill">${ic("chat", 20)}</span>Chat</div><div><span class="pill">${ic("notes", 20)}</span>Notes</div><div><span class="pill">${ic("tasks", 20)}</span>Tasks</div></div><div class="dim"></div>${overlay}`);
const phonePage = (title, body, back = true) => phoneWrap(`<div class="appbar">${back ? ic("back", 22) : ""}<span class="t">${title}</span></div><div class="pbody" style="gap:12px">${body}</div>`);

// ====================================================================== POPUPS
export const POPUPS = [
  {
    id: "P1", name: "Name your price", where: "Download page, right after pressing Download",
    note: "A Gumroad-style price field that starts at $0. The button reads \"Download free\" at $0 and \"Pay $5 and download\" above it, so nobody feels blocked.",
    desk: () => downloadPage(`<div class="center"><div class="modal" style="width:520px;padding:26px"><span class="x">${ic("x", 18)}</span><div class="k">Before you download</div><div style="font-size:22px;font-weight:700;margin:8px 0 6px">Name your price</div><div class="muted">Omnex is free. Pay what you want, even $0.</div>
      <div class="row" style="margin-top:20px;align-items:flex-end"><span class="big">$5</span><div class="grow"></div><span class="input" style="width:130px">Type an amount</span></div>${slider(25)}
      <div class="row" style="margin-top:20px;gap:8px"><span class="btn primary" style="flex:1;justify-content:center;padding:11px">Pay $5 and download</span><span class="btn" style="padding:11px 14px">Download free</span></div><div style="margin-top:10px">${safe}</div></div></div>`),
    phone: () => phoneBrowser(`<div class="psheet"><div class="grab"></div><div class="k">Before you download</div><b style="font-size:19px;display:block;margin:6px 0 4px">Name your price</b><div class="muted">Free, or pay what you want.</div><div style="text-align:center;margin-top:12px" class="big">$5</div>${slider(25)}<div class="pbtn primary" style="margin-top:14px">Pay $5 and download</div><div class="pbtn" style="margin-top:8px">Download free</div></div>`),
  },
  {
    id: "P2", name: "Three choices, same app", where: "Download page",
    note: "Free, $5 and $15 side by side. All three say \"Everything in Omnex\" so it is clear nothing is locked; the paid ones only add a thank-you.",
    desk: () => downloadPage(`<div class="center"><div class="modal" style="width:760px;padding:26px"><span class="x">${ic("x", 18)}</span><div style="font-size:22px;font-weight:700">Download Omnex</div><div class="muted" style="margin:4px 0 18px">Same app for everyone. Pick what feels right.</div>
      <div class="row" style="gap:12px;align-items:stretch">${[["Free", "$0", "Everything in Omnex", "Download"], ["Supporter", "$5", "Everything in Omnex + a thank-you heart", "Pay $5 & download"], ["Champion", "$15", "Everything in Omnex + a thank-you heart", "Pay $15 & download"]].map(([n, p, d, b], i) => `<div class="tier ${i === 1 ? "on" : ""}"><div class="muted small">${n}</div><div class="big" style="font-size:34px;margin:4px 0">${p}</div><div class="muted small" style="min-height:34px">${d}</div><span class="btn ${i === 1 ? "primary" : ""}" style="width:100%;justify-content:center;margin-top:12px">${b}</span></div>`).join("")}</div><div style="margin-top:14px">${safe}</div></div></div>`),
    phone: () => phoneBrowser(`<div class="psheet"><div class="grab"></div><b style="font-size:19px">Download Omnex</b><div class="muted" style="margin:4px 0 12px">Same app for everyone.</div>${[["Free", "$0"], ["Supporter", "$5"], ["Champion", "$15"]].map(([n, p], i) => `<div class="tier ${i === 1 ? "on" : ""} row" style="margin-bottom:8px;padding:12px"><b class="grow">${n}</b><b>${p}</b></div>`).join("")}<div class="pbtn primary" style="margin-top:6px">Pay $5 and download</div></div>`),
  },
  {
    id: "P3", name: "Installer welcome", where: "First page of the Windows installer (and the Mac first launch)",
    note: "The installer's welcome page says Omnex is free and offers support as an optional second button. Installing never waits on paying.",
    desk: () => installer(`<div style="display:flex;height:408px"><div style="width:230px;background:#151515;border-right:1px solid #2c2c2c;display:grid;place-items:center"><img src="LOGO" style="width:110px;height:110px;border-radius:24px"></div>
      <div style="padding:28px 30px;flex:1"><div style="font-size:21px;font-weight:700">Welcome to Omnex 5.8.4</div><div class="muted" style="margin:8px 0 16px;line-height:1.5">Omnex is free for everyone, with no paid tiers. If it helps you, you can pay what you want now or any time later from Settings.</div>
      ${featList(4)}<div class="row" style="margin-top:18px">${heart(16)}<span class="muted small">Supporting is optional and opens in your browser.</span></div></div></div>`,
      `<span class="btn">Cancel</span><span class="btn">${ic("heart", 14)} Support & install</span><span class="btn primary">Install free</span>`),
    phone: () => phoneWelcome(`<div class="pmodal"><div style="text-align:center">${heart(26)}</div><b style="display:block;text-align:center;font-size:18px;margin:8px 0 4px">Welcome to Omnex</b><div class="muted" style="text-align:center;line-height:1.45">Free for everyone. Support is optional, now or later.</div><div class="pbtn primary" style="margin-top:16px">Get started free</div><div class="pbtn" style="margin-top:8px">${"Support Omnex"}</div></div>`),
  },
  {
    id: "P4", name: "A note from the developer", where: "First launch, after the intro",
    note: "A short personal note instead of a sales pitch. Warm, honest, one primary button and an easy way out.",
    desk: () => firstRun(`<div class="center"><div class="modal" style="width:560px;padding:30px"><span class="x">${ic("x", 18)}</span><div class="row">${heart(18)}<span class="k">A quick note</span></div>
      <div style="font-size:15px;line-height:1.65;margin:14px 0;color:#dcdcdc">Hi, thanks for trying Omnex. I build it on my own and keep every feature free. If it saves you time, you can pay what you want to help keep updates coming. If not, that's completely fine. Enjoy it.</div>
      <div class="muted" style="font-style:italic">— The Omnex developer</div><div class="hr"></div>${amts(["$3", "$5", "$10", "Other"], "$5")}<div class="row" style="margin-top:16px"><span class="btn primary">${ic("cup", 15)}Support with $5</span><span class="btn ghost">Maybe later</span></div></div></div>`),
    phone: () => phoneWelcome(`<div class="pmodal"><div class="row">${heart(18)}<span class="k">A quick note</span></div><div style="line-height:1.6;margin:12px 0;color:#dcdcdc">Thanks for trying Omnex. Every feature is free. If it helps you, pay what you want to keep updates coming.</div><div class="muted" style="font-style:italic;margin-bottom:12px">— The Omnex developer</div>${amtsGrid(["$3", "$5", "$10", "Other"], "$5")}<div class="pbtn primary" style="margin-top:12px">Support with $5</div><div class="pbtn" style="margin-top:8px">Maybe later</div></div>`),
  },
  {
    id: "P5", name: "Corner nudge", where: "First launch, bottom-right corner (no blocking)",
    note: "The lightest touch: a small card in the corner that never covers the app. It fades after 20 seconds if ignored.",
    desk: () => appCtx(`<div class="toast modal" style="padding:16px"><span class="x">${ic("x", 16)}</span><div class="row" style="align-items:flex-start;gap:10px">${heart(18)}<div><b>Omnex is free</b><div class="muted small" style="margin:3px 0 10px">Pay what you want, if you want, to keep updates coming.</div><div class="row"><span class="btn primary">Support</span><span class="btn ghost">Not now</span></div></div></div></div>`),
    phone: () => phoneHome(`<div style="position:absolute;left:14px;right:14px;bottom:86px" class="pcard"><div class="row" style="align-items:flex-start;gap:10px">${heart(18)}<div class="grow"><b>Omnex is free</b><div class="muted small" style="margin:3px 0 10px">Pay what you want, if you want.</div><div class="row"><span class="btn primary">Support</span><span class="btn ghost">Not now</span></div></div>${ic("x", 16)}</div></div>`).replace('<div class="dim"></div>', ""),
  },
  {
    id: "P6", name: "What you get / what it costs", where: "Download page",
    note: "Left side lists what is in Omnex (all free), right side is the optional payment. Good for people deciding whether to download at all.",
    desk: () => downloadPage(`<div class="center"><div class="modal" style="width:820px;display:grid;grid-template-columns:1fr 1fr"><span class="x">${ic("x", 18)}</span>
      <div style="padding:28px;border-right:1px solid #2a2a2a"><div class="k">What you get</div><div style="font-size:20px;font-weight:700;margin:8px 0">Everything. Free.</div>${featList(4)}<div class="muted small" style="margin-top:14px">Windows, Mac and Android · no account required to start</div></div>
      <div style="padding:28px"><div class="k">What it costs</div><div style="font-size:20px;font-weight:700;margin:8px 0">Whatever you want</div>${seg()}<div style="margin:14px 0">${amts(["$0", "$3", "$5", "$10"], "$5")}</div><span class="btn primary" style="width:100%;justify-content:center;padding:11px">Pay $5 and download</span><div class="row" style="justify-content:center;margin-top:10px"><span class="muted small">or</span><span style="text-decoration:underline;font-size:12px">download free</span></div></div></div></div>`),
    phone: () => phoneBrowser(`<div class="psheet"><div class="grab"></div><div class="k">What you get</div><b style="font-size:18px;display:block;margin:4px 0">Everything. Free.</b>${featList(3)}<div class="hr"></div><div class="k" style="margin-bottom:8px">What it costs</div>${amtsGrid(["$0", "$3", "$5", "$10"], "$5")}<div class="pbtn primary" style="margin-top:12px">Pay $5 and download</div></div>`),
  },
  {
    id: "P7", name: "Monthly first", where: "First launch",
    note: "Leads with a small monthly amount (steadier support for you) but keeps One time one tap away. Says \"cancel anytime\" up front.",
    desk: () => firstRun(`<div class="center"><div class="modal" style="width:540px;padding:28px"><span class="x">${ic("x", 18)}</span>${free}<div style="font-size:22px;font-weight:700;margin:14px 0 4px">Keep Omnex growing</div><div class="muted">A few dollars a month pays for new features. Cancel anytime.</div>
      <div style="margin:18px 0">${seg(true)}</div>${amts(["$2/mo", "$4/mo", "$8/mo", "Other"], "$4/mo", true)}<div class="row" style="margin-top:18px"><span class="btn primary">${ic("github", 15)}Sponsor $4 a month</span><span class="btn">${ic("cup", 15)}Ko-fi</span><div class="grow"></div><span class="btn ghost">Skip</span></div></div></div>`),
    phone: () => phoneWelcome(`<div class="psheet"><div class="grab"></div><b style="font-size:19px">Keep Omnex growing</b><div class="muted" style="margin:4px 0 12px">A few dollars a month. Cancel anytime.</div>${seg(true, true)}<div style="margin:12px 0">${amtsGrid(["$2", "$4", "$8", "Other"], "$4")}</div>${ppay(`${ic("github", 16)} Sponsor $4 a month`)}<div class="muted small" style="text-align:center;margin-top:10px">Skip</div></div>`),
  },
  {
    id: "P8", name: "Install now, decide later", where: "Last page of the Windows installer",
    note: "Shown when installing finishes. Three honest choices: support now, remind me in a week, or no thanks (never asks again).",
    desk: () => installer(`<div style="padding:34px 40px"><div class="row" style="gap:12px"><span style="width:40px;height:40px;border-radius:50%;background:#1f2a21;color:#a3c9a8;display:grid;place-items:center">${ic("check", 22)}</span><div><div style="font-size:21px;font-weight:700">Omnex is installed</div><div class="muted">It's free and ready to use.</div></div></div>
      <div class="card" style="margin-top:22px"><div class="row" style="align-items:flex-start">${heart(18)}<div><b>Want to support Omnex?</b><div class="muted small" style="margin:3px 0 12px">Pay what you want. Totally optional.</div>
      <label class="row" style="margin-bottom:8px"><span style="width:16px;height:16px;border-radius:50%;border:5px solid #8b5cf6"></span>Yes, open the support page after setup</label><label class="row" style="margin-bottom:8px"><span style="width:16px;height:16px;border-radius:50%;border:1px solid #444"></span>Remind me in a week</label><label class="row"><span style="width:16px;height:16px;border-radius:50%;border:1px solid #444"></span>No thanks, don't ask again</label></div></div></div>
      <label class="row" style="margin-top:16px"><span style="width:16px;height:16px;border-radius:3px;background:#8b5cf6;display:grid;place-items:center">${ic("check", 12)}</span>Open Omnex now</label></div>`, `<span class="btn primary">Finish</span>`),
    phone: () => phoneHome(`<div class="pmodal"><div style="text-align:center;color:#a3c9a8">${ic("check", 28)}</div><b style="display:block;text-align:center;font-size:18px;margin:6px 0">You're all set</b><div class="muted" style="text-align:center;margin-bottom:14px">Omnex is free. Want to support it?</div><div class="pbtn primary">Support now</div><div class="pbtn" style="margin-top:8px">Remind me in a week</div><div class="muted small" style="text-align:center;margin-top:10px">No thanks, don't ask again</div></div>`),
  },
  {
    id: "P9", name: "Onboarding step", where: "First launch, step 1 of the welcome steps",
    note: "Part of the existing first-run flow instead of an extra popup: step 1 says it's free and offers an amount, Continue moves on either way.",
    desk: () => firstRun(`<div class="center"><div class="modal" style="width:620px;padding:30px"><div class="row"><div class="steps"><i class="on"></i><i></i><i></i></div><div class="grow"></div><span class="muted small">Step 1 of 3</span></div>
      <div style="font-size:24px;font-weight:700;margin:18px 0 6px">Free for everyone</div><div class="muted" style="line-height:1.5">No trials, no paid tiers, no locked features. If you'd like to chip in, pick an amount. You can also do it later in Settings → About.</div>
      <div style="margin:18px 0">${amts(["Not now", "$3", "$5", "$10", "Other"], "Not now", true)}</div><div class="row"><span class="muted small">Next: sign in, then pick your AIs</span><div class="grow"></div><span class="btn primary" style="padding:10px 18px">Continue ${ic("back", 14, 'style="transform:rotate(180deg)"')}</span></div></div></div>`),
    phone: () => phoneWrap(`<div style="padding:30px 22px;flex:1;display:flex;flex-direction:column"><div class="steps"><i class="on"></i><i></i><i></i></div><div style="font-size:26px;font-weight:700;margin:24px 0 8px">Free for everyone</div><div class="muted" style="line-height:1.5">No trials, no paid tiers. Chip in if you like.</div><div style="margin:20px 0;display:grid;grid-template-columns:1fr 1fr;gap:8px">${["Not now", "$3", "$5", "$10"].map((a, i) => `<div class="amt ${i === 0 ? "on" : ""}" style="min-width:0">${a}</div>`).join("")}</div><div class="grow"></div><div class="pbtn primary">Continue</div></div>`),
  },
  {
    id: "P10", name: "One line, one field", where: "Download page",
    note: "The most minimal version: a headline, one amount field with $0 allowed, and the download button. Fast for people who just want the app.",
    desk: () => downloadPage(`<div class="center"><div class="modal" style="width:440px;padding:28px;text-align:center"><span class="x">${ic("x", 18)}</span><img src="LOGO" style="width:54px;height:54px;border-radius:12px"><div style="font-size:20px;font-weight:700;margin:14px 0 4px">Pay what you want</div><div class="muted">$0 is fine. Omnex is free.</div>
      <div class="input row" style="margin:18px auto 0;width:200px;justify-content:center;font-size:22px;font-weight:700;padding:12px">$ 0</div><span class="btn primary" style="width:100%;justify-content:center;padding:12px;margin-top:14px">${ic("installs", 15)} Download Omnex</span><div style="margin-top:10px">${safe}</div></div></div>`),
    phone: () => phoneBrowser(`<div class="pmodal" style="text-align:center"><b style="font-size:19px">Pay what you want</b><div class="muted" style="margin:4px 0 14px">$0 is fine.</div><div class="input" style="font-size:24px;font-weight:700;padding:12px">$ 0</div><div class="pbtn primary" style="margin-top:12px">Download Omnex</div></div>`),
  },
];

// ====================================================================== PAGES
const inApp = (page, main) => `<div class="desk">${sidebar(page, { heart: true })}<main class="main" style="overflow:hidden">${main}</main></div>`;
const webPage = (main) => `<div class="ctx"><div class="browser" style="inset:0;border-radius:0;border:0"><div class="chrome"><span class="dots"><i></i><i></i><i></i></span><div class="url">omnex download page</div></div><div style="padding:40px 80px;height:calc(100% - 44px);overflow:hidden">${main}</div></div></div>`;

export const PAGES = [
  {
    id: "G1", name: "Classic support page", where: "In the app: menu → Support Omnex",
    note: "A straightforward page: headline, amount buttons, One time / Monthly, and the three payment services. Easy to scan.",
    desk: () => inApp("support", `<div style="max-width:720px">${free}<h1 style="font-size:28px;margin-top:14px">Support Omnex</h1><div class="muted" style="margin:6px 0 22px;line-height:1.5">Every feature is free. If Omnex helps you, pay what you want to keep updates coming.</div>
      <div class="card" style="padding:22px"><div class="row" style="margin-bottom:16px">${seg()}<div class="grow"></div><span class="muted small">Change your mind anytime</span></div>${amts(["$3", "$5", "$10", "$25", "Other"], "$5", true)}<div style="margin-top:18px">${pay()}</div><div style="margin-top:12px">${safe}</div></div>
      <div class="card" style="margin-top:14px"><h3>Already supported?</h3><label class="row"><span style="width:16px;height:16px;border:1px solid #3a3a3a;border-radius:3px"></span>Show a thank-you heart on my avatar and stop reminders</label></div></div>`),
    phone: () => phonePage("Support Omnex", `${free}<div class="muted" style="line-height:1.5">Every feature is free. Pay what you want to keep updates coming.</div><div class="pcard">${seg(false, true)}<div style="margin:12px 0">${amtsGrid(["$3", "$5", "$10", "Other"], "$5")}</div>${ppay(`${ic("cup", 16)} Support with Ko-fi · $5`)}</div>`),
  },
  {
    id: "G2", name: "Download page with a price field", where: "The download page (before downloading)",
    note: "The download page itself asks for an optional price next to each platform's button. Download works at $0.",
    desk: () => webPage(`<div class="row"><img src="LOGO" style="width:44px;height:44px;border-radius:10px"><b style="letter-spacing:.2em">OMNEX</b><div class="grow"></div><span class="btn ghost">${ic("github", 15)} GitHub</span></div>
      <h1 style="font-size:42px;margin:36px 0 8px;letter-spacing:-.02em">Get Omnex 5.8.4</h1><div class="muted" style="font-size:15px">Free for everyone. Pay what you want, $0 included.</div>
      <div class="row" style="margin-top:22px;gap:14px"><div class="input row" style="width:220px;padding:12px;font-size:18px;font-weight:700">$ 5 <span class="muted small" style="font-weight:400;margin-left:auto">optional</span></div>${amts(["$0", "$3", "$5", "$10"], "$5")}</div>
      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin-top:26px">${[["Windows", "installer · 7 MB"], ["Mac (Apple Silicon)", "M1 and newer"], ["Mac (Intel)", "older Macs"], ["Android", "APK · 55 MB"]].map(([p, d], i) => `<div class="card" style="padding:18px"><b>${p}</b><div class="muted small" style="margin:4px 0 14px">${d}</div><span class="btn ${i === 0 ? "primary" : ""}" style="width:100%;justify-content:center">${i === 0 ? "Pay $5 & download" : "Download"}</span></div>`).join("")}</div>
      <div class="muted small" style="margin-top:16px">Payment opens Ko-fi; the download starts right after. Prefer monthly? <u>GitHub Sponsors</u>.</div>`),
    phone: () => phoneWrap(`<div class="pnav">${ic("search", 13)} omnex download page</div><div class="pbody" style="padding-top:20px"><div style="font-size:26px;font-weight:700">Get Omnex</div><div class="muted">Free. Pay what you want, $0 included.</div>${amtsGrid(["$0", "$3", "$5", "$10"], "$5")}<div class="pcard"><b>Android</b><div class="muted small" style="margin:4px 0 12px">APK · 55 MB</div><div class="pbtn primary">Pay $5 & download</div></div><div class="pcard"><b>Windows / Mac</b><div class="muted small">Open this page on your computer</div></div></div>`),
  },
  {
    id: "G3", name: "Story + checkout card", where: "In the app: Support Omnex",
    note: "Left column explains why support matters in plain words; a sticky checkout card on the right does the paying. Feels like a real product page.",
    desk: () => inApp("support", `<div style="display:grid;grid-template-columns:1fr 360px;gap:26px;height:100%"><div><h1 style="font-size:28px">Why support Omnex?</h1><div class="muted" style="margin-top:8px;line-height:1.6;max-width:560px">Omnex is made by one developer. There are no ads, no tracking and no paid tiers. Support pays for the time that goes into new releases, fixes and the phone app.</div>
      ${[["No ads, no tracking", "Your chats and keys stay on your devices."], ["Everything stays free", "Paying never unlocks or locks anything."], ["Updates keep coming", "5.9 brings Gemini, OpenRouter and one history across every AI."]].map(([t, d]) => `<div class="card" style="margin-top:12px"><b>${t}</b><div class="muted small" style="margin-top:3px">${d}</div></div>`).join("")}</div>
      <div class="card" style="align-self:start;padding:20px"><div class="k">Your support</div>${seg()}<div class="big" style="margin:14px 0 4px">$5</div>${slider(25)}<div style="margin-top:16px;display:flex;flex-direction:column;gap:8px"><span class="btn primary" style="justify-content:center;padding:10px">${ic("cup", 15)}Support with Ko-fi</span><span class="btn" style="justify-content:center">${ic("github", 15)}GitHub Sponsors</span><span class="btn" style="justify-content:center">${ic("wallet", 15)}PayPal</span></div><div style="margin-top:10px">${safe}</div></div></div>`),
    phone: () => phonePage("Why support?", `<div class="muted" style="line-height:1.55">Made by one developer. No ads, no tracking, no paid tiers.</div>${["No ads, no tracking", "Everything stays free", "Updates keep coming"].map((t) => `<div class="pcard row">${ic("check", 16, 'style="color:#a3c9a8"')}<b>${t}</b></div>`).join("")}<div class="pcard"><div class="big" style="font-size:32px;text-align:center">$5</div>${slider(25)}<div style="margin-top:12px">${ppay("Support with Ko-fi")}</div></div>`),
  },
  {
    id: "G4", name: "Roadmap you can fund", where: "In the app: Support Omnex (or What's New → Roadmap)",
    note: "Shows the real upcoming releases as a timeline, with support as the way to help them arrive. Ties paying to something concrete.",
    desk: () => inApp("support", `<div style="display:grid;grid-template-columns:1fr 340px;gap:26px"><div><h1 style="font-size:28px">What your support builds</h1><div class="muted" style="margin:6px 0 20px">The next releases on the Omnex roadmap.</div>
      ${[["5.8.4", "Phone and polish", "Notes everywhere, approvals from the phone", true], ["5.9", "Every AI, every account", "Gemini, OpenRouter, account rotation, one history"], ["6.0", "Platform and intelligence", "Smart routing, plugins, local API, Linux, data analysis"], ["6.2", "Desktop assistant", "Command palette and floating window over any app"]].map(([v, t, d, done], i, a) => `<div style="display:flex;gap:14px"><div style="display:flex;flex-direction:column;align-items:center"><span style="width:12px;height:12px;border-radius:50%;${done ? "background:#b49cfb" : "border:2px solid #b49cfb"};margin-top:4px"></span>${i < a.length - 1 ? '<span style="flex:1;width:2px;background:#2a2a2a;margin:4px 0"></span>' : ""}</div><div style="padding-bottom:20px"><span class="chip">${v}${done ? " · out now" : ""}</span><div style="font-weight:600;margin-top:6px">${t}</div><div class="muted small">${d}</div></div></div>`).join("")}</div>
      <div class="card" style="align-self:start;padding:20px"><b style="font-size:16px">Help it ship</b><div class="muted small" style="margin:4px 0 14px">Pay what you want, once or monthly.</div>${amts(["$3", "$5", "$10", "Other"], "$5")}<div style="margin-top:14px">${pay()}</div></div></div>`),
    phone: () => phonePage("What your support builds", `${[["5.9", "Every AI, every account"], ["6.0", "Platform and intelligence"], ["6.2", "Desktop assistant"]].map(([v, t]) => `<div class="pcard row"><span class="chip">${v}</span><b>${t}</b></div>`).join("")}<div class="pcard"><b>Help it ship</b><div style="margin:10px 0">${amtsGrid(["$3", "$5", "$10", "Other"], "$5")}</div>${ppay("Support with Ko-fi · $5")}</div>`),
  },
  {
    id: "G5", name: "Plans table (all free)", where: "Download page or in-app Support",
    note: "Looks like a pricing table, but every column has the same features. It makes the point visually: paying is a thank-you, not an upgrade.",
    desk: () => inApp("support", `<h1 style="font-size:28px">Choose what feels right</h1><div class="muted" style="margin:6px 0 20px">Every option gets the full app.</div>
      <table class="cmp"><tr><th></th><th>Free</th><th>Supporter · $5</th><th>Monthly · $4/mo</th></tr>${["All AIs and accounts", "Usage meters and alerts", "Agents and automation", "Phone app and sync", "Every future update"].map((f) => `<tr><td>${f}</td><td>${ic("check", 15, 'style="color:#a3c9a8"')}</td><td>${ic("check", 15, 'style="color:#a3c9a8"')}</td><td>${ic("check", 15, 'style="color:#a3c9a8"')}</td></tr>`).join("")}<tr><td>Thank-you heart</td><td class="muted">—</td><td>${ic("heart", 15, 'style="color:#b49cfb"')}</td><td>${ic("heart", 15, 'style="color:#b49cfb"')}</td></tr>
      <tr><td></td><td><span class="btn">Keep using free</span></td><td><span class="btn primary">${ic("cup", 14)}Ko-fi $5</span></td><td><span class="btn">${ic("github", 14)}Sponsor</span></td></tr></table>`),
    phone: () => phonePage("Choose what feels right", `<div class="muted">Every option gets the full app.</div>${[["Free", "$0", false], ["Supporter", "$5", true], ["Monthly", "$4/mo", false]].map(([n, p, on]) => `<div class="tier ${on ? "on" : ""}" style="flex:none"><div class="row"><b class="grow">${n}</b><b>${p}</b></div><div class="muted small" style="margin-top:4px">Full app${on || n === "Monthly" ? " + thank-you heart" : ""}</div></div>`).join("")}<div class="pbtn primary">Support with $5</div>`),
  },
  {
    id: "G6", name: "Questions answered", where: "In the app: Support Omnex",
    note: "Amounts at the top, then the questions people actually ask: is anything locked, where does the money go, is my card safe, can I cancel.",
    desk: () => inApp("support", `<div style="max-width:760px"><h1 style="font-size:28px">Support Omnex</h1><div class="row" style="margin:16px 0 22px;gap:14px">${seg()}${amts(["$3", "$5", "$10", "Other"], "$5")}<span class="btn primary">${ic("cup", 14)}Support $5</span></div>
      ${[["Is anything locked if I don't pay?", "No. Every feature is free for everyone, forever."], ["Where does the money go?", "Development time: new releases, fixes and the phone app."], ["Is my card safe?", "Omnex never sees it. Ko-fi, GitHub or PayPal handle payment in your browser."], ["Can I stop a monthly payment?", "Yes, anytime, from Ko-fi or GitHub Sponsors."], ["Do I get anything?", "A small thank-you heart on your avatar, if you turn it on."]].map(([q, a]) => `<div class="faq"><b>${q}</b><span class="muted">${a}</span></div>`).join("")}</div>`),
    phone: () => phonePage("Support Omnex", `<div class="pcard">${amtsGrid(["$3", "$5", "$10", "Other"], "$5")}<div class="pbtn primary" style="margin-top:10px">Support with $5</div></div>${[["Is anything locked?", "No. Everything is free."], ["Is my card safe?", "Omnex never sees it."], ["Can I cancel monthly?", "Yes, anytime."]].map(([q, a]) => `<div class="faq"><b>${q}</b><span class="muted">${a}</span></div>`).join("")}`),
  },
  {
    id: "G7", name: "Big and simple", where: "In the app: Support Omnex",
    note: "One big centered amount, one big button, nothing else competing. The calmest full page.",
    desk: () => inApp("support", `<div style="height:100%;display:grid;place-items:center;text-align:center"><div style="width:520px">${heart(30)}<h1 style="font-size:32px;margin:14px 0 6px">Pay what you want</h1><div class="muted">Omnex stays free either way.</div>
      <div class="big" style="font-size:64px;margin:26px 0 6px">$5</div>${slider(25)}<div style="margin-top:22px"><span class="btn primary" style="padding:13px 30px;font-size:14px">${ic("cup", 16)}Support with Ko-fi</span></div><div class="row" style="justify-content:center;margin-top:12px;gap:16px"><span class="muted small"><u>Monthly on GitHub</u></span><span class="muted small"><u>PayPal</u></span></div></div></div>`),
    phone: () => phonePage("", `<div style="text-align:center;margin-top:40px">${heart(30)}<div style="font-size:26px;font-weight:700;margin:12px 0 4px">Pay what you want</div><div class="muted">Omnex stays free either way.</div><div class="big" style="font-size:56px;margin:30px 0 6px">$5</div></div>${slider(25)}<div class="pbtn primary" style="margin-top:20px">Support with Ko-fi</div><div class="muted small" style="text-align:center"><u>Monthly</u> · <u>PayPal</u></div>`, true),
  },
  {
    id: "G8", name: "Your support (account style)", where: "Accounts → Support tab",
    note: "Treats support like part of your account: your supporter status, your chosen method, and shortcuts to manage a monthly payment. Honor system, nothing is tracked.",
    desk: () => inApp("accounts", `<h1>Accounts</h1><div class="seg" style="margin:14px 0 18px">${["GitHub", "ChatGPT", "Claude", "Omnex Account", "Health", "Support"].map((t) => `<span class="${t === "Support" ? "on" : ""}">${t}</span>`).join("")}</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px"><div class="card"><h3>Supporter status</h3><div class="row"><div style="width:44px;height:44px;border-radius:50%;background:#2a2a2a;display:grid;place-items:center;font-weight:700;position:relative">A<span style="position:absolute;right:-2px;bottom:-2px;color:#b49cfb">${ic("heart", 14)}</span></div><div><b>Thank-you heart</b><div class="muted small">On · you said you supported Omnex</div></div></div><div class="muted small" style="margin-top:10px">Stored on your devices only. Nothing is checked.</div></div>
      <div class="card"><h3>Support again or manage</h3>${amts(["$3", "$5", "$10"], "$5")}<div style="margin-top:12px">${pay()}</div><div class="muted small" style="margin-top:10px">Manage a monthly payment on <u>Ko-fi</u> or <u>GitHub Sponsors</u>.</div></div></div>`),
    phone: () => phonePage("Support", `<div class="pcard row"><div style="width:40px;height:40px;border-radius:50%;background:#2a2a2a;display:grid;place-items:center;font-weight:700">A</div><div class="grow"><b>Thank-you heart</b><div class="muted small">On · honor system</div></div>${heart(18)}</div><div class="pcard">${amtsGrid(["$3", "$5", "$10"], "$5")}<div style="margin-top:10px">${ppay("Support again · $5")}</div></div><div class="muted small">Manage monthly on Ko-fi or GitHub.</div>`),
  },
  {
    id: "G9", name: "Inside What's New", where: "What's New → a Support panel beside the release notes",
    note: "Support lives next to the release notes people already read after updating. Natural moment, no extra page in the menu.",
    desk: () => inApp("whatsnew", `<div style="display:grid;grid-template-columns:1fr 320px;gap:24px"><div><h1>What's New</h1><div class="card" style="margin-top:16px"><div class="row"><b class="grow" style="font-size:16px">5.8.4 · Phone and polish</b><span class="muted small">Dec 3</span></div>
      <div class="list" style="margin-top:12px">${["Notes on every device", "Approve Claude Code from your phone", "See the AI's reasoning", "Queue messages while the AI answers", "Account health and a sync watchdog"].map((f) => `<div>${ic("sparkle", 14, 'style="color:#b49cfb"')}<span>${f}</span></div>`).join("")}</div></div></div>
      <div class="card" style="align-self:start;margin-top:46px;padding:20px">${heart(20)}<b style="display:block;font-size:16px;margin:10px 0 4px">Liked this update?</b><div class="muted small" style="margin-bottom:14px">Omnex stays free. Pay what you want to keep them coming.</div>${amts(["$3", "$5", "$10"], "$5")}<div style="margin-top:14px;display:flex;flex-direction:column;gap:8px"><span class="btn primary" style="justify-content:center">${ic("cup", 14)}Support $5</span><span class="btn" style="justify-content:center">${ic("github", 14)}Monthly on GitHub</span></div></div></div>`),
    phone: () => phonePage("What's New", `<div class="pcard"><b>5.8.4 · Phone and polish</b><div class="list" style="margin-top:8px">${["Notes on every device", "Approve from your phone", "See the AI's reasoning"].map((f) => `<div>${ic("sparkle", 14, 'style="color:#b49cfb"')}<span>${f}</span></div>`).join("")}</div></div><div class="pcard" style="border-color:#3b3355"><div class="row">${heart(18)}<b>Liked this update?</b></div><div class="muted small" style="margin:6px 0 10px">Pay what you want to keep them coming.</div>${amtsGrid(["$3", "$5", "$10"], "$5")}<div class="pbtn primary" style="margin-top:10px">Support $5</div></div>`),
  },
  {
    id: "G10", name: "Thank-you page", where: "Shown when you come back from paying",
    note: "The page after supporting: a sincere thank-you, a switch to show the heart on your avatar, and an easy way back to Omnex. Completes the loop.",
    desk: () => inApp("support", `<div style="height:100%;display:grid;place-items:center;text-align:center"><div style="width:540px"><div style="width:64px;height:64px;border-radius:50%;border:1px solid #3b3355;display:grid;place-items:center;margin:0 auto;color:#b49cfb">${ic("heart", 30)}</div><h1 style="font-size:30px;margin:18px 0 8px">Thank you</h1><div class="muted" style="line-height:1.6">Your support helps keep Omnex free for everyone and the updates coming.</div>
      <div class="card" style="margin-top:24px;text-align:left"><div class="row"><div class="grow"><b>Show a thank-you heart</b><div class="muted small">On your avatar, on this device and your others.</div></div><span style="width:40px;height:22px;border-radius:11px;background:#8b5cf6;position:relative"><span style="position:absolute;right:3px;top:3px;width:16px;height:16px;border-radius:50%;background:#fff"></span></span></div><div class="hr"></div><div class="row"><div class="grow"><b>Stop support reminders</b><div class="muted small">You won't be asked again.</div></div><span style="width:40px;height:22px;border-radius:11px;background:#8b5cf6;position:relative"><span style="position:absolute;right:3px;top:3px;width:16px;height:16px;border-radius:50%;background:#fff"></span></span></div></div>
      <div style="margin-top:20px"><span class="btn primary" style="padding:11px 22px">Back to Omnex</span></div></div></div>`),
    phone: () => phonePage("", `<div style="text-align:center;margin-top:50px"><div style="width:60px;height:60px;border-radius:50%;border:1px solid #3b3355;display:grid;place-items:center;margin:0 auto;color:#b49cfb">${ic("heart", 28)}</div><div style="font-size:26px;font-weight:700;margin:16px 0 6px">Thank you</div><div class="muted" style="line-height:1.55">Your support keeps Omnex free for everyone.</div></div><div class="pcard row"><div class="grow"><b>Thank-you heart</b><div class="muted small">On your avatar</div></div><span style="width:40px;height:22px;border-radius:11px;background:#8b5cf6;position:relative"><span style="position:absolute;right:3px;top:3px;width:16px;height:16px;border-radius:50%;background:#fff"></span></span></div><div class="grow"></div><div class="pbtn primary">Back to Omnex</div>`, false),
  },
];
