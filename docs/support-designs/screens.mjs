// Pay-what-you-want designs for Omnex (Carbon Pro): two designs, each on desktop and phone.
// Real Omnex screens (sidebar, Settings, phone Settings / Home); payment opens in the browser.
// Rendered by build.mjs. Supporter numbers are never invented: nothing here shows totals or counts.

const I = {
  overview: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
  chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  inbox: '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  projects: '<path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z"/>',
  documents: '<path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/><line x1="16" x2="8" y1="13" y2="13"/><line x1="16" x2="8" y1="17" y2="17"/>',
  notes: '<path d="M15.5 3H5a2 2 0 0 0-2 2v14c0 1.1.9 2 2 2h14a2 2 0 0 0 2-2V8.5L15.5 3Z"/><path d="M15 3v6h6"/><path d="M7 13h6"/><path d="M7 17h4"/>',
  voice: '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/>',
  automation: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  usage: '<path d="M3 3v18h18"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>',
  connections: '<path d="M12 22v-5"/><path d="M9 8V2"/><path d="M15 8V2"/><path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z"/>',
  installs: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
  accounts: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="10" r="3"/><path d="M7 20.66V19a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v1.66"/>',
  settings: '<line x1="21" x2="14" y1="4" y2="4"/><line x1="10" x2="3" y1="4" y2="4"/><line x1="21" x2="12" y1="12" y2="12"/><line x1="8" x2="3" y1="12" y2="12"/><line x1="21" x2="16" y1="20" y2="20"/><line x1="12" x2="3" y1="20" y2="20"/><line x1="14" x2="14" y1="2" y2="6"/><line x1="8" x2="8" y1="10" y2="14"/><line x1="16" x2="16" y1="18" y2="22"/>',
  whatsnew: '<path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"/><path d="M18 14h-8"/><path d="M15 18h-5"/><path d="M10 6h8v4h-8V6Z"/>',
  feedback: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
  heart: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
  github: '<path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4"/><path d="M9 18c-4.51 2-5-2-7-2"/>',
  cup: '<path d="M17 8h1a4 4 0 1 1 0 8h-1"/><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/><line x1="6" x2="6" y1="2" y2="4"/><line x1="10" x2="10" y1="2" y2="4"/><line x1="14" x2="14" y1="2" y2="4"/>',
  wallet: '<path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/>',
  external: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  power: '<path d="M12 2v10"/><path d="M18.4 6.6a9 9 0 1 1-12.77.04"/>',
  home: '<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>',
  tasks: '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>',
  back: '<path d="m15 18-6-6 6-6"/>',
  sync: '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  monitor: '<rect width="20" height="14" x="2" y="3" rx="2"/><line x1="8" x2="16" y1="21" y2="21"/><line x1="12" x2="12" y1="17" y2="21"/>',
  phone: '<rect width="14" height="20" x="5" y="2" rx="2"/><path d="M12 18h.01"/>',
  sparkle: '<path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/>',
};
export const ic = (n, s = 16, extra = "") => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" ${extra}>${I[n]}</svg>`;

