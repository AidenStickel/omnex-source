// README logo intro: every frame is a pure function of t (render(t)), captured with Playwright, encoded with ffmpeg.
const fs = require("fs"), path = require("path"), { execFileSync } = require("child_process");
const { chromium } = require("playwright");
const OUT = path.resolve(__dirname, ".."), WORK = __dirname;
const W = 1920, H = 1080, FPS = 30, DUR = 6;
const pts = (cx, cy, R) => [0, 1, 2, 3, 4, 5].map((k) => { const a = (Math.PI / 180) * (60 * k - 90); return `${(cx + R * Math.cos(a)).toFixed(2)},${(cy + R * Math.sin(a)).toFixed(2)}`; });
const hex = (r) => "M" + pts(50, 50, r).join(" L") + "Z";
const ring = (s) => `<svg width="${s}" height="${s}" viewBox="0 0 100 100"><defs><linearGradient id="r" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a78bfa"/><stop offset=".5" stop-color="#f472b6"/><stop offset="1" stop-color="#2dd4bf"/></linearGradient><radialGradient id="ri" cx=".4" cy=".35" r=".7"><stop offset="0" stop-color="rgba(255,255,255,.35)"/><stop offset="1" stop-color="rgba(255,255,255,0)"/></radialGradient></defs><path d="${hex(42)}" fill="url(#ri)" stroke="url(#r)" stroke-width="11" stroke-linejoin="round"/><path d="${hex(47)}" fill="none" stroke="rgba(255,255,255,.5)" stroke-width="1"/><path d="${hex(36.5)}" fill="none" stroke="rgba(255,255,255,.3)" stroke-width="1"/><path d="M22 30 Q38 14 56 12" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".6" fill="none"/></svg>`;
const stars = Array.from({ length: 70 }, (_, i) => `<i class="st" data-i="${i}" style="left:${(i * 197) % W}px;top:${(i * 131) % (H * 0.7)}px;width:${1 + (i % 3) * 0.6}px;height:${1 + (i % 3) * 0.6}px"></i>`).join("");
const html = `<!doctype html><html><head><meta charset="utf-8"><style>*{margin:0;box-sizing:border-box}body{width:${W}px;height:${H}px;overflow:hidden;background:linear-gradient(180deg,#07060c,#0c0a16);font-family:'Segoe UI Variable Display','Segoe UI',sans-serif}
.st{position:absolute;border-radius:50%;background:#c4b5fd}
#band{position:absolute;left:-10%;right:-10%;bottom:-62%;height:125%;background:radial-gradient(60% 34% at 50% 58%,rgba(244,114,182,.42),transparent 70%),radial-gradient(64% 36% at 50% 62%,rgba(124,58,237,.55),transparent 75%),radial-gradient(34% 26% at 22% 62%,rgba(45,212,191,.24),transparent 75%),radial-gradient(32% 24% at 80% 62%,rgba(45,212,191,.18),transparent 75%)}
#glow{position:absolute;width:760px;height:760px;border-radius:50%;left:50%;top:50%;background:radial-gradient(circle,rgba(167,139,250,.32),rgba(244,114,182,.12) 40%,transparent 68%)}
#brand{position:absolute;left:50%;top:50%;display:flex;align-items:center}
#ring{filter:drop-shadow(0 0 60px rgba(45,212,191,.45)) drop-shadow(0 24px 60px rgba(167,139,250,.5))}
#word{font-weight:700;font-size:112px;letter-spacing:.2em;white-space:nowrap;overflow:hidden;background:linear-gradient(90deg,#e9d5ff,#f9a8d4,#99f6e4);-webkit-background-clip:text;color:transparent;padding-right:.1em}
#tag{position:absolute;left:50%;top:50%;font-size:34px;font-weight:600;letter-spacing:.04em;color:#e9e6ff;white-space:nowrap}
</style></head><body>${stars}<div id="band"></div><div id="glow"></div><div id="brand"><div id="ring">${ring(300)}</div><div id="word">OMNEX</div></div><div id="tag">Every AI. One destination.</div>
<script>const cl=x=>Math.max(0,Math.min(1,x)),seg=(t,a,b)=>cl((t-a)/(b-a)),eo=x=>1-Math.pow(1-x,3),eio=x=>x<.5?4*x*x*x:1-Math.pow(-2*x+2,3)/2,$=id=>document.getElementById(id);
window.render=t=>{document.querySelectorAll('.st').forEach(s=>{const i=+s.dataset.i;s.style.opacity=seg(t,.1+i*.008,.9+i*.008)*(.3+.35*Math.abs(Math.sin(i*1.7+t*1.3)))*(1-.5*seg(t,1,2.5));});
const b=eio(seg(t,0,1.4));$('band').style.transform='translateY('+(55*(1-b))+'%)';$('band').style.opacity=.15+.85*b;
const r=eo(seg(t,.5,2.6)),m=eio(seg(t,2.8,3.6));const ringScale=1-.3*m;
const wordW=520*m;$('word').style.maxWidth=wordW+'px';$('word').style.opacity=m;$('word').style.marginLeft=(26*m)+'px';
$('brand').style.transform='translate(-50%,-50%) translateY('+(560*(1-r)-40*m)+'px)';$('ring').style.transform='scale('+ringScale+')';$('ring').style.marginRight=(-40*m)+'px';
$('glow').style.opacity=r*(1-.35*m);$('glow').style.transform='translate(-50%,-50%) translateY('+(560*(1-r)-40*m)+'px) scale('+(.7+.3*r)+')';
const g=eo(seg(t,3.9,4.5));$('tag').style.opacity=g;$('tag').style.transform='translate(-50%,-50%) translateY('+(150+16*(1-g))+'px)';};
</script></body></html>`;

