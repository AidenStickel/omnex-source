// node render.cjs <launch|tour|mobile> <stills|full>
// stills: frames at every scene middle plus each cut's exit/entry edges -> stills-<name>/ + a contact sheet
// full: every frame at 30 fps -> music -> <name>.mp4 (poster baked into frame 0), poster jpg, preview gif
const { chromium } = require("C:/Users/Aiden/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright");
const fs = require("fs"), path = require("path"), { execFileSync } = require("child_process");
const VIDEOS = require("./videos.cjs");
const [name, mode = "stills"] = process.argv.slice(2);
const cfg = VIDEOS[name];
if (!cfg) throw new Error("unknown video " + name);
const FPS = 30, D = __dirname, OUT = path.join(D, "..");
const ff = (...a) => execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...a], { stdio: "inherit" });

(async () => {
  const browser = await chromium.launch({ headless: true, channel: "msedge" });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  page.on("pageerror", (e) => console.log("PAGEERROR", e.message));
  await page.goto("file:///" + path.join(D, "engine.html").replace(/\\/g, "/"));
  await page.evaluate((c) => window.setup(c), cfg);
  const shot = async (t, file, type = "jpeg") => { await page.evaluate((t) => window.render(t), t); await page.screenshot({ path: file, type, ...(type === "jpeg" ? { quality: 94 } : {}) }); };

  if (mode === "stills") {
    const dir = path.join(D, "stills-" + name); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir);
    const times = new Set();
    for (const s of cfg.scenes) { times.add(+((s.t0 + s.t1) / 2).toFixed(2)); times.add(+(s.t0 + 0.2).toFixed(2)); times.add(+(s.t1 - 0.12).toFixed(2)); }
    for (const s of cfg.scenes.filter((s) => s.kind === "stamps")) { s.at.forEach((a) => times.add(a + 0.1)); times.add(s.finalAt - 0.1); times.add(s.finalAt + 0.6); }
    times.add(cfg.dur - 0.05);
    const list = [...times].filter((t) => t >= 0 && t <= cfg.dur).sort((a, b) => a - b);
    for (const t of list) await shot(t, path.join(dir, `t${t.toFixed(2).padStart(5, "0")}.jpg`));
    await page.setViewportSize({ width: 1920, height: 400 });
    await page.setContent(`<body style="margin:0;background:#000;display:grid;grid-template-columns:repeat(5,1fr);gap:4px;font:16px sans-serif;color:#fff">${list.map((t) => `<div><img src="file:///${dir.replace(/\\/g, "/")}/t${t.toFixed(2).padStart(5, "0")}.jpg" style="width:100%"><br>${t.toFixed(2)}s</div>`).join("")}</body>`);
    await page.goto("about:blank");
    const html = path.join(dir, "sheet.html");
    fs.writeFileSync(html, `<body style="margin:0;background:#000;display:grid;grid-template-columns:repeat(5,1fr);gap:4px;font:16px sans-serif;color:#fff">${list.map((t) => `<div><img src="t${t.toFixed(2).padStart(5, "0")}.jpg" style="width:100%"><br>${t.toFixed(2)}s</div>`).join("")}</body>`);
    await page.goto("file:///" + html.replace(/\\/g, "/")); await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(dir, "..", `sheet-${name}.jpg`), fullPage: true, type: "jpeg", quality: 85 });
    console.log("stills", list.length);
  } else {
    const fdir = path.join(D, "frames-" + name); fs.rmSync(fdir, { recursive: true, force: true }); fs.mkdirSync(fdir);
    const n = Math.round(cfg.dur * FPS);
    for (let i = 0; i < n; i++) { await shot(i / FPS, path.join(fdir, `f${String(i).padStart(4, "0")}.jpg`)); if (i % 150 === 0) console.log("frame", i, "/", n); }
    await shot(cfg.poster, path.join(OUT, `${name}.jpg`));
    fs.copyFileSync(path.join(OUT, `${name}.jpg`), path.join(fdir, "f0000.jpg")); // poster as frame 0
    execFileSync("node", [path.join(D, "music.cjs"), name], { stdio: "inherit" });
    ff("-framerate", String(FPS), "-i", path.join(fdir, "f%04d.jpg"), "-i", path.join(D, `music-${name}.wav`), "-c:v", "libx264", "-preset", "slow", "-pix_fmt", "yuv420p", "-crf", "20", "-c:a", "aac", "-b:a", "160k", "-shortest", "-movflags", "+faststart", path.join(OUT, `${name}.mp4`));
    console.log("wrote", name + ".mp4", n, "frames");
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
