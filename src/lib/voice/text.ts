// Voice control: text helpers with no AI and no browser APIs (tested in tests/ui/voiceText.test.mjs).
// Wake phrase matching is fuzzy because speech engines often misspell names ("Omnix", "omni x").

/** Lowercase, accents and punctuation out, single spaces. "Hey, OMNEX!" -> "hey omnex". */
export function normalize(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['\u2019`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Drops speech-engine markers such as [BLANK_AUDIO], (music) or *noise*. */
export function cleanTranscript(s: string): string {
  return s.replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*/g, " ").replace(/\s+/g, " ").trim();
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

/** 1 = same, 0 = nothing alike (edit distance over the longer length). */
export function similarity(a: string, b: string): number {
  const n = Math.max(a.length, b.length);
  return n === 0 ? 1 : 1 - levenshtein(a, b) / n;
}

const GREETINGS = new Set(["hey", "hi", "hello", "ok", "okay", "yo", "hay", "hei"]);
/** How close a heard name must be: short names exactly, longer ones may be off by a letter or two. */
const needed = (s: string) => (s.length <= 3 ? 1 : s.length <= 6 ? 0.8 : 0.75);
/** The wake phrase must start within the first few words (later it's ordinary talk). */
const START_WINDOW = 3;

export interface WakeMatch {
  matched: boolean;
  /** What was said after the wake phrase, original casing ("open Settings please."). */
  rest: string;
  score: number;
}

/** Fuzzy wake phrase check. "Hey Omnex, open settings" with "Hey Omnex" -> matched, rest "open settings". */
export function matchWake(transcript: string, phrase: string): WakeMatch {
  const none: WakeMatch = { matched: false, rest: "", score: 0 };
  const want = normalize(phrase).split(" ").filter(Boolean);
  if (!want.length) return none;
  // "Hey Omnex" -> name "omnex"; a phrase of greetings only ("hey") is its own name.
  const firstName = want.findIndex((w) => !GREETINGS.has(w));
  const full = want.join("");
  const name = firstName < 0 ? full : want.slice(firstName).join("");
  // Spoken words with where each came from, so the rest keeps its casing.
  const raw = cleanTranscript(transcript).split(/\s+/).filter(Boolean);
  const toks: { t: string; i: number }[] = [];
  raw.forEach((w, i) => normalize(w).split(" ").filter(Boolean).forEach((t) => toks.push({ t, i })));
  let best: { score: number; end: number } | null = null;
  for (let start = 0; start < Math.min(START_WINDOW, toks.length); start++) {
    for (let len = 1; len <= Math.min(want.length + 2, toks.length - start); len++) {
      const cand = toks.slice(start, start + len).map((x) => x.t).join("");
      let score = 0;
      const sFull = similarity(cand, full);
      if (sFull >= needed(full)) score = sFull;
      // The name alone ("Omnex, open notes") counts only near the start and when it's long enough.
      const sName = similarity(cand, name);
      if (name !== full && name.length >= 4 && start <= 1 && sName >= Math.min(1, needed(name) + 0.05)) score = Math.max(score, sName - 0.001);
      if (score > 0 && (!best || score > best.score)) best = { score, end: start + len };
    }
  }
  if (!best) return none;
  const next = toks[best.end];
  const rest = next ? raw.slice(next.i).join(" ").replace(/^[^\p{L}\p{N}]+/u, "") : "";
  return { matched: true, rest, score: best.score };
}

/** How well a title fits what was said (0..1): whole words, word starts ("tax" ~ "taxes") or near spellings. */
export function fitScore(label: string, query: string): number {
  return fit(label, query);
}

function fit(label: string, query: string): number {
  const l = normalize(label);
  const q = normalize(query);
  if (!q || !l) return 0;
  if (l === q) return 1;
  const lt = l.split(" ");
  const qt = q.split(" ");
  let sum = 0;
  for (const w of qt) {
    let b = 0;
    for (const x of lt) {
      if (x === w) b = 1;
      else if (Math.min(x.length, w.length) >= 3 && (x.startsWith(w) || w.startsWith(x))) b = Math.max(b, 0.85);
      else {
        const s = similarity(x, w);
        if (s >= 0.75) b = Math.max(b, s * 0.9);
      }
    }
    sum += b;
  }
  const words = sum / qt.length;
  return l.includes(q) ? Math.max(words, 0.9) : words;
}

/** The item whose label best fits the query, or null when nothing fits well enough. */
export function bestMatch<T>(items: T[], label: (t: T) => string, query: string, min = 0.5): T | null {
  let best: { item: T; s: number; len: number } | null = null;
  for (const item of items) {
    const l = label(item);
    const s = fit(l, query);
    if (s >= min && (!best || s > best.s || (s === best.s && l.length < best.len))) best = { item, s, len: l.length };
  }
  return best?.item ?? null;
}

/** Sentences for the natural voice, so the first words play while the rest is made. Long ones are cut
 *  at a comma or space, never mid-word. "3.5" stays whole (a split needs a space and a capital or digit). */
export function splitSentences(text: string, max = 220): string[] {
  const t = text.replace(/\s+/g, " ").trim();
  if (!t) return [];
  const out: string[] = [];
  for (let s of t.split(/(?<=[.!?…])\s+(?=["'“(\p{Lu}\p{N}])/u)) {
    while (s.length > max) {
      const head = s.slice(0, max + 1);
      let cut = head.lastIndexOf(", ");
      if (cut < max / 3) cut = head.lastIndexOf(" ");
      if (cut <= 0) cut = max;
      out.push(s.slice(0, cut + (s[cut] === "," ? 1 : 0)).trim());
      s = s.slice(cut + 1).trim();
    }
    if (s) out.push(s);
  }
  return out;
}

const NO = /\b(no|nope|cancel|stop|never ?mind|dont|do not|abort|negative)\b/;
const YES = /^(yes|yeah|yep|yup|sure|confirm|confirmed|do it|go ahead|ok|okay|affirmative|proceed|please do)\b/;

/** A spoken answer to "confirm or cancel?". */
export function confirmReply(text: string): "yes" | "no" | null {
  const t = normalize(cleanTranscript(text));
  if (!t) return null;
  if (NO.test(t)) return "no";
  if (YES.test(t)) return "yes";
  return null;
}

/** Starts the main voice's error for a line it hands to the quick voice (voice.rs QUICK_VOICE): a short line
 *  the reply cache doesn't have, or a take that failed the server's check (cut off, babble at the end). */
export const QUICK_VOICE_MARK = "[quick voice]";

/** True when a main-voice error asks for this line in the quick voice (Kokoro) instead. */
export function wantsQuickVoice(e: unknown): boolean {
  const msg = typeof e === "string" ? e : e instanceof Error ? e.message : String((e as { message?: unknown })?.message ?? e ?? "");
  return msg.includes(QUICK_VOICE_MARK);
}
