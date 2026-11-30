// Omnex social media kit: profile pictures and headers in the Aurora Glass look with the glass ring logo.
// Run: node render-social.cjs  (needs overview.png and chat-open.png next to it: Aurora mock captures)
const { chromium } = require("C:/Users/Aiden/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright");
const fs = require("fs"), path = require("path");
const D = __dirname, OUT = path.join(D, "out");
fs.mkdirSync(OUT, { recursive: true });
const pts = (r) => [0, 1, 2, 3, 4, 5].map((k) => { const a = (Math.PI / 180) * (60 * k - 90); return `${(50 + r * Math.cos(a)).toFixed(2)},${(50 + r * Math.sin(a)).toFixed(2)}`; });
const hex = (r) => "M" + pts(r).join(" L") + "Z";
const ring = (s, id = "a") => `<svg width="${s}" height="${s}" viewBox="0 0 100 100"><defs><linearGradient id="${id}r" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a78bfa"/><stop offset=".5" stop-color="#f472b6"/><stop offset="1" stop-color="#2dd4bf"/></linearGradient><radialGradient id="${id}i" cx=".4" cy=".35" r=".7"><stop offset="0" stop-color="rgba(255,255,255,.45)"/><stop offset="1" stop-color="rgba(167,139,250,.12)"/></radialGradient></defs><path d="${hex(42)}" fill="url(#${id}i)" stroke="url(#${id}r)" stroke-width="11" stroke-linejoin="round"/><path d="${hex(47)}" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="1"/><path d="${hex(36.5)}" fill="none" stroke="rgba(255,255,255,.35)" stroke-width="1"/><path d="M22 30 Q38 14 56 12" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".65" fill="none"/></svg>`;
const img = (f) => "data:image/png;base64," + fs.readFileSync(path.join(D, f)).toString("base64");
const BG = `background:#07060c;`;
const blobs = (w, h) => `
<div style="position:absolute;left:${-0.15 * w}px;top:${-0.45 * h}px;width:${0.75 * w}px;height:${1.3 * h}px;border-radius:50%;background:radial-gradient(closest-side,rgba(124,58,237,.5),transparent);filter:blur(30px)"></div>
<div style="position:absolute;left:${0.55 * w}px;top:${0.25 * h}px;width:${0.6 * w}px;height:${1.1 * h}px;border-radius:50%;background:radial-gradient(closest-side,rgba(236,72,153,.28),transparent);filter:blur(30px)"></div>
<div style="position:absolute;left:${0.15 * w}px;top:${0.55 * h}px;width:${0.7 * w}px;height:${0.9 * h}px;border-radius:50%;background:radial-gradient(closest-side,rgba(20,184,166,.24),transparent);filter:blur(30px)"></div>`;
const CSS = `*{margin:0;box-sizing:border-box}body{overflow:hidden;font-family:'Segoe UI Variable Display','Segoe UI',sans-serif;color:#f4f2ff}
.word{font-weight:700;letter-spacing:.2em;background:linear-gradient(90deg,#e9d5ff,#f9a8d4,#99f6e4);-webkit-background-clip:text;color:transparent;padding-right:.1em}
.ringf{filter:drop-shadow(0 0 30px rgba(45,212,191,.5)) drop-shadow(0 12px 36px rgba(167,139,250,.6))}
.pill{font-weight:600;border-radius:999px;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.18);color:#ece8ff}
.pill.p{background:linear-gradient(90deg,rgba(124,58,237,.55),rgba(236,72,153,.45));border-color:rgba(255,255,255,.28)}
.win{position:absolute;border-radius:16px;overflow:hidden;border:1px solid rgba(255,255,255,.16);box-shadow:0 40px 100px rgba(0,0,0,.6),0 0 70px rgba(124,58,237,.25)}
.win img{display:block;width:100%}`;