export const CSS = `
*{box-sizing:border-box;margin:0;padding:0}
body{background:#0b0b0b;font-family:"Plus Jakarta Sans","Segoe UI",sans-serif;color:#ededed;font-size:13px;-webkit-font-smoothing:antialiased}
.desk{width:1440px;height:900px;background:#111;display:flex;gap:14px;padding:14px;overflow:hidden}
.side{width:236px;flex:none;background:#141414;border:1px solid #262626;border-radius:6px;display:flex;flex-direction:column;padding:12px 10px}
.brand{display:flex;align-items:center;gap:10px;padding:4px 6px 12px}
.brand img{width:30px;height:30px;border-radius:7px}
.brand b{font-size:13px;letter-spacing:.18em}.brand small{display:block;color:#8f8f8f;font-size:10px;letter-spacing:0}
.ws{border:1px solid #262626;border-radius:4px;padding:8px;display:flex;gap:8px;align-items:center;margin-bottom:10px}
.ws .av{width:28px;height:28px;border-radius:4px;background:#2a2a2a;display:grid;place-items:center;font-weight:700;font-size:12px}
.ws div{font-size:12px;line-height:1.25}.ws span{color:#8f8f8f;font-size:10.5px}
.tiles{display:flex;gap:6px;margin-bottom:12px}.tiles i{width:32px;height:30px;border:1px solid #262626;border-radius:4px;display:grid;place-items:center;color:#a1a1a1}
.nav{display:flex;flex-direction:column;gap:1px}
.nav a{display:flex;align-items:center;gap:10px;padding:7px 9px;border-radius:4px;color:#d4d4d4;font-size:13px}
.nav a svg{color:#a1a1a1}.nav a.on{background:#1f1f1f;color:#fff;box-shadow:inset 2px 0 0 #b49cfb}
.nav a.on svg{color:#ededed}
.grow{flex:1}
.meter{border:1px solid #262626;border-radius:4px;padding:8px;margin:8px 0}
.meter .r{display:flex;justify-content:space-between;color:#8f8f8f;font-size:11px}.meter .r b{color:#ededed}
.bar{height:4px;background:#232323;border-radius:2px;margin-top:6px;overflow:hidden}.bar i{display:block;height:100%;background:#d4d4d8}
.icons{display:flex;gap:8px;padding:6px 4px}.icons i{width:30px;height:30px;border-radius:50%;border:1px solid #262626;display:grid;place-items:center;color:#a1a1a1}
.main{flex:1;background:#141414;border:1px solid #262626;border-radius:6px;padding:26px 30px;overflow:hidden;position:relative}
h1{font-size:22px;font-weight:600;margin-bottom:4px}
.muted{color:#8f8f8f}.small{font-size:11.5px}
.card{background:#181818;border:1px solid #262626;border-radius:4px;padding:16px}
.card h3{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#a1a1a1;font-weight:600;margin-bottom:10px}
.btn{display:inline-flex;align-items:center;gap:7px;border:1px solid #2f2f2f;background:#1b1b1b;color:#ededed;border-radius:4px;padding:7px 12px;font-size:12.5px;font-weight:500}
.btn.primary{background:#8b5cf6;border-color:#8b5cf6;color:#fff}
.btn.ghost{background:transparent}
.seg{display:inline-flex;border:1px solid #262626;border-radius:4px;background:#181818;padding:2px}
.seg span{padding:5px 12px;border-radius:3px;color:#a1a1a1;font-size:12px}.seg span.on{background:#2a2a2a;color:#fff}
.amts{display:flex;gap:8px;flex-wrap:wrap}
.amt{min-width:64px;text-align:center;border:1px solid #2f2f2f;border-radius:4px;padding:9px 12px;font-weight:600;background:#151515}
.amt.on{border-color:#b49cfb;box-shadow:inset 0 0 0 1px #b49cfb;color:#fff}
.amt small{display:block;font-weight:400;color:#8f8f8f;font-size:10.5px;margin-top:2px}
.input{border:1px solid #2f2f2f;background:#141414;border-radius:4px;padding:8px 10px;color:#ededed}
.row{display:flex;align-items:center;gap:10px}.wrap{flex-wrap:wrap}
.chip{display:inline-flex;align-items:center;gap:5px;border:1px solid #2f2f2f;border-radius:4px;padding:3px 8px;font-size:11px;color:#bdbdbd}
.chip.ok{color:#a3c9a8;border-color:#3a4a3c}
.hr{height:1px;background:#262626;margin:14px 0}
/* settings layout */
.set{display:grid;grid-template-columns:200px 1fr;gap:20px;margin-top:16px;height:calc(100% - 50px)}
.set .cats{display:flex;flex-direction:column;gap:2px}
.set .cats a{padding:7px 10px;border-radius:4px;color:#bdbdbd}.set .cats a.on{background:#1f1f1f;color:#fff}
.stack{display:flex;flex-direction:column;gap:12px;overflow:hidden}
/* phone */
.phone{width:400px;height:860px;background:#000;border-radius:46px;padding:12px;position:relative}
.scr{width:100%;height:100%;background:#111;border-radius:36px;overflow:hidden;position:relative;display:flex;flex-direction:column}
.status{height:34px;display:flex;align-items:center;justify-content:space-between;padding:0 26px;font-size:12px;font-weight:600;color:#ededed}
.appbar{height:52px;display:flex;align-items:center;gap:10px;padding:0 16px}
.appbar .t{font-size:18px;font-weight:600}
.pbody{flex:1;overflow:hidden;padding:4px 16px 16px;display:flex;flex-direction:column;gap:10px}
.pcard{background:#181818;border:1px solid #2a2a2a;border-radius:10px;padding:14px}
.sect{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#8f8f8f;margin:8px 2px 0}
.navbar{height:70px;border-top:1px solid #222;display:flex;justify-content:space-around;align-items:center;background:#111}
.navbar div{display:flex;flex-direction:column;align-items:center;gap:4px;font-size:11px;color:#a1a1a1}
.navbar div.on{color:#ededed}.navbar div.on span.pill{background:rgba(180,156,251,.16)}
.navbar span.pill{padding:4px 18px;border-radius:14px;display:grid;place-items:center}
.pbtn{border-radius:8px;padding:12px;text-align:center;font-weight:600;border:1px solid #2a2a2a;background:#1b1b1b}
.pbtn.primary{background:#8b5cf6;border-color:#8b5cf6;color:#fff}
.sheet{position:absolute;left:0;right:0;bottom:0;background:#181818;border-top:1px solid #2a2a2a;border-radius:22px 22px 0 0;padding:10px 18px 22px;box-shadow:0 -20px 40px rgba(0,0,0,.5)}
.grab{width:40px;height:4px;border-radius:2px;background:#3a3a3a;margin:2px auto 12px}
.dim{position:absolute;inset:0;background:rgba(0,0,0,.55)}
.slider{position:relative;height:28px;margin:6px 0 2px}
.slider .track{position:absolute;left:0;right:0;top:12px;height:4px;border-radius:2px;background:#2a2a2a}
.slider .fill{position:absolute;left:0;top:12px;height:4px;border-radius:2px;background:#b49cfb}
.slider .knob{position:absolute;top:4px;width:20px;height:20px;border-radius:50%;background:#ededed;border:3px solid #8b5cf6;margin-left:-10px}
.ticks{display:flex;justify-content:space-between;color:#8f8f8f;font-size:10.5px}
`;

