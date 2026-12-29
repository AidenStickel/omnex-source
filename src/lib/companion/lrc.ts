// Lyrics and captions in the companion's bubble, the pure timing part: LRC lyrics (from LRCLIB) parsed into timed
// lines, the current line and word for a playback position, the karaoke line and scrolling lines, how open his
// mouth is while he sings along, song names cleaned from video titles, and caption text wrapped into short lines.
// Tests: tests/ui/companionLyrics.test.mjs.
import { tune, tuneDefault } from "./tune.ts";

export interface LrcWord { t: number; w: string }
export interface LrcLine {
  /** Start, ms from the song's start. */
  t: number;
  text: string;
  /** Enhanced LRC word times (<mm:ss.xx>word), when the file has them. */
  words?: LrcWord[];
}
export interface TimedWord { w: string; start: number; end: number }

/** The longest a sung word takes when the file has no word times (a slow line still finishes in time). The built-in
 *  value; the code reads "lyrics.wordMs" (Tune everything). */
export const WORD_MS = tuneDefault("lyrics.wordMs");
const WORD_STAMP = /<(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?>/g;

const ms = (m: string, s: string, frac = "") => (Number(m) * 60 + Number(s)) * 1000 + (frac ? Math.round(Number(`0.${frac}`) * 1000) : 0);

/** Every timed line of an LRC file, sorted by time. A line with several stamps appears once for each. */
export function parseLrc(src: string): LrcLine[] {
  const out: LrcLine[] = [];
  let offset = 0;
  for (const raw of src.replace(/\r\n?/g, "\n").split("\n")) {
    const off = /^\[offset:\s*([+-]?\d+)\s*\]/i.exec(raw.trim());
    if (off) {
      offset = Number(off[1]);
      continue;
    }
    const stamps: number[] = [];
    let rest = raw;
    for (;;) {
      const m = /^\s*\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/.exec(rest);
      if (!m) break;
      stamps.push(ms(m[1], m[2], m[3]));
      rest = rest.slice(m[0].length);
    }
    if (!stamps.length) continue;
    const words: LrcWord[] = [];
    if (WORD_STAMP.test(rest)) {
      WORD_STAMP.lastIndex = 0;
      const parts = rest.split(WORD_STAMP);
      // split() with 3 groups: [before, m, s, frac, text, m, s, frac, text…]
      for (let k = 1; k + 3 < parts.length; k += 4) {
        const w = (parts[k + 3] ?? "").trim();
        if (w) for (const one of w.split(/\s+/)) words.push({ t: ms(parts[k], parts[k + 1], parts[k + 2]) - offset, w: one });
      }
      rest = rest.replace(WORD_STAMP, "");
    }
    const text = rest.replace(/\s+/g, " ").trim();
    for (const t of stamps) out.push(words.length ? { t: t - offset, text, words: words.map((w) => ({ ...w, t: w.t + (t - stamps[0]) })) } : { t: t - offset, text });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** The lyrics clock: the playback position moved by the owner's timing offset ("lyrics.offsetMs", Tune everything;
 *  plus shows each line sooner, minus later). Every lyric lookup (line, word, mouth) runs on this clock. */
export const lyricClock = (pos: number, offset: number = tune("lyrics.offsetMs")) => pos + offset;

/** Index of the line playing at `pos` ms (-1 before the first). */
export function lineAt(lines: LrcLine[], pos: number): number {
  let lo = 0;
  let hi = lines.length - 1;
  let at = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].t <= pos) {
      at = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return at;
}

/** When each word of line `i` is sung: the file's word times, else spread by word length at a sung pace. */
export function lineWords(lines: LrcLine[], i: number): TimedWord[] {
  const l = lines[i];
  if (!l || !l.text) return [];
  const nextT = lines[i + 1]?.t;
  const wordMs = tune("lyrics.wordMs");
  if (l.words?.length) {
    return l.words.map((w, k) => {
      const end = l.words?.[k + 1]?.t ?? Math.min(nextT ?? w.t + wordMs * 2, w.t + wordMs * 2);
      return { w: w.w, start: w.t, end: Math.max(w.t + 60, end) };
    });
  }
  const words = l.text.split(/\s+/);
  const weight = words.map((w) => Math.max(2, w.replace(/[^\p{L}\p{N}]/gu, "").length));
  const total = weight.reduce((a, b) => a + b, 0);
  const span = Math.min(nextT === undefined ? Infinity : nextT - l.t, words.length * wordMs);
  const out: TimedWord[] = [];
  let at = l.t;
  for (let k = 0; k < words.length; k++) {
    const d = (span * weight[k]) / total;
    out.push({ w: words[k], start: at, end: at + d });
    at += d;
  }
  return out;
}

/** The karaoke line: current line and its words, the word being sung (or the last one sung), and the next line. */
export function karaoke(lines: LrcLine[], pos: number): { line: string; words: string[]; lit: number; next: string } | null {
  const i = lineAt(lines, pos);
  if (i < 0) return null;
  const w = lineWords(lines, i);
  let lit = -1;
  for (let k = 0; k < w.length; k++) if (w[k].start <= pos) lit = k;
  return { line: lines[i].text, words: w.map((x) => x.w), lit, next: lines.slice(i + 1).find((x) => x.text)?.text ?? "" };
}

/** Scrolling lyrics: the last `n` sung lines up to `pos` (instrumental blanks left out). */
export function scrollAt(lines: LrcLine[], pos: number, n = 3): string[] {
  const i = lineAt(lines, pos);
  if (i < 0) return [];
  return lines.slice(0, i + 1).filter((l) => l.text).slice(-n).map((l) => l.text);
}

/** How open his mouth is (0 closed … 1 wide) while he sings along: open on each word, shut between lines. Scaled by
 *  "lyrics.mouthScale" (Tune everything). */
export function mouthAt(lines: LrcLine[], pos: number): number {
  const w = lineWords(lines, lineAt(lines, pos)).find((x) => x.start <= pos && pos < x.end);
  if (!w) return 0;
  const q = (pos - w.start) / Math.max(1, w.end - w.start);
  const letters = w.w.replace(/[^\p{L}]/gu, "");
  const vowels = (letters.match(/[aeiouy]/gi) ?? []).length / Math.max(1, letters.length);
  return Math.max(0, Math.min(1, (0.25 + 0.7 * Math.sin(Math.PI * q)) * (0.75 + 0.5 * vowels) * tune("lyrics.mouthScale")));
}

const JUNK = /official|video|audio|lyric|visuali[sz]er|\bhd\b|\bhq\b|\b4k\b|remaster|feat\.?|\bft\.?\s|\blive\b|explicit|\bclean\b|\bm\/?v\b|color coded|karaoke/i;

/** The song and artist to look up from a media title: "Artist - Song (Official Video)" → Song by Artist. */
export function cleanTrack(title: string, artist: string): { title: string; artist: string } {
  let t = title.replace(/\s+[|•｜]\s+.*$/, "");
  t = t.replace(/[([【]([^)\]】]*)[)\]】]/g, (all, inner: string) => (JUNK.test(inner) ? "" : all));
  t = t.replace(/\s+(feat\.?|ft\.?)\s+.*$/i, "");
  let a = artist.replace(/\s*-\s*Topic$/i, "").replace(/VEVO$/i, "").trim();
  const dash = t.split(/\s+[-–—]\s+/);
  if (dash.length >= 2 && dash[0].trim() && dash.slice(1).join(" - ").trim()) {
    a = dash[0].trim();
    t = dash.slice(1).join(" - ");
  }
  return { title: t.replace(/["“”]/g, "").replace(/\s+/g, " ").trim(), artist: a };
}

/** Caption text as short lines (whole words, `max` characters), the last `n` of them. */
export function captionLines(text: string, max = 40, n = 3): string[] {
  const out: string[] = [];
  let cur = "";
  for (const w of text.split(/\s+/).filter(Boolean)) {
    if (cur && cur.length + 1 + w.length > max) {
      out.push(cur);
      cur = w;
    } else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur) out.push(cur);
  return out.slice(-n);
}
