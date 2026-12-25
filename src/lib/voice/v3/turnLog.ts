// Voice extras: what each command adds to the run log (learning.ts `mistakes`) for the Analytics sheet and the
// history: the ladder step that answered, how sure it was, the time of each step (hearing, understanding,
// acting, speaking), failures, and the recording when "Keep recordings" is on. In the start-up bundle (the
// controller calls it), so it stays small; the math is in analytics.ts (lazy). Tests: tests/ui/voiceAnalytics.test.mjs.
import { describeStep, type Step } from "../commands.ts";
import type { StageTimes } from "../timing.ts";
import { logRun, recordOutcome, recordUse, type Brain } from "./learning.ts";

export interface Turn { id: number; heard: string; steps: Step[]; via: string; sure: number | null; ok: boolean; at: number }

let sure: number | null = null;
let clip: { name: string; at: number } | null = null;
let turn: (Turn & { t: number; spoke?: boolean }) | null = null;
let speakAt = 0;
let store: { update: (fn: (b: Brain) => Brain) => void } | null = null;
const perf = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

/** The meaning ladder's sureness for the answer it is about to give (0–100), or null. Used by the next log line. */
export const noteSure = (p: number | null) => void (sure = p);
/** A command's recording was saved ("Keep recordings"): its file name goes with the next log line. */
export const noteClip = (path: string | null | undefined) => void (clip = path ? { name: (path.split(/[\\/]/).pop() ?? "").replace(/\.wav$/i, ""), at: Date.now() } : null);
/** The last command (for Repeat, Teach this, the live view and tips). */
export const lastTurn = (): Turn | null => turn;
/** Where speaking times are saved (the controller's brain store; bound once by teach.ts). */
export const bindTurnStore = (s: typeof store) => void (store = s);

function extra(t: StageTimes, ai: boolean) {
  const s = sure ?? (ai || !t.via ? null : 100);
  sure = null;
  const c = clip && Date.now() - clip.at < 30_000 ? clip.name : undefined;
  clip = null;
  return { s, extra: { via: t.via || undefined, sure: s ?? undefined, ms: [t.heardMs, t.understoodMs, t.doneMs, null], clip: c } };
}

function remember(id: number, heard: string, steps: Step[], via: string, s: number | null, ok: boolean, now: number) {
  turn = { id, heard, steps, via, sure: s, ok, at: now, t: perf() };
}

/** A command that ran: today's counts, favorites and the run log. */
export function logOk(b: Brain, heard: string, steps: Step[], t: StageTimes, now = Date.now()) {
  const x = extra(t, / AI$/.test(t.via));
  const r = logRun(recordUse(recordOutcome(b, "ok", t.totalMs, now), steps, now), heard, steps.map(describeStep).join(", then "), now, x.extra);
  remember(r.id, heard, steps, t.via, x.s, true, now);
  return r;
}

/** A command it didn't understand ("Did you mean …?" or "I don't have that command"). */
export function logFail(b: Brain, heard: string, kind: "unsure" | "notFound", t: StageTimes, now = Date.now()) {
  const x = extra(t, true);
  const r = logRun(recordOutcome(b, kind, null, now), heard, "", now, { ...x.extra, failed: kind });
  remember(r.id, heard, [], t.via, x.s, false, now);
  return r;
}

/** The reply starts being made (controller.speak). */
export const speakStart = () => void (speakAt = perf());

/** The reply's first sound (speaker.ts): saved as the last command's speaking time when it belongs to it. */
export function firstAudio(now = perf()) {
  const at = speakAt;
  speakAt = 0;
  const tn = turn;
  if (!at || !tn || tn.spoke || at < tn.t - 50 || at - tn.t > 5000) return;
  tn.spoke = true;
  const ms = Math.round(now - at);
  store?.update((b) => ({ ...b, mistakes: b.mistakes.map((m) => (m.id === tn.id ? { ...m, ms: [...(m.ms ?? [null, null, null]).slice(0, 3), ms] } : m)) }));
}
