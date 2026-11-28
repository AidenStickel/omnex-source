// Builds docs/Omnex_Login_Designs.pdf: five example sign in / sign up page designs.
// Deterministic, no network, no AI. For each design, Node writes a standalone 1280x800
// HTML mockup, headless Microsoft Edge screenshots it to PNG, and the PNGs are embedded
// (base64) in a PDF that Edge prints. Read-only on every project source file.
//
//   node docs/build-login-designs-pdf.mjs              -> writes the PDF
//   node docs/build-login-designs-pdf.mjs --keep DIR   -> also copies the PNGs to DIR

import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "Omnex_Login_Designs.pdf");
const logo = `data:image/png;base64,${readFileSync(join(here, "..", "src", "assets", "omnex-logo.png")).toString("base64")}`;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

const edge = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
].find(existsSync);
if (!edge) throw new Error("Microsoft Edge not found");
const work = mkdtempSync(join(tmpdir(), "omnex-login-designs-"));

// ---------- shared bits ----------
// Hex mark path from src/components/HexMark.tsx.
const hex = (size, stroke, sw = 3, extra = "") =>
  `<svg width="${size}" height="${size}" viewBox="0 0 32 32" ${extra}><path d="M16 3.5 26.8 9.75v12.5L16 28.5 5.2 22.25V9.75z" fill="none" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round"/></svg>`;
const googleG = (s = 18) => `<svg width="${s}" height="${s}" viewBox="0 0 18 18"><path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62z"/><path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18z"/><path fill="#FBBC05" d="M3.97 10.72A5.41 5.41 0 0 1 3.68 9c0-.6.1-1.18.29-1.72V4.95H.96A9 9 0 0 0 0 9c0 1.45.35 2.83.96 4.05l3.01-2.33z"/><path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A9 9 0 0 0 9 0 9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58z"/></svg>`;
const page = (css, body) => `<!doctype html><html><head><meta charset="utf-8"><style>
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { width: 1280px; height: 800px; overflow: hidden; }
body { font-family: "Segoe UI", Arial, sans-serif; }
${css}
</style></head><body>${body}</body></html>`;

// ---------- design 1: Halo Card (Omnex Dark) ----------
const d1 = page(`
body { background: #0f0d17; color: #ece9f6; display: flex; align-items: center; justify-content: center; position: relative; }
body::before { content: ""; position: absolute; width: 900px; height: 900px; left: 190px; top: -260px; background: radial-gradient(circle, rgba(139,61,240,.35) 0, rgba(139,61,240,.08) 40%, transparent 65%); }
.card { position: relative; width: 420px; background: #171425; border: 1px solid #2c2645; border-radius: 18px; padding: 34px 36px 26px; box-shadow: 0 30px 80px rgba(0,0,0,.55), 0 0 0 1px rgba(179,132,248,.06); }
.logo { display: flex; flex-direction: column; align-items: center; margin-bottom: 18px; }
.logo svg { filter: drop-shadow(0 0 14px #8b3df0) drop-shadow(0 0 30px rgba(139,61,240,.6)); }
.word { margin-top: 10px; font-weight: 800; letter-spacing: 6px; font-size: 20px; }
.tag { color: #9a93b5; font-size: 13px; margin-top: 2px; }
.seg { display: grid; grid-template-columns: 1fr 1fr; background: #0f0d17; border: 1px solid #2c2645; border-radius: 10px; padding: 4px; margin: 18px 0 16px; }
.seg div { text-align: center; padding: 8px; font-size: 13px; font-weight: 600; color: #9a93b5; border-radius: 7px; }
.seg .on { background: #8b3df0; color: #fff; }
label { display: block; font-size: 12px; color: #9a93b5; margin: 10px 0 5px; }
.in { height: 42px; border: 1px solid #2c2645; background: #0f0d17; border-radius: 9px; padding: 0 12px; display: flex; align-items: center; font-size: 14px; color: #ece9f6; }
.in.focus { border-color: #b384f8; box-shadow: 0 0 0 3px rgba(139,61,240,.25); }
.row { display: flex; justify-content: space-between; align-items: center; margin-top: 8px; font-size: 12px; }
.row a { color: #b384f8; text-decoration: none; }
.btn { height: 44px; border-radius: 10px; display: flex; align-items: center; justify-content: center; gap: 10px; font-weight: 700; font-size: 14px; margin-top: 16px; }
.primary { background: linear-gradient(180deg, #9a52f5, #8b3df0); color: #fff; box-shadow: 0 8px 24px rgba(139,61,240,.4); }
.or { display: flex; align-items: center; gap: 10px; color: #6d6788; font-size: 12px; margin: 14px 0 0; }
.or::before, .or::after { content: ""; flex: 1; height: 1px; background: #2c2645; }
.google { border: 1px solid #2c2645; background: #1d1930; color: #ece9f6; margin-top: 14px; }
.off { text-align: center; margin-top: 18px; font-size: 12px; color: #9a93b5; }
.off a { color: #9a93b5; text-decoration: underline; }
`, `<div class="card">
  <div class="logo">${hex(64, "#b384f8", 2.6)}<div class="word">OMNEX</div><div class="tag">Every AI. One destination.</div></div>
  <div class="seg"><div class="on">Sign in</div><div>Create account</div></div>
  <label>Email</label><div class="in">aiden@example.com</div>
  <label>Password</label><div class="in focus">••••••••••••</div>
  <div class="row"><span style="color:#9a93b5">☐ Keep me signed in</span><a href="#">Forgot password?</a></div>
  <div class="btn primary">Sign in</div>
  <div class="or">or</div>
  <div class="btn google">${googleG()} Continue with Google</div>
  <div class="off"><a href="#">Use offline on this PC</a></div>
</div>`);

