// Soundtrack for one README video: 120 BPM, A minor (Am F C G), everything on one beat grid from frame 0.
// Plucks on each stamped line, a soft whoosh into every cut, kick/bass/pad from the first cut, a bell when
// the logo lands, fade over the last second. Effects are pitched to the key and sit under the music.
const fs = require("fs");
const name = process.argv[2];
const cfg = require("./videos.cjs")[name];
const DUR = cfg.dur, POLISHED = !!cfg.polished, CUTS = cfg.scenes.map((s) => s.t0).filter((t) => t > 0);
const END = cfg.scenes[cfg.scenes.length - 1].t0, first = CUTS[0];
const SR = 44100, N = Math.round(SR * DUR), B = 0.5;
const L = new Float32Array(N), R = new Float32Array(N);
const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);
let seed = 7;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;
function add(t0, len, fn, gain = 1, pan = 0) {
  const s0 = Math.floor(t0 * SR), n = Math.floor(len * SR);
  const gl = gain * Math.cos((pan + 1) * Math.PI / 4), gr = gain * Math.sin((pan + 1) * Math.PI / 4);
  for (let i = 0; i < n && s0 + i < N; i++) { if (s0 + i < 0) continue; const v = fn(i / SR); L[s0 + i] += v * gl; R[s0 + i] += v * gr; }
}
const env = (t, a, d, len) => (t < a ? t / a : Math.exp(-(t - a) / d)) * (t > len - 0.02 ? Math.max(0, (len - t) / 0.02) : 1);
const kick = (t0, g = 0.9) => add(t0, 0.35, (t) => Math.sin(2 * Math.PI * (45 * t + 90 * (1 - Math.exp(-t * 30)) / 30)) * Math.exp(-t * 9), g);
const hat = (t0, g = 0.09, pan = 0.3) => { let lp = 0; add(t0, 0.06, (t) => { const n = rnd(); const hp = n - lp; lp = n; return hp * Math.exp(-t * 70); }, g, pan); };
const pluck = (t0, m, len = 0.45, g = 0.22, pan = 0) => { const f = midi(m); add(t0, len, (t) => env(t, 0.004, 0.16, len) * (Math.sin(2 * Math.PI * f * t) + 0.45 * Math.sin(4 * Math.PI * f * t) * Math.exp(-t * 8) + 0.2 * Math.sin(6 * Math.PI * f * t) * Math.exp(-t * 14)), g, pan); };
const bell = (t0, m, g = 0.16) => { const f = midi(m); add(t0, 2.4, (t) => Math.exp(-t * 2.2) * (Math.sin(2 * Math.PI * f * t) + 0.35 * Math.sin(2 * Math.PI * f * 2.76 * t) * Math.exp(-t * 4)), g, 0); };
const bass = (t0, m, len = 0.24, g = 0.32) => { const f = midi(m); add(t0, len, (t) => { const e = env(t, 0.006, 0.12, len); const saw = 2 * ((f * t) % 1) - 1; return e * (0.75 * Math.sin(2 * Math.PI * f * t) + 0.25 * saw * Math.exp(-t * 18)); }, g); };
const pad = (t0, notes, len, g = 0.055) => notes.forEach((m, k) => { const f = midi(m); add(t0, len, (t) => { const a = Math.min(1, t / 0.35) * Math.min(1, (len - t) / 0.4); return a * (Math.sin(2 * Math.PI * f * t) + Math.sin(2 * Math.PI * f * 1.003 * t + 1) * 0.8 + Math.sin(2 * Math.PI * f * 2 * t) * 0.15); }, g, (k - 1) * 0.35); });
const whoosh = (t0, len, g = 0.12, up = true) => { let lp = 0; add(t0, len, (t) => { const x = t / len; const cut = up ? 0.02 + 0.25 * x : 0.27 - 0.25 * x; lp += cut * (rnd() - lp); return lp * Math.sin(Math.PI * x) * 2.2; }, g, 0); };

