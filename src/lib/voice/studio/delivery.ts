// Voice Studio: how a line is delivered (tests: tests/ui/voiceStudioTakes.test.mjs).
// Emotion tags (Orpheus understands them), per-line sliders, direction notes ("angry, whispering") mapped to
// tags, settings and things the auto-check can measure, and Automatic (a natural delivery from the text).

export const EMOTION_TAGS = ["<laugh>", "<chuckle>", "<sigh>", "<cough>", "<sniffle>", "<groan>", "<yawn>", "<gasp>"] as const;
export type EmotionTag = (typeof EMOTION_TAGS)[number];
export type Engine = "orpheus" | "kokoro" | "chatterbox" | "elevenlabs";

export interface LineSettings {
  /** 0.7 … 1.3. */
  speed: number;
  /** Semitones, -6 … 6 (ffmpeg after the voice). */
  pitch: number;
  /** 0 calm … 1 intense: volume and, on Chatterbox, expressiveness. */
  energy: number;
  /** Seconds of silence before and after the line, 0 … 2. */
  pauseBefore: number;
  pauseAfter: number;
}

export const DEFAULT_LINE: LineSettings = { speed: 1, pitch: 0, energy: 0.5, pauseBefore: 0, pauseAfter: 0.25 };

/** What a take should sound like; checked by takes.ts. */
export interface Expect {
  loudness?: "quiet" | "loud";
  pace?: "slow" | "fast";
}

const LIMITS: Record<keyof LineSettings, [number, number]> = { speed: [0.7, 1.3], pitch: [-6, 6], energy: [0, 1], pauseBefore: [0, 2], pauseAfter: [0, 2] };

export function clampLine(s: Partial<LineSettings>): LineSettings {
  const out = { ...DEFAULT_LINE };
  for (const k of Object.keys(LIMITS) as (keyof LineSettings)[]) {
    const v = s[k];
    if (typeof v === "number" && Number.isFinite(v)) out[k] = Math.min(LIMITS[k][1], Math.max(LIMITS[k][0], v));
  }
  return out;
}

const isTag = (t: string): t is EmotionTag => (EMOTION_TAGS as readonly string[]).includes(t);
const tidy = (s: string) => s.replace(/\s+/g, " ").replace(/\s+([,.!?;:])/g, "$1").trim();

/** Puts a tag at the cursor with one space on each side. */
export function insertTag(text: string, tag: string, cursor: number): { text: string; cursor: number } {
  if (!isTag(tag)) return { text, cursor };
  const at = Math.max(0, Math.min(text.length, cursor));
  const before = text.slice(0, at).replace(/\s+$/, "");
  const after = text.slice(at).replace(/^\s+/, "");
  const left = before ? `${before} ${tag}` : tag;
  return { text: after ? `${left} ${after}` : left, cursor: after ? left.length + 1 : left.length };
}

/** The text an engine gets: Orpheus keeps its tags; *stage directions* and unknown tags go everywhere. */
export function prepareText(text: string, engine: Engine | string): string {
  let t = text.replace(/\*[^*\n]{1,60}\*/g, " ");
  t = t.replace(/<[^<>\n]{0,30}>/g, (m) => (engine === "orpheus" && isTag(m.toLowerCase()) ? m.toLowerCase() : " "));
  return tidy(t);
}

type DirRule = { re: RegExp; tag?: EmotionTag; set?: Partial<LineSettings>; expect?: Expect };
const DIRECTIONS: DirRule[] = [
  { re: /\b(angry|furious|mad|shout|shouting|yell|yelling|scream|screaming|rage)\b/, set: { energy: 0.9, speed: 1.05 }, expect: { loudness: "loud" } },
  { re: /\b(whisper|whispering|whispered|hushed|under (his|her|their) breath|quietly)\b/, set: { energy: 0.15, speed: 0.95 }, expect: { loudness: "quiet" } },
  { re: /\b(crying|tearful|sobbing)\b/, tag: "<sniffle>", set: { energy: 0.3, speed: 0.9 } },
  { re: /\b(sad|upset|gloomy|disappointed|resigned)\b/, tag: "<sigh>", set: { energy: 0.3, speed: 0.92 } },
  { re: /\b(laugh|laughing|laughs)\b/, tag: "<laugh>", set: { energy: 0.75 } },
  { re: /\b(amused|chuckling|chuckle|smirking|wry)\b/, tag: "<chuckle>", set: { energy: 0.6 } },
  { re: /\b(happy|cheerful|excited|thrilled|joyful|upbeat)\b/, set: { energy: 0.8, speed: 1.05 } },
  { re: /\b(tired|sleepy|exhausted|bored|yawning)\b/, tag: "<yawn>", set: { energy: 0.25, speed: 0.9 }, expect: { pace: "slow" } },
  { re: /\b(scared|afraid|nervous|panicked|frightened)\b/, set: { speed: 1.1, energy: 0.6 } },
  { re: /\b(surprised|shocked|startled|astonished)\b/, tag: "<gasp>", set: { energy: 0.7 } },
  { re: /\b(sick|ill|coughing)\b/, tag: "<cough>", set: { energy: 0.35 } },
  { re: /\b(annoyed|frustrated|irritated|groaning|fed up)\b/, tag: "<groan>", set: { energy: 0.6 } },
  { re: /\b(slow|slowly|drawn out|deliberate)\b/, set: { speed: 0.85 }, expect: { pace: "slow" } },
  { re: /\b(fast|quickly|rushed|hurried|rapid)\b/, set: { speed: 1.15 }, expect: { pace: "fast" } },
  { re: /\b(dramatic|dramatic pause|pause|hesitant|hesitating)\b/, set: { pauseBefore: 0.6 } },
  { re: /\b(calm|gentle|soft|soothing)\b/, set: { energy: 0.3 } },
];