// ---------- design 2: Aurora Split (Aurora Glass) ----------
const d2 = page(`
body { background: #070814; color: #eef0ff; display: grid; grid-template-columns: 720px 560px; }
.art { position: relative; overflow: hidden; padding: 56px 60px; }
.blob { position: absolute; border-radius: 50%; filter: blur(70px); opacity: .85; }
.b1 { width: 520px; height: 420px; background: #2de2c5; left: -120px; top: 300px; opacity: .55; }
.b2 { width: 560px; height: 520px; background: #7b5cff; left: 180px; top: 80px; opacity: .7; }
.b3 { width: 380px; height: 380px; background: #ff4fd8; left: 420px; top: 420px; opacity: .55; }
.ribbon { position: absolute; left: -100px; top: 360px; width: 1000px; height: 160px; border-radius: 50%; border-top: 2px solid rgba(255,255,255,.35); transform: rotate(-14deg); }
.ribbon.r2 { top: 400px; border-color: rgba(45,226,197,.5); transform: rotate(-10deg); }
.brand { position: relative; display: flex; align-items: center; gap: 12px; font-weight: 800; letter-spacing: 5px; font-size: 18px; }
.hero { position: absolute; left: 60px; bottom: 70px; }
.hero h1 { font-size: 54px; line-height: 1.05; font-weight: 800; letter-spacing: -1.5px; }
.hero p { margin-top: 14px; font-size: 16px; color: rgba(238,240,255,.8); max-width: 440px; }
.chips { display: flex; gap: 8px; margin-top: 20px; }
.chips span { font-size: 12px; padding: 6px 12px; border-radius: 20px; background: rgba(255,255,255,.12); border: 1px solid rgba(255,255,255,.25); backdrop-filter: blur(10px); }
.side { position: relative; display: flex; align-items: center; justify-content: center; background: linear-gradient(180deg, rgba(123,92,255,.10), rgba(7,8,20,0)); }
.glass { width: 420px; padding: 34px; border-radius: 24px; background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.16); box-shadow: inset 0 1px 0 rgba(255,255,255,.18), 0 30px 60px rgba(0,0,0,.4); }
h2 { font-size: 26px; font-weight: 700; }
.sub { color: rgba(238,240,255,.65); font-size: 14px; margin-top: 4px; }
.sub a { color: #2de2c5; text-decoration: none; font-weight: 600; }
.google { margin-top: 24px; height: 46px; border-radius: 12px; background: #fff; color: #1f1f1f; font-weight: 600; font-size: 14px; display: flex; align-items: center; justify-content: center; gap: 10px; }
.or { text-align: center; color: rgba(238,240,255,.45); font-size: 12px; margin: 18px 0 6px; letter-spacing: 2px; }
.in { height: 46px; margin-top: 12px; border-radius: 12px; background: rgba(255,255,255,.05); border: 1px solid rgba(255,255,255,.14); padding: 0 16px; display: flex; align-items: center; justify-content: space-between; font-size: 14px; color: rgba(238,240,255,.55); }
.forgot { text-align: right; font-size: 12px; margin-top: 8px; } .forgot a { color: rgba(238,240,255,.7); text-decoration: none; }
.btn { margin-top: 18px; height: 48px; border-radius: 12px; background: linear-gradient(90deg, #2de2c5, #7b5cff 55%, #ff4fd8); color: #fff; font-weight: 700; display: flex; align-items: center; justify-content: center; font-size: 15px; box-shadow: 0 10px 30px rgba(123,92,255,.45); }
.off { text-align: center; margin-top: 20px; font-size: 12px; } .off a { color: rgba(238,240,255,.6); }
`, `<div class="art">
  <div class="blob b1"></div><div class="blob b2"></div><div class="blob b3"></div>
  <div class="ribbon"></div><div class="ribbon r2"></div>
  <div class="brand">${hex(34, "#ffffff", 3)} OMNEX</div>
  <div class="hero"><h1>Every AI.<br>One destination.</h1><p>Your chats, projects and memories follow you across Windows and Mac. Your API keys stay encrypted with a passphrase only you know.</p>
  <div class="chips"><span>Claude</span><span>ChatGPT</span><span>Gemini</span><span>Local models</span></div></div>
</div>
<div class="side"><div class="glass">
  <h2>Welcome back</h2>
  <div class="sub">New here? <a href="#">Create account</a></div>
  <div class="google">${googleG()} Continue with Google</div>
  <div class="or">OR WITH EMAIL</div>
  <div class="in">Email address</div>
  <div class="in">Password <span>👁</span></div>
  <div class="forgot"><a href="#">Forgot password?</a></div>
  <div class="btn">Sign in</div>
  <div class="off"><a href="#">Use offline on this PC</a></div>
</div></div>`);

