// 10 makeover designs for the public GitHub repo (AidenStickel/Omnex), as local mock pages.
// Each page imitates GitHub's dark repo view (header, tabs, About box, Releases, README) and only
// uses things GitHub can actually render: images (banners, cards, screenshots made by us), Markdown
// tables, headings, <details>, centered HTML, badges and links. Nothing here touches GitHub.
// Build: node docs/github-makeover/build.mjs   Serve: node docs/github-makeover/serve.mjs (port 4173)
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));
const site = path.join(here, "site");
const SITE = "aidenstickel.github.io/Omnex";
const A = (f) => `assets/${f}`;

const CSS = `
*{box-sizing:border-box}body{margin:0;background:#0d1117;color:#e6edf3;font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans",Helvetica,Arial,sans-serif}
a{color:#4493f8;text-decoration:none}a:hover{text-decoration:underline}
.gh-top{background:#010409;border-bottom:1px solid #30363d;height:64px;display:flex;align-items:center;gap:14px;padding:0 24px}
.gh-top .oct{width:32px;height:32px;border-radius:50%;background:#e6edf3}
.crumb{font-size:16px}.crumb b{font-weight:600}.pub{border:1px solid #30363d;border-radius:12px;padding:0 8px;font-size:12px;color:#9198a1;margin-left:8px}
.search{margin-left:auto;border:1px solid #30363d;border-radius:6px;padding:5px 12px;color:#9198a1;width:260px}
.tabs{display:flex;gap:2px;padding:0 24px;border-bottom:1px solid #30363d;background:#010409}
.tabs span{padding:10px 12px;color:#e6edf3;font-size:14px}.tabs span.on{border-bottom:2px solid #f78166;font-weight:600}
.rhead{max-width:1280px;margin:0 auto;padding:20px 24px 0;display:flex;align-items:center;gap:10px}
.rhead img{width:24px;height:24px;border-radius:50%}.rhead .name{font-size:20px;font-weight:600}
.rhead .acts{margin-left:auto;display:flex;gap:8px}
.ghbtn{border:1px solid #30363d;background:#212830;border-radius:6px;padding:3px 12px;font-size:12px;font-weight:500;color:#e6edf3;display:inline-flex;gap:6px;align-items:center}
.ghbtn.sponsor{color:#db61a2}
.wrap{max-width:1280px;margin:0 auto;padding:16px 24px 60px;display:grid;grid-template-columns:minmax(0,1fr) 296px;gap:24px}
.files{border:1px solid #30363d;border-radius:6px;overflow:hidden;margin-bottom:16px}
.files .bar{background:#151b23;padding:12px 16px;display:flex;gap:10px;align-items:center;font-size:13px;color:#9198a1}
.files .bar b{color:#e6edf3}
.files .f{border-top:1px solid #30363d;padding:8px 16px;display:flex;gap:10px;font-size:13px}.files .f span:last-child{margin-left:auto;color:#9198a1}
.readme{border:1px solid #30363d;border-radius:6px}
.readme .rbar{padding:8px 16px;border-bottom:1px solid #30363d;font-size:13px;font-weight:600;display:flex;gap:16px}
.md{padding:32px 40px;font-size:16px;line-height:1.6;word-wrap:break-word}
.md h1{font-size:2em;border-bottom:1px solid #3d444db3;padding-bottom:.3em;margin:24px 0 16px;font-weight:600}
.md h2{font-size:1.5em;border-bottom:1px solid #3d444db3;padding-bottom:.3em;margin:24px 0 16px;font-weight:600}
.md h3{font-size:1.25em;margin:24px 0 16px;font-weight:600}
.md p{margin:0 0 16px}.md img{max-width:100%;border-radius:0}
.md table{border-collapse:collapse;margin:0 0 16px;display:table;width:auto}.md td,.md th{border:1px solid #3d444d;padding:6px 13px}.md tr:nth-child(2n){background:#151b23}.md th{font-weight:600}
.md details{margin:0 0 16px}.md summary{cursor:pointer;font-weight:600}
.md blockquote{margin:0 0 16px;padding:0 1em;color:#9198a1;border-left:.25em solid #3d444d}
.md hr{height:.25em;background:#3d444d;border:0;margin:24px 0}
.md ul{padding-left:2em;margin:0 0 16px}
.md code{background:#656c7633;border-radius:6px;padding:.2em .4em;font-size:85%}
.center{text-align:center}
.side h2{font-size:16px;font-weight:600;margin:0 0 12px}.side p{margin:0 0 12px}
.side .box{border-bottom:1px solid #30363d;padding-bottom:20px;margin-bottom:20px}
.topic{display:inline-block;background:#388bfd1a;color:#4493f8;border-radius:2em;padding:0 10px;font-size:12px;line-height:22px;margin:0 4px 6px 0;font-weight:500}
.rel{display:flex;gap:8px;align-items:flex-start}.latest{border:1px solid #238636;color:#3fb950;border-radius:2em;padding:0 7px;font-size:12px}
.badges img{height:20px;margin:2px}
.shield{display:inline-flex;font:11px Verdana,sans-serif;border-radius:3px;overflow:hidden;margin:2px;height:20px;align-items:stretch}.shield span{padding:3px 6px;color:#fff}.shield span:first-child{background:#555}
.note{position:fixed;left:16px;bottom:16px;max-width:380px;background:#161b22;border:1px solid #8b5cf6;border-radius:10px;padding:12px 14px;font-size:13px;color:#c9d1d9;box-shadow:0 10px 30px rgba(0,0,0,.5);z-index:5}
.note b{color:#fff}.note a{display:inline-block;margin-top:6px}
.nav{position:fixed;right:16px;bottom:16px;display:flex;gap:6px;z-index:5}.nav a{background:#8b5cf6;color:#fff;border-radius:8px;padding:8px 12px;font-weight:600}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:12px}.grid3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px}
@media (max-width:1012px){.wrap{grid-template-columns:minmax(0,1fr)}.md{padding:20px}.grid3{grid-template-columns:1fr 1fr}.search{display:none}.rhead .acts .ghbtn:not(.sponsor){display:none}}
@media (max-width:620px){.grid2,.grid3{grid-template-columns:1fr}.note{display:none}.tabs{overflow:hidden}}
`;

