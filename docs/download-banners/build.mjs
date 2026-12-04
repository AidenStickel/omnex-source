// 10 "Download now" banners in the Omnex logo's style (glass hexagon, pink → violet → teal glow on
// near-black) for the README and release notes. Renders PNGs to docs/download-banners/out and an
// overview PDF to docs/Omnex_Download_Banners.pdf.
// Usage: PLAYWRIGHT_CORE=<path to playwright-core> node docs/download-banners/build.mjs   (uses Microsoft Edge)
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const LOGO = "data:image/png;base64," + fs.readFileSync(path.join(root, "src-tauri/icons/source-glass-ring.png")).toString("base64");
const out = path.join(here, "out");
fs.mkdirSync(out, { recursive: true });

const W = 1280, H = 360;
const PINK = "#f472b6", VIOLET = "#a78bfa", DEEP = "#8b5cf6", TEAL = "#5eead4", BG = "#0e0c16";
const GRAD = `linear-gradient(90deg, ${PINK}, ${VIOLET} 50%, ${TEAL})`;
const SUB = "Free for Windows, macOS & Android · pay what you want";
const arrow = (s = 26) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v13"/><path d="m6 11 6 6 6-6"/><path d="M5 21h14"/></svg>`;
const hexPath = (cx, cy, r) => {
  const pts = [...Array(6)].map((_, i) => { const a = Math.PI / 3 * i - Math.PI / 2; return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`; });
  return `M${pts.join("L")}Z`;
};
const hexGrid = (color, r = 34, op = 0.12) => {
  let d = "";
  const w = Math.sqrt(3) * r;
  for (let row = -1; row < H / (1.5 * r) + 1; row++) for (let col = -1; col < W / w + 1; col++) d += hexPath(col * w + (row % 2 ? w / 2 : 0), row * 1.5 * r, r - 2);
  return `<svg width="${W}" height="${H}" style="position:absolute;inset:0"><path d="${d}" fill="none" stroke="${color}" stroke-opacity="${op}" stroke-width="1.2"/></svg>`;
};
const btn = (label = "Download now", style = "") => `<div style="display:inline-flex;align-items:center;gap:12px;padding:18px 30px;border-radius:14px;background:${GRAD};color:#120a1e;font-weight:800;font-size:26px;box-shadow:0 10px 40px rgba(167,139,250,.45);${style}">${arrow()}${label}</div>`;

const DESIGNS = [
  {
    id: 1, name: "Glow border",
    note: "A dark card with the logo's gradient as a glowing border. Calm but unmistakable; works on GitHub's dark and light themes.",
    html: `<div style="position:absolute;inset:14px;border-radius:28px;padding:3px;background:${GRAD};box-shadow:0 0 60px rgba(244,114,182,.35),0 0 90px rgba(94,234,212,.25)">
      <div style="height:100%;border-radius:25px;background:${BG};display:flex;align-items:center;gap:36px;padding:0 54px">
        <img src="${LOGO}" style="width:190px;height:190px">
        <div style="flex:1"><div style="font-size:64px;font-weight:800;letter-spacing:-.02em;color:#fff">Download Omnex</div><div style="font-size:24px;color:#b9b3cc;margin-top:6px">Free for Windows, macOS &amp; Android</div></div>
        ${btn()}
      </div></div>`,
  },
  {
    id: 2, name: "Aurora",
    note: "Soft pink and teal light blooms behind the logo, like the app's intro. The most \"premium\" feel.",
    html: `<div style="position:absolute;inset:0;background:${BG}"></div>
      <div style="position:absolute;left:-120px;top:-160px;width:620px;height:620px;border-radius:50%;background:radial-gradient(circle,rgba(244,114,182,.55),transparent 62%)"></div>
      <div style="position:absolute;right:-80px;bottom:-240px;width:700px;height:700px;border-radius:50%;background:radial-gradient(circle,rgba(94,234,212,.45),transparent 60%)"></div>
      <div style="position:absolute;left:420px;top:-200px;width:520px;height:520px;border-radius:50%;background:radial-gradient(circle,rgba(139,92,246,.5),transparent 62%)"></div>
      <div style="position:absolute;inset:0;display:flex;align-items:center;gap:40px;padding:0 70px">
        <img src="${LOGO}" style="width:210px;height:210px;filter:drop-shadow(0 0 40px rgba(167,139,250,.6))">
        <div style="flex:1"><div style="font-size:24px;letter-spacing:.3em;color:#e9e3ff;font-weight:700">OMNEX</div><div style="font-size:72px;font-weight:800;color:#fff;letter-spacing:-.02em;line-height:1.05">Download now</div><div style="font-size:23px;color:#d6cfe8;margin-top:8px">${SUB}</div></div>
      </div>`,
  },
  {
    id: 3, name: "Hex field",
    note: "A faint honeycomb of the logo's hexagon fills the background, with the real logo large on the right.",
    html: `<div style="position:absolute;inset:0;background:radial-gradient(circle at 78% 50%,#2a1d48,${BG} 60%)"></div>${hexGrid(VIOLET, 34, 0.16)}
      <div style="position:absolute;inset:0;display:flex;align-items:center;padding:0 70px">
        <div style="flex:1"><div style="font-size:70px;font-weight:800;color:#fff;letter-spacing:-.02em">Get <span style="background:${GRAD};-webkit-background-clip:text;color:transparent">Omnex</span></div><div style="font-size:24px;color:#bdb6d2;margin:8px 0 26px">${SUB}</div>${btn()}</div>
        <img src="${LOGO}" style="width:290px;height:290px;filter:drop-shadow(0 0 50px rgba(244,114,182,.45))">
      </div>`,
  },
  {
    id: 4, name: "Diagonal split",
    note: "Dark text side and a bright gradient side split on a slant. Bold and energetic; stands out most in a long README.",
    html: `<div style="position:absolute;inset:0;background:${BG}"></div>
      <div style="position:absolute;inset:0;background:${GRAD};clip-path:polygon(64% 0,100% 0,100% 100%,52% 100%)"></div>
      <div style="position:absolute;inset:0;display:flex;align-items:center;padding:0 70px">
        <div style="flex:1"><div style="font-size:76px;font-weight:800;color:#fff;letter-spacing:-.02em;line-height:1">Download<br>Omnex free</div><div style="font-size:23px;color:#bdb6d2;margin-top:14px">Windows · macOS · Android · pay what you want</div></div>
        <div style="width:330px;height:330px;border-radius:40px;background:rgba(14,12,22,.85);display:grid;place-items:center;transform:rotate(-6deg);box-shadow:0 20px 60px rgba(0,0,0,.4)"><img src="${LOGO}" style="width:250px;height:250px"></div>
      </div>`,
  },
  {
    id: 5, name: "Neon",
    note: "Gradient neon lines and an outlined DOWNLOAD NOW. Loud, techy, very visible on dark backgrounds.",
    html: `<div style="position:absolute;inset:0;background:#07060c"></div>
      <div style="position:absolute;left:60px;right:60px;top:40px;height:3px;background:${GRAD};box-shadow:0 0 20px ${PINK},0 0 30px ${TEAL}"></div>
      <div style="position:absolute;left:60px;right:60px;bottom:40px;height:3px;background:${GRAD};box-shadow:0 0 20px ${PINK},0 0 30px ${TEAL}"></div>
      <div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;gap:40px">
        <img src="${LOGO}" style="width:180px;height:180px;filter:drop-shadow(0 0 30px rgba(94,234,212,.6))">
        <div><div style="font-size:92px;font-weight:800;letter-spacing:.04em;color:transparent;-webkit-text-stroke:2.5px #f9a8d4;text-shadow:0 0 30px rgba(244,114,182,.6)">DOWNLOAD NOW</div><div style="font-size:24px;color:#5eead4;letter-spacing:.18em;text-align:center;margin-top:4px">OMNEX · FREE · PAY WHAT YOU WANT</div></div>
      </div>`,
  },
  {
    id: 6, name: "Pick your device",
    note: "Three device buttons side by side, so people know immediately Omnex is on Windows, Mac and Android.",
    html: `<div style="position:absolute;inset:0;background:linear-gradient(135deg,#1a1230,${BG} 55%,#0b1f22)"></div>
      <div style="position:absolute;inset:0;display:flex;align-items:center;gap:40px;padding:0 60px">
        <img src="${LOGO}" style="width:170px;height:170px">
        <div style="flex:1"><div style="font-size:58px;font-weight:800;color:#fff;letter-spacing:-.02em">Download Omnex</div><div style="font-size:22px;color:#bdb6d2;margin:4px 0 22px">Free · pay what you want, $0 included</div>
          <div style="display:flex;gap:14px">${["Windows", "macOS", "Android"].map((d, i) => `<div style="padding:15px 26px;border-radius:12px;font-size:23px;font-weight:700;${i === 0 ? `background:${GRAD};color:#120a1e` : "border:2px solid rgba(167,139,250,.6);color:#fff;background:rgba(255,255,255,.04)"}">${arrow(20)} ${d}</div>`).join("")}</div></div>
      </div>`,
  },
  {
    id: 7, name: "Glass panel",
    note: "A frosted glass card floating over a colorful gradient, echoing the glass hexagon in the logo.",
    html: `<div style="position:absolute;inset:0;background:linear-gradient(120deg,#ec4899,#8b5cf6 45%,#14b8a6)"></div>
      <div style="position:absolute;inset:0;background:radial-gradient(circle at 20% 30%,rgba(255,255,255,.25),transparent 40%)"></div>
      <div style="position:absolute;inset:40px 60px;border-radius:30px;background:rgba(14,12,22,.55);border:1.5px solid rgba(255,255,255,.35);backdrop-filter:blur(20px);display:flex;align-items:center;gap:38px;padding:0 50px;box-shadow:0 20px 60px rgba(0,0,0,.35)">
        <img src="${LOGO}" style="width:180px;height:180px">
        <div style="flex:1"><div style="font-size:64px;font-weight:800;color:#fff;letter-spacing:-.02em">Download now</div><div style="font-size:23px;color:#ece6fb;margin-top:6px">Free · pay what you want</div></div>
        <div style="padding:18px 30px;border-radius:14px;background:#fff;color:#1a0f2e;font-weight:800;font-size:25px;display:flex;gap:10px;align-items:center">${arrow()}Get Omnex</div>
      </div>`,
  },
  {
    id: 8, name: "Big type",
    note: "Huge gradient lettering does all the work; the logo sits small beside it. Readable even as a tiny preview.",
    html: `<div style="position:absolute;inset:0;background:${BG}"></div>
      <div style="position:absolute;inset:0;display:flex;flex-direction:column;justify-content:center;padding:0 70px">
        <div style="display:flex;align-items:center;gap:16px"><img src="${LOGO}" style="width:64px;height:64px"><span style="font-size:26px;letter-spacing:.3em;color:#fff;font-weight:700">OMNEX</span></div>
        <div style="font-size:134px;font-weight:800;letter-spacing:-.04em;line-height:1;background:${GRAD};-webkit-background-clip:text;color:transparent;margin-top:6px">Download now</div>
        <div style="font-size:24px;color:#bdb6d2;margin-top:6px">${SUB} ${arrow(22)}</div>
      </div>`,
  },
  {
    id: 9, name: "Giant button",
    note: "The whole banner is one big rounded button, so it looks clickable at a glance, like an app-store badge.",
    html: `<div style="position:absolute;inset:0;background:transparent"></div>
      <div style="position:absolute;inset:40px 30px;border-radius:999px;background:${GRAD};box-shadow:0 20px 70px rgba(167,139,250,.5);display:flex;align-items:center;gap:30px;padding:0 30px 0 26px">
        <div style="width:230px;height:230px;border-radius:50%;background:${BG};display:grid;place-items:center;flex:none"><img src="${LOGO}" style="width:180px;height:180px"></div>
        <div style="flex:1;color:#120a1e"><div style="font-size:26px;font-weight:700;opacity:.8">Free · pay what you want</div><div style="font-size:84px;font-weight:800;letter-spacing:-.03em;line-height:1">Download Omnex</div></div>
        <div style="width:150px;height:150px;border-radius:50%;background:${BG};color:#fff;display:grid;place-items:center;flex:none">${arrow(64)}</div>
      </div>`,
  },
  {
    id: 10, name: "Spotlight",
    note: "The logo centered in a glowing hexagon spotlight with the call to action below it. Strong centered composition.",
    html: `<div style="position:absolute;inset:0;background:radial-gradient(ellipse at 50% 35%,#2c1c4c,${BG} 62%)"></div>
      <svg width="${W}" height="${H}" style="position:absolute;inset:0"><defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="${PINK}"/><stop offset=".5" stop-color="${VIOLET}"/><stop offset="1" stop-color="${TEAL}"/></linearGradient></defs>
        <path d="${hexPath(640, 132, 100)}" fill="none" stroke="url(#g)" stroke-width="3" opacity=".9"/><path d="${hexPath(640, 132, 124)}" fill="none" stroke="url(#g)" stroke-width="1.5" opacity=".35"/></svg>
      <img src="${LOGO}" style="position:absolute;left:572px;top:64px;width:136px;height:136px;filter:drop-shadow(0 0 40px rgba(244,114,182,.5))">
      <div style="position:absolute;left:0;right:0;bottom:44px;display:flex;align-items:center;justify-content:center;gap:24px">
        <div style="font-size:44px;font-weight:800;color:#fff;letter-spacing:-.01em">Every AI. One destination.</div>${btn("Download free", "padding:14px 24px;font-size:22px")}
      </div>`,
  },
];

const page = (body) => `<!doctype html><html><head><meta charset="utf-8"><link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@500;700;800&display=swap" rel="stylesheet">
<style>*{box-sizing:border-box;margin:0;padding:0}body{width:${W}px;height:${H}px;overflow:hidden;font-family:"Plus Jakarta Sans","Segoe UI",sans-serif;background:transparent}.b{position:relative;width:${W}px;height:${H}px;overflow:hidden;border-radius:24px}</style></head><body><div class="b">${body}</div></body></html>`;

const browser = await chromium.launch({ channel: "msedge" });
const p = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 2 });
for (const d of DESIGNS) {
  await p.setContent(page(d.html), { waitUntil: "networkidle" });
  await p.screenshot({ path: path.join(out, `download-banner-${d.id}.png`), omitBackground: true });
}
const img = (id) => "data:image/png;base64," + fs.readFileSync(path.join(out, `download-banner-${id}.png`)).toString("base64");
const doc = `<!doctype html><html><head><meta charset="utf-8"><link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@500;700&display=swap" rel="stylesheet"><style>
@page{size:297mm 210mm;margin:0}body{margin:0;font-family:"Plus Jakarta Sans",sans-serif;background:#0d1117;color:#e6edf3}
.pg{width:297mm;height:210mm;page-break-after:always;padding:12mm 16mm;box-sizing:border-box;display:flex;flex-direction:column;gap:6mm}
h1{font-size:28px;margin:0}h2{font-size:18px;margin:0}.m{color:#9aa4b2;font-size:12.5px;line-height:1.5}
.k{font-size:10px;letter-spacing:.12em;text-transform:uppercase;color:#a78bfa}.b{width:100%;border-radius:12px}
.light{background:#fff;padding:5mm;border-radius:8px}
</style></head><body>
<div class="pg" style="justify-content:center"><div class="k">Omnex · download banners</div><h1>10 "Download now" banners</h1><p class="m" style="max-width:220mm;font-size:13.5px">In the logo's own colors (pink, violet and teal glow on near-black, glass hexagon). Each is 1280 × 360 (2560 × 720 for sharp screens), sized for the top of the README and release notes, linking to aidenstickel.github.io/Omnex. Shown on GitHub's dark background, and the first page also on light.</p>
<img class="b" src="${img(1)}"><div class="light"><img class="b" src="${img(1)}"></div></div>
${DESIGNS.map((d) => `<div class="pg"><div class="k">Banner ${d.id}</div><h2>${d.name}</h2><p class="m">${d.note}</p><img class="b" src="${img(d.id)}"><div class="light"><img class="b" style="width:70%" src="${img(d.id)}"></div></div>`).join("")}
</body></html>`;
await p.setContent(doc, { waitUntil: "networkidle", timeout: 120000 });
await p.pdf({ path: path.join(root, "docs/Omnex_Download_Banners.pdf"), width: "297mm", height: "210mm", printBackground: true });
await browser.close();
console.log("Wrote", DESIGNS.length, "banners and docs/Omnex_Download_Banners.pdf");
