// Phone companion (row 9 of docs/superpowers/specs/2026-12-26-camera-companion-next.md): renders CRT Bot's real
// pixel frames with the PC's own sprite engine (src/lib/companion, the same rig, palette and moods; no new art) into
// assets the Flutter app draws:
//   mobile/assets/companion/crt_frames.json   every clip the phone plays, 12 fps, palette-indexed and run-length coded
//   mobile/android/app/src/main/res/drawable-nodpi/crt_<name>.png   one still per mood for the home-screen widget
// Usage: node scripts/companion-phone-frames.mjs [--check]
//   --check only renders and compares with the files on disk (exit 1 when they are out of date), for CI or a hook.
// Format (mobile/lib/companion/sprite.dart reads it): { v, w, h, fps, alphabet, palette: ["#rrggbbaa"…],
//   frames: [rle…], clips: { name: { loop, f: [frame index…] } } }. A frame is runs of "<color><length>" in row order
//   (one alphabet character each; color 0 = clear, a run is 1..alphabet length), so identical frames are stored once.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync, crc32 } from "node:zlib";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CHECK = process.argv.includes("--check");
const { CHARACTERS } = await import("../src/lib/companion/characters.ts");
const { PixelBuffer, compose, STAGE } = await import("../src/lib/companion/pixels.ts");
const { SPECS } = await import("../src/lib/companion/state.ts");
const { EMOTIONS } = await import("../src/lib/companion/emotions.ts");

const char = CHARACTERS.crt;
const FPS = 12;
/** Printable ASCII without quote and backslash, so the JSON strings need no escapes. */
const ALPHABET = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).filter((c) => c !== '"' && c !== "\\").join("");
const dur = (s) => char.durations?.[s] ?? SPECS[s]?.dur ?? 2000;

/** The clips: [name, state, ms, loop, extra inputs (or a function of t)]. */
function clipList() {
  const talk = (t) => ({ level: Math.max(0, Math.sin(t / 95) * 0.6 + Math.sin(t / 37) * 0.3 + 0.2) });
  const list = [
    ["idle", "idle", 4000, true],
    ["talking", "talking", 3000, true, talk],
    ["listening", "listening", 2400, true, (t) => ({ level: 0.25 + 0.6 * Math.abs(Math.sin(t / 230)) })],
    ["thinking", "thinking", 2400, true],
    ["sleeping", "sleeping", 2800, true],
    ["moving", "moving", 880, true, () => ({ vx: 60 })],
    ["watch", "watch", 2400, true, () => ({ look: { x: 0, y: 1 } })],
    ["typing", "typing", dur("typing"), true],
  ];
  // One-shots: the PC's states and moves the phone shows (greetings, pokes, game moves, cheers, rare idles).
  const once = ["waving", "pointing", "yawn", "wake", "happy", "worried", "surprised", "sorry", "excited", "dizzy", "annoyed", "poke", "pet",
    "rare1", "rare2", "rare3", "countdown", "rps_rock", "rps_paper", "rps_scissors", "windance", "soreloser", "tiegame", "simonpoint", "trophy",
    "thumbsup", "clap", "shrug", "salute", "victory", "facepalm", "hearteyes", "coffee", "reading", "juggle", "sit", "headphones", "robodance",
    "glitch", "boot"];
  for (const s of once) list.push([s, s, dur(s), false]);
  // The 29 moods: his idle in each mood (full strength) and its reaction.
  for (const emo of EMOTIONS) {
    list.push([`mood_${emo}`, "idle", 3000, true, () => ({ emo, emoK: 1 })]);
    list.push([`emo_${emo}`, `emo_${emo}`, dur(`emo_${emo}`), false]);
  }
  return list;
}

const buf = new PixelBuffer(STAGE, STAGE);
function frameAt(state, t, extra) {
  const e = typeof extra === "function" ? extra(t) : extra ?? {};
  const pose = char.rig({
    state, t, clock: t + 900, level: e.level ?? 0, look: e.look ?? { x: 0, y: 0 }, aim: { x: 1, y: -0.3 },
    vx: e.vx ?? 0, vy: 0, facing: 1, mood: "neutral", gestureT: -1, gesture: "none", grounded: true, emo: e.emo ?? null, emoK: e.emoK ?? 0,
  });
  compose(buf, pose);
  return Uint32Array.from(buf.px);
}

