// node reel-music.cjs <id> — soundtrack for one reel, built on the reel's own beat grid from frame 0.
// Styles: hype (128 BPM four-on-the-floor), calm (90 BPM soft pads), pro (100 BPM clean keys + shaker),
// trailer (70 BPM drones + a big hit on every cut). A minor (Am F C G) for all; cuts land on bar or beat lines.
const fs = require("fs");
const id = process.argv[2];
const tl = JSON.parse(fs.readFileSync(`${__dirname}/timeline-${id}.json`, "utf8"));
const DUR = tl.dur, B = 60 / tl.bpm, ST = tl.style, CUTS = tl.scenes.map((s) => s.t0).filter((t) => t > 0);
const END = tl.scenes[tl.scenes.length - 1].t0, first = CUTS[0];
const SR = 44100, N = Math.round(SR * DUR);
const L = new Float32Array(N), R = new Float32Array(N);
const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);
let seed = 11;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;
function add(t0, len, fn, gain = 1, pan = 0) {
  const s0 = Math.floor(t0 * SR), n = Math.floor(len * SR);
  const gl = gain * Math.cos((pan + 1) * Math.PI / 4), gr = gain * Math.sin((pan + 1) * Math.PI / 4);
  for (let i = 0; i < n && s0 + i < N; i++) { if (s0 + i < 0) continue; const v = fn(i / SR); L[s0 + i] += v * gl; R[s0 + i] += v * gr; }
}
const env = (t, a, d, len) => (t < a ? t / a : Math.exp(-(t - a) / d)) * (t > len - 0.02 ? Math.max(0, (len - t) / 0.02) : 1);
const kick = (t0, g = 0.9) => add(t0, 0.35, (t) => Math.sin(2 * Math.PI * (45 * t + 90 * (1 - Math.exp(-t * 30)) / 30)) * Math.exp(-t * 9), g);
const noise = (t0, len, dec, g, pan = 0, hp = true) => { let lp = 0; add(t0, len, (t) => { const n = rnd(); const o = hp ? n - lp : lp; lp += 0.3 * (n - lp); return o * Math.exp(-t * dec); }, g, pan); };
const hat = (t0, g = 0.08, pan = 0.3) => noise(t0, 0.06, 70, g, pan);
const clap = (t0, g = 0.16) => { noise(t0, 0.18, 22, g, -0.1); noise(t0 + 0.012, 0.15, 26, g * 0.6, 0.1); };
const pluck = (t0, m, len = 0.45, g = 0.2, pan = 0) => { const f = midi(m); add(t0, len, (t) => env(t, 0.004, 0.16, len) * (Math.sin(2 * Math.PI * f * t) + 0.45 * Math.sin(4 * Math.PI * f * t) * Math.exp(-t * 8) + 0.2 * Math.sin(6 * Math.PI * f * t) * Math.exp(-t * 14)), g, pan); };
const keys = (t0, m, len, g = 0.12, pan = 0) => { const f = midi(m); add(t0, len, (t) => env(t, 0.006, 0.6, len) * (Math.sin(2 * Math.PI * f * t) + 0.3 * Math.sin(4 * Math.PI * f * t) * Math.exp(-t * 3) + 0.12 * Math.sin(6 * Math.PI * f * t) * Math.exp(-t * 6)), g, pan); };
const bell = (t0, m, g = 0.15) => { const f = midi(m); add(t0, 2.6, (t) => Math.exp(-t * 2.1) * (Math.sin(2 * Math.PI * f * t) + 0.35 * Math.sin(2 * Math.PI * f * 2.76 * t) * Math.exp(-t * 4)), g); };
const bass = (t0, m, len = 0.24, g = 0.3) => { const f = midi(m); add(t0, len, (t) => { const e = env(t, 0.006, 0.12, len); const saw = 2 * ((f * t) % 1) - 1; return e * (0.75 * Math.sin(2 * Math.PI * f * t) + 0.25 * saw * Math.exp(-t * 18)); }, g); };
const pad = (t0, notes, len, g = 0.05) => notes.forEach((m, k) => { const f = midi(m); add(t0, len, (t) => { const a = Math.min(1, t / 0.4) * Math.min(1, (len - t) / 0.5); return a * (Math.sin(2 * Math.PI * f * t) + Math.sin(2 * Math.PI * f * 1.003 * t + 1) * 0.8 + Math.sin(2 * Math.PI * f * 2 * t) * 0.15); }, g, (k - 1) * 0.35); });
const whoosh = (t0, len, g = 0.1) => { let lp = 0; add(t0, len, (t) => { const x = t / len; lp += (0.02 + 0.25 * x) * (rnd() - lp); return lp * Math.sin(Math.PI * x) * 2.2; }, g); };
const boom = (t0, g = 0.9) => { add(t0, 2.2, (t) => Math.sin(2 * Math.PI * (32 * t + 60 * (1 - Math.exp(-t * 6)) / 6)) * Math.exp(-t * 1.6), g); noise(t0, 0.9, 5, g * 0.25, 0, false); };
const drone = (t0, len, root, g = 0.06) => [root, root + 7, root + 12].forEach((m, k) => { const f = midi(m); add(t0, len, (t) => { const a = Math.min(1, t / 1.5) * Math.min(1, (len - t) / 1.0); return a * (Math.sin(2 * Math.PI * f * t) + 0.5 * Math.sin(2 * Math.PI * f * 1.004 * t)) * (0.8 + 0.2 * Math.sin(t * 0.7 + k)); }, g, (k - 1) * 0.4); });

const CH = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]], RT = [45, 41, 48, 43];
const BAR = 4 * B;
const chordAt = (t) => Math.floor(t / BAR) % 4;

