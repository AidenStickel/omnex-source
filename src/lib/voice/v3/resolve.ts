// Voice control 3: deciding what was meant, with a confidence rule (owner's answers 1, 4, 12, 13):
// - Run at once: the owner's corrections, built-in commands, phrasings (learned meanings only fill misses), custom and learned commands,
//   follow-ups, several commands in a row.
// - Ask "Did you mean …?" when one command is close (a near miss is never run without a yes).
// - "I don't have that command" with the closest 1–3 commands when nothing is close.
// - The home AI's plan only counts when it is grounded in what was said (every app, site or name it acts on
//   shares a word with the request). The 5.12 bug: whisper heard "Tai Pillow", the built-ins knew nothing,
//   and the small home model, shown "Last voice command: Open the app notepad", answered open_app notepad.
// No AI and no browser APIs here. Tests: tests/ui/voice3Resolve.test.mjs.
import { ACTIONS, matchCommand, suggestCommands, type Step } from "../commands.ts";
import { CATALOG } from "../catalog.ts";
import { matchLearned, learnedPhrases, type LearnedStore } from "../learned.ts";
import { splitParts, understand, type Macro, type VoiceMemory } from "../smart.ts";
import { cleanTranscript, normalize, similarity } from "../text.ts";
import { applyFacts, correctionFor, phrasingFor, type Brain } from "./learning.ts";
import { correctionOf } from "./choice.ts";
import { rewriteSynonyms } from "./synonyms.ts";
import { applyContext, type PcContext } from "./context.ts";
import "./actions3.ts";
import "./teachActions.ts";
import "./calibrateActions.ts";
import "./onePressActions.ts";
import "../../argus/guardian/voiceActions.ts";

export type Decision =
  | { kind: "run"; steps: Step[]; via: string; text: string; picked?: string }
  | { kind: "ask"; candidate: string; steps: Step[]; question: string }
  | { kind: "partial"; steps: Step[]; unknown: string; suggestions: string[] }
  | { kind: "none"; suggestions: string[]; reply?: string }
  | { kind: "correction"; meant: string };

export interface ResolveCtx {
  brain: Brain;
  memory: VoiceMemory;
  macros: Macro[];
  learned: LearnedStore;
  /** Start Menu app names on this computer (empty = unknown: app names aren't checked). */
  apps?: string[];
  now?: number;
  /** What is happening on the PC (the last reading; never waited for). */
  pc?: PcContext;
}

/** A near miss this close (0..1) is offered as "Did you mean …?". Below it: not a command. */
export const ASK_AT = 0.72;
/** App names: this close runs, between APP_ASK and here asks. */
const APP_RUN = 0.86;
const APP_ASK = 0.6;
const FILLER = new Set(["please", "the", "a", "an", "my", "to", "for", "me", "now", "um", "uh", "hey", "okay", "ok", "so", "can", "you", "could", "would"]);

const squash = (s: string) => s.replace(/ /g, "");
const contentWords = (s: string) => normalize(s).split(" ").filter((w) => w && !FILLER.has(w));

/** How close what was said is to a command phrase (0..1): letters with spaces ignored, and word by word. */
export function closeness(said: string, phrase: string): number {
  const a = contentWords(said);
  const b = contentWords(phrase);
  if (!a.length || !b.length) return 0;
  const chars = similarity(squash(a.join(" ")), squash(b.join(" ")));
  // Every word of the phrase must find a partner, and the request may not have many extra words.
  const per = b.map((w) => Math.max(...a.map((x) => similarity(x, w))));
  const words = per.reduce((s, x) => s + x, 0) / Math.max(b.length, a.length);
  const weakest = Math.min(...per);
  const score = Math.max(chars * 0.6 + words * 0.4, words);
  // A phrase with a word nothing resembles is not a near miss ("tai pillow" is not "open notepad").
  return weakest < 0.5 ? Math.min(score, chars * 0.5) : score;
}

