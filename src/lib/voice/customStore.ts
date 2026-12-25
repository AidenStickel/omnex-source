// Adding, changing and checking the owner's own commands (and Omnex-made ones) in the learned list.
// The rules: a usable phrase, no clash with a built-in, your quick commands or another command (phrases and
// other phrasings), only voice actions, at most 20 steps. Tests: tests/ui/voiceCustom.test.mjs.
import { checkCustomStep, cleanTemplate, isRisky, MAX_CUSTOM_STEPS, slotsOf, templateParts, type Origin } from "./custom.ts";
import { builtInConflict, checkStep, cleanPhrase, type LearnedCommand, type LearnedStore } from "./learned.ts";
import type { Macro } from "./smart.ts";
import { normalize, similarity } from "./text.ts";
import type { Step } from "./commands.ts";

/** Every phrase in use, with the command it belongs to. */
function phrasesInUse(store: LearnedStore, skip?: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const c of store.commands) {
    if (c.phrase === skip) continue;
    m.set(c.phrase, c.phrase);
    for (const a of c.alts ?? []) m.set(a, c.phrase);
  }
  return m;
}

/** The words of a phrase without its blanks ("search youtube for {thing}" -> "search youtube for"). */
const literal = (phrase: string) => (templateParts(phrase) ?? []).filter((p) => p.lit).map((p) => p.lit).join(" ");

/** Why a command can't be saved, or null. `original` = the phrase it had before an edit. */
export function customProblem(store: LearnedStore, cmd: LearnedCommand, macros: Macro[] = [], original?: string): string | null {
  const phrase = cleanTemplate(cmd.phrase);
  if (!phrase) return "Give it a phrase of 1 to 10 words (blanks like {thing} are fine, but not only blanks).";
  if (!cmd.steps.length) return "Add at least one step.";
  if (cmd.steps.length > MAX_CUSTOM_STEPS) return `A command can have up to ${MAX_CUSTOM_STEPS} steps.`;
  const slots = new Set(slotsOf(phrase).map((s) => s.name));
  const targets = store.targets;
  const bad = cmd.steps.findIndex((s) => !(s.action === "open_target" ? checkStep(s, targets) : checkCustomStep(s, slots)));
  if (bad >= 0) return `Step ${bad + 1} isn't complete or uses a blank the phrase doesn't have.`;
  const used = phrasesInUse(store, original);
  const mine = new Set(macros.map((m) => normalize(m.phrase)));
  for (const p of [phrase, ...(cmd.alts ?? []).map(cleanPhrase).filter(Boolean)]) {
    if (used.has(p)) return `“${p}” is already used by “${used.get(p)}”.`;
    if (mine.has(p)) return `“${p}” is already one of your quick commands.`;
    const clash = slots.size && p === phrase ? null : builtInConflict(p);
    if (clash) return `“${p}”: ${clash}. Pick other words.`;
  }
  if (slots.size && builtInConflict(literal(phrase))) return `“${literal(phrase)}” is already a built-in command. Pick other words.`;
  return null;
}

/** The ids of scanned targets a command's steps open (to check they still exist). */
export const targetsOf = (steps: Step[]) => [...new Set(steps.flatMap((s) => [s.args.target, s.args.app]).filter((x): x is string => typeof x === "string" && x.includes(":")))];

/** A command ready to keep: phrase cleaned, kind and targets worked out. */
export function makeCustom(phrase: string, steps: Step[], origin: Origin, extra: Partial<LearnedCommand> = {}, now = Date.now()): LearnedCommand {
  const kind = steps.length > 1 ? "group" : steps[0]?.action === "open_target" ? "project" : steps[0]?.action === "open_app" ? "app" : "group";
  return { kind, targets: targetsOf(steps), source: origin === "mine" ? "mine" : "auto", on: true, made: now, ...extra, phrase: cleanTemplate(phrase), steps, origin };
}

/** The list with `cmd` added (or put in place of `original`). */
export function putCustom(store: LearnedStore, cmd: LearnedCommand, original?: string): LearnedStore {
  const i = original ? store.commands.findIndex((c) => c.phrase === original) : -1;
  const commands = [...store.commands];
  if (i >= 0) commands[i] = { ...commands[i], ...cmd };
  else commands.push(cmd);
  return { ...store, commands };
}

/** Near the same phrase as one already in use (so Omnex doesn't make "open godot editor" next to "open godot"). */
export function nearDuplicate(store: LearnedStore, phrase: string, macros: Macro[] = []): string | null {
  const p = normalize(phrase);
  for (const [q, owner] of phrasesInUse(store)) if (q === p || (p.length > 6 && similarity(p, q) >= 0.9)) return owner;
  for (const m of macros) if (similarity(p, normalize(m.phrase)) >= 0.9) return m.phrase;
  return null;
}

/** Whether Omnex may switch on a command it made by itself right away (opens, shows, plays, searches). */
export const safeToTurnOn = (steps: Step[]) => !isRisky(steps);