(async () => {
  const fdir = path.join(WORK, "frames");
  fs.rmSync(fdir, { recursive: true, force: true });
  fs.mkdirSync(fdir, { recursive: true });
  fs.writeFileSync(path.join(WORK, "intro.html"), html);
  const browser = await chromium.launch({ headless: true, channel: "msedge" });
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  await page.goto("file:///" + path.join(WORK, "intro.html").replace(/\\/g, "/"));
  await page.evaluate(() => document.fonts.ready);
  const n = DUR * FPS;
  for (let i = 0; i < n; i++) {
    await page.evaluate((t) => window.render(t), i / FPS);
    await page.screenshot({ path: path.join(fdir, `f${String(i).padStart(4, "0")}.png`) });
  }
  await browser.close();
  // Music: D-major pad swelling with the aurora, a bell on beat 4 (3.33 s), an airy A4 under the tagline, fade out.
  const pad = "0.10*(sin(2*PI*146.83*t)+0.8*sin(2*PI*220*t)+0.6*sin(2*PI*293.66*t)+0.45*sin(2*PI*369.99*t))*min(1,t/1.6)*min(1,(6-t)/1.2)";
  const bell = "0.16*sin(2*PI*587.33*t)*exp(-3.2*(t-3.333))*gte(t,3.333)+0.08*sin(2*PI*880*t)*exp(-3.6*(t-3.333))*gte(t,3.333)";
  const air = "0.05*sin(2*PI*440*t)*min(1,max(0,(t-3.9)/0.6))*min(1,(6-t)/1.0)";
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", `aevalsrc='${pad}+${bell}+${air}':s=48000:d=${DUR}`, "-af", "aecho=0.6:0.5:120|260:0.3|0.2,lowpass=f=5000,volume=0.9", path.join(WORK, "music.wav")]);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", path.join(fdir, "f%04d.png"), "-i", path.join(WORK, "music.wav"), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "16", "-c:a", "aac", "-b:a", "160k", "-shortest", "-movflags", "+faststart", path.join(WORK, "brag-raw.mp4")]);
  // Poster: the settled final frame.
  const last = path.join(fdir, `f${String(n - 1).padStart(4, "0")}.png`);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", last, "-q:v", "2", path.join(OUT, "brag.jpg")]);
  // brag.mp4 with the poster baked into frame 0 (same frame count, audio untouched).
  fs.copyFileSync(last, path.join(WORK, "poster-frame.png"));
  const f0 = path.join(fdir, "f0000.png");
  fs.copyFileSync(f0, path.join(WORK, "orig-f0000.png"));
  fs.copyFileSync(last, f0);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", path.join(fdir, "f%04d.png"), "-i", path.join(WORK, "music.wav"), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "16", "-c:a", "aac", "-b:a", "160k", "-shortest", "-movflags", "+faststart", path.join(OUT, "brag.mp4")]);
  fs.copyFileSync(path.join(WORK, "orig-f0000.png"), f0);
  // README GIF: plays once (no NETSCAPE loop block) and stays on the last frame. 960 px, 20 fps.
  const pal = path.join(WORK, "palette.png");
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", path.join(fdir, "f%04d.png"), "-vf", "fps=20,scale=960:-1:flags=lanczos,palettegen=max_colors=256:stats_mode=full", pal]);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", path.join(fdir, "f%04d.png"), "-i", pal, "-lavfi", "fps=20,scale=960:-1:flags=lanczos[x];[x][1:v]paletteuse=dither=sierra2_4a", "-loop", "-1", path.join(OUT, "omnex-intro.gif")]);
  console.log("done");
})().catch((e) => { console.error(e); process.exit(1); });