const shield = (l, r, c) => `<span class="shield"><span>${l}</span><span style="background:${c}">${r}</span></span>`;
const BADGES = `${shield("price", "100% FREE", "#3ccf8e")}${shield("latest", "v5.8.4", "#8b3df0")}${shield("platforms", "Windows | macOS | Android", "#1f1b31")}${shield("pay what you want", "Ko-fi", "#8b5cf6")}${shield("support", "PayPal", "#0070ba")}`;
const TOPICS = ["ai", "claude", "chatgpt", "gemini", "ollama", "llm", "ai-dashboard", "tauri", "desktop-app", "productivity", "local-ai", "free"];

function side(opts = {}) {
  const desc = opts.desc ?? "Every AI. One destination. Free AI command center for Windows, macOS and Android: Claude, ChatGPT, Gemini and local models side by side.";
  return `<aside class="side"><div class="box"><h2>About</h2><p>${desc}</p><p>🔗 <a href="#">${SITE}</a></p><div>${TOPICS.slice(0, opts.topics ?? 12).map((t) => `<span class="topic">${t}</span>`).join("")}</div>
    <p style="color:#9198a1;font-size:13px;margin-top:10px">📖 Readme · ⚖ Activity · ☆ Stars · 👁 Watching · ⑂ Forks</p></div>
    <div class="box"><h2>Releases <span class="pub" style="margin:0">40+</span></h2><div class="rel">🏷 <div><b>Omnex 5.8.4: Phone and polish</b> <span class="latest">Latest</span><div style="color:#9198a1;font-size:12px">Dec 3, 2026</div></div></div>${opts.relNote ? `<p style="margin-top:10px"><a href="#">⬇ Download page →</a></p>` : ""}</div>
    <div class="box"><h2>Sponsor this project</h2><p>☕ <a href="#">ko-fi.com/omnex</a><br>💳 <a href="#">paypal.me/AidenStickel935</a></p></div>
    <div><h2>Languages</h2><div style="height:8px;border-radius:6px;overflow:hidden;display:flex"><span style="width:46%;background:#3178c6"></span><span style="width:34%;background:#dea584"></span><span style="width:12%;background:#00b4ab"></span><span style="width:8%;background:#e34c26"></span></div><p style="font-size:12px;color:#9198a1;margin-top:8px">TypeScript · Rust · Dart · HTML</p></div></aside>`;
}

