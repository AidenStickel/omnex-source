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
let training = false;
/** Progress of a running "train yourself", for the Voice page. */
export let trainStatus = "";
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
}

/** The lent controller state (teachRun.ts reads it). */
export const teachHost = () => host;
export const isTraining = () => training;
export function setTraining(on: boolean, status = "") {
  training = on;
  trainStatus = status;
  changed();
}

/** "Train yourself" (lazy: the runner loads only when used). */
export const runTrain = async (progress?: (s: string) => void) => (await import("./teachRun")).runTrain(progress);
export const runRetrain = async () => (await import("./teachRun")).runRetrain();

const str = (v: unknown) => (typeof v === "string" ? v : "");

Object.assign(EXTRA, {
  async voice_teach(a, ctx): Promise<RunResult> {
    const op = str(a.op);
    if (op === "retrain") return { say: await runRetrain() };
    if (op === "forget") return { say: forgetHook() };
    if (training) return { say: "I'm already practising." };
    void runTrain().then((say) => {
      void notifications.add("info", "Voice control practised", say).catch(() => {});
      void ctx.speak(say);
    });
    return { say: "Practising now. I'll tell you when I'm done; you can keep using voice control." };
  },
} satisfies typeof EXTRA);

/** "forget that" (Task 8 fills it in with the brain's last learned thing). */
let forgetHook: () => string = () => "There's nothing I learned by myself to forget.";
export function setForget(f: () => string) {
  forgetHook = f;
}
