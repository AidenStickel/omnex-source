// Voice control: what happens when the built-in rules miss. Moved out of controller.ts (at its size cap) for
// the meaning ladder; the controller calls `think(this, …)` and keeps the state.
// Meaning-match (embeddings), then the home AI ("Let me check." at 0.7 s; at 5 s it gives up), then "Did you mean …?",
// or (Fast Brain step 1: never silent) what was heard and 2–3 likely commands to pick from, or "I don't have that
// command". Lazy (the controller imports it on first use). Tests: tests/ui/voice3Controller.test.mjs, tests/ui/voiceLadder.test.mjs.
import { invoke } from "@tauri-apps/api/core";
import { errorText } from "../../api";
import { buildUnderstandSystem, buildUnderstandUser, describeStep, parseAiActions, type Step } from "../commands";
import type { EngineEnv, Engines, VoicePrefs } from "../engines";
import { homeModel } from "../homeAi";
import { learnedPhrases, type LearnedStore } from "../learned";
import { visibleLabels, type RunCtx } from "../registry";
import type { Macro, VoiceMemory } from "../smart";
import type { AskRules } from "./askFirst";
import type { Timings } from "../timing";
import type { BrainStore } from "./brainStore";
import { withBudget } from "./flow";
import { learnFromAi } from "./learning";
import { logFail, noteSure } from "./turnLog";
import { offerOptions, offerQuestion, worthOffering } from "./offer";
import type { ChoiceOption } from "./choice";
import { chatWithoutAsking, commandPhrases, grounded, nearMiss, refersBack, suggestions, type Decision } from "./resolve";

/** The parts of the controller that understanding needs (private there; passed as `this`). */
export interface ThinkHost {
  token: number;
  engines: Engines;
  prefs: VoicePrefs;
  env: EngineEnv;
  host: Pick<RunCtx, "page"> | null;
  apps: string[];
  ui: { macros: Macro[] };
  v3: { ask: AskRules };
  memory: VoiceMemory;
  learnedStore: LearnedStore;
  store: BrainStore;
  timings: Timings;
  limits: { slow: number; giveUp: number };
  set: (patch: { phase?: "working"; status?: string }) => void;
  sound: (kind: "thinking") => void;
  say: (text: string, tone?: string) => void;
  decide: (text: string) => Decision;
  plan: (steps: Step[], say: string) => Promise<void>;
  didYouMean: (heard: string, candidate: string, steps: Step[], question: string) => Promise<void>;
  notFound: (text: string, sugg: string[], why: string) => void;
  askFor: (q: string, o: ChoiceOption[], l: { id: string; label: string }[], answer: (id: string) => void) => Promise<void>;
  command: (text: string) => Promise<void>;
  idle: (followUp?: boolean, status?: string) => Promise<void>;
}

/** The home AI's answer for `text`: grounded steps (and what it wants said), or null. Rejects "NO_LOCAL_AI". */
async function askHomeAi(h: ThinkHost, text: string, harder: boolean): Promise<{ steps: Step[]; say: string } | null> {
  // "Think harder": this one request goes to the cloud AI picked for voice control (the owner's plan), never offline.
  const eng = harder ? { engine: "cloud" as const, model: h.prefs.cloudModel } : h.engines.understanding!;
  if (harder && (!eng.model || h.env.offline)) throw new Error(h.env.offline ? "Offline mode is on, so “think harder” can't use a cloud AI." : "Pick a cloud AI for “think harder” on the Voice page (Listening → Understanding).");
  const modelKey = eng.model === "auto" || !eng.model ? await homeModel() : eng.model;
  if (!modelKey) throw new Error("NO_LOCAL_AI");
  const raw = await invoke<string>("voice_understand", {
    modelKey,
    engine: eng.engine,
    system: buildUnderstandSystem(),
    // The last command is only shown when the request points back at it ("close it", "do that again").
    text: buildUnderstandUser(text, { page: h.host?.page ?? "", labels: visibleLabels(), recent: refersBack(text) && h.memory.last ? describeStep(h.memory.last.step) : undefined }),
  });
  const parsed = parseAiActions(raw);
  // What it may act on: words said, facts, and the last thing only when the request points back at it.
  const known = [...h.store.brain.facts.map((f) => f.value), refersBack(text) ? (h.memory.target?.value ?? "") : ""];
  return parsed.ok && parsed.steps.length && grounded(text, parsed.steps, known) && !chatWithoutAsking(text, parsed.steps) ? { steps: parsed.steps, say: parsed.say } : null;
}

