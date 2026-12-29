// Live captions on recordings: the local hearing model hears a few seconds at a time; each piece becomes a
// caption with its start and end in the clip. Pure: tests/ui/camera.test.mjs.

export interface Cue {
  /** Seconds from the start of the clip. */
  start: number;
  end: number;
  text: string;
}

/** "00:01:02,345" (SRT time). */
export function srtTime(sec: number): string {
  const ms = Math.max(0, Math.round(sec * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const r = ms % 1000;
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${p(h)}:${p(m)}:${p(s)},${p(r, 3)}`;
}

/** Long captions split into lines of about `width` characters (at most two lines per cue on screen). */
export function wrap(text: string, width = 42): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    if (cur && (cur + " " + w).length > width) {
      lines.push(cur);
      cur = w;
    } else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur) lines.push(cur);
  return lines;
}

/** Empty, noise-only ("[BLANK_AUDIO]", "(music)") and repeated pieces are left out; cues never overlap. */
export function cleanCues(cues: Cue[]): Cue[] {
  const out: Cue[] = [];
  for (const c of [...cues].sort((a, b) => a.start - b.start)) {
    const text = c.text.replace(/\[[^\]]*\]|\([^)]*\)/g, "").replace(/\s+/g, " ").trim();
    if (!text || !/[\p{L}\p{N}]/u.test(text)) continue;
    const prev = out[out.length - 1];
    if (prev && prev.text === text) continue;
    const start = prev ? Math.max(c.start, prev.end) : c.start;
    out.push({ start, end: Math.max(start + 0.5, c.end), text });
  }
  return out;
}

/** The .srt file for the clip. */
export function toSrt(cues: Cue[]): string {
  return cleanCues(cues)
    .map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${wrap(c.text).join("\n")}\n`)
    .join("\n");
}

/** The caption to show at time `t` (burned in or on the preview), or "". */
export function captionAt(cues: Cue[], t: number): string {
  for (let i = cues.length - 1; i >= 0; i--) if (t >= cues[i].start && t <= cues[i].end + 1.5) return cues[i].text;
  return "";
}

/** Microphone samples at any rate → 16 kHz mono for the hearing model (averages each block). */
export function to16k(samples: Float32Array, rate: number): Float32Array {
  if (rate === 16000) return samples;
  const k = rate / 16000;
  const n = Math.floor(samples.length / k);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i * k);
    const b = Math.max(a + 1, Math.floor((i + 1) * k));
    let s = 0;
    for (let j = a; j < b && j < samples.length; j++) s += samples[j];
    out[i] = s / (b - a);
  }
  return out;
}

/** Loud enough to be worth sending to the hearing model (root mean square above `floor`). */
export function hasSpeech(samples: Float32Array, floor = 0.01): boolean {
  if (!samples.length) return false;
  let s = 0;
  for (const v of samples) s += v * v;
  return Math.sqrt(s / samples.length) > floor;
}
