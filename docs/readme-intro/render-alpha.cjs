// README logo intro with a fully transparent background: only the aurora glow, the glass ring and
// OMNEX animate, so the README shows no box. Two versions (GitHub dark and light themes).
// Output: animated WebP that plays once and stays on the last frame. Run: node render-alpha.cjs
const fs = require("fs"), path = require("path"), os = require("os"), { execFileSync } = require("child_process");
const { chromium } = require("playwright");
const OUT = __dirname, WORK = path.join(os.tmpdir(), "omnex-intro-alpha");
const W = 1280, H = 560, FPS = 30, DUR = 5.2;
const pts = (r) => [0, 1, 2, 3, 4, 5].map((k) => { const a = (Math.PI / 180) * (60 * k - 90); return `${(50 + r * Math.cos(a)).toFixed(2)},${(50 + r * Math.sin(a)).toFixed(2)}`; });
const hex = (r) => "M" + pts(r).join(" L") + "Z";
const ring = (s) => `<svg width="${s}" height="${s}" viewBox="0 0 100 100"><defs><linearGradient id="r" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a78bfa"/><stop offset=".5" stop-color="#f472b6"/><stop offset="1" stop-color="#2dd4bf"/></linearGradient><radialGradient id="ri" cx=".4" cy=".35" r=".7"><stop offset="0" stop-color="rgba(255,255,255,.45)"/><stop offset="1" stop-color="rgba(167,139,250,.12)"/></radialGradient></defs><path d="${hex(42)}" fill="url(#ri)" stroke="url(#r)" stroke-width="11" stroke-linejoin="round"/><path d="${hex(47)}" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="1"/><path d="${hex(36.5)}" fill="none" stroke="rgba(255,255,255,.35)" stroke-width="1"/><path d="M22 30 Q38 14 56 12" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".65" fill="none"/></svg>`;
const page = (word) => `<!doctype html><html><head><meta charset="utf-8"><style>*{margin:0;box-sizing:border-box}html,body{width:${W}px;height:${H}px;overflow:hidden;background:transparent;font-family:'Segoe UI Variable Display','Segoe UI',sans-serif}
#band{position:absolute;left:10%;right:10%;bottom:-40%;height:80%;border-radius:50%;background:radial-gradient(50% 50% at 50% 50%,rgba(167,139,250,.38),rgba(244,114,182,.16) 45%,transparent 70%);filter:blur(10px);-webkit-mask-image:linear-gradient(to bottom,#000 18%,transparent 48%)}
#glow{position:absolute;width:520px;height:520px;border-radius:50%;left:50%;top:50%;background:radial-gradient(circle,rgba(167,139,250,.42),rgba(244,114,182,.16) 42%,transparent 68%)}
#brand{position:absolute;left:50%;top:50%;display:flex;align-items:center}
#ring{filter:drop-shadow(0 0 34px rgba(45,212,191,.55)) drop-shadow(0 14px 40px rgba(167,139,250,.6))}
#word{font-weight:700;font-size:96px;letter-spacing:.2em;white-space:nowrap;overflow:hidden;background:${word};-webkit-background-clip:text;color:transparent;padding-right:.1em}
</style></head><body><div id="band"></div><div id="glow"></div><div id="brand"><div id="ring">${ring(240)}</div><div id="word">OMNEX</div></div>
<script>const cl=x=>Math.max(0,Math.min(1,x)),seg=(t,a,b)=>cl((t-a)/(b-a)),eo=x=>1-Math.pow(1-x,3),eio=x=>x<.5?4*x*x*x:1-Math.pow(-2*x+2,3)/2,$=id=>document.getElementById(id);
window.render=t=>{const b=eio(seg(t,0,1.3));$('band').style.opacity=b*(1-.55*seg(t,3.2,4.4));$('band').style.transform='translateY('+(40*(1-b))+'%)';
const r=eo(seg(t,.35,2.3)),m=eio(seg(t,2.5,3.3));$('word').style.maxWidth=(470*m)+'px';$('word').style.opacity=m;$('word').style.marginLeft=(22*m)+'px';
$('brand').style.transform='translate(-50%,-50%) translateY('+(420*(1-r))+'px)';$('brand').style.opacity=cl(r*1.6);$('ring').style.transform='scale('+(1-.3*m)+')';$('ring').style.marginRight=(-34*m)+'px';
$('glow').style.opacity=r*(1-.3*m);$('glow').style.transform='translate(-50%,-50%) translateY('+(420*(1-r))+'px) scale('+(.7+.3*r)+')';};</script></body></html>`;

(async () => {
  const variants = {
    dark: "linear-gradient(90deg,#e9d5ff,#f9a8d4,#99f6e4)",
    light: "linear-gradient(90deg,#6d28d9,#db2777,#0d9488)",
  };
  const browser = await chromium.launch({ headless: true, channel: "msedge" });
  for (const [name, grad] of Object.entries(variants)) {
    const fdir = path.join(WORK, name);
    fs.rmSync(fdir, { recursive: true, force: true });
    fs.mkdirSync(fdir, { recursive: true });
    const page_ = await browser.newPage({ viewport: { width: W, height: H } });
    fs.writeFileSync(path.join(WORK, `${name}.html`), page(grad));
    await page_.goto("file:///" + path.join(WORK, `${name}.html`).replace(/\\/g, "/"));
    await page_.evaluate(() => document.fonts.ready);
    const n = Math.round(DUR * FPS);
    for (let i = 0; i < n; i++) {
      await page_.evaluate((t) => window.render(t), i / FPS);
      await page_.screenshot({ path: path.join(fdir, `f${String(i).padStart(4, "0")}.png`), omitBackground: true });
    }
    await page_.close();
    // Animated WebP with alpha; -loop 1 = play once, then stay on the last frame.
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", path.join(fdir, "f%04d.png"), "-vf", "fps=24,scale=1000:-1:flags=lanczos,format=yuva420p", "-c:v", "libwebp_anim", "-lossless", "0", "-q:v", "80", "-compression_level", "6", "-loop", "1", path.join(OUT, `omnex-intro-${name}.webp`)]);
    // Last frame as a still (fallback and preview).
    fs.copyFileSync(path.join(fdir, `f${String(n - 1).padStart(4, "0")}.png`), path.join(OUT, `omnex-logo-${name}.png`));
    console.log("wrote", name);
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