// ---------- design 3: Bento Board ----------
const d3 = page(`
body { background: #0e0e10; color: #f2f2f2; padding: 28px; display: grid; gap: 14px; grid-template-columns: 1.05fr 1.25fr 1fr; grid-template-rows: 1fr 1fr 1fr; }
.t { background: #18181b; border: 1px solid #26262b; border-radius: 22px; padding: 22px; position: relative; overflow: hidden; }
.k { font-size: 11px; font-weight: 800; letter-spacing: 1.6px; text-transform: uppercase; color: #8a8a93; }
.brand { grid-column: 1; grid-row: 1; background: #c6f432; color: #0e0e10; display: flex; flex-direction: column; justify-content: space-between; }
.brand .w { font-size: 40px; font-weight: 900; letter-spacing: 2px; }
.brand .s { font-weight: 700; font-size: 15px; }
.form { grid-column: 2; grid-row: 1 / span 3; padding: 36px 40px; display: flex; flex-direction: column; justify-content: center; }
.tabs { display: flex; gap: 22px; font-size: 22px; font-weight: 800; margin-bottom: 22px; }
.tabs span { color: #55555d; } .tabs .on { color: #f2f2f2; border-bottom: 3px solid #c6f432; padding-bottom: 4px; }
label { font-size: 12px; color: #8a8a93; font-weight: 600; margin: 12px 0 6px; display: block; }
.in { height: 50px; border-radius: 14px; background: #0e0e10; border: 1px solid #2c2c33; padding: 0 16px; display: flex; align-items: center; font-size: 15px; }
.in.ph { color: #55555d; }
.fp { text-align: right; margin-top: 8px; font-size: 13px; } .fp a { color: #5b8cff; text-decoration: none; font-weight: 600; }
.btn { margin-top: 18px; height: 52px; border-radius: 14px; background: #c6f432; color: #0e0e10; font-weight: 800; display: flex; align-items: center; justify-content: center; font-size: 16px; }
.google { margin-top: 12px; height: 52px; border-radius: 14px; background: #f2f2f2; color: #0e0e10; font-weight: 700; display: flex; align-items: center; justify-content: center; gap: 10px; font-size: 15px; }
.off { margin-top: 18px; text-align: center; font-size: 13px; } .off a { color: #8a8a93; }
.models { grid-column: 1; grid-row: 2 / span 2; }
.pill { display: inline-flex; align-items: center; gap: 8px; margin: 8px 6px 0 0; padding: 8px 12px; border-radius: 12px; background: #222227; font-size: 13px; font-weight: 600; }
.dot { width: 9px; height: 9px; border-radius: 50%; }
.big { font-size: 64px; font-weight: 900; line-height: 1; margin-top: 18px; color: #c6f432; }
.sync { grid-column: 3; grid-row: 1; background: #5b8cff; color: #0b1430; }
.sync .k { color: #0b1430; opacity: .7; }
.dev { display: flex; gap: 10px; margin-top: 14px; }
.dev div { flex: 1; background: rgba(255,255,255,.25); border-radius: 12px; padding: 10px; font-weight: 700; font-size: 13px; }
.lock { grid-column: 3; grid-row: 2; background: #ff7a1a; color: #1c0d00; }
.lock .k { color: #1c0d00; opacity: .7; }
.lock h3 { font-size: 22px; font-weight: 900; margin-top: 10px; line-height: 1.15; }
.themes { grid-column: 3; grid-row: 3; }
.sw { display: flex; gap: 8px; margin-top: 14px; }
.sw div { flex: 1; height: 58px; border-radius: 12px; }
`, `
<div class="t brand"><div class="k" style="color:#0e0e10;opacity:.6">${hex(30, "#0e0e10", 3.4)}</div><div><div class="w">OMNEX</div><div class="s">Every AI. One destination.</div></div></div>
<div class="t form">
  <div class="tabs"><span class="on">Sign in</span><span>Create account</span></div>
  <label>Email</label><div class="in">aiden@example.com</div>
  <label>Password</label><div class="in ph">Enter your password</div>
  <div class="fp"><a href="#">Forgot password?</a></div>
  <div class="btn">Sign in →</div>
  <div class="google">${googleG(20)} Continue with Google</div>
  <div class="off"><a href="#">Use offline on this PC</a></div>
</div>
<div class="t models"><div class="k">All your models</div>
  <div style="margin-top:6px"><span class="pill"><span class="dot" style="background:#d97757"></span>Claude</span><span class="pill"><span class="dot" style="background:#10a37f"></span>ChatGPT</span><span class="pill"><span class="dot" style="background:#5b8cff"></span>Gemini</span><span class="pill"><span class="dot" style="background:#ff7a1a"></span>Mistral</span><span class="pill"><span class="dot" style="background:#c6f432"></span>Ollama</span></div>
  <div class="big">1</div><div style="font-weight:700;font-size:15px;margin-top:4px">place for every chat</div></div>
<div class="t sync"><div class="k">Syncs everywhere</div><div class="dev"><div>Windows PC</div><div>Mac</div></div><div style="margin-top:12px;font-size:13px;font-weight:600">Chats · projects · memories · tasks</div></div>
<div class="t lock"><div class="k">End-to-end</div><h3>API keys locked with your passphrase.</h3></div>
<div class="t themes"><div class="k">Pick a look later</div><div class="sw"><div style="background:#8b3df0"></div><div style="background:linear-gradient(135deg,#2de2c5,#7b5cff,#ff4fd8)"></div><div style="background:#c6f432"></div><div style="background:linear-gradient(180deg,#ff2e88,#ff9e3d)"></div></div></div>
`);

