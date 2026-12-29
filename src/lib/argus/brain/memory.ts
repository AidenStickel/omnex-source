// Argus JARVIS brain, Task 5: long-term memory (owner answer 3: "everything useful", across days, on this PC, and
// "forget that" works). Short entries (likes, people, projects, habits) kept in this computer's own setting
// (`device.argus.brain.memory`, never synced), plus the facts voice control already keeps in voice3/brain.json
// ("my game is RovePlay"). Useful facts are picked out of what the owner says by plain rules (no model, no tokens);
// the five that fit a request best go into the brain's instructions. Pure. Tests: tests/ui/brainMemory.test.mjs.
import type { AbilityResult, Args } from "./abilities.ts";

export type MemoryKind = "pref" | "person" | "project" | "habit" | "fact";
export interface Memory {
  id: number;
  text: string;
  kind: MemoryKind;
  at: number;
}
/** A voice-control fact (v3/learning.ts Fact). */
export interface KeyFact {
  key: string;
  value: string;
  at: number;
}

export const MEMORY_KEY = "device.argus.brain.memory";
export const MAX_MEMORIES = 300;
const MAX_TEXT = 200;

const norm = (t: string) => t.toLowerCase().replace(/['\u2019]/g, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const SMALL = new Set("the a an my is are was of to and or in on for with about what whats who whos do does did you i me it that this tell remember owner owners".split(" "));
const words = (t: string) => norm(t).split(" ").filter((w) => w.length > 1 && !SMALL.has(w)).map((w) => w.replace(/s$/, ""));

export function parseMemories(raw: string | undefined): Memory[] {
  try {
    const v = JSON.parse(raw ?? "[]");
    return Array.isArray(v) ? v.filter((m) => m && typeof m.text === "string" && typeof m.id === "number").slice(-MAX_MEMORIES) : [];
  } catch {
    return [];
  }
}
export const encodeMemories = (list: Memory[]) => JSON.stringify(list.slice(-MAX_MEMORIES));

/** What an entry is about ("favorite color"), so a new value replaces the old one. */
const subject = (t: string) => /^the owner(?:'s)? ([a-z ]{2,40}?) (?:is|are)\b/i.exec(t)?.[1]?.toLowerCase() ?? "";

export function addMemory(list: Memory[], text: string, now: number, kind: MemoryKind = "fact"): Memory[] {
  const t = text.replace(/\s+/g, " ").trim().slice(0, MAX_TEXT);
  if (t.length < 4) return list;
  const s = subject(t);
  const keep = list.filter((m) => norm(m.text) !== norm(t) && !(s && subject(m.text) === s));
  const id = Math.max(0, ...list.map((m) => m.id)) + 1;
  return [...keep, { id, text: t, kind, at: now }].slice(-MAX_MEMORIES);
}

/** "that", "it" or nothing = the newest; otherwise the entry that shares the most words. */
export function forgetMemory(list: Memory[], what: string): { list: Memory[]; removed: Memory | null } {
  const w = norm(what);
  let hit: Memory | null = null;
  if (!w || /^(?:that|it|this|the last one|what i just said|that last one)$/.test(w)) hit = [...list].sort((a, b) => a.at - b.at || a.id - b.id).pop() ?? null;
  else {
    const want = new Set(words(what));
    let best = 0;
    for (const m of list) {
      const n = words(m.text).filter((x) => want.has(x)).length;
      if (n > best) (best = n), (hit = m);
    }
  }
  return hit ? { list: list.filter((m) => m !== hit), removed: hit } : { list, removed: null };
}

/** The entries (and voice-control facts) that fit a request best, newest first on a tie. */
export function relevant(query: string, list: Memory[], facts: KeyFact[] = [], k = 5): string[] {
  const want = new Set(words(query));
  const all = [...list.map((m) => ({ text: m.text, at: m.at })), ...facts.map((f) => ({ text: `The owner's ${f.key} is ${f.value}`, at: f.at }))];
  return all
    .map((x) => ({ ...x, s: words(x.text).filter((w) => want.has(w)).length }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || b.at - a.at)
    .slice(0, k)
    .map((x) => x.text);
}

const PEOPLE = "wife|husband|girlfriend|boyfriend|partner|son|daughter|mom|mother|dad|father|brother|sister|best friend|friend|boss|dog|cat|kid|baby";
const VERB: Record<string, string> = { like: "likes", love: "loves", enjoy: "enjoys", prefer: "prefers", hate: "hates", dislike: "dislikes" };
const RULES: [RegExp, MemoryKind, (m: RegExpExecArray) => string][] = [
  [/\bmy (?:favorite|favourite) ([a-z ]{2,30}?) (?:is|are) (.{2,60})$/i, "pref", (m) => `The owner's favorite ${m[1]} is ${m[2]}`],
  [new RegExp(`\\bmy (${PEOPLE})(?:'?s name)? is (?:called |named )?([a-z][a-z' -]{1,40})$`, "i"), "person", (m) => `The owner's ${m[1]} is ${m[2]}`],
  [new RegExp(`^([a-z][a-z'-]{1,20}) is my (${PEOPLE})$`, "i"), "person", (m) => `The owner's ${m[2]} is ${m[1]}`],
  [/\bi(?:'m| am) (?:working on|building|making) (.{3,80})$/i, "project", (m) => `The owner is working on ${m[1]}`],
  [/\bmy (game|project|app|band|company|business|team|school|car|job)(?: project)? is (?:called |named )?(.{2,50})$/i, "project", (m) => `The owner's ${m[1]} is ${m[2]}`],
  [/\bi (?:usually|always|normally|often) (.{3,80})$/i, "habit", (m) => `The owner usually ${m[1]}`],
  [/\bi (?:really )?(like|love|enjoy|prefer|hate|dislike|can'?t stand) (.{2,60})$/i, "pref", (m) => `The owner ${VERB[m[1].toLowerCase()] ?? "can't stand"} ${m[2]}`],
];
/** "my coffee" → "their coffee" inside a kept fact. */
const third = (t: string) => t.replace(/\b(?:my)\b/gi, "their").replace(/\b(?:me)\b/gi, "them").replace(/\bI\b/g, "they");
const QUESTION = /\?\s*$|^(?:what|whats|who|whos|when|where|why|how|do|does|did|is|are|can|could|would|should|will)\b/i;

/** Useful facts in what the owner said (plain rules, no model). */
export function extractFacts(said: string): { text: string; kind: MemoryKind }[] {
  const t = said.replace(/^(?:hey |ok |okay )?argus[, ]+/i, "").replace(/^(?:(?:remember|just so you know|fyi|by the way|btw)(?: that)?[, ]+)/i, "").replace(/[.!]+$/, "").trim();
  if (!t || QUESTION.test(t) || t.split(" ").length > 25) return [];
  for (const [re, kind, make] of RULES) {
    const m = re.exec(t);
    if (m) return [{ text: third(make(m)).replace(/\s+/g, " ").trim(), kind }];
  }
  return [];
}

export interface MemoryDeps {
  load: () => Promise<Memory[]>;
  save: (list: Memory[]) => Promise<void>;
  /** Voice control's facts ("my game is RovePlay"). */
  facts: () => KeyFact[];
  /** Forgets a voice-control fact; the key forgotten, or "". */
  forgetFact?: (what: string) => string;
  now: () => number;
}

/** The three abilities' helpers for the driver (`ctx.ext`). */
export function memoryExt(d: MemoryDeps) {
  return {
    remember: async (a: Args): Promise<AbilityResult> => {
      const fact = String(a.fact ?? "").trim();
      if (fact.length < 4) return { ok: false, say: "Remember what?" };
      const kind = extractFacts(fact)[0]?.kind ?? "fact";
      await d.save(addMemory(await d.load(), fact, d.now(), kind));
      return { ok: true, say: `Kept: ${fact}` };
    },
    recall: async (a: Args): Promise<AbilityResult> => {
      const hits = relevant(String(a.query ?? ""), await d.load(), d.facts());
      return hits.length ? { ok: true, say: hits.join(" | ") } : { ok: true, say: "Nothing kept about that." };
    },
    forget: async (a: Args): Promise<AbilityResult> => {
      const what = String(a.what ?? "");
      const r = forgetMemory(await d.load(), what);
      if (r.removed) {
        await d.save(r.list);
        return { ok: true, say: `Forgotten: ${r.removed.text}` };
      }
      const key = d.forgetFact?.(what) ?? "";
      return key ? { ok: true, say: `Forgotten: ${key}` } : { ok: false, say: "Nothing kept about that." };
    },
  };
}
