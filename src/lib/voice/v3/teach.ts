// Voice meaning ladder: running the self-teaching commands (teachActions.ts) and the buttons on the Voice page.
// - "train yourself" runs in the background (minutes) and says the before/after score when done.
// - "retrain your brain" retrains the small model from the meaning index (seconds).
// - After every command, a live audio trial is checked; one that made things worse puts the setting back.
// Heavy parts (train.ts, brainModel.ts, the index) load only when used. The controller lends its state once
// (bindTeach). Tests: tests/ui/voiceTrain.test.mjs.
import { api } from "../../api";
import { notifications } from "../../notify";
import { VOICE_PREFS_CHANGED } from "../engines";
import type { LearnedStore } from "../learned";
import { EXTRA, type RunResult } from "../registry";
import type { Macro } from "../smart";
import type { AskRules } from "./askFirst";
import { BRAIN_CHANGED, type BrainStore } from "./brainStore";
import type { Decision } from "./resolve";
import { checkTrial } from "./safety";
import { forgetLast } from "./learning";
import { storeSet } from "./backend";
import { bindTurnStore } from "./turnLog";
import "./teachActions";

/** What the controller lends (its fields; passed as `this`). */
export interface TeachHost {
  store: BrainStore;
  ui: { macros: Macro[] };
  learnedStore: LearnedStore;
  apps: string[];
  v3: { ask: AskRules };
  decide: (text: string) => Decision;
}

let host: TeachHost | null = null;
export const TEACH_CHANGED = "omnex:voice-teach";

const changed = () => typeof window !== "undefined" && window.dispatchEvent(new Event(TEACH_CHANGED));

/** Live audio trials: after each saved change of the brain, decide a trial that has its 20 commands. */
function onBrain() {
  if (!host) return;
  const r = checkTrial(host.store.brain);
  if (!r.done) return;
  host.store.update(() => r.brain);
  if (!r.done.keep) void api.settingsSet(r.done.setting, r.done.from).then(() => window.dispatchEvent(new Event(VOICE_PREFS_CHANGED))).catch(() => {});
}

export function bindTeach(h: TeachHost) {
  if (!host && typeof window !== "undefined") window.addEventListener(BRAIN_CHANGED, onBrain);
  host = h;
  bindTurnStore(h.store);
}

/** The lent controller state (teachRun.ts reads it). */
export const teachHost = () => host;
import { isTraining } from "./trainControl";
export { isTraining, setTraining, isTrainPaused, pauseTrain, resumeTrain, stopTrain, trainCheckpoint, TrainStopped, trainStatus, pendingReview, answerReview } from "./trainControl";
import type { PracticeOpts } from "./teachRun";

/** "Train yourself" (lazy: the runner loads only when used). */
export const runTrain = async (progress?: (s: string) => void, opts?: PracticeOpts) => (await import("./teachRun")).runTrain(progress, opts);
export const runRetrain = async () => (await import("./teachRun")).runRetrain();

const str = (v: unknown) => (typeof v === "string" ? v : "");

Object.assign(EXTRA, {
  async voice_teach(a, ctx): Promise<RunResult> {
    const op = str(a.op);
    if (op === "retrain") return { say: await runRetrain() };
    if (op === "forget") return { say: forgetNow() };
    if (isTraining()) return { say: "I'm already practising." };
    void runTrain().then((say) => {
      void notifications.add("info", "Voice control practised", say).catch(() => {});
      void ctx.speak(say);
    });
    return { say: "Practising now. I'll tell you when I'm done; you can keep using voice control." };
  },
} satisfies typeof EXTRA);

/** "forget that": the last thing it learned by itself, and only that (also from the Memory sheet). */
export function forgetNow(): string {
  const h = host;
  if (!h) return "Voice control isn't ready yet.";
  let r: ReturnType<typeof forgetLast> = { brain: h.store.brain, forgot: null };
  h.store.update((b) => (r = forgetLast(b)).brain);
  if (r.quizAt !== undefined) {
    const at = r.quizAt;
    void import("./ladderDeps").then(async (ld) => {
      const q = (await ld.quizNow()).filter((e) => e.at !== at);
      ld.setQuiz(q);
      await storeSet("quiz", JSON.stringify(q));
    }).catch(() => {});
  }
  if (r.setting) void api.settingsSet(r.setting.key, r.setting.value).then(() => window.dispatchEvent(new Event(VOICE_PREFS_CHANGED))).catch(() => {});
  changed();
  return r.forgot ? `Okay, I forgot that: ${r.forgot}.` : "There's nothing I learned by myself to forget.";
}