// ---------- design 4: Neon Terminal (Synthwave Command) ----------
const d4 = page(`
body { background: linear-gradient(180deg, #1a0b2e 0%, #2b0f45 40%, #4a1342 62%, #1a0b2e 62.2%, #12061f 100%); color: #ffe9f5; position: relative; font-family: Consolas, "Cascadia Mono", monospace; }
.stars { position: absolute; inset: 0; background-image: radial-gradient(1px 1px at 10% 20%, #fff 50%, transparent 51%), radial-gradient(1px 1px at 30% 8%, #fff 50%, transparent 51%), radial-gradient(1.5px 1.5px at 70% 15%, #fff 50%, transparent 51%), radial-gradient(1px 1px at 85% 30%, #fff 50%, transparent 51%), radial-gradient(1px 1px at 55% 25%, #fff 50%, transparent 51%), radial-gradient(1px 1px at 18% 40%, #fff 50%, transparent 51%), radial-gradient(1px 1px at 92% 6%, #fff 50%, transparent 51%); opacity: .8; }
.sun { position: absolute; left: 820px; top: 150px; width: 340px; height: 340px; border-radius: 50%; background: linear-gradient(180deg, #ffd23d 0%, #ff9e3d 40%, #ff2e88 80%); box-shadow: 0 0 80px rgba(255,46,136,.6);
  -webkit-mask: linear-gradient(180deg, #000 52%, transparent 52%, transparent 56%, #000 56%, #000 64%, transparent 64%, transparent 69%, #000 69%, #000 76%, transparent 76%, transparent 82%, #000 82%, #000 87%, transparent 87%, transparent 94%, #000 94%); }
.grid { position: absolute; left: -400px; right: -400px; top: 496px; height: 600px; transform: perspective(300px) rotateX(62deg); transform-origin: top; background-image: linear-gradient(#2de2e6 2px, transparent 2px), linear-gradient(90deg, #ff2e88 2px, transparent 2px); background-size: 70px 50px; opacity: .75; }
.horizon { position: absolute; left: 0; right: 0; top: 494px; height: 3px; background: #ff2e88; box-shadow: 0 0 20px #ff2e88, 0 0 40px #ff2e88; }
.term { position: absolute; left: 90px; top: 110px; width: 600px; background: rgba(18,6,31,.88); border: 2px solid #2de2e6; border-radius: 10px; box-shadow: 0 0 24px rgba(45,226,230,.55), inset 0 0 30px rgba(45,226,230,.08); }
.bar { display: flex; align-items: center; gap: 8px; padding: 10px 14px; border-bottom: 1px solid rgba(45,226,230,.4); font-size: 13px; color: #2de2e6; }
.bar i { width: 11px; height: 11px; border-radius: 50%; display: inline-block; }
.body { padding: 22px 26px 24px; font-size: 16px; line-height: 1.7; }
.logo { display: flex; align-items: center; gap: 14px; margin-bottom: 8px; }
.logo b { font-family: "Segoe UI Black", "Segoe UI", sans-serif; font-size: 34px; letter-spacing: 8px; color: #fff; text-shadow: 0 0 10px #ff2e88, 0 0 24px #ff2e88; }
.dim { color: #b98bd1; }
.p { color: #ff9e3d; }
.c { color: #2de2e6; }
.field { display: flex; gap: 10px; align-items: center; }
.box { flex: 1; border-bottom: 2px solid #ff2e88; color: #ffe9f5; padding: 2px 4px; }
.cursor { display: inline-block; width: 10px; height: 20px; background: #2de2e6; vertical-align: -3px; box-shadow: 0 0 8px #2de2e6; }
.btns { display: flex; gap: 12px; margin-top: 18px; }
.btn { flex: 1; height: 46px; display: flex; align-items: center; justify-content: center; gap: 10px; border-radius: 6px; font-weight: 700; font-size: 15px; }
.go { background: linear-gradient(90deg, #ff2e88, #ff9e3d); color: #1a0b2e; box-shadow: 0 0 20px rgba(255,46,136,.6); }
.g { border: 2px solid #2de2e6; color: #2de2e6; box-shadow: 0 0 12px rgba(45,226,230,.4); }
.links { display: flex; justify-content: space-between; margin-top: 16px; font-size: 14px; }
.links a { color: #ff9e3d; text-decoration: none; } .links a.o { color: #b98bd1; text-decoration: underline; }
`, `<div class="stars"></div><div class="sun"></div><div class="grid"></div><div class="horizon"></div>
<div class="term">
  <div class="bar"><i style="background:#ff2e88"></i><i style="background:#ff9e3d"></i><i style="background:#2de2e6"></i>&nbsp; omnex://auth — session 01</div>
  <div class="body">
    <div class="logo">${hex(44, "#ff2e88", 2.8, 'style="filter:drop-shadow(0 0 8px #ff2e88)"')}<b>OMNEX</b></div>
    <div class="dim">// Every AI. One destination.</div>
    <div><span class="c">$</span> omnex login <span class="p">--mode</span> <span style="color:#fff;background:#ff2e88;padding:0 6px">sign-in</span> <span class="dim">|</span> <span class="dim">create-account</span></div>
    <div class="field"><span class="p">email&nbsp;&nbsp;&nbsp;&nbsp;&gt;</span><span class="box">aiden@example.com</span></div>
    <div class="field"><span class="p">password &gt;</span><span class="box">************<span class="cursor"></span></span></div>
    <div class="btns"><div class="btn go">▶ SIGN IN</div><div class="btn g">${googleG()} Continue with Google</div></div>
    <div class="links"><a href="#">&gt; forgot password</a><a class="o" href="#">use offline on this PC</a></div>
  </div>
</div>`);