const NAV = [["overview", "Overview"], ["chat", "AI Chat"], ["inbox", "Inbox"], ["projects", "Projects"], ["documents", "Documents"], ["notes", "Notes"], ["voice", "Voice Studio"], ["automation", "Automation"], ["usage", "Usage & Stats"], ["connections", "AI & Setup"], ["installs", "Installs"], ["accounts", "Accounts"], ["settings", "Settings"]];

export function sidebar(active, { heart = false } = {}) {
  return `<nav class="side">
    <div class="brand"><img src="LOGO"><div><b>OMNEX</b><small>v5.8.4</small></div></div>
    <div class="ws"><div class="av">A</div><div>Personal workspace<br><span>Claude · signed in</span></div></div>
    <div class="tiles">${["chat", "inbox", "automation", "usage", "notes"].map((n) => `<i>${ic(n, 15)}</i>`).join("")}</div>
    <div class="nav">${NAV.map(([id, l]) => `<a class="${id === active ? "on" : ""}">${ic(id)}${l}</a>`).join("")}</div>
    <div class="grow"></div>
    <div class="meter"><div class="r"><span>Claude · 5-hour</span><b>41%</b></div><div class="bar"><i style="width:41%"></i></div></div>
    <div class="icons"><i>${ic("bell", 15)}</i><i style="font-weight:700;font-size:12px;color:#ededed">A</i><i>${ic("power", 15)}</i></div>
    <div class="nav">
      ${heart ? `<a class="${active === "support" ? "on" : ""}" style="color:#e9e3ff">${ic("heart", 16, 'style="color:#b49cfb"')}Support Omnex</a>` : ""}
      <a>${ic("feedback")}Feedback</a><a>${ic("whatsnew")}What's New</a>
    </div>
  </nav>`;
}

