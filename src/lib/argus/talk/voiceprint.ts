// "Only my voice" (owner's answer 4): a local voiceprint. The sherpa-onnx speaker-embedding model (Rust,
// argus_talk::voiceprint) turns a few seconds of speech into a vector; enrolling averages several readings, and each
// later utterance is compared with it (cosine similarity). Nothing leaves the computer. Pure: tests in
// tests/ui/argusTalk.test.mjs.

/** What the owner reads while enrolling (about 4 s each, varied sounds). */
export const ENROLL_LINES = [
  "Argus, what's the weather like this morning?",
  "Open my music and turn the volume down a little.",
  "Remind me at five thirty to call about the project.",
  "How is my computer doing today? Give me a status report.",
  "That's all for now, thank you very much.",
];
/** Readings needed for a voiceprint. */
export const ENROLL_MIN = 3;
/** Shorter utterances aren't checked (too little to tell; "yes", "stop" pass). */
export const VERIFY_MIN_SEC = 0.9;

export function cosine(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let d = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    d += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na > 0 && nb > 0 ? d / Math.sqrt(na * nb) : 0;
}

const unit = (v: number[]) => {
  const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
  return n > 0 ? v.map((x) => x / n) : v;
};

/** The voiceprint: the mean of the unit-length readings, once they agree with each other. */
export function enroll(readings: number[][]): { print: number[] | null; why: string } {
  const ok = readings.filter((r) => r.length >= 64 && r.length === readings[0]?.length);
  if (ok.length < ENROLL_MIN) return { print: null, why: `I need at least ${ENROLL_MIN} clear readings.` };
  const u = ok.map(unit);
  const mean = unit(u[0].map((_, i) => u.reduce((s, r) => s + r[i], 0) / u.length));
  const worst = Math.min(...u.map((r) => cosine(r, mean)));
  if (worst < 0.55) return { print: null, why: "the readings didn't sound like the same person; try again somewhere quiet." };
  return { print: mean.map((x) => Math.round(x * 1e5) / 1e5), why: "" };
}

export type Verdict = "owner" | "other" | "unknown";

/** Is this utterance the owner? "unknown" (too short, no print, model missing) lets it through. */
export function verify(print: number[] | null, sample: number[] | null, sec: number, match: number): Verdict {
  if (!print || !sample || sec < VERIFY_MIN_SEC || sample.length !== print.length) return "unknown";
  return cosine(print, sample) >= match ? "owner" : "other";
}