// ---------- design 5: Editorial Light ----------
const d5 = page(`
body { background: #f6f3ee; color: #161320; display: grid; grid-template-columns: 1fr 470px; }
.left { padding: 52px 64px; display: flex; flex-direction: column; justify-content: space-between; border-right: 1px solid #d9d2c6; }
.top { display: flex; align-items: center; justify-content: space-between; font-size: 12px; letter-spacing: 2.5px; text-transform: uppercase; color: #6c6577; }
.top img { width: 74px; }
h1 { font-family: Georgia, "Times New Roman", serif; font-weight: 400; font-size: 104px; line-height: .95; letter-spacing: -3px; }
h1 em { color: #8b3df0; }
.cols { display: grid; grid-template-columns: repeat(3, 1fr); gap: 28px; font-size: 13px; line-height: 1.5; color: #4a4455; border-top: 1px solid #161320; padding-top: 14px; }
.cols b { display: block; font-family: Georgia, serif; font-size: 16px; color: #161320; margin-bottom: 4px; font-weight: 400; font-style: italic; }
.right { padding: 64px 56px; display: flex; flex-direction: column; justify-content: center; background: #fbfaf7; }
.toggle { font-size: 13px; color: #6c6577; }
.toggle a { color: #161320; font-weight: 700; text-decoration: underline; text-underline-offset: 4px; }
h2 { font-family: Georgia, serif; font-weight: 400; font-size: 40px; margin: 14px 0 30px; }
label { font-size: 11px; letter-spacing: 2px; text-transform: uppercase; color: #6c6577; display: block; margin-top: 22px; }
.in { border-bottom: 1.5px solid #161320; padding: 10px 0 8px; font-size: 17px; }
.in.ph { color: #a59eaf; }
.fp { display: flex; justify-content: flex-end; margin-top: 10px; font-size: 13px; } .fp a { color: #6c6577; }
.btn { margin-top: 30px; height: 54px; background: #161320; color: #f6f3ee; display: flex; align-items: center; justify-content: space-between; padding: 0 22px; font-size: 15px; font-weight: 600; letter-spacing: .5px; }
.google { margin-top: 12px; height: 54px; border: 1.5px solid #161320; display: flex; align-items: center; justify-content: center; gap: 12px; font-size: 15px; font-weight: 600; }
.off { margin-top: 28px; font-size: 13px; color: #6c6577; text-align: center; } .off a { color: #8b3df0; }
`, `<div class="left">
  <div class="top"><img src="${logo}" alt=""><span>Vol. 1 · Desktop for Windows &amp; Mac</span></div>
  <h1>Every AI.<br><em>One</em> destination.</h1>
  <div class="cols"><div><b>All models</b>Claude, ChatGPT, Gemini and local models in one window.</div><div><b>Everywhere</b>Chats, projects and memories sync between your computers.</div><div><b>Yours alone</b>API keys are encrypted with a passphrase we never see.</div></div>
</div>
<div class="right">
  <div class="toggle">No account yet? <a href="#">Create account</a></div>
  <h2>Sign in.</h2>
  <label>Email</label><div class="in">aiden@example.com</div>
  <label>Password</label><div class="in ph">••••••••••</div>
  <div class="fp"><a href="#">Forgot password?</a></div>
  <div class="btn"><span>Sign in</span><span>→</span></div>
  <div class="google">${googleG(20)} Continue with Google</div>
  <div class="off"><a href="#">Use offline on this PC</a></div>
</div>`);