const hex = (c) => {
  const r = c & 255, g = (c >>> 8) & 255, b = (c >>> 16) & 255, a = c >>> 24;
  return "#" + [r, g, b, a].map((v) => v.toString(16).padStart(2, "0")).join("");
};

const palette = [0];
const paletteIx = new Map([[0, 0]]);
function encode(px) {
  let out = "";
  let i = 0;
  while (i < px.length) {
    const c = px[i] >>> 24 ? px[i] : 0;
    let n = 1;
    while (i + n < px.length && n < ALPHABET.length && ((px[i + n] >>> 24 ? px[i + n] : 0) === c)) n++;
    let ix = paletteIx.get(c);
    if (ix === undefined) {
      ix = palette.length;
      palette.push(c);
      paletteIx.set(c, ix);
      if (ix >= ALPHABET.length) throw new Error("More colors than the alphabet holds; use two characters per color.");
    }
    out += ALPHABET[ix] + ALPHABET[n - 1];
    i += n;
  }
  return out;
}

const frames = [];
const frameIx = new Map();
const clips = {};
const stills = {};
for (const [name, state, ms, loop, extra] of clipList()) {
  const n = Math.max(1, Math.round((ms / 1000) * FPS));
  const f = [];
  for (let k = 0; k < n; k++) {
    const px = frameAt(state, (k * 1000) / FPS, extra);
    const code = encode(px);
    let ix = frameIx.get(code);
    if (ix === undefined) {
      ix = frames.length;
      frames.push(code);
      frameIx.set(code, ix);
    }
    f.push(ix);
    if (k === 0) stills[name] = px;
  }
  clips[name] = { loop, f };
}

const json = JSON.stringify({ v: 1, w: STAGE, h: STAGE, fps: FPS, alphabet: ALPHABET, palette: palette.map((c) => (c ? hex(c) : "#00000000")), frames, clips });

// ---- widget stills: PNG, 4× scale, transparent ----
function png(px, scale) {
  const W = STAGE * scale;
  const raw = Buffer.alloc((W * 4 + 1) * W);
  for (let y = 0; y < W; y++) {
    raw[y * (W * 4 + 1)] = 0;
    for (let x = 0; x < W; x++) {
      const c = px[Math.floor(y / scale) * STAGE + Math.floor(x / scale)];
      const o = y * (W * 4 + 1) + 1 + x * 4;
      raw[o] = c & 255;
      raw[o + 1] = (c >>> 8) & 255;
      raw[o + 2] = (c >>> 16) & 255;
      raw[o + 3] = c >>> 24;
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(W, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

/** Widget stills: the plain states plus every mood's idle (mood_<emo> → crt_mood_<emo>.png). */
const STILLS = ["idle", "sleeping", "thinking", "talking", "happy", "worried", "sorry", "excited", "surprised", "waving", ...EMOTIONS.map((e) => `mood_${e}`)];
const outputs = [[join(ROOT, "mobile/assets/companion/crt_frames.json"), Buffer.from(json)]];
for (const s of STILLS) outputs.push([join(ROOT, `mobile/android/app/src/main/res/drawable-nodpi/crt_${s}.png`), png(stills[s], 4)]);

let stale = 0;
for (const [file, data] of outputs) {
  const same = existsSync(file) && readFileSync(file).equals(data);
  if (CHECK) {
    if (!same) {
      console.error(`out of date: ${file}`);
      stale++;
    }
    continue;
  }
  if (!same) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, data);
  }
}
console.log(`${Object.keys(clips).length} clips, ${frames.length} unique frames, ${palette.length} colors, ${(json.length / 1024).toFixed(0)} KB JSON, ${STILLS.length} widget stills`);
if (CHECK && stale) process.exit(1);