// ---------------------------------------------------------------- Design A: "Support card" (quiet, in Settings)

export function deskA() {
  const cats = ["General", "Appearance", "Chat", "Accounts & sync", "Notifications", "Privacy", "Omnex Mobile", "Updates", "About"];
  return `<div class="desk">${sidebar("settings")}
  <main class="main">
    <div class="row"><h1 class="grow">Settings</h1><div class="input row" style="width:260px">${ic("search", 14)}<span class="muted">Search settings</span></div></div>
    <div class="set">
      <div class="cats">${cats.map((c) => `<a class="${c === "About" ? "on" : ""}">${c}</a>`).join("")}</div>
      <div class="stack">
        <div class="card" style="border-color:#3b3355">
          <div class="row" style="align-items:flex-start">
            <div style="width:36px;height:36px;border-radius:4px;border:1px solid #3b3355;display:grid;place-items:center;color:#b49cfb">${ic("heart", 18)}</div>
            <div class="grow">
              <div style="font-size:15px;font-weight:600">Omnex is free. Pay what you want.</div>
              <div class="muted" style="margin-top:3px;max-width:620px">Every feature stays free for everyone. If Omnex saves you time, you can chip in whatever feels right, once or every month. Payment opens in your browser; Omnex never sees your card.</div>
            </div>
            <div class="seg"><span class="on">One time</span><span>Monthly</span></div>
          </div>
          <div class="hr"></div>
          <div class="row wrap" style="gap:14px">
            <div class="amts">
              <div class="amt">$3<small>a coffee</small></div>
              <div class="amt on">$5<small>suggested</small></div>
              <div class="amt">$10<small>a lunch</small></div>
              <div class="amt">$25<small>big thanks</small></div>
            </div>
            <div class="input row" style="width:150px"><span class="muted">$</span><span>Other amount</span></div>
            <div class="grow"></div>
          </div>
          <div class="row" style="margin-top:14px">
            <span class="muted small">Pay with</span>
            <span class="btn primary">${ic("cup", 15)}Ko-fi · $5 ${ic("external", 13)}</span>
            <span class="btn">${ic("github", 15)}GitHub Sponsors</span>
            <span class="btn">${ic("wallet", 15)}PayPal</span>
            <div class="grow"></div>
            <span class="muted small">Card, PayPal, Apple Pay or Google Pay</span>
          </div>
        </div>
        <div class="card">
          <h3>About</h3>
          <div class="row"><img src="LOGO" style="width:40px;height:40px;border-radius:8px"><div class="grow"><div style="font-weight:600">Omnex 5.8.4</div><div class="muted small">Every AI. One destination. · Windows 10 · Up to date</div></div><span class="btn">Check for updates</span></div>
          <div class="hr"></div>
          <div class="row wrap"><span class="btn ghost">Release notes</span><span class="btn ghost">Previous versions…</span><span class="btn ghost">Report a bug</span><span class="btn ghost">Open source on GitHub ${ic("external", 13)}</span></div>
        </div>
        <div class="card">
          <h3>After you support</h3>
          <div class="row"><label class="row" style="gap:8px"><span style="width:16px;height:16px;border:1px solid #3a3a3a;border-radius:3px;display:inline-block"></span>I supported Omnex. Show a small thank-you mark by my name and stop the yearly reminder.</label></div>
          <div class="muted small" style="margin-top:6px">Honor system, stored on your devices only. Nothing is checked or sent.</div>
        </div>
      </div>
    </div>
  </main></div>`;
}