function page(n, title, readme, opts = {}) {
  const files = opts.files === false ? "" : `<div class="files"><div class="bar"><img src="${A("logo.png")}" style="width:20px;height:20px;border-radius:50%"><b>AidenStickel</b> Download page with pay what you want (P6) <span style="margin-left:auto">c058294 · 2 hours ago</span></div>
    ${[["📁", ".github", "Sponsor button: Ko-fi and PayPal"], ["📁", "docs", "Download page (GitHub Pages)"], ["📁", "media", "Banners and previews"], ["📄", "README.md", "Revamped README"]].map(([i, f, m]) => `<div class="f"><span>${i} ${f}</span><span style="color:#9198a1;margin-left:24px">${m}</span><span>today</span></div>`).join("")}</div>`;
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${n}. ${title} · Omnex GitHub makeover</title><style>${CSS}</style></head><body>
  <div class="gh-top"><div class="oct"></div><div class="crumb">AidenStickel / <b>Omnex</b></div><div class="search">Type / to search</div></div>
  <div class="tabs"><span class="on">&lt;&gt; Code</span><span>⊙ Issues</span><span>⇅ Pull requests</span><span>▷ Actions</span><span>▤ Projects</span><span>🛡 Security</span><span>📈 Insights</span></div>
  <div class="rhead"><img src="${A("logo.png")}"><span class="name">Omnex</span><span class="pub">Public</span><div class="acts"><span class="ghbtn sponsor">♥ Sponsor</span><span class="ghbtn">👁 Watch</span><span class="ghbtn">⑂ Fork</span><span class="ghbtn">☆ Star</span></div></div>
  <div class="wrap"><main>${files}<div class="readme"><div class="rbar"><span>📖 README</span><span style="color:#9198a1;font-weight:400">♥ Sponsor</span></div><div class="md">${readme}</div></div></main>${side(opts.side)}</div>
  <div class="note"><b>Design ${n}: ${title}.</b> ${opts.note}<br><a href="index.html">← All 10 designs</a></div>
  <div class="nav">${n > 1 ? `<a href="d${n - 1}.html">← ${n - 1}</a>` : ""}${n < 10 ? `<a href="d${n + 1}.html">${n + 1} →</a>` : ""}</div>
  </body></html>`;
}

const FEATURES = [
  ["🧭", "Command center", "Usage, spending, tasks, agents and devices on one Overview, with a morning briefing."],
  ["🤖", "Every AI in one chat", "Claude, ChatGPT, Gemini, OpenRouter and local models, plus your Claude and ChatGPT plans with no API key."],
  ["📊", "Live usage meters", "Plan limits, reset countdowns, a tray countdown and a warning when usage climbs fast."],
  ["🛰", "Agents you can steer", "See Claude Code and Codex live, approve their actions, even from your phone."],
  ["🗒", "Notes on every device", "Notes, checklists and files that sync live through your own server."],
  ["🔁", "Automation", "Queues that wait out usage limits, visual AI teams and an autopilot for your roadmap."],
];
const DL = `<table><tr><th>Your device</th><th>Get it</th></tr><tr><td>🪟 Windows 10/11</td><td><a href="#">Download page</a> · <code>Omnex_5.8.4_x64-setup.exe</code></td></tr><tr><td>🍎 Mac (Apple Silicon)</td><td><a href="#">Download page</a> · <code>.dmg</code></td></tr><tr><td>🍎 Mac (Intel)</td><td><a href="#">Download page</a> · <code>.dmg</code></td></tr><tr><td>🤖 Android</td><td><a href="#">Download page</a> · <code>Omnex-Mobile.apk</code></td></tr></table>`;
const CMP = `<table><tr><th></th><th>Omnex</th><th>Typical AI apps</th></tr>${[["Price", "<b>Free, every feature</b>", "Subscription"], ["Use the Claude / ChatGPT plan you already pay for", "✅ No API key", "❌"], ["Claude, ChatGPT, Gemini and local models together", "✅", "One company"], ["Live plan usage and reset countdowns", "✅", "❌"], ["Approve coding agents from your phone", "✅", "❌"], ["Ads or tracking", "<b>None</b>", "Varies"]].map((r) => `<tr><td>${r[0]}</td><td align="center">${r[1]}</td><td align="center">${r[2]}</td></tr>`).join("")}</table>`;
const FAQ = `<details><summary>Is Omnex really free?</summary><p>Yes. Every feature, no trial, no ads. Pay what you want if it helps you, $0 included.</p></details><details><summary>Do I need API keys?</summary><p>No. Omnex can chat through the Claude and ChatGPT plans you already have, or free local models.</p></details><details><summary>Where is my data?</summary><p>On your devices, and on your own private sync server if you set one up.</p></details>`;
const P6 = `<p align="center"><a href="#"><img src="${A("support-p6.png")}" width="640"></a></p>`;

const DESIGNS = [
  {
    title: "Launch page",
    note: "Reads like a product launch: aurora banner, the 32-second video, six feature cards, then download and pay what you want.",
    md: () => `<p align="center"><a href="#"><img src="${A("download-banner-2.png")}"></a></p><p align="center" class="badges">${BADGES}</p>
      <p align="center"><a href="#"><img src="${A("omnex-launch-preview.webp")}" width="820"></a><br><sub>▶ Watch the 32-second video with sound</sub></p>
      <h2>✨ What Omnex does</h2><div class="grid3">${FEATURES.map(([i, t, d]) => `<div style="border:1px solid #3d444d;border-radius:8px;padding:14px"><div style="font-size:26px">${i}</div><b>${t}</b><div style="color:#9198a1;font-size:14px">${d}</div></div>`).join("")}</div>
      <p style="color:#9198a1;font-size:13px">(On GitHub these six cards are one image, so they keep this layout.)</p>
      <h2>⬇ Download</h2>${P6}${DL}<h2>❓ FAQ</h2>${FAQ}`,
  },
  {
    title: "Clean docs",
    note: "Quiet and text-first like well-known developer tools: small logo, a one-line pitch, a contents list and tidy sections.",
    side: { topics: 8 },
    md: () => `<h1><img src="${A("logo.png")}" width="36" style="vertical-align:middle"> Omnex</h1><p><b>Every AI. One destination.</b> A free desktop and phone app that puts Claude, ChatGPT, Gemini and local models side by side, with live usage, agents you can steer and notes that sync.</p>
      <p class="badges">${BADGES}</p><p><a href="#"><b>Download</b></a> · <a href="#">Quick start</a> · <a href="#">Features</a> · <a href="#">FAQ</a> · <a href="#">Support</a></p>
      <h2>Contents</h2><ul><li>Install</li><li>Quick start</li><li>Features</li><li>Phone app</li><li>Privacy</li><li>FAQ</li><li>Support Omnex</li></ul>
      <h2>Install</h2><p>Get the right file for your device on the <a href="#">download page</a> (pay what you want, $0 is fine).</p>${DL}
      <h2>Quick start</h2><ul><li>Open Omnex and pick the AIs you use.</li><li>Sign in to Claude or ChatGPT, or point it at Ollama.</li><li>Start chatting; everything else is optional.</li></ul>
      <h2>Features</h2><table>${FEATURES.map(([i, t, d]) => `<tr><td>${i} <b>${t}</b></td><td>${d}</td></tr>`).join("")}</table>`,
  },
  {
    title: "Screenshot gallery",
    note: "Lets the app sell itself: a big download banner, then a grid of real screens with one-line captions.",
    md: () => `<p align="center"><a href="#"><img src="${A("download-banner-1.png")}"></a></p><p align="center" class="badges">${BADGES}</p>
      <h2>📸 A look inside</h2><div class="grid2">${[["omnex-launch.jpg", "Command center"], ["shot-notes.png", "Notes on every device"], ["shot-health.png", "Account health"], ["omnex-features.jpg", "Every feature at a glance"], ["shot-support.png", "Pay what you want"], ["omnex-mobile.jpg", "Omnex on your phone"]].map(([f, c]) => `<div><img src="${A(f)}" style="border:1px solid #3d444d;border-radius:6px"><p align="center"><sub><b>${c}</b></sub></p></div>`).join("")}</div>
      <h2>⬇ Get it</h2>${P6}`,
  },
  {
    title: "Why Omnex (comparison first)",
    note: "Leads with the argument: a short pitch and the Omnex vs typical AI apps table right at the top, then download.",
    md: () => `<p align="center"><img src="${A("logo.png")}" width="150"></p><h3 align="center">The free AI app that uses the plans you already pay for.</h3><p align="center" class="badges">${BADGES}</p>
      <h2>🆚 Omnex vs typical AI apps</h2>${CMP}<p align="center"><a href="#"><img src="${A("download-banner-8.png")}" width="760"></a></p>
      <h2>🤔 Who it's for</h2><ul><li><b>Claude or ChatGPT subscribers</b> who want both in one place, with live usage.</li><li><b>Developers</b> running Claude Code or Codex who want to see and approve agents.</li><li><b>Privacy-minded people</b> who prefer local models and their own server.</li></ul><h2>❓ FAQ</h2>${FAQ}`,
  },
  {
    title: "Story scroll",
    note: "Alternating picture and text rows, one feature at a time, like a modern product website, all in plain Markdown tables.",
    md: () => `<p align="center"><a href="#"><img src="${A("download-banner-3.png")}"></a></p>
      ${[["shot-notes.png", "🗒 Write it down anywhere", "A note on your phone shows up on your PC a second later. Checklists, pins and files included."], ["shot-health.png", "🩺 Know your accounts are healthy", "Sign-in state, key age, who did the work and when each device last checked in."], ["omnex-launch.jpg", "🧭 Everything at a glance", "Usage, agents, tasks and spending on one Overview."], ["shot-support.png", "💜 Free, pay what you want", "Every feature for everyone. Support is optional."]].map(([f, t, d], i) => `<table><tr>${i % 2 ? `<td width="50%"><h3>${t}</h3><p>${d}</p></td><td width="50%"><img src="${A(f)}"></td>` : `<td width="50%"><img src="${A(f)}"></td><td width="50%"><h3>${t}</h3><p>${d}</p></td>`}</tr></table>`).join("")}
      <h2>⬇ Download</h2>${DL}`,
  },
  {
    title: "Dashboard",
    note: "Feels like the app itself: a row of stat badges, quick-link tiles and short status blocks for the latest release and what's next.",
    side: { relNote: true },
    md: () => `<table><tr><td width="90"><img src="${A("logo.png")}" width="80"></td><td><h2 style="border:0;margin:0">Omnex</h2><p style="margin:0">Every AI. One destination.</p><p class="badges" style="margin:6px 0 0">${BADGES}</p></td></tr></table>
      <table><tr>${[["⬇", "Download", "All platforms"], ["📖", "Quick start", "3 minutes"], ["🗺", "Roadmap", "5.9 next"], ["💜", "Support", "Pay what you want"]].map(([i, t, d]) => `<td align="center" width="25%"><div style="font-size:28px">${i}</div><b><a href="#">${t}</a></b><br><sub>${d}</sub></td>`).join("")}</tr></table>
      <h2>🆕 Latest: 5.8.4 Phone and polish</h2><ul><li>Notes on every device</li><li>Approve Claude Code from your phone</li><li>See the AI's reasoning</li><li>Account health and a sync watchdog</li></ul>
      <h2>🗺 Next: 5.9 Every AI, every account</h2><p>Gemini, OpenRouter, account rotation and one history across every AI.</p><h2>⬇ Download</h2>${P6}`,
  },
  {
    title: "What's new first",
    note: "Puts the latest release front and center with its own banner and highlights, then a roadmap timeline. Great for returning visitors.",
    md: () => `<p align="center"><a href="#"><img src="${A("download-banner-10.png")}"></a></p><p align="center" class="badges">${BADGES}</p>
      <blockquote><p><b>🆕 Omnex 5.8.4 is out:</b> Notes on every device, approvals from your phone, visible AI reasoning, queued messages and more. <a href="#">Release notes →</a></p></blockquote>
      <h2>🆕 What's new</h2><table>${[["🗒", "Notes on every device"], ["📱", "Allow or Deny Claude Code from your phone"], ["🧠", "See the AI's reasoning"], ["⏭", "Type your next message while the AI answers"], ["🩺", "Account health and a sync watchdog"]].map(([i, t]) => `<tr><td>${i}</td><td>${t}</td></tr>`).join("")}</table>
      <h2>🗺 Roadmap</h2><table><tr><th>Version</th><th>Theme</th><th>Status</th></tr><tr><td>5.8.4</td><td>Phone and polish</td><td>✅ Out now</td></tr><tr><td>5.8.5</td><td>Pay what you want</td><td>🔨 Building</td></tr><tr><td>5.9</td><td>Every AI, every account</td><td>Next</td></tr><tr><td>6.0</td><td>Platform and intelligence</td><td>Planned</td></tr></table>${P6}`,
  },
  {
    title: "Download hub",
    note: "For people who arrive ready to install: the device banner, big per-platform links, first-launch tips and FAQ. Minimal reading.",
    md: () => `<p align="center"><a href="#"><img src="${A("download-banner-6.png")}"></a></p>
      <table><tr>${[["🪟", "Windows"], ["🍎", "Mac (Apple Silicon)"], ["🍎", "Mac (Intel)"], ["🤖", "Android"]].map(([i, t]) => `<td align="center" width="25%"><div style="font-size:34px">${i}</div><b>${t}</b><br><a href="#">⬇ Download</a></td>`).join("")}</tr></table>
      <p align="center">Free · pay what you want, $0 included · <a href="#">all files on Releases</a></p>
      <details open><summary>First launch tips</summary><ul><li><b>Windows:</b> if SmartScreen appears, choose More info → Run anyway.</li><li><b>Mac:</b> drag Omnex to Applications, then right-click → Open the first time.</li><li><b>Android:</b> allow installing from your browser when asked.</li></ul></details><h2>❓ FAQ</h2>${FAQ}${P6}`,
  },
  {
    title: "Bento",
    note: "A bento grid of differently sized feature tiles, like the Omnex Overview. On GitHub the grid is one generated image with the same layout.",
    md: () => `<p align="center"><a href="#"><img src="${A("download-banner-9.png")}"></a></p>
      <div style="display:grid;grid-template-columns:repeat(4,1fr);grid-auto-rows:130px;gap:10px;margin-bottom:16px">
        <div style="grid-column:span 2;grid-row:span 2;border-radius:12px;background:linear-gradient(135deg,#2a1d48,#10131a);border:1px solid #3d444d;padding:18px"><div style="font-size:28px">🤖</div><b style="font-size:20px">Every AI in one chat</b><p style="color:#9198a1">Claude, ChatGPT, Gemini and local models side by side, on the plans you already have.</p></div>
        ${FEATURES.slice(2).map(([i, t, d], k) => `<div style="${k === 0 ? "grid-column:span 2;" : ""}border-radius:12px;background:#151b23;border:1px solid #3d444d;padding:14px"><div style="font-size:22px">${i}</div><b>${t}</b><div style="color:#9198a1;font-size:13px">${k === 0 ? d : ""}</div></div>`).join("")}
        <div style="grid-column:span 2;border-radius:12px;background:linear-gradient(90deg,#f472b6,#a78bfa,#5eead4);color:#120a1e;padding:16px"><b style="font-size:18px">💜 Free. Pay what you want.</b><div>Every feature for everyone.</div></div>
      </div><p style="color:#9198a1;font-size:13px">(On GitHub this grid is one image.)</p><h2>⬇ Download</h2>${DL}`,
  },
  {
    title: "Neon",
    note: "The boldest look: the neon banner, gradient divider images between sections and collapsible details to keep it short.",
    md: () => `<p align="center"><a href="#"><img src="${A("download-banner-5.png")}"></a></p><p align="center" class="badges">${BADGES}</p>
      <div style="height:3px;background:linear-gradient(90deg,#f472b6,#a78bfa,#5eead4);margin:20px 0;box-shadow:0 0 12px #f472b6"></div>
      <h2 style="border:0">⚡ Everything in one app</h2><table>${FEATURES.map(([i, t, d]) => `<tr><td>${i}</td><td><b>${t}</b><br><sub>${d}</sub></td></tr>`).join("")}</table>
      <div style="height:3px;background:linear-gradient(90deg,#f472b6,#a78bfa,#5eead4);margin:20px 0;box-shadow:0 0 12px #5eead4"></div>
      <details><summary>🆚 Omnex vs typical AI apps</summary>${CMP}</details><details><summary>📱 The phone app</summary><p><img src="${A("omnex-mobile-preview.webp")}" width="600"></p></details><details><summary>❓ FAQ</summary>${FAQ}</details>
      <div style="height:3px;background:linear-gradient(90deg,#f472b6,#a78bfa,#5eead4);margin:20px 0"></div>${P6}`,
  },
];

