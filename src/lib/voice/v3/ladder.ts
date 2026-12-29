// Voice meaning ladder, the async rungs (spec section A): after the sync rungs in resolve.ts (built-ins,
// corrections, phrasings, facts, synonyms, learned commands, context) missed:
//   5. meaning-match: the phrase's vector vs. every example (or the owner's small model when it scored better),
//   6. the home AI, up to 5 s ("Still thinking…" at 1 s),
//   7. ask "Did you mean …?" with the closest command, or say it isn't a command.
// Acting on a guess (rung 5): the "When I'm not sure" setting — do the closest safe guess and say what was done
// (default) or always ask — and the sureness slider (1–10, default 6 "fairly sure"): the best match must clear
// the bar and beat the closest other meaning by a margin. Risky steps always ask.
// Nothing here waits when LM Studio is off: a refused embedding call fails at once and the rung is skipped.
// Loaded lazily from think.ts. Tests: tests/ui/voiceLadder.test.mjs.
import { describeStep, type Step } from "../commands.ts";
import type { PcContext } from "./context.ts";
import { GIVE_UP_MS, SLOW_MS, withBudget, type Clock } from "./flow.ts";
import { stepsKey, type Embed, type Example, type MeaningIndex } from "./meaning.ts";
import type { Decision } from "./resolve.ts";
import type { GuessMode } from "./ladderPrefs.ts";
import { noteSure } from "./turnLog.ts";

export { DEFAULT_SURENESS, parseGuessMode, parseSureness, type GuessMode } from "./ladderPrefs.ts";
/** The embedding call gets this long (it is local and fast; a hung server must not hold the AI rung). */
export const EMBED_MS = 1500;

/** The owner's small model (brainModel.ts): a meaning key with its probability and the runner-up's. */
export interface Predictor { predict(v: number[]): { label: string; p: number; second: number } }

export interface LadderDeps {
  index: MeaningIndex | null;
  embed: Embed;
  model: Predictor | null;
  /** The home AI: grounded steps, null for "not a command", rejects with "NO_LOCAL_AI" when none runs. */
  askAi: ((text: string) => Promise<Step[] | null>) | null;
  pc: PcContext;
  mode: GuessMode;
  sureness: number;
  risky: (s: Step[]) => boolean;
  clock?: Clock;
  giveUpMs?: number;
  slowMs?: number;
  onSlow?: () => void;
  alive?: () => boolean;
}

export type LadderResult = Decision & { via?: string; say?: string; why?: string; superseded?: boolean };

/** The bar for a sureness level: cosine score and margin for meaning-match, probability and margin for the model. */
export function bars(s: number) {
  const k = Math.min(10, Math.max(1, s));
  return { score: 0.6 + 0.03 * k, margin: 0.012 * k, p: 0.4 + 0.05 * k, pMargin: 0.03 * k, near: 0.5 + 0.02 * k };
}

const PAST: Record<string, string> = { play: "Played", pause: "Paused", turn: "Turned", open: "Opened", close: "Closed", stop: "Stopped", switch: "Switched", start: "Started", set: "Set", take: "Took", show: "Showed", mute: "Muted", unmute: "Unmuted", minimize: "Minimized", maximize: "Maximized", restore: "Restored", search: "Searched", go: "Went to", scroll: "Scrolled", lock: "Locked", read: "Read", copy: "Copied", save: "Saved", cancel: "Cancelled", create: "Created", send: "Sent", say: "Said", new: "Made a new" };

/** "Played the music." — what a guess did, said after doing it. */
export function saidDone(steps: Step[]): string {
  const one = (st: Step) => {
    if (st.action === "media") return st.args.op === "play" ? "Played the music" : st.args.op === "pause" ? "Paused the music" : st.args.op === "next" ? "Skipped to the next song" : "Went back a song";
    const d = describeStep(st);
    const [w, ...rest] = d.split(" ");
    const past = PAST[w.toLowerCase()];
    return past ? [past, ...rest].join(" ") : `Did this: ${d.charAt(0).toLowerCase()}${d.slice(1)}`;
  };
  return `${steps.map(one).join(", then ")}.`;
}

