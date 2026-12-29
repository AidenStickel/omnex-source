// Camera Part 4b: smart labeling. Active learning asks only when the reader is unsure ("Was that a 3?"), at most a
// few times a session (tunable) and never twice in a short while, never while you talk, while the hand moves fast or
// in a timed game round (those unsure readings go to the teacher instead). Auto-labels come from agreement: the
// nearest match, your network, the hand-sign model and the sign vote all say the same thing, the hand was still and
// held it for a second, and the body's wrist (pose model) is where the hand is. Pure: tests/ui/cameraSmart.test.mjs.

export interface AskSettings {
  /** Questions at most per session. */
  perSession: number;
  /** Least seconds between two questions. */
  gapS: number;
  /** Unsure below this confidence… */
  conf: number;
  /** …or below this margin between the two best answers. */
  margin: number;
}

export const DEFAULT_ASK: AskSettings = { perSession: 3, gapS: 90, conf: 0.6, margin: 0.2 };

export interface Pending {
  /** "face": a natural moment ("Were you smiling just now?"), answered yes or no. */
  kind: "sign" | "count" | "face";
  label: string;
  f: number[];
  at: number;
  question: string;
}

export interface AskState {
  asked: number;
  lastAt: number;
  pending: Pending | null;
}

export const newAskState = (): AskState => ({ asked: 0, lastAt: 0, pending: null });

/** The question waiting for your answer, for the voice phrases ("yes", "no, it was 4"). */
export const askFlag: { pending: Pending | null } = { pending: null };

export interface Reading {
  label: string;
  conf: number;
  margin: number;
  /** The hand was filled in (not really seen). */
  predicted?: boolean;
  /** Fingertip speed (picture heights per second). */
  speed?: number;
}

export interface When {
  talking?: boolean;
  /** A timed game round (rock paper scissors at "shoot", reaction speed): never interrupt. */
  timed?: boolean;
}

/** Unsure: a reading with some confidence, but low, or two answers nearly tied. */
export const unsure = (r: Pick<Reading, "conf" | "margin">, s: AskSettings) => r.conf > 0 && (r.conf < s.conf || r.margin < s.margin);

/** What to do with a reading: ask you now, keep it for the teacher (unsure but not a good moment), or nothing. */
export function gate(st: AskState, r: Reading, w: When, s: AskSettings, now: number): "ask" | "teacher" | "skip" {
  if (!unsure(r, s) || r.predicted || r.label === "other" || (r.speed ?? 0) > 1.2) return "skip";
  if (st.pending && now - st.pending.at < 20_000) return "teacher";
  if (st.asked >= s.perSession || now - st.lastAt < s.gapS * 1000 || w.talking || w.timed) return "teacher";
  return "ask";
}

const SIGN_SAY: Record<string, string> = { fist: "a fist", palm: "an open hand", peace: "a peace sign", three: "three fingers", rockOn: "rock on", point: "pointing", ok: "an OK sign", pinch: "a pinch", thumbsUp: "a thumbs up", thumbsDown: "a thumbs down" };
export const signSay = (l: string) => SIGN_SAY[l] ?? l;

const FACE_SAY: Record<string, string> = { smile: "smiling", laugh: "laughing", surprise: "surprised", sad: "sad", angry: "angry", tired: "tired", browRaise: "raising your eyebrows" };
export const questionFor = (kind: Pending["kind"], label: string) =>
  kind === "count" ? `Was that a ${label}?` : kind === "face" ? `Were you ${FACE_SAY[label] ?? label} just now?` : `Was that ${signSay(label)}?`;

/** A question goes out now (counts toward the cap). */
export function asked(st: AskState, p: Omit<Pending, "question">): AskState {
  return { asked: st.asked + 1, lastAt: p.at, pending: { ...p, question: questionFor(p.kind, p.label) } };
}

const NUM: Record<string, string> = { zero: "0", none: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10" };
const SIGN_WORDS: [RegExp, string][] = [
  [/thumbs? ?up/, "thumbsUp"],
  [/thumbs? ?down/, "thumbsDown"],
  [/rock ?on|horns/, "rockOn"],
  [/peace|victory/, "peace"],
  [/open hand|palm|high five/, "palm"],
  [/\bok\b|okay/, "ok"],
  [/pinch/, "pinch"],
  [/point/, "point"],
  [/fist/, "fist"],
  [/three fingers/, "three"],
];

/** Your answer to the pending question: the right label (yes = what it asked; "no, it was 4" = 4), "no" alone (the
 *  example is dropped), or null when it isn't an answer. */
export function answerOf(text: string, p: Pending): { label: string | null } | null {
  const t = text.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  if (/^(yes|yeah|yep|yup|right|correct|it was|that s right|sure)\b/.test(t) && !/\bno\b|\bnot\b/.test(t)) return { label: p.label };
  if (!/^(no|nope|nah|wrong)\b/.test(t)) return null;
  if (p.kind === "face") return { label: null };
  const rest = t.replace(/^(no|nope|nah|wrong)\b/, "").replace(/\b(it was|that was|it s|its|a|an|i showed|i did)\b/g, " ").trim();
  if (p.kind === "count") {
    const m = rest.match(/\b(10|[0-9]|zero|none|one|two|three|four|five|six|seven|eight|nine|ten)\b/);
    if (m) return { label: NUM[m[1]] ?? m[1] };
  } else for (const [re, l] of SIGN_WORDS) if (re.test(rest)) return { label: l };
  return { label: null };
}

export interface Evidence {
  knn: string;
  mlp?: string | null;
  /** The hand-sign model's answer (already as a sign), when it ran. */
  model?: string | null;
  /** The sign the vote holds now and for how long. */
  held: string | null;
  heldMs: number;
  /** The hand was still (no fast moves) over the hold. */
  still: boolean;
  /** The body's wrist (pose model) is at the hand; null = the pose model didn't run. */
  wristOk?: boolean | null;
}

/** A label from agreement, or null. `need` = how many of the four readers (nearest match, network, hand-sign model,
 *  the held vote) must say the same thing; the hold, a still hand and a matching wrist are required. */
export function agreement(e: Evidence, need = 3): string | null {
  if (!e.still || e.wristOk === false || e.heldMs < 1000 || !e.held || e.held === "other") return null;
  const votes = [e.knn, e.mlp ?? null, e.model ?? null, e.held].filter((x) => x === e.held).length;
  return votes >= need ? e.held : null;
}
