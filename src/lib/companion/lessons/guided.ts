// Lessons, part a: on-screen guided help (owner's 10th answer, 2026-12-26). A lesson is data (guided.json): steps,
// each with what he says, the page (and Camera tab) to open, the element to ring and point at, and what it waits
// for: "next" (you say next or press Next), a click on the element, an element showing, a setting changing, the
// camera seeing a gesture or move, a signal from Omnex (a game started) or a few seconds. "Next" (or "skip") always
// moves on, so a step never traps you. Pure: tests/ui/companionLessons.test.mjs. The runner is run.ts.

export type Wait =
  | { kind: "next" }
  | { kind: "click" }
  | { kind: "see"; target: string; text?: string }
  | { kind: "setting"; key: string; value?: string }
  | { kind: "cam"; ids: string[] }
  | { kind: "signal"; name: string }
  | { kind: "time"; ms: number };

export interface GStep {
  /** What he says (out loud and in his bubble). */
  say: string;
  /** An Omnex page to open first ("companion", "camera"). */
  page?: string;
  /** A Camera page tab to open ("gestures", "games", "settings"). */
  tab?: string;
  /** The element to ring and point at (CSS), and optionally the text it must contain. */
  target?: string;
  text?: string;
  /** What moves the lesson on (default: next). */
  wait?: Wait;
  /** Said again if you seem stuck (after 25 s). */
  hint?: string;
}

export interface Guided {
  id: string;
  title: string;
  about: string;
  /** Words "show me how to…" matches on. */
  words: string[];
  steps: GStep[];
}

export type Sig =
  | { kind: "next" }
  | { kind: "click"; inTarget: boolean }
  | { kind: "see" }
  | { kind: "setting"; key: string; value: string }
  | { kind: "cam"; id: string }
  | { kind: "signal"; name: string }
  | { kind: "tick" };

export interface GState {
  lesson: Guided;
  at: number;
  done: boolean;
  stepAt: number;
  /** A setting wait's value when the step began (any change counts when no value is asked for). */
  before?: string;
}

export const waitOf = (s: GStep | undefined): Wait => s?.wait ?? { kind: "next" };

export function startG(lesson: Guided, now: number): GState {
  return { lesson, at: 0, done: lesson.steps.length === 0, stepAt: now };
}

/** Does this signal finish the step's wait? */
export function satisfies(w: Wait, sig: Sig, st: Pick<GState, "stepAt" | "before">, now: number): boolean {
  if (sig.kind === "next") return true;
  switch (w.kind) {
    case "next": return false;
    case "click": return sig.kind === "click" && sig.inTarget;
    case "see": return sig.kind === "see";
    case "setting": return sig.kind === "setting" && sig.key === w.key && (w.value !== undefined ? sig.value === w.value : st.before === undefined || sig.value !== st.before);
    case "cam": return sig.kind === "cam" && w.ids.includes(sig.id);
    case "signal": return sig.kind === "signal" && sig.name === w.name;
    case "time": return sig.kind === "tick" && now - st.stepAt >= w.ms;
  }
}

/** Feeds a signal; returns the new state and whether it moved on. */
export function signalG(st: GState, sig: Sig, now: number): { st: GState; moved: boolean } {
  if (st.done) return { st, moved: false };
  if (!satisfies(waitOf(st.lesson.steps[st.at]), sig, st, now)) return { st, moved: false };
  const at = st.at + 1;
  return { st: { ...st, at, done: at >= st.lesson.steps.length, stepAt: now, before: undefined }, moved: true };
}

export function backG(st: GState, now: number): GState {
  return { ...st, at: Math.max(0, st.at - 1), done: false, stepAt: now, before: undefined };
}

/** Stuck on a step this long: the hint is said (once). */
export const HINT_MS = 25000;
export const needsHint = (st: GState, now: number, hinted: boolean) => !hinted && !st.done && !!st.lesson.steps[st.at]?.hint && now - st.stepAt >= HINT_MS;

/** Two words are the same word: equal, one a longer form of the other ("talk" / "talks"), or a shared start of 6+
 *  letters ("calibrate" / "calibration"). */
function same(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a))) return true;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i >= 6;
}

/** "Show me how to calibrate the camera" → the lesson whose words fit best (null when nothing fits). */
export function findGuided(list: Guided[], said: string): Guided | null {
  const words = said.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length > 2 && !["the", "and", "how", "use", "you", "for", "with", "show", "can", "new"].includes(w));
  let best: Guided | null = null;
  let bestN = 0;
  for (const g of list) {
    const bag = [...g.words, ...g.title.toLowerCase().split(/\s+/)].map((w) => w.toLowerCase());
    const n = words.filter((w) => bag.some((b) => same(w, b))).length;
    if (n > bestN) (best = g), (bestN = n);
  }
  return best;
}

const KINDS = ["next", "click", "see", "setting", "cam", "signal", "time"];

/** Checks lesson data (the shipped file and any added later); returns the problems found. */
export function validateGuided(list: unknown): string[] {
  const out: string[] = [];
  if (!Array.isArray(list)) return ["Lessons must be a list."];
  const ids = new Set<string>();
  for (const g of list as Guided[]) {
    const name = g?.id ?? "?";
    if (!g?.id || !g.title || !Array.isArray(g.steps) || !g.steps.length) out.push(`${name}: needs an id, a title and steps`);
    if (ids.has(name)) out.push(`${name}: duplicate id`);
    ids.add(name);
    for (const [i, s] of (g?.steps ?? []).entries()) {
      const at = `${name} step ${i + 1}`;
      if (!s.say?.trim()) out.push(`${at}: nothing to say`);
      const w = waitOf(s);
      if (!KINDS.includes(w.kind)) out.push(`${at}: unknown wait ${w.kind}`);
      if (w.kind === "click" && !s.target) out.push(`${at}: a click wait needs a target`);
      if (w.kind === "see" && !w.target) out.push(`${at}: a see wait needs a target`);
      if (w.kind === "cam" && !(w.ids?.length > 0)) out.push(`${at}: a camera wait needs ids`);
      if (w.kind === "setting" && !w.key) out.push(`${at}: a setting wait needs a key`);
      if (w.kind === "time" && !(w.ms > 0)) out.push(`${at}: a time wait needs ms`);
      for (const sel of [s.target, w.kind === "see" ? w.target : undefined]) {
        if (sel && /[<>{}]|javascript:/i.test(sel)) out.push(`${at}: bad selector`);
      }
    }
  }
  return out;
}

/** Is a camera wait something the camera checks (only with "camera checks steps" on and the camera running)? */
export const camStep = (s: GStep | undefined) => waitOf(s).kind === "cam";
