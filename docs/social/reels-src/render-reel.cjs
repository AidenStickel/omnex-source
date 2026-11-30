// node render-reel.cjs <id> <stills|full>
// stills -> stills-<id>/ + sheet-<id>.jpg (scene middles, cut edges, safe-band overlay on one frame)
// full   -> frames, music, then docs/social/reels/omnex-reel-<n>-<id>-narrated.mp4 / -music.mp4 / .jpg
const { chromium } = require("C:/Users/Aiden/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright");
const fs = require("fs"), path = require("path"), { execFileSync } = require("child_process");
const [id, mode = "stills"] = process.argv.slice(2);
const D = __dirname, OUT = "N:/CodingStuff/Omnex/docs/social/reels", FPS = 30;
const NUM = { hype: 1, calm: 2, pro: 3, trailer: 4 }[id];
const tl = JSON.parse(fs.readFileSync(path.join(D, `timeline-${id}.json`), "utf8"));
const ff = (...a) => execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...a], { stdio: "inherit" });
(async () => {
  const b = await chromium.launch({ channel: "msedge" });
  const page = await b.newPage({ viewport: { width: 1080, height: 1920 } });
  page.on("pageerror", (e) => console.log("PAGEERROR", e.message));
  await page.goto("file:///" + path.join(D, "reel-engine.html").replace(/\\/g, "/"));
  await page.evaluate((c) => window.setup(c), tl);
  const shot = async (t, file) => { await page.evaluate((t) => window.render(t), t); await page.screenshot({ path: file, type: "jpeg", quality: 92 }); };
  const poster = tl.scenes[0].t1 - 0.35;
  if (mode === "stills") {
    const dir = path.join(D, "stills-" + id); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir);
    const ts = new Set([poster]);
    tl.scenes.forEach((s) => { ts.add(+((s.t0 + s.t1) / 2).toFixed(2)); ts.add(+(s.t0 + 0.18).toFixed(2)); ts.add(+(s.t1 - 0.1).toFixed(2)); });
    ts.add(+(tl.dur - 0.05).toFixed(2));
    const list = [...ts].sort((a, b) => a - b);
    for (const t of list) await shot(t, path.join(dir, `t${t.toFixed(2).padStart(5, "0")}.jpg`));
    // safe band check on the poster frame
    await page.evaluate((t) => { window.render(t); const o = document.createElement("div"); o.id = "safe"; o.style.cssText = "position:absolute;left:0;right:0;top:250px;height:1286px;border-top:4px solid red;border-bottom:4px solid red;z-index:99;pointer-events:none"; const r = document.createElement("div"); r.style.cssText = "position:absolute;right:0;top:960px;width:140px;height:960px;background:rgba(255,0,0,.25);z-index:99"; document.body.append(o, r); }, (tl.scenes[1].t0 + tl.scenes[1].t1) / 2);
    await page.screenshot({ path: path.join(dir, "zz-safe.jpg"), type: "jpeg", quality: 85 });
    fs.writeFileSync(path.join(dir, "sheet.html"), `<body style="margin:0;background:#000;display:grid;grid-template-columns:repeat(8,1fr);gap:3px;font:13px sans-serif;color:#fff">${fs.readdirSync(dir).filter((f) => f.endsWith(".jpg")).map((f) => `<div><img src="${f}" style="width:100%"><br>${f}</div>`).join("")}</body>`);
    const p2 = await b.newPage({ viewport: { width: 1600, height: 400 } });
    await p2.goto("file:///" + path.join(dir, "sheet.html").replace(/\\/g, "/")); await p2.waitForTimeout(400);
    await p2.screenshot({ path: path.join(D, `sheet-${id}.jpg`), fullPage: true, type: "jpeg", quality: 82 });
    console.log("stills", list.length);
  } else {
    fs.mkdirSync(OUT, { recursive: true });
    const fd = path.join(D, "frames-" + id); fs.rmSync(fd, { recursive: true, force: true }); fs.mkdirSync(fd);
    const n = Math.round(tl.dur * FPS);
    for (let i = 0; i < n; i++) await shot(i / FPS, path.join(fd, `f${String(i).padStart(4, "0")}.jpg`));
    const base = path.join(OUT, `omnex-reel-${NUM}-${id}`);
    await shot(poster, base + ".jpg");
    fs.copyFileSync(base + ".jpg", path.join(fd, "f0000.jpg"));
    execFileSync("node", [path.join(D, "reel-music.cjs"), id], { stdio: "inherit" });
    const mus = path.join(D, `music-${id}.wav`), vo = path.join(D, `narration-${id}.wav`);
    // narrated: music ducked under the voice (sidechain), voice on top
    ff("-i", mus, "-i", vo, "-filter_complex", "[1:a]asplit=2[sc][v];[0:a][sc]sidechaincompress=threshold=0.02:ratio=9:attack=15:release=350:makeup=1[m];[m]volume=0.8[mm];[v]volume=1.35,highpass=f=70[vv];[mm][vv]amix=inputs=2:normalize=0,alimiter=limit=0.95[a]", "-map", "[a]", "-ar", "48000", path.join(D, `mix-${id}.wav`));
    const enc = (audio, out) => ff("-framerate", String(FPS), "-i", path.join(fd, "f%04d.jpg"), "-i", audio, "-c:v", "libx264", "-preset", "slow", "-pix_fmt", "yuv420p", "-crf", "19", "-maxrate", "12M", "-bufsize", "24M", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", out);
    enc(path.join(D, `mix-${id}.wav`), base + "-narrated.mp4");
    enc(mus, base + "-music.mp4");
    console.log("wrote", base, n, "frames");
  }
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
