// Voice meaning ladder: the heavy half of self-teaching, loaded only when the owner starts it (teach.ts has the
// light half: the spoken command, the live-trial check and the lent controller state).
// - "train yourself" runs in the background (minutes) and says the before/after score when done.
// - "retrain your brain" retrains the small model from the meaning index (seconds).
import { invoke } from "@tauri-apps/api/core";
import { api, errorText } from "../../api";
import { VOICE_PREFS_CHANGED } from "../engines";
import { askHome } from "../homeAi";
import { storeSet } from "./backend";
import { ladderPrefs, speechPause } from "./ladderPrefs";
import { GAIN_KEY, parseGain } from "./switches";
import { isTraining, setTraining, teachHost, trainCheckpoint, TrainStopped, type TeachHost } from "./teach";
import { askReview } from "./trainControl";
import { fixTargets, PRACTICE_LIMITS, REVIEW_KEY, reviewFor, type PracticeKind } from "./practicePrefs";

/** Quick (about 10 commands) or Full (every built-in); `auto`: started by the schedule or the autopilot. */
export interface PracticeOpts { kind?: PracticeKind; auto?: boolean }

const sources = (h: TeachHost) => ({ brain: h.store, macros: h.ui.macros, learned: h.learnedStore, apps: h.apps });

/** The quiz brain picked on the Voice page: the home AI (default), a bigger local model, or the cloud. A string
 *  answer means practice can't start (never a silent switch: "the cloud AI" with no cloud model picked used to
 *  fall back to the home AI without saying so, 2026-12-25). `label` names the model in the progress line. */
export async function writer(raw?: Record<string, string>): Promise<{ write: (system: string, text: string) => Promise<string | null>; label: string } | string> {
  raw ??= await api.settingsAll().catch(() => ({}) as Record<string, string>);
  const { parseQuizBrain, QUIZ_BRAIN_KEY, QUIZ_MODEL_KEY } = await import("./train");
  const kind = parseQuizBrain(raw[QUIZ_BRAIN_KEY]);
  const name = (key: string) => key.split("::").pop() || key;
  if (kind === "cloud" || kind === "local-big") {
    const model = (kind === "cloud" ? raw["device.voice.cloudModel"] : raw[QUIZ_MODEL_KEY])?.trim() ?? "";
    if (!model) {
      return kind === "cloud"
        ? "Practice didn't start: no cloud AI is picked yet. Pick one on the Voice page (Listening → Understanding → Cloud AI), or switch practice to the home AI."
        : "Practice didn't start: no bigger local model is picked yet. Pick one under “Practice questions are written by”, or switch practice to the home AI.";
    }
    const engine = kind === "cloud" ? "cloud" : "local";
    return { write: (system, text) => invoke<string>("voice_understand", { modelKey: model, engine, system, text }), label: `${name(model)} (${kind === "cloud" ? "cloud" : "bigger local model"})` };
  }
  const { homeModel } = await import("../homeAi");
  const home = await homeModel().catch(() => null);
  return { write: (system, text) => askHome(system, text, false), label: `${home ? name(home) : "the home AI"} (home AI)` };
}