// ---------- design metadata ----------
const ALL = ["Email field", "Password field", "“Continue with Google” button", "“Create account” toggle", "“Forgot password?” link", "“Use offline on this PC” link"];
const designs = [
  { slug: "1-halo-card", html: d1, name: "Halo Card", theme: "Omnex Dark (default)",
    layout: "A single centered card on the default dark background. The hex mark glows purple above the wordmark and tagline, with a soft radial light behind the card.",
    mood: "Calm, familiar and trustworthy. Closest to what users already see after the logo intro, so the hand-off feels seamless.",
    how: "Segmented control at the top switches between Sign in and Create account. Google sits below an “or” divider. The offline link is a quiet underlined line at the bottom.",
    extras: "“Keep me signed in” checkbox." },
  { slug: "2-aurora-split", html: d2, name: "Aurora Split", theme: "Aurora Glass",
    layout: "Split screen. The left 56% is soft aurora art (teal, violet and pink blurred light with flowing ribbons) carrying the headline and model chips. The right side holds a frosted-glass form panel.",
    mood: "Airy, premium and modern. Sells the product while the user signs in.",
    how: "Google comes first as the fastest option, then email. “Create account” is an inline link under the heading. The primary button uses the full aurora gradient.",
    extras: "Model chips (Claude, ChatGPT, Gemini, Local models) and a one-line privacy promise." },
  { slug: "3-bento-board", html: d3, name: "Bento Board", theme: "Bento Board",
    layout: "A six-tile bento grid. The tall center tile holds the form. Surrounding tiles show the brand, supported models, cross-device sync, end-to-end encryption and a theme swatch strip.",
    mood: "Bold, playful and information-rich. Doubles as a feature tour for first-time users.",
    how: "Large tab headings switch Sign in and Create account. A lime primary button and a white Google button are stacked at equal size.",
    extras: "Feature tiles: models, Windows + Mac sync, “API keys locked with your passphrase”, theme preview." },
  { slug: "4-neon-terminal", html: d4, name: "Neon Terminal", theme: "Synthwave Command",
    layout: "A neon terminal window floats over a synthwave sunset: striped sun, starfield and a glowing perspective grid to the horizon. Fields are styled as command prompts.",
    mood: "Retro-futuristic and fun. Speaks to power users and fans of the CLI tools Omnex connects to.",
    how: "Mode is chosen like a command flag: sign-in | create-account. Sign in and Google buttons sit side by side. Forgot password and offline appear as terminal links.",
    extras: "Blinking-cursor detail, window title “omnex://auth”." },
  { slug: "5-editorial-light", html: d5, name: "Editorial Light", theme: "None of the current themes. Suggests a new light “Paper” theme.",
    layout: "Full-bleed light layout like a magazine cover. A huge serif headline fills the left with three short feature columns below a rule. A minimal form with underline fields sits on the right.",
    mood: "Quiet, confident and editorial. Stands apart from typical dark AI apps and suits daytime work.",
    how: "“Create account” is a link above the heading. A black primary button and an outlined Google button keep everything monochrome except the purple accent.",
    extras: "Full color logo PNG, three value columns (All models, Everywhere, Yours alone)." },
];