export interface Delivery {
  text: string;
  settings: LineSettings;
  expect: Expect;
  matched: string[];
}

/** A direction note → tags in the text, settings and expectations. Unknown words change nothing. */
export function applyDirection(text: string, note: string | undefined, base: LineSettings): Delivery {
  const low = ` ${(note ?? "").toLowerCase()} `;
  let out = text.trim();
  const settings = { ...base };
  const expect: Expect = {};
  const matched: string[] = [];
  // Several notes ("laughing, angry"): the strongest energy and speed change wins, the longest pause.
  const touched = new Set<keyof LineSettings>();
  const stronger = (k: keyof LineSettings, v: number) => {
    const mid = k === "speed" ? 1 : k === "energy" ? 0.5 : 0;
    if (!touched.has(k) || Math.abs(v - mid) > Math.abs(settings[k] - mid)) settings[k] = v;
    touched.add(k);
  };
  for (const r of DIRECTIONS) {
    const m = r.re.exec(low);
    if (!m) continue;
    matched.push(m[0].trim());
    for (const [k, v] of Object.entries(r.set ?? {}) as [keyof LineSettings, number][]) stronger(k, v);
    Object.assign(expect, r.expect ?? {});
    if (r.tag && !out.toLowerCase().includes(r.tag)) out = `${r.tag} ${out}`;
  }
  return { text: tidy(out), settings: clampLine(settings), expect, matched };
}

/** Automatic: reads the line itself (laughter words, sighs, ellipses, shouting) and picks a delivery. */
export function autoDelivery(text: string): Delivery & { reasons: string[] } {
  let t = text.trim();
  const settings = { ...DEFAULT_LINE };
  const expect: Expect = {};
  const reasons: string[] = [];
  const swap = (re: RegExp, tag: EmotionTag, why: string) => {
    if (re.test(t)) { t = t.replace(re, ` ${tag} `); reasons.push(why); }
  };
  swap(/\b(ha){2,}h?\b[,.!]?|\blol\b[,.!]?/gi, "<laugh>", "laughter → <laugh>");
  swap(/\bheh(eh)*\b[,.!]?/gi, "<chuckle>", "heh → <chuckle>");
  swap(/\*\s*sighs?\s*\*|\bsigh\b(?=\s*\.{2,})/gi, "<sigh>", "sigh → <sigh>");
  swap(/\*\s*groans?\s*\*|\bugh+\b[,.!]?/gi, "<groan>", "ugh → <groan>");
  swap(/\*\s*coughs?\s*\*|\bahem\b[,.!]?/gi, "<cough>", "cough → <cough>");
  swap(/\*\s*yawns?\s*\*/gi, "<yawn>", "yawn → <yawn>");
  swap(/\*\s*gasps?\s*\*/gi, "<gasp>", "gasp → <gasp>");
  const caps = (t.match(/\b[A-Z]{2,}\b/g) ?? []).filter((w) => !/^(OK|TV|AI|UK|US|USA|PC)$/.test(w));
  if (caps.length >= 2) { settings.energy = 0.9; expect.loudness = "loud"; reasons.push("capitals → shouting"); }
  else if (/!/.test(t)) { settings.energy = 0.7; reasons.push("exclamation → more energy"); }
  if (/(\.\.\.|…)/.test(t)) { settings.speed = 0.92; settings.pauseAfter = 0.5; reasons.push("ellipsis → slower, longer pause"); }
  return { text: tidy(t), settings: clampLine(settings), expect, matched: [], reasons };
}