export function phoneA() {
  return `<div class="phone"><div class="scr">
    <div class="status"><span>9:41</span><span>●●● ▮</span></div>
    <div class="appbar">${ic("back", 22)}<span class="t">Settings</span></div>
    <div class="pbody">
      <div class="sect">Support Omnex</div>
      <div class="pcard" style="border-color:#3b3355">
        <div class="row" style="gap:10px"><span style="color:#b49cfb">${ic("heart", 20)}</span><b style="font-size:15px">Free. Pay what you want.</b></div>
        <div class="muted" style="margin:6px 0 12px;line-height:1.45">Everything stays free. Chip in once or monthly if Omnex helps you.</div>
        <div class="seg" style="width:100%;display:flex"><span class="on" style="flex:1;text-align:center">One time</span><span style="flex:1;text-align:center">Monthly</span></div>
        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:12px 0">
          <div class="amt" style="min-width:0">$3</div><div class="amt on" style="min-width:0">$5</div><div class="amt" style="min-width:0">$10</div><div class="amt" style="min-width:0;font-weight:500;font-size:12px">Other</div>
        </div>
        <div class="pbtn primary row" style="justify-content:center">${ic("cup", 16)}Support with Ko-fi · $5</div>
        <div class="row" style="margin-top:8px;gap:8px"><div class="pbtn grow row" style="justify-content:center;padding:10px">${ic("github", 15)}Sponsors</div><div class="pbtn grow row" style="justify-content:center;padding:10px">${ic("wallet", 15)}PayPal</div></div>
        <div class="muted small" style="margin-top:8px;text-align:center">Opens in your browser. Omnex never sees your card.</div>
      </div>
      <div class="sect">Updates</div>
      <div class="pcard"><b>Omnex Mobile 5.8.4</b><div class="muted small" style="margin:4px 0 10px">Up to date</div><div class="pbtn" style="padding:9px">Check for updates</div></div>
      <div class="sect">Your devices</div>
      <div class="pcard" style="padding:6px 14px">
        <div class="row" style="padding:8px 0;border-bottom:1px solid #222"><span style="color:#a3c9a8">${ic("monitor", 16)}</span><div class="grow">Desktop PC<div class="muted small">Windows · 5.8.4 · seen 1 min ago</div></div></div>
        <div class="row" style="padding:8px 0"><span style="color:#a3c9a8">${ic("phone", 16)}</span><div class="grow">This phone<div class="muted small">Android · 5.8.4</div></div></div>
      </div>
    </div>
  </div></div>`;
}

// ---------------------------------------------------------------- Design B: "Support page + gentle nudge"

