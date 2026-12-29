// Voice extras: what each command adds to the run log (learning.ts `mistakes`) for the Analytics sheet and the
// history: the ladder step that answered, how sure it was, the time of each step (hearing, understanding,
// acting, speaking), failures, and the recording when "Keep recordings" is on. In the start-up bundle (the
// controller calls it), so it stays small; the math is in analytics.ts (lazy). Tests: tests/ui/voiceAnalytics.test.mjs.
import { describeStep, type Step } from "../commands.ts";
import { takeSpeechEnd, type StageTimes } from "../timing.ts";
import { logRun, recordOutcome, recordUse, type Brain } from "./learning.ts";

export interface Turn { id: number; heard: string; steps: Step[]; via: string; sure: number | null; ok: boolean; at: number }

let sure: number | null = null;
let clip: { name: string; at: number } | null = null;
let turn: (Turn & { t: number; spoke?: boolean; failed?: "unsure" | "notFound" }) | null = null;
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
  // Typed commands have no hearing step (speech end and heard are marked together): no 0 ms samples.
  return { s, extra: { via: t.via || undefined, sure: s ?? undefined, ms: [t.heardMs || null, t.understoodMs, t.doneMs, null], clip: c } };
}

/** Argus Mind (memory, own skills): told about every command heard, understood or not (argus/mind/boot.ts). */
export const heardHooks: ((heard: string, ok: boolean) => void)[] = [];

function remember(id: number, heard: string, steps: Step[], via: string, s: number | null, ok: boolean, now: number, failed?: "unsure" | "notFound") {
  turn = { id, heard, steps, via, sure: s, ok, at: now, t: perf(), failed };
  for (const f of heardHooks) try { f(heard, ok); } catch { /* a listener's mistake never breaks voice control */ }
}

/** A command that ran: today's counts, favorites and the run log. With no ladder step it ran after a question:
 *  right after "Did you mean …?" about the same words it is that utterance's answer (counted once, already as not
 *  understood first try); otherwise a confirm or a missing detail ("asked", understood first try). */
export function logOk(b: Brain, heard: string, steps: Step[], t: StageTimes, now = Date.now()) {
  const dym = !t.via && !!turn && turn.failed === "unsure" && turn.heard === heard && now - turn.at < 120_000;
  const x = extra({ ...t, via: t.via || (dym ? "did you mean" : "asked") }, / AI$/.test(t.via) || !t.via);
  const base = dym ? b : recordOutcome(b, "ok", t.totalMs, now);
  const r = logRun(recordUse(base, steps, now), heard, steps.map(describeStep).join(", then "), now, x.extra);
  remember(r.id, heard, steps, x.extra.via ?? "", x.s, true, now);
  return r;
}

/** A command it didn't understand ("Did you mean …?" or "I don't have that command"). */
export function logFail(b: Brain, heard: string, kind: "unsure" | "notFound", t: StageTimes, now = Date.now()) {
  const x = extra(t, true);
  const r = logRun(recordOutcome(b, kind, null, now), heard, "", now, { ...x.extra, failed: kind });
  remember(r.id, heard, [], t.via, x.s, false, now, kind);
  return r;
}

/** The reply starts being made (controller.speak). */
export const speakStart = () => void (speakAt = perf());

/** Fast Brain step 1: time to first word (speech end → this sound) for the command it belongs to, else kept as an
 *  answer's on this computer (speedMeter.ts reads both). */
function firstWord(now: number, tn: typeof turn) {
  const end = takeSpeechEnd();
  const fw = Math.round(now - end);
  if (!end || fw < 0 || fw > 15000) return;
  if (tn && tn.t >= end) return store?.update((b) => ({ ...b, mistakes: b.mistakes.map((m) => (m.id === tn.id && m.firstWordMs === undefined ? { ...m, firstWordMs: fw } : m)) }));
  try {
    const k = "omnex.voice.firstWords";
    localStorage.setItem(k, JSON.stringify([...(JSON.parse(localStorage.getItem(k) || "[]") as unknown[]), { at: Date.now(), firstWordMs: fw }].slice(-200)));
  } catch { /* no storage */ }
}

/** The reply's first sound (speaker.ts): saved as the last command's speaking time when it belongs to it. */
export function firstAudio(now = perf()) {
  const at = speakAt;
  speakAt = 0;
  const tn = turn;
  firstWord(now, tn);
  if (!at || !tn || tn.spoke || at < tn.t - 50 || at - tn.t > 5000) return;
  tn.spoke = true;
  const ms = Math.round(now - at);
  store?.update((b) => ({ ...b, mistakes: b.mistakes.map((m) => (m.id === tn.id ? { ...m, ms: [...(m.ms ?? [null, null, null]).slice(0, 3), ms] } : m)) }));
}
