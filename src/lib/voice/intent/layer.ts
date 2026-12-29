// "Understand any wording" (owner, 2026-12-27; spec 2026-12-27-understanding.md): when a sentence matches no fixed
// phrase, a local model maps it to the right command, Siri-style. Loaded lazily by the conversation layer
// (convo/runtime.ts), never at start-up.
//   1. A wording understood before (cache.ts) runs at once, with no model call.
//   2. The quick model (Talk's quickModel, qwen3:1.7b) rewrites the sentence as a plain command; when that phrase
//      runs through the normal matcher and shares a word with what was said, done. An indirect rewrite ("I can't see
//      anything" → "turn on the lights") is confirmed: the commands closest to the words are shown, the model picks
//      one in strict JSON limited to those ids (Ollama `format`), and it runs only when the pick agrees.
//   3. With "Ask the smart model when unsure" on, an unconfirmed sentence goes once to hardModel (qwen4:35b-a3b).
//   4. Every pick is checked (check.ts) before it runs; no answer, offline or too slow means today's behavior.
// No browser or Tauri APIs here: the caller passes `chat` (Tauri `argus_intent` in the app, fetch in the scorer).
// Tests: tests/ui/intentLayer.test.mjs.
import { ACTIONS, forms, matchCommand, type Step } from "../commands.ts";
import { CATALOG, compilePhrase } from "../catalog.ts";
import type { Decision } from "../v3/resolve.ts";
import { normalize } from "../text.ts";
import { allowed, buildIntents, choiceSchema, intentLine, ollamaTools, wordsOf, type Intent } from "./tools.ts";
import { grounded } from "../v3/resolve.ts";
import { checkChoice, parseChoice, type Checked } from "./check.ts";
import type { IntentCache } from "./cache.ts";
import type { IntentAnswer } from "./order.ts";

export type { IntentAnswer } from "./order.ts";

/** One request to the local model (the Rust command `argus_intent` builds the same Ollama body as ollamaBody). */
export interface IntentRequest {
  model: string;
  system: string;
  text: string;
  /** A JSON schema the answer must follow (Ollama structured output). */
  format?: unknown;
  /** Function-calling tools (the "tools" mode). */
  tools?: unknown;
  maxTokens: number;
}
export interface IntentReply {
  content?: string;
  tool_calls?: { function?: { name?: string; arguments?: unknown } }[];
}
export type ChatFn = (req: IntentRequest) => Promise<IntentReply | null>;

export interface AnyOpts {
  chat: ChatFn;
  quick: string;
  hard: string;
  cache: IntentCache | null;
  /** Feed a success to voice control's learning (learnFromAi). */
  learn: ((said: string, steps: Step[]) => void) | null;
  /** resolve() with this PC's state. */
  decide: (text: string) => Decision;
  /** "json" (strict JSON, default) or "tools" (Ollama function calling). */
  mode?: "json" | "tools";
  /** Skip the rewrite step (measuring). */
  noRewrite?: boolean;
  /** The router thought this was chat: when the rewrite agrees, no pick step (no extra wait before the answer). */
  chatty?: boolean;
  timeoutMs?: number;
}

/** Commands shown to the model for one sentence. */
export const SHOW = 16;

const STOP = new Set("a an the my me i im you your youre it its is are am be was were to of in on at for and or but so do does did can could would will should please just like um uh hey ok okay this that these those there here what whats how hows why who when where which some any thing things something anything bit little really very now then get got want wanna need make let lets go going have has had up out with about from as by if not no dont cant".split(" "));
/** Wordings that ask for something even with no command word in them ("I need the calculator"). */
const ASKS = /\b(?:i need|i want|i wanna|can you|could you|would you|will you|please|let me|id like|i would like|give me|get me|put on|turn)\b/;
/** "brighter" → "bright", "timer" and "time" → "tim", "minutes" → "minut", "dancing" → "danc". */
export function stem(w: string): string {
  const cut = w.replace(/(?:ings?|ed|ers?|est|ness|en|ly|ies|es|s)$/, (m) => (m === "ies" ? "y" : ""));
  const base = cut.length >= 3 ? cut : w;
  return base.length > 3 ? base.replace(/e$/, "") : base;
}
const content = (s: string) => wordsOf(normalize(s)).filter((w) => !STOP.has(w)).map(stem);

