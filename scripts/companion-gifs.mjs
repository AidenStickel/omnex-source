// Renders every companion animation to a GIF with the real sprite engine (no window, no AI): one clip per state,
// 12 fps (and 24 fps for idle, talking and moving), on a dark background, through ffmpeg.
// Usage: node scripts/companion-gifs.mjs <character> [outDir] [--sheet] [--only=a,b] [--new]
//   e.g. node scripts/companion-gifs.mjs crt G:/OmnexWork/scratch/companion-gifs
//   --new renders the extra animations (state.ts ANIM_STATES) instead, into <outDir>/<character>-new, each one-shot
//   followed by 0.4 s of idle so the hand-back shows (24 fps too for typing and robodance).
//   --cam renders only the 33 camera animations (state.ts CAM_ANIMS) the same way, into <outDir>/<character>-cam.
//   --emotions renders the 29 moods (emotions.ts), four clips each: <emo>-idle, <emo>-react (the emo_<emo> one-shot,
//   then the mood's idle), <emo>-walk and <emo>-talk, plus the 20 more everyday animations (moreAnims.ts), into
//   <outDir>/<character>-emotions. With --sheet it also writes one contact sheet per mood (four rows) to _sheets.
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [id = "crt", outRoot = "G:/OmnexWork/scratch/companion-gifs", ...flags] = process.argv.slice(2);
const { CHARACTERS } = await import("../src/lib/companion/characters.ts");
const { PixelBuffer, compose, STAGE, ANCHOR } = await import("../src/lib/companion/pixels.ts");
const { step } = await import("../src/lib/companion/physics.ts");
const { SPECS, ANIM_STATES, CAM_ANIMS, GEN_ANIM_STATES } = await import("../src/lib/companion/state.ts");
const { EMOTIONS } = await import("../src/lib/companion/emotions.ts");
const CAM = flags.includes("--cam");
const EMO = flags.includes("--emotions");
const NEW = CAM || EMO || flags.includes("--new");

const char = CHARACTERS[id];
if (!char) throw new Error(`No character ${id}`);
const SUFFIX = EMO ? "-emotions" : CAM ? "-cam" : NEW ? "-new" : "";
const out = join(outRoot, `${id}${SUFFIX}`);
mkdirSync(out, { recursive: true });
mkdirSync(join(outRoot, "_sheets"), { recursive: true });

const SCALE = 6;
const BG = [0x1b, 0x1d, 0x22];
const dur = (s) => char.durations?.[s] ?? SPECS[s].dur ?? 2000;

/** A clip: canvas size (cells), length, and per-frame inputs (state, t, position, extras). */
function newClips() {
  const W = 52;
  const H = 50;
  const floor = H - 6;
  const list = {};
  for (const s of CAM ? CAM_ANIMS : ANIM_STATES) {
    const d = dur(s);
    const tail = SPECS[s].kind === "oneshot" ? 400 : 0;
    list[s] = { W, H, ms: d + tail, frame: (t) => (t < d ? { state: s, t, x: W / 2, y: floor } : { state: "idle", t: t - d, x: W / 2, y: floor }) };
  }
  return list;
}

/** The moods: idle, reaction, walk and talk for each emotion (at full strength), then the 20 more everyday ones. */
function emoClips() {
  const W = 52;
  const H = 50;
  const floor = H - 6;
  const list = {};
  for (const emo of EMOTIONS) {
    const m = { emo, emoK: 1 };
    const r = `emo_${emo}`;
    const d = dur(r);
    list[`${emo}-idle`] = { W, H, ms: 4000, frame: (t) => ({ state: "idle", t, x: W / 2, y: floor, ...m }) };
    list[`${emo}-react`] = { W, H, ms: d + 600, frame: (t) => (t < d ? { state: r, t, x: W / 2, y: floor } : { state: "idle", t: t - d, x: W / 2, y: floor, ...m }) };
    list[`${emo}-walk`] = { W: 112, H, ms: 3200, frame: (t) => ({ state: "moving", t, x: 18 + (t / 3200) * 76, y: floor, vx: 60, facing: 1, ...m }) };
    list[`${emo}-talk`] = { W, H, ms: 3200, frame: (t) => ({ state: "talking", t, x: W / 2, y: floor, level: Math.max(0, Math.sin(t / 95) * 0.6 + Math.sin(t / 37) * 0.3 + 0.2), ...m }) };
  }
  for (const s of GEN_ANIM_STATES) {
    const d = dur(s);
    list[s] = { W, H, ms: d + 400, frame: (t) => (t < d ? { state: s, t, x: W / 2, y: floor } : { state: "idle", t: t - d, x: W / 2, y: floor }) };
  }
  return list;
}