let bank: string[] | null = null;
let bankOf = 0;
/** Fixed command phrases (no free text) Omnex can offer as "Did you mean …?". */
export function commandPhrases(extra: string[] = []): string[] {
  if (bankOf !== CATALOG.length) (bank = null), (bankOf = CATALOG.length);
  bank ??= [...new Set([...ACTIONS.flatMap((a) => a.examples), ...CATALOG.map((c) => c.example)])].filter((p) => p.split(" ").length <= 6);
  return [...new Set([...bank, ...extra])];
}

/** The best near miss for what was said, or null. */
export function nearMiss(said: string, phrases: string[]): { phrase: string; score: number } | null {
  let best: { phrase: string; score: number } | null = null;
  for (const p of phrases) {
    const s = closeness(said, p);
    if (s >= ASK_AT && (!best || s > best.score)) best = { phrase: p, score: s };
  }
  return best;
}

/** App names close to a spoken one: { run } when it's clearly that app, { ask } when it's only near. */
export function checkAppName(name: string, apps: string[]): { run?: string; ask?: string } {
  const n = normalize(name);
  if (!apps.length || !n) return { run: name };
  let best = { app: "", s: 0 };
  for (const app of apps) {
    const a = normalize(app);
    const s = a === n || a.startsWith(`${n} `) || a.split(" ").includes(n) ? 1 : Math.max(similarity(squash(n), squash(a)), closeness(n, a));
    if (s > best.s) best = { app, s };
  }
  if (best.s >= APP_RUN) return { run: name };
  if (best.s >= APP_ASK) return { ask: best.app };
  return {};
}

const SLOT_OF: Record<string, string> = { open_app: "name", switch_app: "name", open_website: "target", open_project: "query", open_folder: "place", open_file: "name", open_chat: "query", window: "name", play_media: "query", web_search: "query", search: "query", new_note: "text", send_message: "text", type_text: "text", timer: "duration", reminder: "text" };

/** The home AI's steps only count when what they act on was said (or comes from a fact or the last thing). */
export function grounded(heard: string, steps: Step[], known: string[] = []): boolean {
  const words = new Set([...contentWords(heard), ...known.flatMap(contentWords)]);
  const near = (w: string) => [...words].some((x) => x === w || (x.length > 2 && w.length > 2 && similarity(x, w) >= 0.7) || (x.length >= 4 && (w.startsWith(x) || x.startsWith(w))));
  for (const st of steps) {
    const slot = SLOT_OF[st.action];
    const v = slot ? st.args[slot] : undefined;
    if (typeof v !== "string" || !v.trim()) continue;
    const vw = contentWords(v);
    if (vw.length && !vw.some(near)) return false;
  }
  return true;
}

/** Steps the home AI may plan without the owner asking for chat: questions are not sent to the AI by themselves. */
export function chatWithoutAsking(heard: string, steps: Step[]): boolean {
  const asked = /\b(ask|tell|send|chat|message|question for)\b/.test(normalize(heard));
  return !asked && steps.some((s) => s.action === "send_message" || (s.action === "new_chat" && !!s.args.text));
}

/** Words that point back at the last thing (only then does the home AI see the last command). */
export const refersBack = (text: string) => /\b(it|that|this|again|same|those|them|there|one more)\b/.test(normalize(text));

const via = (source: string, macro?: string) => (source === "macro" ? `your command “${macro}”` : source === "followup" ? "follow-up" : source === "multi" ? "built-in, several" : "built-in");

function learnedHit(text: string, store: LearnedStore): Step[] | null {
  return store.commands.length ? (matchLearned(text, store)?.steps ?? null) : null;
}

/** One part of a chain: built-ins, the owner's own commands, learned commands. */
function partSteps(part: string, ctx: ResolveCtx): Step[] | null {
  const fixed = correctionFor(ctx.brain, part);
  const text = applyFacts(ctx.brain, fixed ?? part);
  const u = understand(text, ctx.memory, ctx.macros, ctx.now);
  if (u.steps.length) return u.steps;
  return phrasingFor(ctx.brain, text) ?? synonymSteps(text, ctx) ?? learnedHit(text, ctx.learned);
}