export function deskB() {
  return `<div class="desk">${sidebar("support", { heart: true })}
  <main class="main" style="padding:0;display:grid;grid-template-columns:1fr 380px">
    <section style="padding:30px 34px;overflow:hidden">
      <div class="chip" style="margin-bottom:12px">${ic("sparkle", 12)} Free forever · no paid tiers</div>
      <h1 style="font-size:26px">Support Omnex</h1>
      <div class="muted" style="max-width:560px;margin-top:6px;line-height:1.5">Omnex is built by one developer and every feature is free. Pay what you want, if you want. It goes straight to keeping updates coming.</div>
      <div class="card" style="margin-top:22px;padding:20px">
        <div class="row"><span class="seg"><span>One time</span><span class="on">Monthly</span></span><div class="grow"></div><span class="muted small">Change or cancel anytime</span></div>
        <div class="row" style="margin-top:18px;align-items:flex-end"><span style="font-size:40px;font-weight:700;letter-spacing:-.02em">$8</span><span class="muted" style="margin:0 0 9px 6px">/ month</span><div class="grow"></div><span class="input" style="width:120px">Type an amount</span></div>
        <div class="slider"><div class="track"></div><div class="fill" style="width:40%"></div><div class="knob" style="left:40%"></div></div>
        <div class="ticks"><span>$1</span><span>$5</span><span>$10</span><span>$15</span><span>$25+</span></div>
        <div class="row" style="margin-top:20px;gap:10px">
          <span class="btn primary" style="padding:10px 16px">${ic("github", 15)}Sponsor $8 a month on GitHub ${ic("external", 13)}</span>
          <span class="btn" style="padding:10px 16px">${ic("cup", 15)}Ko-fi</span>
          <span class="btn" style="padding:10px 16px">${ic("wallet", 15)}PayPal</span>
        </div>
        <div class="muted small" style="margin-top:10px">Monthly goes through GitHub Sponsors or Ko-fi. Payment opens in your browser; Omnex never sees your card.</div>
      </div>
      <div class="card" style="margin-top:14px">
        <h3>What's next on the roadmap</h3>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px 18px">
          ${[["5.9", "Every AI, every account", "Gemini, OpenRouter, account rotation, one history across every AI"], ["6.0", "Platform and intelligence", "Smart routing, plugins, a local API, Linux edition"], ["6.0", "Data analysis", "Python on your files with charts in chat"], ["6.2", "Desktop assistant", "Command palette and floating window over any app"]].map(([v, t, d]) => `<div class="row" style="align-items:flex-start"><span class="chip">${v}</span><div><b>${t}</b><div class="muted small">${d}</div></div></div>`).join("")}
        </div>
      </div>
    </section>
    <aside style="border-left:1px solid #262626;padding:30px 24px;background:#151515">
      <div class="card" style="background:#181818">
        <h3>The nudge (after an update)</h3>
        <div class="row" style="align-items:flex-start;gap:10px"><span style="color:#b49cfb">${ic("heart", 18)}</span><div><b>Enjoying Omnex 5.8.4?</b><div class="muted small" style="margin:3px 0 10px">It stays free. Pay what you want to keep updates coming.</div><div class="row"><span class="btn primary">Support</span><span class="btn ghost">Not now</span></div></div></div>
        <div class="muted small" style="margin-top:12px">Shows once per big update on What's New, never on small fixes, never more than every 60 days. Off in Settings.</div>
      </div>
      <div class="card" style="margin-top:14px">
        <h3>Supporter thank-you</h3>
        <div class="row"><div style="width:34px;height:34px;border-radius:50%;background:#2a2a2a;display:grid;place-items:center;font-weight:700;position:relative">A<span style="position:absolute;right:-3px;bottom:-3px;width:15px;height:15px;border-radius:50%;background:#181818;border:1px solid #3b3355;display:grid;place-items:center;color:#b49cfb">${ic("heart", 9)}</span></div><div><b>Supporter mark</b><div class="muted small">A small heart on your avatar. Turn it on after you pay (honor system).</div></div></div>
      </div>
      <div class="card" style="margin-top:14px">
        <h3>On GitHub</h3>
        <div class="row" style="gap:8px;flex-wrap:wrap"><span class="btn">${ic("heart", 14, 'style="color:#db61a2"')}Sponsor</span><span class="btn">Star</span><span class="btn">Fork</span></div>
        <div class="muted small" style="margin-top:8px">The Sponsor button comes from .github/FUNDING.yml and lists GitHub Sponsors, Ko-fi and PayPal.</div>
      </div>
    </aside>
  </main></div>`;
}