// Brand block: ring + OMNEX, tagline, pills. s = scale (1 = ring 150px).
const brand = (s, align = "left") => `<div style="display:flex;flex-direction:column;align-items:${align === "left" ? "flex-start" : "center"};gap:${18 * s}px">
  <div style="display:flex;align-items:center;gap:${18 * s}px"><div class="ringf">${ring(150 * s, "b")}</div><div class="word" style="font-size:${84 * s}px">OMNEX</div></div>
  <div style="font-size:${40 * s}px;font-weight:650;letter-spacing:-.01em">Every AI. One destination.</div>
  <div style="font-size:${22 * s}px;color:rgba(236,232,255,.72);max-width:${640 * s}px;text-align:${align}">Claude, ChatGPT, Gemini and local models in one free app.</div>
  <div style="display:flex;gap:${10 * s}px;margin-top:${4 * s}px">${["100% free", "Windows", "macOS", "Android"].map((p, i) => `<div class="pill${i ? "" : " p"}" style="font-size:${19 * s}px;padding:${7 * s}px ${18 * s}px">${p}</div>`).join("")}</div>
</div>`;

const pages = {
  // Profile picture: ring centered, safe inside the circle crop every platform uses.
  "omnex-profile-1080": [1080, 1080, `${blobs(1080, 1080)}
    <div style="position:absolute;inset:0;background:radial-gradient(circle at 50% 50%,rgba(167,139,250,.35),transparent 55%)"></div>
    <div class="ringf" style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%)">${ring(600)}</div>`],
  // X / Twitter 1500×500: brand left (the avatar sits bottom-left, so the block is raised), app on the right.
  "omnex-header-x-1500x500": [1500, 500, `${blobs(1500, 500)}
    <div style="position:absolute;left:300px;top:58px">${brand(0.86)}</div>
    <div class="win" style="left:1000px;top:60px;width:720px;transform:perspective(1400px) rotateY(-14deg) rotateX(4deg)"><img src="${img("overview.png")}"></div>`],
  // LinkedIn 1584×396.
  "omnex-header-linkedin-1584x396": [1584, 396, `${blobs(1584, 396)}
    <div style="position:absolute;left:330px;top:34px">${brand(0.72)}</div>
    <div class="win" style="left:1040px;top:40px;width:640px;transform:perspective(1400px) rotateY(-14deg) rotateX(4deg)"><img src="${img("chat-open.png")}"></div>`],
  // YouTube 2560×1440: everything important inside the 1546×423 centre safe area.
  "omnex-header-youtube-2560x1440": [2560, 1440, `${blobs(2560, 1440)}
    <div class="win" style="left:80px;top:330px;width:900px;opacity:.55;transform:perspective(1600px) rotateY(18deg)"><img src="${img("chat-open.png")}"></div>
    <div class="win" style="left:1580px;top:330px;width:900px;opacity:.55;transform:perspective(1600px) rotateY(-18deg)"><img src="${img("overview.png")}"></div>
    <div style="position:absolute;inset:0;background:radial-gradient(40% 30% at 50% 50%,rgba(7,6,12,.85),transparent)"></div>
    <div style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%)">${brand(1.0, "center")}</div>`],
  // Facebook cover 1640×624 (phones crop the sides, so the brand is centred).
  "omnex-header-facebook-1640x624": [1640, 624, `${blobs(1640, 624)}
    <div class="win" style="left:-60px;top:110px;width:560px;opacity:.5;transform:perspective(1400px) rotateY(18deg)"><img src="${img("chat-open.png")}"></div>
    <div class="win" style="left:1140px;top:110px;width:560px;opacity:.5;transform:perspective(1400px) rotateY(-18deg)"><img src="${img("overview.png")}"></div>
    <div style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%)">${brand(0.92, "center")}</div>`],
};

(async () => {
  const b = await chromium.launch({ channel: "msedge" });
  for (const [name, [w, h, body]] of Object.entries(pages)) {
    const p = await b.newPage({ viewport: { width: w, height: h } });
    await p.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>${CSS}body{width:${w}px;height:${h}px;${BG}position:relative}</style></head><body>${body}</body></html>`);
    await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(300);
    await p.screenshot({ path: path.join(OUT, name + ".png") });
    await p.close();
    console.log("wrote", name);
  }
  // Transparent ring (for overlays, stickers, a watermark).
  const p = await b.newPage({ viewport: { width: 1024, height: 1024 } });
  await p.setContent(`<style>${CSS}body{background:transparent;width:1024px;height:1024px}</style><div class="ringf" style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%)">${ring(720)}</div>`);
  await p.screenshot({ path: path.join(OUT, "omnex-ring-transparent-1024.png"), omitBackground: true });
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