const CHORDS = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];
const ROOTS = [45, 41, 48, 43];
const hook = cfg.scenes[0];
if (hook.kind === "stamps") {
  const notes = [[69, 76], [72, 79], [76, 84], [79, 88]];
  hook.at.forEach((a, i) => { pluck(a, notes[i][0], 0.6, 0.22, -0.2); pluck(a, notes[i][1], 0.6, 0.12, 0.2); });
  pad(hook.finalAt, [57, 64, 69], first - hook.finalAt + 0.1, 0.05);
  pluck(hook.finalAt, 81, 1.0, 0.14, 0);
  for (let k = 0; k < first / B; k++) hat(k * B + 0.25, 0.045, -0.2);
} else {
  [57, 64, 69, 72, 76, 79].forEach((m, i) => pluck(i * B * 0.5 + 0.1, m, 0.9, 0.12, i % 2 ? 0.3 : -0.3));
  pad(0, [57, 64, 69], first + 0.1, 0.045);
}
whoosh(first - 1, 1, 0.12, true);
for (let t = first; t < END; t += POLISHED ? 2 * B : B) kick(t, POLISHED ? 0.55 : 0.8);
if (!POLISHED) for (let t = first + 2; t < END; t += B / 2) hat(t, Math.round(t / (B / 2)) % 2 ? 0.075 : 0.035, 0.3);
for (let bar = 0; first + bar * 2 < END; bar++) {
  const t = first + bar * 2, c = bar % 4, len = Math.min(2.05, END - t + 0.3);
  pad(t, CHORDS[c], len, POLISHED ? 0.07 : 0.055);
  for (let e = 0; e < 8; e += POLISHED ? 2 : 1) if (t + e * 0.25 < END - 0.05) bass(t + e * 0.25, ROOTS[c] + (!POLISHED && e % 4 === 2 ? 12 : 0), POLISHED ? 0.45 : 0.22, POLISHED ? 0.26 : e % 2 ? 0.22 : 0.3);
}
const mStart = CUTS[1] || first;
for (let t = mStart; t < END; t += POLISHED ? B : B / 2) {
  const bar = Math.floor((t - first) / 2), c = bar % 4, step = Math.round((t - mStart) / (POLISHED ? B : B / 2)) % 4;
  const notes = CHORDS[c].map((m) => m + 12);
  pluck(t, [notes[0], notes[1], notes[2], notes[1]][step], POLISHED ? 0.6 : 0.3, POLISHED ? 0.06 : 0.065, 0.35);
}
CUTS.forEach((c, i) => { if (c !== first) whoosh(c - 0.5, 0.5, c === END ? 0.12 : 0.06, true); });
// Logo lands: a held A-minor-add9 pad and a bell (A5 + E6) as the ring rises, a soft fifth when OMNEX appears.
pad(END, [57, 64, 69, 71], DUR - END, 0.055);
kick(END, 0.6);
bell(END + 0.05, 81, 0.15); bell(END + 0.05, 88, 0.06);
pluck(END + 1.0, 76, 1.6, 0.1, 0.2);
const fadeFrom = (DUR - 1.2) * SR;
let peak = 0;
for (let i = 0; i < N; i++) {
  const f = i > fadeFrom ? Math.max(0, 1 - (i - fadeFrom) / (SR * 1.2)) : 1;
  L[i] = Math.tanh(L[i] * 1.1) * f; R[i] = Math.tanh(R[i] * 1.1) * f;
  peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
}
const norm = 0.89 / (peak || 1);
const buf = Buffer.alloc(44 + N * 4);
buf.write("RIFF", 0); buf.writeUInt32LE(36 + N * 4, 4); buf.write("WAVE", 8); buf.write("fmt ", 12);
buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22); buf.writeUInt32LE(SR, 24);
buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write("data", 36); buf.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N; i++) { buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i] * norm)) * 32767), 44 + i * 4); buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i] * norm)) * 32767), 46 + i * 4); }
fs.writeFileSync(__dirname + `/music-${name}.wav`, buf);
console.log(`music-${name}.wav`, DUR + "s", "peak", peak.toFixed(2));