interface Lists {
  intents: Intent[];
  byStem: Map<string, Intent[]>;
  idf: Map<string, number>;
  /** Shares a content word with the command lists (the gate for chat-bound sentences). */
  request: (text: string) => boolean;
  /** The intents closest to these words, best first. */
  shortlist: (text: string, n?: number) => Intent[];
}

let lists: Lists | null = null;
let listsKey = "";
/** The intent lists, rebuilt when the command lists change (companion, Control, camera catalogs load later). */
export function intentLists(): Lists {
  const key = `${CATALOG.length}|${ACTIONS.length}`;
  if (lists && listsKey === key) return lists;
  const intents = buildIntents({ catalog: CATALOG, actions: ACTIONS, match: matchCommand, norm: (s) => forms(s).n, compile: compilePhrase });
  const byStem = new Map<string, Intent[]>();
  for (const it of intents) for (const w of new Set(it.words.filter((x) => !STOP.has(x)).map(stem))) byStem.set(w, [...(byStem.get(w) ?? []), it]);
  const idf = new Map([...byStem].map(([w, l]) => [w, Math.log(1 + intents.length / l.length)]));
  const shortlist = (text: string, n = SHOW) => {
    const score = new Map<Intent, number>();
    for (const w of new Set(content(text))) for (const it of byStem.get(w) ?? []) score.set(it, (score.get(it) ?? 0) + (idf.get(w) ?? 0));
    return [...score].sort((a, b) => b[1] - a[1] || intents.indexOf(a[0]) - intents.indexOf(b[0])).slice(0, n).map(([it]) => it);
  };
  lists = { intents, byStem, idf, request: (t) => ASKS.test(normalize(t)) || content(t).some((w) => byStem.has(w)), shortlist };
  listsKey = key;
  return lists;
}

// ---------- prompts ----------

export const REWRITE_SYSTEM = [
  "You turn what someone said to Argus, the voice assistant on their Windows PC, into one short plain command.",
  "Commands control the PC and Argus: apps, windows, music, volume, the room lights (SignalRGB), the camera, hand gestures, monitors, timers, reminders, notes, the weather, Omnex pages.",
  // Examples are deliberately NOT phrases from the test set (tests/fixtures/understanding.json), so the score is honest.
  "Indirect requests are commands. Examples: \"it's pitch black in here\" -> \"turn on the lights\"; \"the lights are blinding me\" -> \"dim the lights\"; \"I can barely hear this\" -> \"volume up\"; \"this song is boring\" -> \"next song\"; \"I have to write something in notepad\" -> \"open notepad\"; \"boil the eggs for 8 minutes\" -> \"set a timer for 8 minutes\"; \"don't let me forget the laundry at 6 pm\" -> \"remind me at 6 pm to do the laundry\"; \"should I bring an umbrella\" -> \"what's the weather\"; \"kick off the study protocol\" -> \"engage study protocol\".",
  "Fix obvious mishearings (\"paws the music\" -> \"pause the music\") and leave out names like Argus. Keep the person's own words for names, times and things.",
  'Answer JSON only: {"kind":"command","command":"<2-8 word command>"}, or {"kind":"chat"} for a question to answer or conversation, or {"kind":"none"} for noise.',
].join("\n");

const REWRITE_SCHEMA = { type: "object", properties: { kind: { type: "string", enum: ["command", "chat", "none"] }, command: { type: "string" } }, required: ["kind"] };

export function pickSystem(shown: Intent[]): string {
  return [
    "You pick the command for what someone said to Argus, the voice assistant on their Windows PC.",
    "Pick the ONE command below that does what they want and fill its slots with words from what they said. Indirect requests count (\"it's pitch black\" wants the lights on).",
    'Pick "chat" for a question to answer or conversation, "none" for noise or when no command fits.',
    "Commands:",
    ...shown.map(intentLine),
    'Answer JSON only: {"intent":"<id>","slots":{"<slot>":"<words>"},"sure":<0 to 1>}',
  ].join("\n");
}

