// Renders the four intro concepts as MP4 videos (1280x720, 30 fps, about 3 s each) plus one reel.
// Each intro is a small HTML animation driven by render(t); Playwright captures frames and ffmpeg
// encodes them. Run: node docs/intro-logo-looks/video.cjs   (needs Playwright + ffmpeg)
const fs = require("fs"), path = require("path"), os = require("os"), { execFileSync } = require("child_process");
const { chromium } = require("playwright");
const dir = __dirname, work = path.join(os.tmpdir(), "omnex-intro-video");
const FPS = 30, W = 1280, H = 720;

// Logos (same drawings as build.cjs).
let uid = 0;
const pts = (cx, cy, R, rot = -90) => [0, 1, 2, 3, 4, 5].map((k) => { const a = (Math.PI / 180) * (60 * k + rot); return [+(cx + R * Math.cos(a)).toFixed(2), +(cy + R * Math.sin(a)).toFixed(2)]; });
const poly = (p) => "M" + p.map((x) => x.join(",")).join(" L") + "Z";
function gem(size) {
  const u = ++uid, O = pts(50, 50, 44), I = pts(50, 50, 20);
  const g = [["#fff1c2", "#fbbf9a"], ["#fda4af", "#f472b6"], ["#e879f9", "#9333ea"], ["#7c3aed", "#4c1d95"], ["#a855f7", "#6d28d9"], ["#fde68a", "#f9a8d4"]];
  return `<svg width="${size}" height="${size}" viewBox="0 0 100 100"><defs>${g.map(([a, b], k) => `<linearGradient id="f${u}${k}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`).join("")}<radialGradient id="c${u}" cx=".35" cy=".3" r=".9"><stop offset="0" stop-color="#fff"/><stop offset=".35" stop-color="#fbcfe8"/><stop offset="1" stop-color="#8b5cf6"/></radialGradient></defs>
${[0, 1, 2, 3, 4, 5].map((k) => `<path class="facet" d="M${O[k]} L${O[(k + 1) % 6]} L${I[(k + 1) % 6]} L${I[k]}Z" fill="url(#f${u}${k})"/>`).join("")}<path class="core" d="${poly(I)}" fill="url(#c${u})"/><path d="${poly(O)}" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="1.2"/><ellipse cx="38" cy="27" rx="11" ry="5" fill="#fff" opacity=".55" transform="rotate(-28 38 27)"/></svg>`;
}
function ring(size) {
  const u = ++uid;
  return `<svg width="${size}" height="${size}" viewBox="0 0 100 100"><defs><linearGradient id="r${u}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a78bfa"/><stop offset=".5" stop-color="#f472b6"/><stop offset="1" stop-color="#2dd4bf"/></linearGradient><radialGradient id="ri${u}" cx=".4" cy=".35" r=".7"><stop offset="0" stop-color="rgba(255,255,255,.35)"/><stop offset="1" stop-color="rgba(255,255,255,0)"/></radialGradient></defs><path d="${poly(pts(50, 50, 42))}" fill="url(#ri${u})" stroke="url(#r${u})" stroke-width="11" stroke-linejoin="round"/><path d="${poly(pts(50, 50, 47))}" fill="none" stroke="rgba(255,255,255,.5)" stroke-width="1"/><path d="M22 30 Q38 14 56 12" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".6" fill="none"/></svg>`;
}
function orbHex(size) {
  const u = ++uid;
  return `<svg width="${size}" height="${size}" viewBox="0 0 100 100"><defs><radialGradient id="o${u}" cx=".35" cy=".3" r=".75"><stop offset="0" stop-color="#fde68a"/><stop offset=".45" stop-color="#f472b6"/><stop offset="1" stop-color="#7c3aed"/></radialGradient></defs><path d="${poly(pts(50, 50, 45))}" fill="rgba(255,255,255,.05)" stroke="rgba(196,181,253,.9)" stroke-width="2.5" stroke-linejoin="round"/><circle cx="50" cy="50" r="25" fill="url(#o${u})"/><ellipse cx="42" cy="40" rx="8" ry="4" fill="#fff" opacity=".5" transform="rotate(-30 42 40)"/></svg>`;
}
const HEX = pts(50, 50, 40), HEXLEN = 240;

const common = `<style>*{margin:0;box-sizing:border-box}body{width:${W}px;height:${H}px;overflow:hidden;background:#0b0a12;font-family:'Segoe UI Variable Display','Segoe UI',sans-serif}
#bg{position:absolute;inset:0}.abs{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%)}
.word{font-weight:700;font-size:40px;letter-spacing:.32em;background:linear-gradient(90deg,#e9d5ff,#f9a8d4,#99f6e4);-webkit-background-clip:text;color:transparent;white-space:nowrap}</style>
<script>const cl=(x)=>Math.max(0,Math.min(1,x));const seg=(t,a,b)=>cl((t-a)/(b-a));const ease=(x)=>1-Math.pow(1-x,3);const eio=(x)=>x<.5?4*x*x*x:1-Math.pow(-2*x+2,3)/2;const $=(id)=>document.getElementById(id);
function fadeAll(t){const o=1-seg(t,2.75,3.1);document.body.style.opacity=o;}</script>`;
const fog = (k = 1) => `radial-gradient(40% 40% at 25% 30%,rgba(167,139,250,${0.14 * k}),transparent 70%),radial-gradient(45% 40% at 80% 70%,rgba(45,212,191,${0.11 * k}),transparent 70%),radial-gradient(35% 35% at 60% 15%,rgba(244,114,182,${0.09 * k}),transparent 70%),#111019`;

const INTROS = {
  "a-gem-forms": `${common}<div id="bg" style="background:${fog()}"></div>
${[[-380, -240, 30, "#f9a8d4"], [360, -260, -50, "#a78bfa"], [-330, 230, 80, "#fde68a"], [380, 220, 150, "#2dd4bf"], [10, -330, 10, "#e879f9"], [-20, 320, 200, "#7c3aed"]].map(([x, y, r, c], i) => `<div class="abs shard" id="s${i}" data-x="${x}" data-y="${y}" data-r="${r}" style="width:46px;height:46px;clip-path:polygon(50% 0,100% 100%,0 100%);background:${c};filter:drop-shadow(0 0 12px ${c})"></div>`).join("")}
<div class="abs" id="glow" style="width:420px;height:420px;border-radius:50%;background:radial-gradient(circle,rgba(244,114,182,.55),transparent 65%);opacity:0"></div>
<div class="abs" id="gem" style="filter:drop-shadow(0 0 40px rgba(244,114,182,.55)) drop-shadow(0 20px 40px rgba(124,58,237,.45))">${ring(200)}</div>
<div class="abs word" id="word" style="opacity:0">OMNEX</div>
<script>function render(t){const f=ease(seg(t,0,1.05));document.querySelectorAll('.shard').forEach((s,i)=>{const x=+s.dataset.x,y=+s.dataset.y,r=+s.dataset.r;const k=1-f;s.style.transform='translate(-50%,-50%) translate('+(x*k)+'px,'+(y*k)+'px) rotate('+(r*k+i*60*f)+'deg) scale('+(1-.6*f)+')';s.style.opacity=1-seg(t,.85,1.15);});
const g=ease(seg(t,.8,1.25));const pulse=Math.sin(Math.PI*seg(t,1.3,1.85));const up=ease(seg(t,1.85,2.35));
$('gem').style.opacity=g;$('gem').style.transform='translate(-50%,-50%) translateY('+(-60*up)+'px) scale('+((.6+.4*g)*(1+.09*pulse)*(1-.35*up))+')';$('glow').style.opacity=pulse*0.9;
$('word').style.opacity=up;$('word').style.transform='translate(-50%,-50%) translateY('+(70+18*(1-up))+'px)';$('word').style.letterSpacing=(.6-.28*up)+'em';fadeAll(t);}</script>`,

  "b-aurora-sunrise": `${common}<div id="bg" style="background:linear-gradient(180deg,#07060c,#0b0a14)"></div>
<div id="band" style="position:absolute;left:-10%;right:-10%;bottom:-60%;height:120%;background:radial-gradient(60% 45% at 50% 100%,rgba(244,114,182,.55),transparent 70%),radial-gradient(55% 40% at 50% 100%,rgba(124,58,237,.6),transparent 75%),radial-gradient(40% 30% at 30% 100%,rgba(45,212,191,.25),transparent 75%)"></div>
<div class="abs" id="orb" style="filter:drop-shadow(0 0 50px rgba(244,114,182,.6))">${ring(190)}</div>
<div class="abs word" id="word" style="opacity:0">OMNEX</div>
<script>function render(t){const b=eio(seg(t,0,1.4));$('band').style.transform='translateY('+(60*(1-b))+'%)';$('band').style.opacity=.2+.8*b;
const o=ease(seg(t,.35,1.7));$('orb').style.transform='translate(-50%,-50%) translateY('+(420*(1-o)+30)+'px)';const w=ease(seg(t,1.6,2.2));$('word').style.opacity=w;$('word').style.transform='translate(-50%,-50%) translateY('+(-120-14*(1-w))+'px)';fadeAll(t);}</script>`,

  "c-glass-ripple": `${common}<div id="bg" style="background:${fog()}"></div>
<svg class="abs" id="draw" width="260" height="260" viewBox="0 0 100 100" style="filter:drop-shadow(0 0 8px #a78bfa)"><path id="line" d="${poly(pts(50, 50, 42))}" fill="none" stroke="#e9d5ff" stroke-width="1.6" stroke-linejoin="round" stroke-dasharray="${HEXLEN}" stroke-dashoffset="${HEXLEN}"/><path id="fill" d="${poly(pts(50, 50, 42))}" fill="rgba(255,255,255,.07)" opacity="0"/>${[0, 1, 2].map((i) => `<circle class="rip" data-i="${i}" cx="50" cy="50" r="2" fill="none" stroke="rgba(255,255,255,.5)" stroke-width=".8" opacity="0"/>`).join("")}</svg>
<div class="abs" id="ring" style="opacity:0;filter:drop-shadow(0 0 40px rgba(45,212,191,.45))">${ring(260)}</div>
<div class="abs word" id="word" style="opacity:0;font-size:46px;letter-spacing:.22em">OMNEX</div>
<script>function render(t){const d=eio(seg(t,0,.75));$('line').setAttribute('stroke-dashoffset',${HEXLEN}*(1-d));$('fill').setAttribute('opacity',seg(t,.6,1));
document.querySelectorAll('.rip').forEach(c=>{const i=+c.dataset.i;const p=seg(t,.65+i*.15,1.35+i*.15);c.setAttribute('r',2+38*ease(p));c.setAttribute('opacity',p>0&&p<1?(1-p)*.8:0);});
const r=ease(seg(t,1.1,1.55));$('ring').style.opacity=r;$('draw').style.opacity=1-r;const s=eio(seg(t,1.7,2.3));const shrink=1-.55*s;$('ring').style.transform='translate(-50%,-50%) translateX('+(-190*s)+'px) scale('+shrink+')';$('draw').style.transform='translate(-50%,-50%)';
$('word').style.opacity=s;$('word').style.transform='translate(-50%,-50%) translateX('+(95+40*(1-s))+'px)';fadeAll(t);}</script>`,

  "d-constellation": `${common}<div id="bg" style="background:radial-gradient(60% 50% at 50% 45%,rgba(124,58,237,.16),transparent 70%),#08080f"></div>
${Array.from({ length: 40 }, (_, i) => `<i class="bgstar" data-i="${i}" style="position:absolute;left:${(i * 197) % W}px;top:${(i * 131) % H}px;width:2px;height:2px;border-radius:50%;background:#c4b5fd;opacity:0"></i>`).join("")}
<svg class="abs" id="con" width="340" height="340" viewBox="0 0 100 100" style="filter:drop-shadow(0 0 6px #a78bfa)"><path id="edge" d="${poly(HEX)}" fill="none" stroke="#e9d5ff" stroke-width=".8" stroke-dasharray="${HEXLEN}" stroke-dashoffset="${HEXLEN}"/>${HEX.map(([x, y], i) => `<line class="spoke" x1="50" y1="50" x2="${x}" y2="${y}" stroke="rgba(233,213,255,.4)" stroke-width=".5" opacity="0"/><circle class="star" data-i="${i}" cx="${x}" cy="${y}" r="1.8" fill="#fff" opacity="0"/>`).join("")}</svg>
<div class="abs" id="gem" style="opacity:0;filter:drop-shadow(0 0 40px rgba(244,114,182,.55)) drop-shadow(0 20px 40px rgba(124,58,237,.45))">${ring(240)}</div>
<div class="abs" id="hello" style="opacity:0;text-align:center;color:#f4f2ff"><div style="font-size:44px;font-weight:700">Good evening, Aiden</div><div style="font-size:18px;color:#b7b1d6;margin-top:10px">Omnex is ready</div></div>
<script>function render(t){document.querySelectorAll('.bgstar').forEach(s=>{const i=+s.dataset.i;s.style.opacity=seg(t,i*.012,.3+i*.012)*(.35+.4*Math.abs(Math.sin(i+t*3)));});
document.querySelectorAll('.star').forEach(s=>{const i=+s.dataset.i;s.setAttribute('opacity',ease(seg(t,.05+i*.07,.3+i*.07)));});
const e=eio(seg(t,.5,1.05));$('edge').setAttribute('stroke-dashoffset',${HEXLEN}*(1-e));document.querySelectorAll('.spoke').forEach(l=>l.setAttribute('opacity',seg(t,.7,1.05)*(1-seg(t,1.2,1.5))));
const g=ease(seg(t,1.05,1.55));$('gem').style.opacity=g;$('con').style.opacity=1-seg(t,1.2,1.55);const up=eio(seg(t,1.75,2.25));$('gem').style.transform='translate(-50%,-50%) translateY('+(-90*up)+'px) scale('+((.7+.3*g)*(1-.45*up))+')';
$('hello').style.opacity=up;$('hello').style.transform='translate(-50%,-50%) translateY('+(80+16*(1-up))+'px)';fadeAll(t);}</script>`,
};

(async () => {
  fs.mkdirSync(work, { recursive: true });
  const ffmpeg = "ffmpeg";
  const browser = await chromium.launch({ headless: true, channel: "msedge" });
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  const made = [];
  for (const [name, html] of Object.entries(INTROS)) {
    const fdir = path.join(work, name);
    fs.rmSync(fdir, { recursive: true, force: true });
    fs.mkdirSync(fdir, { recursive: true });
    await page.setContent(`<!doctype html><html><head><meta charset="utf-8"></head><body>${html}</body></html>`);
    const frames = Math.round(3.2 * FPS);
    for (let i = 0; i < frames; i++) {
      await page.evaluate((t) => window.render(t), i / FPS);
      await page.screenshot({ path: path.join(fdir, `f${String(i).padStart(4, "0")}.png`) });
    }
    const out = path.join(dir, `intro-${name}.mp4`);
    execFileSync(ffmpeg, ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", path.join(fdir, "f%04d.png"), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "-movflags", "+faststart", out]);
    made.push(out);
    console.log("wrote", out);
  }
  await browser.close();
  // One reel with all four, each preceded by a short title card.
  const list = path.join(work, "list.txt");
  const cards = [];
  for (const [i, name] of Object.keys(INTROS).entries()) {
    const label = ["A · Gem forms", "B · Aurora sunrise", "C · Glass ripple", "D · Constellation + greeting"][i];
    const card = path.join(work, `card-${i}.mp4`);
    execFileSync(ffmpeg, ["-y", "-loglevel", "error", "-f", "lavfi", "-i", `color=c=0x0b0a12:s=${W}x${H}:d=1:r=${FPS}`, "-vf", `drawtext=text='${label}':fontcolor=0xe9d5ff:fontsize=44:x=(w-text_w)/2:y=(h-text_h)/2:fontfile='C\\:/Windows/Fonts/segoeui.ttf'`, "-c:v", "libx264", "-pix_fmt", "yuv420p", card]);
    cards.push(card, made[i]);
  }
  fs.writeFileSync(list, cards.map((c) => `file '${c.replace(/\\/g, "/")}'`).join("\n"));
  const reel = path.join(dir, "intro-all-four.mp4");
  execFileSync(ffmpeg, ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", list, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-movflags", "+faststart", reel]);
  console.log("wrote", reel);
})().catch((e) => { console.error(e); process.exit(1); });
