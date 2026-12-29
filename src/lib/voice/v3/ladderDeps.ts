// Voice meaning ladder: what the async rungs need, gathered from the controller (lazy, never in the start-up
// bundle). The meaning-match index is loaded once from the voice store and rebuilt in the background when the
// example list changed (new custom or learned commands, new apps, kept quiz wordings); a phrase never waits for
// a rebuild. A failed rebuild (LM Studio off) is tried again after a minute.
// The owner's small model is used only when its held-out score beat plain nearest-neighbour (brainModel.ts).
import { actionDef, type Step } from "../commands.ts";
import type { LearnedStore } from "../learned.ts";
import type { Macro } from "../smart.ts";
import { asksFirst, type AskRules } from "./askFirst.ts";
import { storeGet, storeSet } from "./backend.ts";
import type { BrainStore } from "./brainStore.ts";
import { contextFrom, lastContext } from "./context.ts";
import { ladderPrefs } from "./ladderPrefs.ts";
import type { LadderDeps, Predictor } from "./ladder.ts";
import { embedTexts, examplesFrom, MeaningIndex, NEVER_GUESS, type Example } from "./meaning.ts";
import { loadModel } from "./brainModel.ts";

let index: MeaningIndex | null = null;
let model: Predictor | null = null;
let loaded: Promise<void> | null = null;
let triedAt = -Infinity;
/** Quiz wordings kept by "train yourself" (train.ts), part of the examples. */
let quiz: Example[] = [];

export const RETRY_MS = 60_000;
/** The longest a turn waits for the meaning index to load. */
export const INDEX_WAIT_MS = 800;

/** Loads the index and the small model from the voice store once. */
function load(): Promise<void> {
  loaded ??= (async () => {
    index = MeaningIndex.fromStore(await storeGet("meanings"));
    model = loadModel(await storeGet("brainmodel"));
    const q = await storeGet("quiz");
    quiz = q ? (JSON.parse(q) as Example[]).filter((e) => e && typeof e.phrase === "string" && Array.isArray(e.steps)) : [];
  })().catch(() => {
    index ??= new MeaningIndex();
  });
  return loaded;
}

export interface ExampleSources { brain: BrainStore; macros: Macro[]; learned: LearnedStore; apps: string[] }

export const examplesNow = (s: ExampleSources) => examplesFrom({ brain: s.brain.brain, macros: s.macros, learned: s.learned, apps: s.apps, quiz });

/** The index as it is now; starts a background rebuild when the examples changed. `force` waits for it. */
export async function meaningIndex(s: ExampleSources, force = false): Promise<MeaningIndex | null> {
  await load();
  const ix = index ?? (index = new MeaningIndex());
  const ex = examplesNow(s);
  if (ix.needsBuild(ex) && (force || Date.now() - triedAt > RETRY_MS)) {
    triedAt = Date.now();
    const job = ix.build(ex, embedTexts).then(() => storeSet("meanings", ix.toStore())).catch(() => {});
    if (force) await job;
  }
  return ix.size ? ix : null;
}

/** Puts an index in place (after training, and in tests). */
export function setIndex(ix: MeaningIndex) {
  index = ix;
  loaded = Promise.resolve();
  triedAt = Date.now();
}

/** "Train yourself" and "retrain": the new small model and quiz wordings. */
export const currentModel = () => model;
export function setModel(m: Predictor | null) {
  model = m;
}
export function setQuiz(q: Example[]) {
  quiz = q;
}
export const currentQuiz = () => quiz;
/** The kept practice wordings, after they were read from the store. */
export async function quizNow(): Promise<Example[]> {
  await load();
  return quiz;
}

/** Risky steps always ask, whatever the ladder decided. */
export const riskyWith = (rules: AskRules) => (steps: Step[]) => steps.some((s) => NEVER_GUESS.has(s.action) || asksFirst(s, rules) || (actionDef(s.action)?.risk ?? "safe") !== "safe");

export async function ladderDeps(s: ExampleSources & { ask: AskRules }, extra: Pick<LadderDeps, "askAi" | "giveUpMs" | "slowMs" | "onSlow" | "alive">): Promise<LadderDeps> {
  const p = ladderPrefs();
  // A slow voice store never holds the turn (Fast Brain step 1: never silent): without the index in time, skip the rung.
  const ix = await Promise.race([meaningIndex(s), new Promise<null>((r) => setTimeout(() => r(null), INDEX_WAIT_MS))]);
  return { index: ix, embed: embedTexts, model, pc: lastContext() ?? contextFrom(null), mode: p.mode, sureness: p.sureness, risky: riskyWith(s.ask), ...extra };
}

/** The index as stored, without starting a rebuild (the brain view only looks). */
export async function indexNow(): Promise<MeaningIndex | null> {
  await load();
  return index;
}

/** After a brain was imported: the index, the small model and practice wordings are read from the store again. */
export function resetLadder() {
  index = null;
  model = null;
  loaded = null;
  quiz = [];
  triedAt = -Infinity;
}