function clips() {
  const W = 52;
  const H = 50;
  const floor = H - 6;
  const base = (state, ms, extra = {}) => ({ W, H, ms, frame: (t) => ({ state, t, x: W / 2, y: floor, ...extra, ...(typeof extra.fn === "function" ? extra.fn(t) : {}) }) });
  const list = {
    idle: base("idle", 4000),
    listening: base("listening", 3000, { fn: (t) => ({ level: 0.25 + 0.6 * Math.abs(Math.sin(t / 230)) }) }),
    thinking: base("thinking", 3000),
    talking: base("talking", 3500, { fn: (t) => ({ level: Math.max(0, Math.sin(t / 95) * 0.6 + Math.sin(t / 37) * 0.3 + 0.2), gesture: t > 1800 && t < 2800 ? "point" : "none", gestureT: t > 1800 ? t - 1800 : -1, aim: { x: 1, y: -0.2 } }) }),
    waving: base("waving", dur("waving")),
    pointing: { W, H, ms: 3600, frame: (t) => ({ state: "pointing", t: t % 1800, x: W / 2, y: floor, aim: t < 1800 ? { x: 0.9, y: -0.5 } : { x: -0.9, y: 0.2 } }) },
    sleeping: { W, H, ms: dur("yawn") + 3000, frame: (t) => (t < dur("yawn") ? { state: "yawn", t, x: W / 2, y: floor } : { state: "sleeping", t: t - dur("yawn"), clock: t, x: W / 2, y: floor }) },
    wake: base("wake", dur("wake") + 400),
    happy: base("happy", dur("happy")),
    worried: base("worried", dur("worried")),
    surprised: base("surprised", dur("surprised") + 300),
    sorry: base("sorry", dur("sorry")),
    excited: base("excited", dur("excited")),
    dizzy: base("dizzy", dur("dizzy")),
    annoyed: base("annoyed", dur("annoyed")),
    poke: { W, H, ms: 2100, frame: (t) => ({ state: "poke", t: t % 700, x: W / 2, y: floor }) },
    pet: base("pet", 3000),
    watch: base("watch", 3000, { fn: (t) => ({ look: { x: 0, y: 1 } }) }),
    moving: { W: 112, H, ms: 3200, frame: (t) => ({ state: "moving", t, x: 18 + (t / 3200) * 76, y: floor, vx: 60, facing: 1 }) },
    drag: { W, H, ms: 3000, frame: (t) => ({ state: "drag", t, x: W / 2 + Math.round(Math.sin(t / 400) * 10), y: 38, vx: Math.cos(t / 400) * 600 }) },
    drop: { W, H, ms: 1600, frame: (t) => {
      const fall = 600;
      if (t < fall) return { state: "drag", t, x: W / 2, y: Math.round(20 + (t / fall) ** 2 * (floor - 20)), vx: 0 };
      return { state: "drop", t: t - fall, x: W / 2, y: floor };
    } },
  };
  // Thrown: real physics bouncing off the clip's edges.
  const W2 = 120;
  const frames = [];
  const b = { x: 24, y: 34, vx: 1500, vy: -1100 };
  const half = char.box.w / 2;
  let state = "thrown";
  let landedAt = 0;
  for (let t = 0; t < 3600; t += 1000 / 24) {
    if (state === "thrown") {
      const r = step(b, 1 / 24, { left: 0, right: W2, top: 0, floor }, half, char.box.h);
      if (r.settled) {
        state = "drop";
        landedAt = t;
      }
    }
    frames.push({ state, t: state === "drop" ? t - landedAt : t, x: Math.round(b.x), y: Math.round(b.y), vx: b.vx });
  }
  list.thrown = { W: W2, H, ms: 3600, frame: (t) => {
    const f = frames[Math.min(frames.length - 1, Math.floor(t / (1000 / 24)))];
    return f.state === "drop" && f.t > dur("drop") ? { ...f, state: "idle" } : f;
  } };
  for (const r of ["rare1", "rare2", "rare3"]) list[r] = base(r, dur(r));
  return list;
}

function render(clip, fps) {
  const n = Math.max(1, Math.round((clip.ms / 1000) * fps));
  const W = clip.W * SCALE;
  const H = clip.H * SCALE;
  const frameBytes = W * H * 4;
  const all = Buffer.alloc(frameBytes * n);
  const buf = new PixelBuffer(STAGE, STAGE);
  for (let k = 0; k < n; k++) {
    const tMs = (k * 1000) / fps;
    const f = clip.frame(tMs);
    const pose = char.rig({
      state: f.state, t: f.t, clock: f.clock ?? tMs + 900, level: f.level ?? 0, look: f.look ?? { x: 0, y: 0 }, aim: f.aim ?? { x: 1, y: -0.3 },
      vx: f.vx ?? 0, vy: 0, facing: f.facing ?? 1, mood: f.mood ?? "neutral", gestureT: f.gestureT ?? -1, gesture: f.gesture ?? "none", grounded: true,
      emo: f.emo ?? null, emoK: f.emoK ?? 0,
    });
    compose(buf, pose);
    const base = k * frameBytes;
    for (let i = 0; i < W * H; i++) {
      all[base + i * 4] = BG[0];
      all[base + i * 4 + 1] = BG[1];
      all[base + i * 4 + 2] = BG[2];
      all[base + i * 4 + 3] = 255;
    }
    // A faint floor line so landings read.
    const fy = (clip.H - 6) * SCALE;
    for (let x = 0; x < W; x++) for (let d = 0; d < SCALE; d++) {
      const i = base + ((fy + d) * W + x) * 4;
      all[i] = 0x2a; all[i + 1] = 0x2d; all[i + 2] = 0x35;
    }
    const ox = Math.round(f.x) - ANCHOR.x;
    const oy = Math.round(f.y) - ANCHOR.y;
    for (let y = 0; y < STAGE; y++)
      for (let x = 0; x < STAGE; x++) {
        const c = buf.px[y * STAGE + x];
        const a = c >>> 24;
        if (!a) continue;
        const cx = ox + x;
        const cy = oy + y;
        if (cx < 0 || cy < 0 || cx >= clip.W || cy >= clip.H) continue;
        const t = a / 255;
        for (let dy = 0; dy < SCALE; dy++)
          for (let dx = 0; dx < SCALE; dx++) {
            const i = base + (((cy * SCALE + dy) * W) + cx * SCALE + dx) * 4;
            all[i] = Math.round((c & 255) * t + all[i] * (1 - t));
            all[i + 1] = Math.round(((c >>> 8) & 255) * t + all[i + 1] * (1 - t));
            all[i + 2] = Math.round(((c >>> 16) & 255) * t + all[i + 2] * (1 - t));
          }
      }
  }
  return { all, W, H, n };
}