if (ST === "hype") {
  // hook: a stab for each tab chip, then the drop at the first cut
  [0.15, 0.37, 0.59, 0.81, 1.03].forEach((t, i) => pluck(t, [69, 72, 76, 79, 81][i], 0.35, 0.16, i % 2 ? 0.3 : -0.3));
  for (let t = 0; t < first; t += B / 2) hat(t + B / 4, 0.04, -0.2);
  whoosh(first - 1.2, 1.2, 0.14);
  for (let t = first; t < END; t += B) { kick(t, 0.85); if (Math.round((t - first) / B) % 2 === 1) clap(t, 0.13); }
  for (let t = first; t < END; t += B / 4) hat(t, Math.round(t / (B / 4)) % 2 ? 0.07 : 0.03, 0.3);
  for (let t = first; t < END - 0.05; t += B / 2) { const c = chordAt(t - first); bass(t + B / 4, RT[c] + 12 * (Math.round(t / (B / 2)) % 4 === 3), 0.2, 0.26); }
  for (let t = first; t < END; t += BAR) pad(t, CH[chordAt(t - first)], Math.min(BAR + 0.05, END - t + 0.3), 0.045);
  for (let t = first + BAR; t < END; t += B / 2) { const c = chordAt(t - first), n = CH[c].map((m) => m + 12), s = Math.round((t - first) / (B / 2)) % 4; pluck(t, [n[0], n[2], n[1], n[2]][s], 0.25, 0.06, 0.35); }
} else if (ST === "calm") {
  [57, 64, 69, 72, 76].forEach((m, i) => pluck(0.2 + i * B * 0.5, m, 1.2, 0.1, i % 2 ? 0.3 : -0.3));
  pad(0, [57, 64, 69], first + 0.2, 0.05);
  for (let t = first; t < END; t += 2 * B) kick(t, 0.4);
  for (let t = first; t < END; t += BAR) { const c = chordAt(t - first); pad(t, CH[c], Math.min(BAR + 0.1, END - t + 0.4), 0.065); bass(t, RT[c], BAR * 0.9, 0.18); }
  for (let t = first; t < END; t += B / 2) { const c = chordAt(t - first), n = CH[c].map((m) => m + 12), s = Math.round((t - first) / (B / 2)) % 4; pluck(t, [n[0], n[1], n[2], n[1]][s], 0.9, 0.05, 0.35); }
} else if (ST === "pro") {
  pad(0, [57, 64, 69], first + 0.2, 0.04);
  keys(0.05, 69, 1.6, 0.1); keys(0.05, 64, 1.6, 0.08, -0.2);
  for (let t = 0; t < END; t += 2 * B) kick(t, t < first ? 0.3 : 0.5);
  for (let t = first; t < END; t += B / 2) hat(t, Math.round(t / (B / 2)) % 2 ? 0.05 : 0.025, 0.25);
  for (let t = first; t < END; t += BAR) { const c = chordAt(t - first); CH[c].forEach((m, k) => keys(t, m + 12, BAR * 0.95, 0.07, (k - 1) * 0.3)); CH[c].forEach((m, k) => keys(t + 2 * B, m + 12, BAR * 0.45, 0.045, (k - 1) * 0.3)); pad(t, CH[c], Math.min(BAR + 0.1, END - t + 0.3), 0.035); for (let e = 0; e < 4; e++) bass(t + e * B, RT[c], B * 0.8, 0.2); }
} else if (ST === "trailer") {
  drone(0, END + 0.6, 33, 0.07);
  tl.scenes.forEach((s) => { if (s.kind === "stamps") { const n = s.lines.length, step = (s.voDur * 0.92) / n; s.lines.forEach((_, i) => boom(s.voAt + i * step - 0.05, i === n - 1 ? 0.75 : 0.5)); } });
  CUTS.forEach((c) => { if (c !== END) { boom(c, 0.7); whoosh(c - 1.0, 1.0, 0.08); } });
  for (let t = CUTS[1] || first; t < END; t += BAR) pad(t, CH[chordAt(t)].map((m) => m - 12), Math.min(BAR + 0.1, END - t + 0.3), 0.045);
  for (let t = END - 2 * BAR; t < END; t += B / 2) hat(t, 0.02 + 0.06 * ((t - (END - 2 * BAR)) / (2 * BAR)), 0.2);
  whoosh(END - 2, 2, 0.16);
}
// Logo lands
kick(END, 0.6); if (ST === "trailer") boom(END, 1.0);
pad(END, [57, 64, 69, 71], DUR - END, 0.055);
bell(END + 0.05, 81, 0.14); bell(END + 0.05, 88, 0.05);
pluck(END + 0.75, 76, 1.8, 0.09, 0.2);
// master
const fadeFrom = (DUR - 1.4) * SR;
let peak = 0;
for (let i = 0; i < N; i++) { const f = i > fadeFrom ? Math.max(0, 1 - (i - fadeFrom) / (SR * 1.4)) : 1; L[i] = Math.tanh(L[i] * 1.1) * f; R[i] = Math.tanh(R[i] * 1.1) * f; peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i])); }
const norm = 0.89 / (peak || 1), buf = Buffer.alloc(44 + N * 4);
buf.write("RIFF", 0); buf.writeUInt32LE(36 + N * 4, 4); buf.write("WAVE", 8); buf.write("fmt ", 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22); buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write("data", 36); buf.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N; i++) { buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i] * norm)) * 32767), 44 + i * 4); buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i] * norm)) * 32767), 46 + i * 4); }
fs.writeFileSync(`${__dirname}/music-${id}.wav`, buf);
console.log(`music-${id}.wav`, DUR.toFixed(2) + "s");
