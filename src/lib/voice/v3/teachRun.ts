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
import { isTraining, setTraining, teachHost, type TeachHost } from "./teach";

const sources = (h: TeachHost) => ({ brain: h.store, macros: h.ui.macros, learned: h.learnedStore, apps: h.apps });

/** The quiz brain picked on the Voice page: the home AI (default), a bigger local model, or the cloud. */
async function writer(): Promise<(system: string, text: string) => Promise<string | null>> {
  const raw = await api.settingsAll().catch(() => ({}) as Record<string, string>);
  const { parseQuizBrain, QUIZ_BRAIN_KEY, QUIZ_MODEL_KEY } = await import("./train");
  const kind = parseQuizBrain(raw[QUIZ_BRAIN_KEY]);
  const model = kind === "cloud" ? (raw["device.voice.cloudModel"] ?? "").trim() : kind === "local-big" ? (raw[QUIZ_MODEL_KEY] ?? "").trim() : "";
  if (model) return (system, text) => invoke<string>("voice_understand", { modelKey: model, engine: kind === "cloud" ? "cloud" : "local", system, text });
  return (system, text) => askHome(system, text, false);
}

/** "Train yourself": practise, keep what helps, tune, retrain. Resolves with what to say. */
export async function runTrain(progress: (s: string) => void = () => {}): Promise<string> {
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
    if (!index) return "I can't practise right now: the meaning model in LM Studio isn't running.";
    const raw = await api.settingsAll().catch(() => ({}) as Record<string, string>);
    const start = Date.now();
    const projects = Object.values(h.learnedStore.targets).filter((t) => t.kind === "project").map((t) => t.name);
    const r = await train.trainYourself({
      brain: h.store.brain, index, examples: ld.examplesNow(src), oldQuiz: ld.currentQuiz(), embed: meaning.embedTexts, write: await writer(),
      decide: (t) => {
        const d = h.decide(t);
        return d.kind === "run" ? d.steps : null;
      },
      macros: h.ui.macros, apps: h.apps, projects, sureness: ladderPrefs().sureness,
      audio: { wakeSensitivity: Number(raw[train.WAKE_KEY]) || 4, endPauseMs: speechPause(), micGain: parseGain(raw[GAIN_KEY]) },
      progress: step, now: start, model: ld.currentModel(),
    });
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
  if (!index) return "I can't retrain right now: the meaning model in LM Studio isn't running.";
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