const TOOLS_SYSTEM = "You are Argus, the voice assistant on a Windows PC. Call the one tool that does what the user wants, with arguments taken from their words. If they ask a question or chat, answer in a few words without a tool.";

/** The Ollama /api/chat body for a request (the Rust command builds the same one): not streamed, thinking off. */
export function ollamaBody(r: IntentRequest) {
  return {
    model: r.model,
    messages: [
      { role: "system", content: r.system },
      { role: "user", content: r.text },
    ],
    stream: false,
    think: false,
    keep_alive: "30m",
    ...(r.format ? { format: r.format } : {}),
    ...(r.tools ? { tools: r.tools } : {}),
    options: { temperature: 0, num_predict: r.maxTokens, num_ctx: 8192 },
  };
}

/** A short stable key for a request (recorded answers are stored under it). */
export function requestKey(r: IntentRequest): string {
  const s = JSON.stringify([r.model, r.system, r.text, r.format ? 1 : 0, r.tools ? 1 : 0]);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return `${r.model}:${h.toString(36)}:${normalize(r.text).slice(0, 40)}`;
}

// ---------- the step itself ----------

const within = <T>(p: Promise<T>, ms: number): Promise<T | null> => Promise.race([p, new Promise<null>((res) => setTimeout(() => res(null), ms))]);

/** Step 2a: the plain-command rewrite. A phrase that runs as a built-in is checked like a pick. */
async function rewrite(text: string, model: string, o: AnyOpts, ms: number): Promise<{ kind: "chat" | "none" } | { kind: "command"; command: string } | null> {
  // The closest built-in phrasings steer the wording toward ones that run ("get briefing" → "brief me"). Not for
  // sentences the router took for chat: there they lured questions into commands ("stay in the air" → air drawing).
  const near = o.chatty ? [] : intentLists().shortlist(text, 10).map((i) => `"${i.examples[0]}"`);
  const said = near.length ? `${text}\n(Phrases Argus knows that may fit: ${near.join(", ")})` : text;
  const a = await within(o.chat({ model, system: REWRITE_SYSTEM, text: said, format: REWRITE_SCHEMA, maxTokens: 32 }), ms).catch(() => null);
  const j = a?.content ? (() => { try { return JSON.parse(a.content!.replace(/<think>[\s\S]*?<\/think>/gi, "")); } catch { return null; } })() : null;
  if (!j || typeof j.kind !== "string") return null;
  if (j.kind === "chat" || j.kind === "none") return { kind: j.kind };
  return j.kind === "command" && typeof j.command === "string" && j.command.trim() ? { kind: "command", command: j.command.trim().slice(0, 120) } : null;
}

/** Step 2b: pick from the closest commands. */
async function pick(text: string, hint: string, shown: Intent[], model: string, o: AnyOpts, ms: number): Promise<Checked> {
  const tools = o.mode === "tools";
  const said = hint ? `${text}\n(It may mean: "${hint}")` : text;
  const req: IntentRequest = tools ? { model, system: TOOLS_SYSTEM, text: said, tools: ollamaTools(shown), maxTokens: 80 } : { model, system: pickSystem(shown), text: said, format: choiceSchema(shown), maxTokens: 80 };
  const a = await within(o.chat(req), ms).catch(() => null);
  return checkChoice(a ? parseChoice(a) : null, shown, text, o.decide);
}

/** A rewrite that runs as a built-in (every step allowed, details grounded in what was said) and shares a word
 *  with what was said. Indirect wordings ("I can't see anything" → "turn on the lights") share none: they go to the
 *  pick step, where the model sees the sentence itself (small models echo their prompt's examples otherwise). */