function toGif(file, r, fps) {
  const res = spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${r.W}x${r.H}`, "-r", String(fps), "-i", "-", "-vf", "split[a][b];[a]palettegen=reserve_transparent=0:stats_mode=full[p];[b][p]paletteuse=dither=none", "-loop", "0", file], { input: r.all, maxBuffer: 1 << 30 });
  if (res.status !== 0) throw new Error(`ffmpeg failed for ${file}: ${res.stderr}`);
}

function sheet(file, r, cols = 8) {
  // Every few frames side by side, for a quick look.
  const pick = Math.max(1, Math.floor(r.n / cols));
  const take = [];
  for (let k = 0; k < r.n && take.length < cols; k += pick) take.push(k);
  const W = r.W * take.length;
  const img = Buffer.alloc(W * r.H * 4);
  take.forEach((k, j) => {
    for (let y = 0; y < r.H; y++) r.all.copy(img, (y * W + j * r.W) * 4, k * r.W * r.H * 4 + y * r.W * 4, k * r.W * r.H * 4 + (y + 1) * r.W * 4);
  });
  const res = spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${W}x${r.H}`, "-i", "-", "-frames:v", "1", file], { input: img, maxBuffer: 1 << 30 });
  if (res.status !== 0) throw new Error(`ffmpeg sheet failed: ${res.stderr}`);
}

/** Several clips' sheets stacked into one picture (a mood's four clips), each row 8 frames, padded to the widest. */
function stackSheets(file, rows, cols = 8) {
  const strips = rows.map((r) => {
    const pick = Math.max(1, Math.floor(r.n / cols));
    const take = [];
    for (let k = 0; k < r.n && take.length < cols; k += pick) take.push(k);
    return { r, take, w: r.W * take.length };
  });
  const W = Math.max(...strips.map((s) => s.w));
  const H = strips.reduce((n, s) => n + s.r.H, 0);
  const img = Buffer.alloc(W * H * 4);
  let y0 = 0;
  for (const { r, take } of strips) {
    take.forEach((k, j) => {
      for (let y = 0; y < r.H; y++) r.all.copy(img, ((y0 + y) * W + j * r.W) * 4, k * r.W * r.H * 4 + y * r.W * 4, k * r.W * r.H * 4 + (y + 1) * r.W * 4);
    });
    y0 += r.H;
  }
  const res = spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${W}x${H}`, "-i", "-", "-frames:v", "1", file], { input: img, maxBuffer: 1 << 30 });
  if (res.status !== 0) throw new Error(`ffmpeg sheet failed: ${res.stderr}`);
}

const only = flags.find((f) => f.startsWith("--only="))?.slice(7).split(",");
const made = [];
const moodRows = {};
for (const [name, clip] of Object.entries(EMO ? emoClips() : NEW ? newClips() : clips())) {
  if (only && !only.some((o) => name === o || name.startsWith(`${o}-`))) continue;
  const r12 = render(clip, 12);
  toGif(join(out, `${name}.gif`), r12, 12);
  const mood = EMO && name.includes("-") ? name.split("-")[0] : null;
  if (mood) (moodRows[mood] ??= []).push(r12);
  else if (flags.includes("--sheet")) sheet(join(outRoot, "_sheets", `${id}${SUFFIX}-${name}.png`), r12);
  if ((NEW ? ["typing", "robodance"] : ["idle", "talking", "moving"]).includes(name)) toGif(join(out, `${name}-24fps.gif`), render(clip, 24), 24);
  made.push(name);
}
if (flags.includes("--sheet")) for (const [mood, rows] of Object.entries(moodRows)) stackSheets(join(outRoot, "_sheets", `${id}${SUFFIX}-${mood}.png`), rows);
writeFileSync(join(out, "_list.txt"), made.join("\n") + "\n");
console.log(`${id}: ${made.length} animations → ${out}`);