export function phoneB() {
  return `<div class="phone"><div class="scr">
    <div class="status"><span>9:41</span><span>●●● ▮</span></div>
    <div class="appbar"><img src="LOGO" style="width:24px;height:24px;border-radius:5px"><span class="t" style="letter-spacing:.14em;font-size:15px">OMNEX</span><div class="grow"></div><span class="chip ok">${ic("sync", 12)} Live</span><span style="color:#a1a1a1">${ic("bell", 20)}</span></div>
    <div class="pbody">
      <div class="pcard row"><span style="color:#a3c9a8">${ic("monitor", 26)}</span><div><b>Desktop PC</b><div class="muted small">Online · Omnex 5.8.4 · Live · Tailscale</div></div></div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
        <div class="pcard"><div class="muted small">Automation</div><b style="font-size:18px">On</b></div>
        <div class="pcard"><div class="muted small">Tasks waiting</div><b style="font-size:18px">2</b></div>
      </div>
      <div class="sect">Plan usage</div>
      <div class="pcard"><div class="row"><b class="grow">Claude · 5-hour</b>41%</div><div class="bar" style="height:6px"><i style="width:41%;background:#b49cfb"></i></div></div>
    </div>
    <div class="navbar"><div class="on"><span class="pill">${ic("home", 20)}</span>Home</div><div><span class="pill">${ic("chat", 20)}</span>Chat</div><div><span class="pill">${ic("notes", 20)}</span>Notes</div><div><span class="pill">${ic("tasks", 20)}</span>Tasks</div></div>
    <div class="dim"></div>
    <div class="sheet">
      <div class="grab"></div>
      <div class="row"><span style="color:#b49cfb">${ic("heart", 22)}</span><b style="font-size:17px" class="grow">Support Omnex</b><span class="muted">${ic("x", 20)}</span></div>
      <div class="muted" style="margin:6px 0 14px;line-height:1.45">Omnex stays free for everyone. Pay what you want, once or monthly.</div>
      <div class="seg" style="width:100%;display:flex"><span style="flex:1;text-align:center">One time</span><span class="on" style="flex:1;text-align:center">Monthly</span></div>
      <div class="row" style="margin-top:16px;justify-content:center;align-items:flex-end"><span style="font-size:38px;font-weight:700">$8</span><span class="muted" style="margin:0 0 8px 6px">/ month</span></div>
      <div class="slider"><div class="track"></div><div class="fill" style="width:40%"></div><div class="knob" style="left:40%"></div></div>
      <div class="ticks"><span>$1</span><span>$5</span><span>$10</span><span>$15</span><span>$25+</span></div>
      <div class="pbtn primary row" style="justify-content:center;margin-top:16px">${ic("github", 16)}Sponsor $8 a month</div>
      <div class="row" style="margin-top:8px;gap:8px"><div class="pbtn grow row" style="justify-content:center;padding:10px">${ic("cup", 15)}Ko-fi</div><div class="pbtn grow row" style="justify-content:center;padding:10px">${ic("wallet", 15)}PayPal</div></div>
      <div class="muted small" style="margin-top:10px;text-align:center">Shown once after a big update · Off in Settings</div>
    </div>
  </div></div>`;
}

export const DESIGNS = [
  {
    id: "A", name: "Quiet support card",
    desk: deskA, phone: phoneA,
    where: "A card at the top of Settings → About (desktop) and at the top of phone Settings. Four suggested amounts ($3 / $5 / $10 / $25) plus Other, a One time / Monthly switch, and one main button that opens Ko-fi with the chosen amount. GitHub Sponsors and PayPal sit beside it.",
    best: "Keeping Omnex calm and professional. People who look for a way to support find it; nobody else is interrupted.",
    tradeoff: "Easy to miss: most people never open About, so fewer people will see it.",
  },
  {
    id: "B", name: "Support page with a gentle nudge",
    desk: deskB, phone: phoneB,
    where: "A \"Support Omnex\" item with a heart at the bottom of the menu (above Feedback) opens its own page: a slider from $1 to $25+, a big amount, One time / Monthly, and GitHub Sponsors as the main button for monthly. After a big update, What's New shows a small dismissible card, and the phone shows a bottom sheet over Home.",
    best: "Getting more support: it is always one click away, shows what the money goes towards (the real roadmap), and offers a supporter heart on your avatar.",
    tradeoff: "More visible, so the reminder has strict limits: once per big update, at most every 60 days, and it can be turned off in Settings.",
  },
];