const ask = (ex: Example): LadderResult => ({ kind: "ask", candidate: ex.phrase, steps: ex.steps, question: `Did you mean “${ex.phrase}”?` });

/** The closest meaning for a vector, with how sure it is. The owner's small model decides when it is confident;
 *  otherwise it only re-ranks: nearest-neighbour stays sure only when the model agrees (so a timid model never
 *  silences meaning-match). Used by the live ladder and by "train yourself" to score the same thing. */
export function decideMeaning(vec: number[], ix: MeaningIndex, model: Predictor | null, s: number): { ex: Example; sure: boolean; near: boolean; score: number; byModel?: boolean } | null {
  const m = ix.match(vec);
  if (!m) return null;
  const b = bars(s);
  const nnSure = m.score >= b.score && m.score - m.second >= b.margin;
  const nnNear = m.score >= b.near;
  if (model) {
    const p = model.predict(vec);
    const ex = ix.exampleFor(p.label);
    if (ex && p.p >= b.p && p.p - p.second >= b.pMargin) return { ex, sure: true, near: true, score: p.p, byModel: true };
    if (ex) return { ex: m.best, sure: nnSure && stepsKey(ex.steps) === stepsKey(m.best.steps), near: nnNear, score: m.score };
  }
  return { ex: m.best, sure: nnSure, near: nnNear, score: m.score };
}

/** Rung 5: the closest meaning, with how sure it is. */
async function meaningMatch(text: string, deps: LadderDeps): Promise<ReturnType<typeof decideMeaning>> {
  if (!deps.index?.size) return null;
  const vecs = await withBudget(deps.embed([text]), { limitMs: EMBED_MS, slowMs: EMBED_MS * 2, clock: deps.clock });
  if (vecs.status !== "done" || !vecs.value[0]?.length) return null;
  return decideMeaning(vecs.value[0], deps.index, deps.model, deps.sureness);
}

/** The async rungs for what the sync rungs didn't settle. `d` is resolve()'s answer. */
export async function understandMore(text: string, d: Decision, deps: LadderDeps): Promise<LadderResult> {
  if (d.kind === "none" && d.reply) return d;
  if (d.kind !== "none" && d.kind !== "partial") return d;
  const suggestions = d.kind === "none" ? d.suggestions : d.suggestions;
  // 5. Meaning-match.
  const mm = await meaningMatch(text, deps).catch(() => null);
  if (deps.alive && !deps.alive()) return { kind: "none", suggestions, superseded: true };
  if (mm) noteSure(Math.max(0, Math.min(100, Math.round(mm.score * 100))));
  if (mm?.sure) {
    if (deps.mode === "ask" || deps.risky(mm.ex.steps)) return ask(mm.ex);
    return { kind: "run", steps: mm.ex.steps, via: mm.byModel ? "small model" : "meaning match", text, say: saidDone(mm.ex.steps) };
  }
  // 6. The home AI, up to 5 s.
  let why = "";
  if (deps.askAi) {
    const r = await withBudget(deps.askAi(text), { clock: deps.clock, slowMs: deps.slowMs ?? SLOW_MS, limitMs: deps.giveUpMs ?? GIVE_UP_MS, onSlow: deps.onSlow, alive: deps.alive });
    if (r.status === "superseded") return { kind: "none", suggestions, superseded: true };
    if (r.status === "done" && r.value?.length) return noteSure(null), { kind: "run", steps: r.value, via: "home AI", text };
    why = r.status === "timeout" ? "The AI took too long." : r.status === "error" && (r.error as Error)?.message === "NO_LOCAL_AI" ? "No local AI is running to understand that." : "";
  }
  // 7. Ask about the closest meaning, or it isn't a command.
  if (mm?.near) return { ...ask(mm.ex), why };
  return { kind: "none", suggestions, why };
}

/** Keeps the steps of a guess in one place for the "same meaning" check. */
export const sameMeaning = (a: Step[], b: Step[]) => stepsKey(a) === stepsKey(b);