function rewriteRuns(text: string, command: string, o: AnyOpts, trusted = false): Ran | null {
  const said = new Set(content(text));
  if (!trusted && !content(command).some((w) => said.has(w))) return null;
  // A rewrite that is itself a near miss ("flip the coin" → "flip a coin") counts as that built-in.
  const d = o.decide(command);
  const r = d.kind === "run" ? { steps: d.steps, phrase: command } : d.kind === "ask" ? { steps: d.steps, phrase: d.candidate } : null;
  if (!r?.steps.length || !r.steps.every(allowed) || !grounded(text, r.steps)) return null;
  return { ok: true, kind: "run", steps: r.steps, phrase: r.phrase, sure: 1 };
}

type Ran = Extract<Checked, { kind: "run" }>;
const run = (c: Ran, via: string): IntentAnswer => ({ kind: "run", steps: c.steps, phrase: c.phrase, via });
/** The op (or app name) in an intent key: "argus_control|op=rgb_on" → "rgb_on". */
const keyOp = (key: string) => /\|op=([^|]*)/.exec(key)?.[1] ?? /\|name=([^|]*)/.exec(key)?.[1] ?? "";
/** Same command (action and its op) for the agreement check between the rewrite and the pick. */
const sig = (st: Step | undefined) => (st ? `${st.action}|${String(st.args.op ?? st.args.name ?? "")}` : "");

/** The whole step for one sentence. Null = no answer (offline, too slow, unsure): go on as before. */
export async function understandAny(text: string, o: AnyOpts): Promise<IntentAnswer> {
  const said = text.trim();
  if (!normalize(said)) return null;
  const hit = o.cache?.get(said);
  if (hit) {
    const d = o.decide(hit.phrase);
    if (d.kind === "run") {
      o.cache!.put(said, hit.phrase);
      o.learn?.(said, d.steps);
      return { kind: "run", steps: d.steps, phrase: hit.phrase, via: "understood (remembered)" };
    }
  }
  const total = o.timeoutMs ?? 6000;
  const t0 = Date.now();
  const left = () => Math.max(0, total - (Date.now() - t0));
  const done = (a: IntentAnswer): IntentAnswer => {
    if (a?.kind === "run") {
      o.cache?.put(said, a.phrase);
      o.learn?.(said, a.steps);
    }
    return a;
  };
  let saw: "chat" | "none" | null = null;
  for (const model of [o.quick, o.hard].filter((m, i, l) => m && l.indexOf(m) === i)) {
    if (left() <= 0) break;
    const smart = model !== o.quick;
    const via = smart ? "understood (smart model)" : "understood";
    let rw: Awaited<ReturnType<typeof rewrite>> = null;
    let guess: Step[] = [];
    if (!o.noRewrite) {
      rw = await rewrite(said, model, o, left());
      if (rw?.kind === "command") {
        const c = rewriteRuns(said, rw.command, o, smart);
        if (c) return done(run(c, `${via}: rewrite`));
        guess = rewriteRuns(said, rw.command, o, true)?.steps ?? [];
      } else if (rw) {
        if (o.chatty || smart) return { kind: rw.kind };
        saw = rw.kind;
      }
    }
    // The quick model's lone picks were wrong 13 times in 18 (measured): it only picks to confirm its own rewrite.
    if (left() <= 0 || (!smart && !guess.length && !o.noRewrite)) continue;
    const hint = rw?.kind === "command" ? rw.command : "";
    const L = intentLists();
    const meant = guess.length ? L.intents.filter((i) => i.action === guess[0].action && sig(guess[0]).endsWith(`|${keyOp(i.key)}`)) : [];
    const shown = [...new Set([...meant.slice(0, 2), ...L.shortlist(`${said} ${hint}`)])].slice(0, SHOW);
    if (!shown.length) continue;
    const c = await pick(said, hint, shown, model, o, left());
    if (c.ok && c.kind === "run") {
      const agree = guess.length > 0 && sig(guess[0]) === sig(c.steps[0]);
      if (agree || smart) return done(run(c, `${via}: ${agree ? "agree" : "pick"}`));
      continue;
    }
    if (c.ok && smart) return { kind: c.kind };
    if (c.ok && !hint) saw = c.kind;
  }
  return saw ? { kind: saw } : null;
}