// ---------- render mockups ----------
const keepArg = process.argv.indexOf("--keep");
const keepDir = keepArg > 0 ? process.argv[keepArg + 1] : null;
if (keepDir) mkdirSync(keepDir, { recursive: true });
for (const d of designs) {
  const h = join(work, `${d.slug}.html`);
  const png = join(work, `${d.slug}.png`);
  writeFileSync(h, d.html, "utf8");
  execFileSync(edge, [
    "--headless", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1",
    `--user-data-dir=${join(work, "profile")}`,
    "--window-size=1280,800", `--screenshot=${png}`, pathToFileURL(h).href,
  ], { stdio: "ignore" });
  if (!existsSync(png)) throw new Error(`Screenshot failed for ${d.slug}`);
  d.png = `data:image/png;base64,${readFileSync(png).toString("base64")}`;
  if (keepDir) copyFileSync(png, join(keepDir, `${d.slug}.png`));
  console.log(`Rendered ${d.slug}.png`);
}

// ---------- PDF ----------
const designPage = (d, i) => `<section class="page">
  <div class="dhead"><div class="big">#${i + 1}</div><div><div class="label">DESIGN ${i + 1} OF 5</div><h1>${esc(d.name)}</h1><div class="pair">Best theme pairing: <b>${esc(d.theme)}</b></div></div></div>
  <img class="shot" src="${d.png}" alt="${esc(d.name)} mockup">
  <div class="cols">
    <div><h3>Layout</h3><p>${esc(d.layout)}</p><h3>Mood</h3><p>${esc(d.mood)}</p><h3>How the controls are arranged</h3><p>${esc(d.how)}</p></div>
    <div><h3>Elements shown</h3><ul class="check">${ALL.map((e) => `<li>${esc(e)}</li>`).join("")}</ul><h3>Extras</h3><p>${esc(d.extras)}</p></div>
  </div>
</section>`;

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Omnex Login Designs</title>
<style>
@page { size: Letter landscape; margin: 0.45in 0.55in 0.5in; }
* { box-sizing: border-box; }
body { font-family: "Segoe UI", Arial, sans-serif; color: #1a1530; font-size: 9.6pt; line-height: 1.4; margin: 0; }
.page { break-after: page; }
.page:last-child { break-after: auto; }
.cover { height: 7.4in; border-radius: 18px; background: #0f0d17; color: #ece9f6; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; position: relative; overflow: hidden; }
.cover::before { content: ""; position: absolute; width: 700px; height: 700px; top: -200px; background: radial-gradient(circle, rgba(139,61,240,.45), transparent 65%); }
.cover * { position: relative; }
.cover h1 { font-size: 32pt; margin: 18px 0 4px; }
.cover p { color: #9a93b5; font-size: 13pt; margin: 0; }
.cover .t { color: #b384f8; letter-spacing: 2px; text-transform: uppercase; font-weight: 700; margin-top: 22px; font-size: 10pt; }
.thumbs { display: grid; grid-template-columns: repeat(5, 1fr); gap: 10px; margin-top: 34px; width: 90%; }
.thumbs div { font-size: 9pt; color: #ece9f6; font-weight: 700; }
.thumbs img { width: 100%; border-radius: 6px; border: 1px solid #2c2645; display: block; margin-bottom: 5px; }
.label { font-size: 7.5pt; font-weight: 700; letter-spacing: 1.6px; color: #8b3df0; }
h1 { font-size: 20pt; margin: 0; }
h2 { font-size: 13pt; margin: 14px 0 4px; }
h3 { font-size: 9.5pt; margin: 8px 0 1px; color: #3d3560; text-transform: uppercase; letter-spacing: .6px; }
p { margin: 2px 0 4px; }
.dhead { display: flex; align-items: center; gap: 16px; margin-bottom: 8px; }
.big { font-size: 34pt; font-weight: 900; color: #fff; background: #8b3df0; border-radius: 14px; width: 74px; height: 74px; display: flex; align-items: center; justify-content: center; }
.pair { color: #5b5378; }
.shot { display: block; width: 6.9in; margin: 0 auto; border-radius: 8px; border: 1px solid #d8d0ea; box-shadow: 0 6px 18px rgba(20,10,40,.15); }
.cols { display: grid; grid-template-columns: 1.6fr 1fr; gap: 24px; margin-top: 6px; }
ul.check { list-style: none; padding: 0; margin: 2px 0; }
ul.check li::before { content: "✓ "; color: #1d7a4a; font-weight: 800; }
table { width: 100%; border-collapse: collapse; }
th, td { border-bottom: 1px solid #e8e2f5; padding: 6px; text-align: left; vertical-align: top; }
th { background: #f3eefc; font-size: 8.5pt; text-transform: uppercase; color: #4a4366; }
.foot { font-size: 8.5pt; color: #4a4366; }
</style></head><body>
<section class="page"><div class="cover">
  ${hex(90, "#b384f8", 2.4, 'style="filter:drop-shadow(0 0 16px #8b3df0)"')}
  <h1>Sign In Page: 5 Designs</h1>
  <p>Five example login / sign up layouts for Omnex, numbered so you can say “I want #3”.</p>
  <div class="t">Every AI. One destination.</div>
  <div class="thumbs">${designs.map((d, i) => `<div><img src="${d.png}" alt="">#${i + 1} ${esc(d.name)}</div>`).join("")}</div>
</div></section>
${designs.map(designPage).join("")}
<section class="page">
  <div class="label">SUMMARY</div>
  <h1>Side by side</h1>
  <table><thead><tr><th>#</th><th>Design</th><th>Theme pairing</th><th>Feel</th><th>Best for</th></tr></thead><tbody>
    <tr><td><b>1</b></td><td>Halo Card</td><td>Omnex Dark</td><td>Calm, familiar</td><td>Shipping first with the least design risk</td></tr>
    <tr><td><b>2</b></td><td>Aurora Split</td><td>Aurora Glass</td><td>Airy, premium</td><td>Selling the product at sign-up</td></tr>
    <tr><td><b>3</b></td><td>Bento Board</td><td>Bento Board</td><td>Bold, informative</td><td>A built-in feature tour for new users</td></tr>
    <tr><td><b>4</b></td><td>Neon Terminal</td><td>Synthwave Command</td><td>Retro, playful</td><td>Power users and CLI fans</td></tr>
    <tr><td><b>5</b></td><td>Editorial Light</td><td>New light theme</td><td>Quiet, editorial</td><td>Standing apart from dark AI apps</td></tr>
  </tbody></table>
  <h2>Notes and assumptions</h2>
  <ul>
    <li>All mockups are static images rendered at 1280 × 800 from HTML in <code>docs/build-login-designs-pdf.mjs</code>. Real screens will differ in spacing and copy.</li>
    <li>Example email “aiden@example.com” and model names are placeholders.</li>
    <li>Each design can switch theme. The login page could follow the theme the user last chose on this device, with design #1 as the fallback (assumption).</li>
    <li>The Google “G” mark follows Google's sign-in branding colors. Check Google's branding guidelines before shipping [1].</li>
    <li>The hex mark is the same path as <code>src/components/HexMark.tsx</code> [2].</li>
  </ul>
  <h2>References</h2>
  <p class="foot">[1] Google, “Sign in with Google branding guidelines,” Google for Developers. [Online]. Available: https://developers.google.com/identity/branding-guidelines (not accessed while writing).<br>
  [2] Omnex project, “HexMark.tsx,” src/components/HexMark.tsx, Nov. 2026.<br>
  [3] IEEE Standards Association, <i>IEEE SA - IEEE Style Manual</i>, IEEE, 2021.</p>
  <p class="foot">Generated by <code>docs/build-login-designs-pdf.mjs</code>. Rerun with <code>node docs/build-login-designs-pdf.mjs</code>.</p>
</section>
</body></html>`;

const htmlPath = join(work, "designs.html");
writeFileSync(htmlPath, html, "utf8");
execFileSync(edge, [
  "--headless", "--disable-gpu", "--no-pdf-header-footer",
  `--user-data-dir=${join(work, "profile")}`,
  `--print-to-pdf=${out}`, pathToFileURL(htmlPath).href,
], { stdio: "ignore" });
if (!existsSync(out)) throw new Error("PDF was not written");
console.log(`Wrote ${out}`);
