// Voice control: what happens when the built-in rules miss. Moved out of controller.ts (at its size cap) for
// the meaning ladder; the controller calls `think(this, …)` and keeps the state.
// The home AI gets 1 s, then "Still thinking…"; at the limit (5 s) it asks "Did you mean …?" or says it
// isn't a command. Tests: tests/ui/voice3Controller.test.mjs, tests/ui/voiceLadder.test.mjs.
import { invoke } from "@tauri-apps/api/core";
import { errorText } from "../../api";
import { buildUnderstandSystem, buildUnderstandUser, describeStep, parseAiActions, type Step } from "../commands";
import type { EngineEnv, Engines, VoicePrefs } from "../engines";
import { homeModel } from "../homeAi";
import { learnedPhrases, type LearnedStore } from "../learned";
import { visibleLabels, type RunCtx } from "../registry";
import type { VoiceMemory } from "../smart";
import type { Timings } from "../timing";
import type { BrainStore } from "./brainStore";
import { withBudget } from "./flow";
import { addPhrasing } from "./learning";
import { chatWithoutAsking, commandPhrases, grounded, nearMiss, refersBack, suggestions, type Decision } from "./resolve";

/** The parts of the controller that understanding needs (private there; passed as `this`). */
export interface ThinkHost {
  token: number;
  engines: Engines;
  prefs: VoicePrefs;
  env: EngineEnv;
  host: Pick<RunCtx, "page"> | null;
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
}

/** The home AI for what the built-ins don't know: 1 s, then "Still thinking…"; at the limit it asks again. */
export async function think(h: ThinkHost, text: string, sugg: string[], harder = false): Promise<void> {
  const token = h.token;
  h.set({ phase: "working", status: harder ? "Thinking harder (cloud)…" : "Understanding…" });
  const work = (async () => {
    // "Think harder": this one request goes to the cloud AI picked for voice control (the owner's plan), never offline.
    const eng = harder ? { engine: "cloud" as const, model: h.prefs.cloudModel } : h.engines.understanding!;
    if (harder && (!eng.model || h.env.offline)) throw new Error(h.env.offline ? "Offline mode is on, so “think harder” can't use a cloud AI." : "Pick a cloud AI for “think harder” on the Voice page (Listening → Understanding).");
    const modelKey = eng.model === "auto" || !eng.model ? await homeModel() : eng.model;
    if (!modelKey) throw new Error("NO_LOCAL_AI");
    return invoke<string>("voice_understand", {
      modelKey,
      engine: eng.engine,
      system: buildUnderstandSystem(),
      // The last command is only shown when the request points back at it ("close it", "do that again").
      text: buildUnderstandUser(text, { page: h.host?.page ?? "", labels: visibleLabels(), recent: refersBack(text) && h.memory.last ? describeStep(h.memory.last.step) : undefined }),
    });
  })();
  const r = await withBudget(work, {
    slowMs: h.limits.slow,
    limitMs: harder ? 30000 : h.limits.giveUp,
    alive: () => token === h.token,
    onSlow: () => {
      h.set({ status: "Still thinking… (you can talk again)" });
      h.sound("thinking");
      // Said from the voice lab's reply cache, so it plays at once while the AI keeps going.
      h.say("Still thinking.");
    },
  });
  if (r.status === "superseded" || token !== h.token) return;
  if (r.status === "done") {
    const parsed = parseAiActions(r.value);
    // What it may act on: words said, facts, and the last thing only when the request points back at it.
    const known = [...h.store.brain.facts.map((f) => f.value), refersBack(text) ? (h.memory.target?.value ?? "") : ""];
    if (parsed.ok && parsed.steps.length && grounded(text, parsed.steps, known) && !chatWithoutAsking(text, parsed.steps)) {
      h.timings.via = `${h.engines.understanding!.engine} AI`;
      h.store.update((b) => addPhrasing(b, text, parsed.steps));
      return void h.plan(parsed.steps, parsed.say);
    }
  }
  const noAi = r.status === "error" && (r.error as Error)?.message === "NO_LOCAL_AI";
  const near = nearMiss(text, commandPhrases(learnedPhrases(h.learnedStore)));
  if (near) {
    const d = h.decide(near.phrase);
    if (d.kind === "run") return void h.didYouMean(text, near.phrase, d.steps, `Did you mean “${near.phrase}”?`);
  }
  const why = noAi ? "No local AI is running to understand that." : r.status === "timeout" ? "The AI took too long." : r.status === "error" && harder ? errorText(r.error) : "";
  return void h.notFound(text, sugg.length ? sugg : suggestions(text, { learned: h.learnedStore }), why);
}