fs.mkdirSync(site, { recursive: true });
DESIGNS.forEach((d, i) => fs.writeFileSync(path.join(site, `d${i + 1}.html`), page(i + 1, d.title, d.md(), { note: d.note, side: d.side })));
fs.writeFileSync(path.join(site, "index.html"), `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Omnex GitHub makeover · 10 designs</title><style>${CSS}
.hero{max-width:1100px;margin:0 auto;padding:40px 24px}.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:16px;margin-top:24px}
.card{border:1px solid #30363d;border-radius:10px;padding:18px;background:#151b23;color:#e6edf3;display:block}.card:hover{border-color:#8b5cf6;text-decoration:none}.card b{font-size:17px}.card p{color:#9198a1;margin:6px 0 0}</style></head><body>
<div class="hero"><div style="display:flex;align-items:center;gap:12px"><img src="${A("logo.png")}" width="44"><h1 style="margin:0">Omnex GitHub makeover: 10 designs</h1></div>
<p style="color:#9198a1;max-width:760px">Local mockups of the AidenStickel/Omnex repo page (nothing on GitHub is changed). Every design only uses what GitHub can show: images made by us (banners, cards, screenshots), Markdown tables, headings, collapsible sections and links. Use the arrows at the bottom right of each page to flip through them.</p>
<div class="cards">${DESIGNS.map((d, i) => `<a class="card" href="d${i + 1}.html"><b>${i + 1}. ${d.title}</b><p>${d.note}</p></a>`).join("")}</div></div></body></html>`);
console.log("Wrote", DESIGNS.length, "designs to", site);
