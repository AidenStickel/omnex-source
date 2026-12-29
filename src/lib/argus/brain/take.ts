// Argus JARVIS brain, Task 3: the running part. The conversation layer (convo/runtime.ts take) hands every sentence
// here first; the reflex layer (voice/v3/reflex.ts) keeps stop, mute, volume and exact built-ins instant, and every
// other sentence is understood and done by the think → act → check loop (loop.ts) on the local model, with Omnex's own
// code as its abilities. Argus says something within 1 s ("Let me check."), speaks the answer while it's written,
// shows the steps on a HUD panel (or says them, the narrate setting), asks before anything risky and keeps listening.
// False = not taken (a reflex, the brain off, no local model, or the model failed): the older path answers.
import { invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import { HUD_EVENT } from "../talk/hud";
import { addWidget, emptyLayout, encodeLayout, HUD_LAYOUT_EVENT, HUD_LAYOUT_KEY, kindFromWords, parseLayout, pieceOf, removePiece, type HudLayoutState } from "../hud/edit";
import { api } from "../../api";
import type { Decision } from "../../voice/v3/resolve";
import { isForbidden, needsConfirm, type Step } from "../../voice/commands";
import { ranHooks, runStep, type RunCtx } from "../../voice/registry";
import { readOnly } from "../agent/tools";
import { YES_NO } from "../../voice/v3/choice";
import { SLOW_MS } from "../../voice/v3/flow";
import { pickBrain } from "../../voice/v3/twoBrains";
import { routeFor } from "../../voice/v3/reflex";
import { Speakable } from "../../voice/v3/firstSentence";
import type { VoiceController } from "../../voice/controller";
import { speakLines } from "../talk/talkAnswer";
import { showPanel } from "../talk/panels";
import { talk } from "../talk/state";
import { ensureModels, ollamaModels, quickBrain, smartBrain } from "../../convo/chatRun";
import { addr, ownerName, persona, rt, type ConvoHost } from "../../convo/live";
import { toOllamaTools, type AbilityCtx, type Args, type StepOut } from "./abilities";
import { allAbilities } from "./generated";
import { abilityText, likelyNote, stableAbilities } from "./pick";
import { runBrain, type BrainCtx, type ChatMsg, type StepRecord } from "./loop";
import { ollamaModel, ollamaName } from "./model";
import { brainNote, brainSystem, progressLine } from "./persona";
import { knowledgeExt } from "./knowledge";
import { part2Ext, part2Note, startPart2, stoppedSince, STOP_ACTION } from "./part2";
import { addMemory, encodeMemories, extractFacts, memoryExt, MEMORY_KEY, parseMemories, relevant, type Memory } from "./memory";
import { forgetFact } from "../../voice/v3/learning";
import { loadTries, noteNow, scoreLine } from "./firstTry";
import { CLOSING, keepLine, OPENING, QUESTIONS, STOP } from "./interview";
import { addWish, doneOf, learn as learnSkill, matchSkill, parseRuns, parseSkills, parseWishes, runSkill, RUNS_KEY, SKILLS_KEY, WISHES_KEY } from "./skills";
import { decodeBrain, FAST_MODEL_KEY, PROACTIVITY_KEY, proactiveOf, type BrainSettings } from "./settings";
import { lastContext } from "../../voice/v3/context";

type Host = ConvoHost & { ctx?: (confirmed: boolean) => RunCtx };

let last: Record<string, string> = {};
/** Read fresh for each request (one quick call), so a changed setting counts at once. */
async function settingsNow(): Promise<Record<string, string>> {
  last = await api.settingsAll().catch(() => last);
  return last;
}

// ---------- the ability list's meaning vectors (nomic-embed, once) ----------
const vectors = new Map<string, number[]>();
let embedding: Promise<void> | null = null;
const embed = (texts: string[]) => invoke<number[][]>("voice3_embed", { texts: texts.map((t) => `classification: ${t}`) });
function embedAll(list: ReturnType<typeof allAbilities>): Promise<void> {
  embedding ??= (async () => {
    const todo = list.filter((a) => !vectors.has(a.name));
    for (let i = 0; i < todo.length; i += 32) {
      const part = todo.slice(i, i + 32);
      const v = await embed(part.map(abilityText));
      part.forEach((a, j) => v[j] && vectors.set(a.name, v[j]));
    }
  })().catch(() => {}).finally(() => (embedding = null));
  return embedding;
}
const within = <T>(p: Promise<T>, ms: number): Promise<T | null> => Promise.race([p.catch(() => null), new Promise<null>((r) => window.setTimeout(() => r(null), ms))]);

// ---------- speaking while it works ----------
function speech(c: VoiceController) {
  const cut = new Speakable();
  const queue: string[] = [];
  let closed = false, any = false, wake: (() => void) | null = null;
  const poke = () => (wake?.(), (wake = null));
  const add = (s: string) => {
    any = true;
    queue.push(s);
    void c.prepareSpeech(s, true);
    poke();
  };
  const said = speakLines(async () => {
    for (;;) {
      if (queue.length) return queue.shift() ?? null;
      if (closed) return null;
      await new Promise<void>((r) => (wake = r));
    }
  }, c);
  return {
    token: (t: string) => cut.push(t).forEach(add),
    line: (s: string) => (cut.end().forEach(add), add(s)),
    spoke: () => any,
    end: () => (cut.end().forEach(add), (closed = true), poke(), said),
  };
}

// ---------- Omnex's code, for the abilities ----------
const READ_EXTRA = new Set(["read_notes", "argus_fast", "describe_screen", "automation_status", "limit_reset", "whats_playing"]);
const FAILED = /^(?:that didn'?t work|sorry|i couldn'?t|couldn'?t|there'?s no|i can'?t|no such|nothing (?:found|matched))/i;
const undos: (() => Promise<void>)[] = [];

function abilityCtx(h: Host): AbilityCtx {
  const quiet = (): RunCtx | null => {
    const x = h.ctx?.(true);
    return x ? { ...x, speak: async () => {} } : null;
  };
  const one = async (st: Step, x: RunCtx): Promise<StepOut> => {
    const r = await runStep(st, x);
    for (const f of ranHooks) try { f(st, r); } catch { /* a card failing doesn't stop the step */ }
    return { ok: !FAILED.test(r.say ?? ""), say: r.say ?? "", undo: r.undo };
  };
  return {
    step: async (st) => {
      const x = h.ctx?.(true);
      if (!x) return { ok: false, say: "Voice control isn't ready." };
      if (isForbidden(st)) return { ok: false, say: "That's something I never do (money, passwords)." };
      return one(st, x);
    },
    phrase: async (text, ro) => {
      const d = h.decide(text);
      const x = quiet();
      if (d.kind !== "run" || !x || d.steps.some((s) => s.missing || isForbidden(s) || needsConfirm(s))) return { ok: false, say: "That isn't available right now." };
      if (ro && !d.steps.every((s) => readOnly(s) || READ_EXTRA.has(s.action))) return { ok: false, say: "That isn't available right now." };
      const out: string[] = [];
      let ok = true;
      for (const s of d.steps) {
        const r = await one(s, x);
        ok &&= r.ok;
        if (r.say) out.push(r.say);
      }
      return { ok, say: out.join(" ") };
    },
    call: (cmd, args) => invoke(cmd, args),
    ask: (question, choices) => new Promise((done) => {
      const opts = choices.map((label, i) => ({ id: String(i), words: [label.toLowerCase().replace(/[^a-z0-9 ]+/g, ""), ["first", "second", "third"][i], `number ${i + 1}`] }));
      const t = window.setTimeout(() => done(null), 25_000);
      void h.askFor(`${question} ${choices.length ? choices.join(", or ") + "?" : ""}`.trim(), opts, choices.map((label, i) => ({ id: String(i), label })), (id) => (window.clearTimeout(t), done(choices[Number(id)] ?? null)));
    }),
    undo: async () => {
      const u = undos.pop();
      if (u) return u().then(() => "Undone.", () => "I couldn't undo that.");
      return h.ctx ? h.ctx(true).undo() : "There's nothing I can undo.";
    },
    now: () => Date.now(),
  };
}

/** Asks yes or no out loud; anything but a clear yes (or no answer in 25 s) is no. */
const confirmOf = (h: Host) => (q: string) => new Promise<boolean>((done) => {
  const t = window.setTimeout(() => done(false), 25_000);
  void h.askFor(q, YES_NO, [{ id: "yes", label: "Yes" }, { id: "no", label: "No" }], (id) => (window.clearTimeout(t), done(id === "yes")));
});

const historyOf = (now: number): ChatMsg[] => rt.mem.recent(now).slice(-6).map((t) => ({ role: t.who === "owner" ? "user" : "assistant", content: t.text.slice(0, 400) }));
const clock = () => new Date().toLocaleString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

/** The steps panel beside Argus. */
function stepsPanel(lines: string[]) {
  if (lines.length) showPanel({ id: "brain-steps", title: "Working on it", lines: lines.slice(-6), ttlMs: 20_000, buttons: [{ label: "Stop", action: STOP_ACTION }] });
}

/** Takes a sentence (true) or leaves it to the older path (false). */
/** Reads the brain's fixed prompt (rules + ability list) once, so the first request after a start or an Ollama
 *  restart is quick: later requests reuse it while the start of the prompt stays the same (persona.ts brainNote). */
export async function warmBrain(): Promise<void> {
  const h = rt.host as Host | null;
  if (!h) return;
  const raw = await settingsNow();
  const s: BrainSettings = decodeBrain(raw);
  if (!s.on) return;
  await within(ensureModels(), 1500);
  const want = ollamaName(raw[FAST_MODEL_KEY] ?? "");
  const fast = want && ollamaModels().includes(want) ? want : quickBrain();
  if (!fast) return;
  const { ctx } = await makeCtx("hello", h, s, fast, smartBrain(), raw);
  await ollamaModel({ fast, smart: "" })({ brain: "fast", messages: [{ role: "system", content: ctx.system }, { role: "user", content: "Reply with one word: ready." }], tools: toOllamaTools(ctx.abilities) }).catch(() => {});
}

export async function brainTake(text: string, d: Decision): Promise<boolean> {
  const h = rt.host as Host | null;
  // "Use the cloud, …" / "think hard, …" is the owner choosing the cloud path himself.
  if (!h || /^(?:think harder|think hard|use the cloud)\b/i.test(text.trim())) return false;
  const raw = await settingsNow();
  const s: BrainSettings = decodeBrain(raw);
  if (!s.on) return false;
  await within(ensureModels(), 1500);
  const models = ollamaModels();
  const want = ollamaName(raw[FAST_MODEL_KEY] ?? "");
  const fast = want && models.includes(want) ? want : quickBrain();
  const route = routeFor(text, d, { brain: !!fast, shortcuts: s.shortcuts, apps: h.apps ?? [] });
  if (route !== "brain") return false;
  // A big goal: a spoken plan, then a background job (jobs.ts).
  const { isGoal } = await import("./jobs");
  if (isGoal(text)) return (await import("./jobRun")).startGoal(text, h, s, fast, smartBrain(), raw);
  return think(text, h, s, fast, smartBrain(), raw);
}

/** What Argus is aware of now (owner: the window in front, what's open and playing), for "this" and "that". */
function awareLine(): string {
  const pc = lastContext();
  if (!pc) return "";
  const bits = [pc.frontApp ? `In front: ${pc.frontApp}` : "", pc.openApps.length ? `Open: ${pc.openApps.slice(0, 8).join(", ")}` : "", pc.media === "playing" ? `Playing: ${pc.lastMedia || "something"}` : "", pc.lastCommand ? `Last request: ${pc.lastCommand}` : ""];
  return bits.filter(Boolean).join(". ").slice(0, 400);
}

export interface Made {
  ctx: BrainCtx;
  md: ReturnType<typeof memoryDeps>;
  persona: ReturnType<typeof persona>;
}

/** Everything the loop needs for one request (shared by spoken requests and background jobs). */
export async function makeCtx(text: string, h: Host, s: BrainSettings, fast: string, smartModel: string, raw: Record<string, string>, o: { hint?: string; still?: () => boolean } = {}): Promise<Made> {
  const mems = parseMemories(raw[MEMORY_KEY]);
  const now = Date.now();
  const sir = addr();
  const all = allAbilities();
  void embedAll(all);
  // Web lookups only when knowledge is "web" or the owner asked for it online.
  const web = rt.s.knowledge === "web" || /\b(?:online|internet|web|google)\b/i.test(text);
  const query = vectors.size ? await within(embed([text]).then((v) => v[0]), 400) : null;
  const without = web ? undefined : new Set(["web_lookup", "read_web_page"]);
  const abilities = stableAbilities(all, without);
  const likely = likelyNote(text, all, abilities, { query: query ?? undefined, vectors, without });
  const p = persona();
  const smart = !!smartModel && smartModel !== fast;
  const startSmart = smart && pickBrain(text, { followUp: false }) === "smart";
  const facts = h.store.brain.facts ?? [];
  const screen = (await within(part2Note(raw, text), 300)) ?? "";
  const po = { memories: relevant(text, mems, facts), context: awareLine(), proactive: proactiveOf(raw[PROACTIVITY_KEY]), hint: [o.hint, likely].filter(Boolean).join("\n") || undefined, persona: p, style: p === "argus" ? talk.style : undefined, address: rt.s.address, name: ownerName(), clock: clock(), realWorld: s.realWorld, fast: !startSmart && smart, screen };
  const system = brainSystem({ ...po, split: true });
  const note = brainNote(po);
  const md = memoryDeps(h, mems);
  const ctx: BrainCtx = { abilities, all, system, note, quickDone: true, history: historyOf(now), run: { ...abilityCtx(h), ext: { ...part2Ext({ confirm: confirmOf(h), raw }), ...memoryExt(md), ...moreExt(h, md), ...knowledgeExt({ call: (c2, a) => invoke(c2, a), embed: (t) => embed(t).catch(() => null), zim: s.zim, folders: s.folders }) } }, confirm: confirmOf(h), smart, startSmart, sir, still: o.still, longSteps: s.steps };
  return { ctx, md, persona: p };
}

async function think(text: string, h: Host, s: BrainSettings, fast: string, smartModel: string, raw: Record<string, string>): Promise<boolean> {
  noteNow(text);
  const c = h as unknown as VoiceController;
  const heard = h.ui?.heard;
  const t0 = Date.now();
  startPart2();
  const still = () => h.ui?.heard === heard && !stoppedSince(t0);
  const sir = addr();
  const { ctx, md, persona: p } = await makeCtx(text, h, s, fast, smartModel, raw, { still });

  // Back to listening while it works: talking over it stops it.
  if (!rt.typing) void h.idle(true, "Working on it… (you can talk again)");
  let voice = speech(c);
  ctx.onToken = (t) => voice.token(t);
  const slow = window.setTimeout(() => !voice.spoke() && still() && voice.line(`Let me check${sir}.`), SLOW_MS);
  const lines: string[] = [];
  let result: { text: string; steps: StepRecord[]; unmet?: boolean; skill?: boolean } | null = null;
  try {
    const run: BrainCtx = { ...ctx, confirm: async (q) => (window.clearTimeout(slow), await voice.end(), (voice = speech(c)), ctx.confirm(q)) };
    // A plan that worked twice before runs at once (Task 7); everything else is thought through.
    const skill = matchSkill(text, parseSkills(raw[SKILLS_KEY]));
    const events = skill ? runSkill(skill.steps, run) : runBrain(text, run, ollamaModel({ fast, smart: ctx.smart ? smartModel : "" }));
    for await (const e of events) {
      if (e.kind === "say") voice.line(e.text);
      else if (e.kind === "step") {
        const mark = e.state === "start" ? "…" : e.state === "done" ? "✓" : e.state === "refused" ? "– not done" : "✗";
        lines[e.n - 1] = `${e.n}. ${e.label} ${mark}`;
        if (s.narrate === "panel" || talk.s.panels) stepsPanel(lines);
        if (s.narrate === "voice" && e.state === "start") voice.line(progressLine(e.label, e.n, p, sir));
      } else if (e.kind === "panel") showPanel({ id: e.panel.id, title: e.panel.title, lines: e.panel.source ? [...e.panel.lines, `Source: ${e.panel.source}`] : e.panel.lines, ttlMs: 30_000 });
      else if (e.kind === "done") {
        window.clearTimeout(slow);
        if (e.undo?.length) undos.push(...e.undo);
        if (undos.length > 20) undos.splice(0, undos.length - 20);
        if (!e.spoken && e.text) voice.line(e.text);
        result = { text: e.text, steps: e.steps, unmet: e.unmet, skill: !!skill };
      } else if (e.kind === "error") {
        window.clearTimeout(slow);
        console.debug(`[argus brain] ${e.message}`);
        if (!voice.spoke() && s.cloud === "never") return void voice.end(), false;
        if (s.cloud !== "never") return void (await voice.end()), cloudHelp(text, h, s, sir);
        voice.line(`I'm afraid my thinking engine stumbled${sir}.`);
      }
    }
  } finally {
    window.clearTimeout(slow);
  }
  await voice.end();
  if (result) remember(text, result, p);
  if (s.learn) void learn(text, md);
  if (result) void selfLearn(text, result, raw);
  primeKnowledge(s.folders);
  if (still() && !rt.typing) void h.idle(true);
  return true;
}

/** The local brain failed: a cloud AI, only as the owner allows (answer 9: never / ask each time / automatic). */
async function cloudHelp(text: string, h: Host, s: BrainSettings, sir: string): Promise<boolean> {
  const go = () => void h.command(`use the cloud ${text}`);
  if (s.cloud === "auto") return go(), true;
  const yes = await confirmOf(h)(`My own thinking isn't managing that${sir}. Shall I ask a cloud AI?`);
  if (yes) go();
  else void h.idle(true);
  return true;
}

/** Memory kept in this computer's own setting; voice control's facts come along (Task 5). */
function memoryDeps(h: Host, start: Memory[]) {
  let list = start;
  return {
    load: async () => list,
    save: async (l: Memory[]) => void ((list = l), await api.settingsSet(MEMORY_KEY, encodeMemories(l)).catch(() => {})),
    facts: () => h.store.brain.facts ?? [],
    forgetFact: (what: string) => {
      let gone = "";
      h.store.update((b) => {
        const r = forgetFact(b, what);
        gone = r.removed?.key ?? "";
        return r.brain;
      });
      return gone;
    },
    now: () => Date.now(),
  };
}

/** Useful facts in what the owner just said are kept by themselves (plain rules, no model). */
async function learn(said: string, md: ReturnType<typeof memoryDeps>) {
  const found = extractFacts(said);
  if (found.length) await md.save(found.reduce((l, f) => addMemory(l, f.text, Date.now(), f.kind), await md.load()));
}

/** Jobs, the first-try score and the get-to-know-me interview, for their abilities. */
function moreExt(h: Host, md: ReturnType<typeof memoryDeps>) {
  const said = (say: string) => ({ ok: true, say });
  return {
    job_status: async () => said((await import("./jobRun")).jobStatus()),
    cancel_jobs: async () => said((await import("./jobRun")).cancelJobs()),
    first_try_score: async () => said(scoreLine(loadTries(), Date.now())),
    hud_edit: async (a: Args) => {
      const on = a.on !== false;
      if (on) await import("../hud/hudRt").then((m) => (m.hudShown() ? null : m.hudShow(true))).catch(() => null);
      await invoke("argus_hud_edit", { on }).catch(() => null);
      return said(on ? "The HUD is yours to arrange. Say “done” when finished." : "HUD saved, back behind your windows.");
    },
    hud_add: async (a: Args) => hudLayout((s) => {
      const k = kindFromWords(`add ${String(a.what ?? "")}`);
      return k ? { state: addWidget(s, k.kind, 0, k.arg).state, say: `Added to the HUD: ${String(a.what)}.` } : { state: s, say: `I can't put “${String(a.what)}” on the HUD yet.`, ok: false };
    }),
    hud_remove: async (a: Args) => hudLayout((s) => {
      const k = kindFromWords(`add ${String(a.what ?? "")}`);
      const id = k ? pieceOf(s, k.kind) : null;
      return id ? { state: removePiece(s, id), say: `Taken off the HUD: ${String(a.what)}.` } : { state: s, say: "That isn't on the HUD.", ok: false };
    }),
    hud_reset: async () => hudLayout(() => ({ state: emptyLayout(), say: "The HUD is back to the way it was." })),
    tidy_panels: async () => (await emit(HUD_EVENT, { tidy: true }).catch(() => {}), said("The panels are back in their columns.")),
    get_to_know_me: async () => said(await interview(h, md)),
  };
}

/** Changes the full HUD's layout setting and tells the HUD window. */
async function hudLayout(f: (s: HudLayoutState) => { state: HudLayoutState; say: string; ok?: boolean }) {
  const r = f(parseLayout((await api.settingsAll().catch(() => ({} as Record<string, string>)))[HUD_LAYOUT_KEY]));
  await api.settingsSet(HUD_LAYOUT_KEY, encodeLayout(r.state)).catch(() => {});
  await emit(HUD_LAYOUT_EVENT, {}).catch(() => {});
  return { ok: r.ok ?? true, say: r.say };
}

/** One free answer out loud (null: none within 45 s). */
const askFree = (h: Host, q: string) => new Promise<string | null>((done) => {
  const t = window.setTimeout(() => done(null), 45_000);
  const ask = h.askFor as unknown as (q: string, o: [], l: [], a: () => void, free: (text: string) => Promise<boolean>) => Promise<void>;
  void ask.call(h, q, [], [], () => {}, async (text) => (window.clearTimeout(t), done(text), true));
});

/** "Argus, get to know me": one question at a time, each answer kept as a memory. */
async function interview(h: Host, md: ReturnType<typeof memoryDeps>): Promise<string> {
  const sir = addr();
  await h.speak(OPENING(sir), false, undefined, true);
  let kept = 0;
  for (const q of QUESTIONS) {
    const a = await askFree(h, q.ask);
    if (a === null || STOP.test(a.trim())) break;
    const line = keepLine(q, a);
    if (line) (kept++, await md.save(addMemory(await md.load(), line, Date.now(), "fact")));
  }
  return CLOSING(kept, sir);
}

/** Skills and wishes (Task 7): a multi-step plan that worked is kept; the second time it becomes a skill. What he
 *  couldn't do is kept as a wish for the 24/7 worker. */
async function selfLearn(said: string, r: { steps: StepRecord[]; unmet?: boolean; skill?: boolean }, raw: Record<string, string>) {
  if (r.unmet) await api.settingsSet(WISHES_KEY, JSON.stringify(addWish(parseWishes(raw[WISHES_KEY]), said, Date.now()))).catch(() => {});
  const done = !r.skill ? doneOf(said, r.steps, Date.now()) : null;
  if (!done) return;
  const next = learnSkill(parseRuns(raw[RUNS_KEY]), parseSkills(raw[SKILLS_KEY]), done);
  await api.settingsSet(RUNS_KEY, JSON.stringify(next.runs)).catch(() => {});
  if (next.made) await api.settingsSet(SKILLS_KEY, JSON.stringify(next.skills)).catch(() => {});
}

/** Reads the owner's folders again while idle (a minute after a request, at most every 30 minutes), so the next
 *  "search my stuff" finds the files already read. */
let primed = 0;
function primeKnowledge(folders: string[]) {
  if (!folders.length || Date.now() - primed < 30 * 60_000) return;
  primed = Date.now();
  window.setTimeout(() => void invoke("argus_know_search", { folders, query: "readme", k: 1 }).catch(() => {}), 60_000);
}

/** The turn goes into the conversation (follow-ups), Argus Mind's log and the answer card. */
function remember(said: string, r: { text: string; steps: StepRecord[] }, p: string) {
  const now = Date.now();
  rt.mem.add({ who: "owner", text: said, at: now, intent: "brain" });
  if (r.text) rt.mem.add({ who: "me", text: r.text, at: now, route: "quick", intent: "brain" });
  rt.host?.set({ reply: r.text, plan: r.steps.map((x) => `${x.ok ? "✓" : "✗"} ${x.label}`) });
  if (p === "argus") void import("../mind/ops").then((m) => {
    m.recordTurn("you", said, "voice");
    if (r.text) m.recordTurn("argus", r.text, "voice");
  }).catch(() => {});
  if (p === "argus" && r.text && !r.steps.length) void import("../talk/cardsRt").then((m) => m.answerShown(said, r.text)).catch(() => {});
}