/** Rung 2: an everyday wording rewritten to a built-in ("unpause" → "play"). */
function synonymSteps(text: string, ctx: ResolveCtx): Step[] | null {
  const to = rewriteSynonyms(text);
  if (!to) return null;
  const u = understand(to, ctx.memory, ctx.macros, ctx.now);
  return u.steps.length ? u.steps : null;
}

/** What was said → a decision. `heard` is the transcript as it came from the recognizer. */
export function resolve(heard: string, ctx: ResolveCtx): Decision {
  const raw = cleanTranscript(heard);
  if (!normalize(raw)) return { kind: "none", suggestions: [] };
  const fix = correctionOf(raw);
  if (fix) return { kind: "correction", meant: fix };
  // 1. The owner's corrections and phrasings, then facts ("open my game" → "open RovePlay").
  const corrected = correctionFor(ctx.brain, raw);
  if (corrected) {
    const steps = partSteps(corrected, ctx);
    if (steps?.length) return checkApps({ kind: "run", steps, via: "your correction", text: corrected }, ctx);
  }
  const text = applyFacts(ctx.brain, raw);
  // Learned meanings (the AI's answers and watched links) only fill misses: built-ins always win.
  const phr = phrasingFor(ctx.brain, raw) ?? phrasingFor(ctx.brain, text);
  if (phr && !understand(text, ctx.memory, ctx.macros, ctx.now).steps.length) return checkApps({ kind: "run", steps: phr, via: "your phrasing", text: raw }, ctx);
  // 2. Several commands in a row: every part must be known, otherwise ask about the part that isn't.
  const parts = splitParts(text);
  if (parts.length > 1) {
    const steps: Step[] = [];
    for (const p of parts) {
      const s = partSteps(p, ctx);
      if (!s?.length) {
        const near = nearMiss(p, commandPhrases(learnedPhrases(ctx.learned)));
        if (near) return { kind: "ask", candidate: near.phrase, steps: [], question: `I didn't get “${p}”. Did you mean “${near.phrase}”?` };
        return { kind: "partial", steps, unknown: p, suggestions: suggestCommands(p, 3) };
      }
      steps.push(...s);
    }
    return checkApps({ kind: "run", steps, via: "built-in, several", text }, ctx);
  }
  // 3. One command: built-ins, follow-ups, your commands; then commands made for this computer.
  const u = understand(text, ctx.memory, ctx.macros, ctx.now);
  if (u.steps.length) return judged(checkApps({ kind: "run", steps: u.steps, via: via(u.source, u.macro), text }, ctx), text, ctx);
  const syn = synonymSteps(text, ctx);
  if (syn) return judged(checkApps({ kind: "run", steps: syn, via: "synonym", text }, ctx), text, ctx);
  const l = learnedHit(text, ctx.learned);
  if (l?.length) return checkApps({ kind: "run", steps: l, via: "made for this computer", text }, ctx);
  // 4. Close to one command: ask. Nothing close: not a command.
  const verb = fixVerb(text);
  if (verb) {
    const steps = partSteps(verb, ctx);
    if (steps?.length) return { kind: "ask", candidate: verb, steps, question: `Did you mean “${verb}”?` };
  }
  const apps = (ctx.apps ?? []).slice(0, 400).map((a) => `open ${a.toLowerCase()}`);
  const near = nearMiss(text, commandPhrases([...learnedPhrases(ctx.learned), ...ctx.macros.map((m) => m.phrase), ...ctx.brain.corrections.map((c) => c.meant), ...apps]));
  if (near) {
    const steps = partSteps(near.phrase, ctx) ?? [];
    if (steps.length) return { kind: "ask", candidate: near.phrase, steps, question: `Did you mean “${near.phrase}”?` };
  }
  return { kind: "none", suggestions: suggestions(text, ctx) };
}