/** "Train yourself": practise, keep what helps, tune, retrain. Resolves with what to say. */
export async function runTrain(progress: (s: string) => void = () => {}, opts: PracticeOpts = {}): Promise<string> {
  const h = teachHost();
  if (!h) return "Voice control isn't ready yet.";
  if (isTraining()) return "I'm already practising.";
  const step = (s: string) => {
    setTraining(true, s);
    progress(s);
  };
  try {
    step("Getting ready…");
    const [train, ld, bm, meaning] = await Promise.all([import("./train"), import("./ladderDeps"), import("./brainModel"), import("./meaning")]);
    const src = sources(h);
    const index = await ld.meaningIndex(src, true);
    if (!index) return "I can't practise right now: the meaning model in LM Studio isn't running or is too busy. Check that LM Studio is open, then try again.";
    const raw = await api.settingsAll().catch(() => ({}) as Record<string, string>);
    const w = await writer(raw);
    if (typeof w === "string") return w;
    const named = (t: string) => (t.startsWith("Writing practice phrases") ? t.replace(/…$/, ` with ${w.label}…`) : t);
    const start = Date.now();
    const projects = Object.values(h.learnedStore.targets).filter((t) => t.kind === "project").map((t) => t.name);
    // No kind (the spoken "train yourself"): the rotating 40-command run it always was.
    const kind = opts.kind;
    const decide = (t: string) => {
      const d = h.decide(t);
      return d.kind === "run" ? d.steps : null;
    };
    const r = await train.trainYourself({
      limits: kind ? PRACTICE_LIMITS[kind] : undefined, extra: fixTargets(h.store.brain, decide), review: reviewFor(kind ?? "quick", raw[REVIEW_KEY], !!opts.auto) ? askReview : undefined,
      brain: h.store.brain, index, examples: ld.examplesNow(src), oldQuiz: ld.currentQuiz(), embed: meaning.embedTexts, write: w.write, decide,
      macros: h.ui.macros, apps: h.apps, projects, sureness: ladderPrefs().sureness,
      audio: { wakeSensitivity: Number(raw[train.WAKE_KEY]) || 4, endPauseMs: speechPause(), micGain: parseGain(raw[GAIN_KEY]) },
      progress: (t: string) => step(named(t)), checkpoint: trainCheckpoint, now: start, model: ld.currentModel(),
    });
    // Stop pressed during the last step: nothing is kept.
    await trainCheckpoint();
    // Only the self-teaching part changes; commands said meanwhile stay.
    const audioKeys = Object.keys(r.settings).filter((k) => k !== "device.voice.sureness");
    const trialFree = !h.store.brain.teach.trial;
    h.store.update((b) => ({ ...b, teach: train.mergeTeach(b.teach, r.brain.teach, start, audioKeys.length > 0) }));
    // A live trial started meanwhile: the run's audio change waits for another run.
    if (!trialFree) for (const k of audioKeys) delete r.settings[k];
    ld.setQuiz(r.quiz);
    ld.setIndex(r.index);
    await storeSet("quiz", JSON.stringify(r.quiz)).catch(() => {});
    await storeSet("meanings", r.index.toStore()).catch(() => {});
    if (r.model) {
      await storeSet("brainmodel", r.model.store).catch(() => {});
      ld.setModel(bm.loadModel(r.model.store));
    }
    for (const [k, v] of Object.entries(r.settings)) await api.settingsSet(k, v).catch(() => {});
    if (Object.keys(r.settings).length) window.dispatchEvent(new Event(VOICE_PREFS_CHANGED));
    return train.trainSay(r);
  } catch (e) {
    if (e instanceof TrainStopped) return e.message;
    return `I couldn't finish practising: ${errorText(e)}`;
  } finally {
    setTraining(false);
  }
}

/** "Retrain your brain": the small model from the meaning index (used only if it beats nearest-neighbour). */
export async function runRetrain(): Promise<string> {
  const h = teachHost();
  if (!h) return "Voice control isn't ready yet.";
  const [ld, bm] = await Promise.all([import("./ladderDeps"), import("./brainModel")]);
  const index = await ld.meaningIndex(sources(h), true);
  if (!index) return "I can't retrain right now: the meaning model in LM Studio isn't running or is too busy. Check that LM Studio is open, then try again.";
  const r = bm.retrainBrain(index);
  if (r.used && r.model) {
    const { vetModel } = await import("./train");
    const { embedTexts } = await import("./meaning");
    const decide = (t: string) => {
      const d = h.decide(t);
      return d.kind === "run" ? d.steps : null;
    };
    if (!(await vetModel({ brain: h.store.brain, index, embed: embedTexts, decide, sureness: ladderPrefs().sureness, current: ld.currentModel(), next: r.model }).catch(() => false))) {
      await storeSet("brainmodel", JSON.stringify({ ...JSON.parse(r.store), vetoed: true })).catch(() => {});
      return "Retrained, but my own model made your past commands score lower, so I'm not using it.";
    }
  }
  await storeSet("brainmodel", r.store).catch(() => {});
  ld.setModel(r.used ? r.model : null);
  setTraining(isTraining());
  const pct = (x: number) => Math.round(x * 100);
  return r.used ? `Retrained. My own model gets ${pct(r.heldOut)}% of new phrases right, better than ${pct(r.nn)}% without it, so I'm using it.` : `Retrained, but my own model got ${pct(r.heldOut)}%, not better than ${pct(r.nn)}% without it, so I'm not using it yet.`;
}