const slowHook = (h: ThinkHost) => () => {
  h.set({ status: "Still thinking… (you can talk again)" });
  h.sound("thinking");
  // Said from the voice lab's reply cache, so it plays at once (within 1 s of the question) while the AI keeps going.
  h.say("Let me check.");
};

/** No sure answer: "Did you mean …?" about the closest command, else what was heard and 2–3 commands to pick from,
 *  else "I don't have that command". Never silent. */
function fallback(h: ThinkHost, text: string, sugg: string[], why: string) {
  const near = nearMiss(text, commandPhrases(learnedPhrases(h.learnedStore)));
  if (near) {
    const d = h.decide(near.phrase);
    if (d.kind === "run") return void h.didYouMean(text, near.phrase, d.steps, `Did you mean “${near.phrase}”?`);
  }
  const list = (sugg.length ? sugg : suggestions(text, { learned: h.learnedStore })).filter((s) => h.decide(s).kind === "run").slice(0, 3);
  if (!worthOffering(text, list)) return void h.notFound(text, list, why);
  h.store.update((b) => logFail(b, text, "unsure", h.timings.summary()).brain);
  const opts = offerOptions(list);
  return void h.askFor(offerQuestion(text, list), opts, list.map((c, i) => ({ id: `c${i}`, label: c })), (id) => {
    const pick = /^c\d$/.test(id) ? list[Number(id.slice(1))] : "";
    if (pick) return void h.command(pick);
    h.say("Okay.");
    void h.idle(true);
  });
}

/** "Think harder": one request to the cloud AI, up to 30 s. */
async function thinkHarder(h: ThinkHost, text: string, sugg: string[]): Promise<void> {
  const token = h.token;
  h.set({ phase: "working", status: "Thinking harder (cloud)…" });
  const r = await withBudget(askHomeAi(h, text, true), { slowMs: h.limits.slow, limitMs: 30000, alive: () => token === h.token, onSlow: slowHook(h) });
  if (r.status === "superseded" || token !== h.token) return;
  if (r.status === "done" && r.value) return void h.plan(r.value.steps, r.value.say);
  fallback(h, text, sugg, r.status === "timeout" ? "The AI took too long." : r.status === "error" ? errorText(r.error) : "");
}

/** The meaning ladder's async rungs (ladder.ts): meaning-match, the home AI (5 s), then "Did you mean …?". */
export async function think(h: ThinkHost, text: string, sugg: string[], harder = false): Promise<void> {
  if (harder) return thinkHarder(h, text, sugg);
  const token = h.token;
  noteSure(null);
  h.set({ phase: "working", status: "Understanding…" });
  const [{ understandMore }, { ladderDeps }] = await Promise.all([import("./ladder"), import("./ladderDeps")]);
  let aiSay = "";
  const askAi = h.engines.understanding ? async (t: string) => {
    const a = await askHomeAi(h, t, false);
    aiSay = a?.say ?? "";
    return a?.steps ?? null;
  } : null;
  const alive = () => token === h.token;
  const deps = await ladderDeps({ brain: h.store, macros: h.ui.macros, learned: h.learnedStore, apps: h.apps, ask: h.v3.ask }, { askAi, giveUpMs: h.limits.giveUp, slowMs: h.limits.slow, onSlow: slowHook(h), alive });
  const r = await understandMore(text, h.decide(text), deps);
  if (r.superseded || !alive()) return;
  if (r.kind === "run") {
    if (r.via === "home AI") {
      h.timings.via = `${h.engines.understanding!.engine} AI`;
      h.store.update((b) => learnFromAi(b, text, r.steps));
    } else h.timings.via = r.via;
    if (r.say) h.say(r.say);
    return void h.plan(r.steps, r.via === "home AI" ? aiSay : "");
  }
  if (r.kind === "ask") return void h.didYouMean(text, r.candidate, r.steps, r.question);
  fallback(h, text, sugg, r.why ?? "");
}