const VERBS = ["open", "close", "launch", "play", "pause", "minimize", "maximize", "switch", "show", "search", "start", "stop", "mute", "unmute", "restore", "take", "set", "turn"];

/** Rung 4: a two-meaning word adjusted by what is happening on the PC (context.ts). */
const judged = (d: Decision, text: string, ctx: ResolveCtx): Decision => (ctx.pc ? (applyContext(d, text, ctx.pc) as Decision) : d);

/** "opn notepad" → "open notepad": a misheard first word that is close to a command word. */
export function fixVerb(text: string): string | null {
  const w = normalize(text).split(" ");
  if (w.length < 2 || VERBS.includes(w[0])) return null;
  let best = { v: "", s: 0 };
  for (const v of VERBS) {
    const s = similarity(w[0], v);
    if (s > best.s) best = { v, s };
  }
  return best.s >= 0.55 ? [best.v, ...w.slice(1)].join(" ") : null;
}

/** The closest 1–3 commands to offer when nothing matched. */
export function suggestions(text: string, ctx: Pick<ResolveCtx, "learned">): string[] {
  const learned = learnedPhrases(ctx.learned).filter((p) => closeness(text, p) >= 0.45).slice(0, 2);
  return [...new Set([...learned, ...suggestCommands(text, 3)])].slice(0, 3);
}

/** "open notbad" → "Did you mean open Notepad?" when the app isn't on this computer but one is close. */
const APP_ACTIONS = new Set(["open_app", "switch_app"]);
const OTHER_VERB = /^(?:type|play|search|turn|set|close|write|go|find|show|make|send|call|tell)\b/;
/** "Open notepad and spotify" is two apps, not one called "notepad and spotify" (owner, 2026-12-28), unless an app
 *  on this PC has that exact name. A part that starts another kind of request ("and type hello") leaves it alone. */
export function splitApps(st: Step, apps: string[] = []): Step[] {
  const name = String(st.args.name ?? "").trim();
  if (!APP_ACTIONS.has(st.action) || !/\s(?:and|&)\s|,/.test(name)) return [st];
  if (apps.some((a) => a.toLowerCase() === name.toLowerCase())) return [st];
  const parts = name.split(/\s*,\s*(?:and\s+)?|\s+(?:and|&)\s+(?:then\s+)?/).map((p) => p.replace(/^(?:open|launch|start|run)\s+/, "").trim()).filter(Boolean);
  if (parts.length < 2 || parts.length > 5 || parts.some((p) => OTHER_VERB.test(p) || p.split(" ").length > 4)) return [st];
  return parts.map((p) => ({ ...st, args: { ...st.args, name: p } }));
}

function checkApps(d0: Decision & { kind: "run" }, ctx: ResolveCtx): Decision {
  const split = d0.steps.flatMap((st) => splitApps(st, ctx.apps));
  const d = split.length !== d0.steps.length ? { ...d0, steps: split, via: "built-in, several" } : d0;
  if (!ctx.apps?.length) return d;
  for (const st of d.steps) {
    if (st.action !== "open_app") continue;
    const c = checkAppName(String(st.args.name ?? ""), ctx.apps);
    if (c.run) continue;
    if (c.ask) {
      const steps = d.steps.map((s) => (s === st ? { ...s, args: { ...s.args, name: c.ask!.toLowerCase() } } : s));
      return { kind: "ask", candidate: `open ${c.ask}`, steps, question: `Did you mean “open ${c.ask}”?` };
    }
    // No app like it: the Start Menu doesn't know every program, so it still runs (Rust says if it's missing).
  }
  return d;
}

/** For tests and the "Test with my voice" check: the steps a phrase runs with nothing learned. */
export const plainSteps = (text: string): Step[] | null => {
  const s = matchCommand(text);
  return s ? [s] : null;
};
