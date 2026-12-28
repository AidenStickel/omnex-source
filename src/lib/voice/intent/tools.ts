// "Understand any wording" (spec 2026-12-27-understanding.md): the compact tool list the local model picks from.
// Generated from the real command lists every time (catalog.ts entries, plus ACTIONS examples that the plain rules
// match), never kept by hand. Each intent is one distinct thing Omnex can do: a short id, what it does, a phrase
// template with {slots}, and one or two examples. Running an intent renders its template with the model's slot
// values and sends that phrase through the normal matcher, so a model's pick runs exactly like the spoken phrase.
// Pure: no browser or Tauri APIs. Tests: tests/ui/intentTools.test.mjs.
import type { ActionDef, ArgValue, Step } from "../commands.ts";
import type { CatalogEntry } from "../catalog.ts";

export interface Intent {
  /** Short readable id ("lights_on", "set_timer"). Unique. */
  id: string;
  /** What it does, in a few words. */
  describe: string;
  /** The phrase with slots, like "set a timer for {duration}". Rendering it must give back this intent. */
  template: string;
  /** Slot names in the template, in order. */
  slots: string[];
  /** One or two phrases that run it. */
  examples: string[];
  /** The action and fixed details it runs (slot values left out). */
  key: string;
  /** The action id (for confirm rules and "chat without asking"). */
  action: string;
  /** Every word its phrasings and description use (for picking the few to show the model). */
  words: string[];
  /** Described by the action list itself (not a catalog phrasing). */
  generic?: boolean;
}

export interface ToolSource {
  catalog: CatalogEntry[];
  actions: ActionDef[];
  /** The phrase matcher (commands.ts matchCommand). */
  match: (phrase: string) => Step | null;
  /** "Can you open X" → "open x": commands.ts forms().n. */
  norm: (phrase: string) => string;
  /** catalog.ts compilePhrase. */
  compile: (pattern: string) => RegExp;
}

/** Actions the model may never pick by itself: questions go to the brain, not to an AI chat page. */
const NEVER = new Set(["send_message", "new_chat", "type_text", "press", "ui_press", "ui_type", "press_keys", "macro_create", "macro_rename", "macro_delete", "chat_delete", "delete_last_note", "code_send", "run_automation", "voice_studio"]);

/** Never offered to the model at all, whatever their confirm rules: forgetting, deleting, wiping. */
const DESTRUCTIVE = /\b(forget|delete|remove|erase|wipe|reset|uninstall|clear all)\b/i;

/** May a model's answer run this step at all? */
export const allowed = (st: Step) => !NEVER.has(st.action) && !st.missing;

const SLOT_VALUE = "\u0001";

/** The action plus fixed details: two phrases with the same key do the same thing. */
export function keyOf(step: Step, slotValues: string[]): string {
  const vals = slotValues.map((v) => v.toLowerCase()).filter(Boolean);
  const args = Object.keys(step.args)
    .sort()
    .map((k) => {
      const v: ArgValue = step.args[k];
      const s = String(v).toLowerCase();
      return `${k}=${vals.some((x) => s === x || s.includes(x) || x.includes(s)) ? SLOT_VALUE : s}`;
    });
  return [step.action, ...args].join("|");
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter((w) => w && !["a", "an", "the", "my", "your", "of", "to", "by", "for", "and", "or", "it", "on", "in", "with", "is", "this"].includes(w))
    .slice(0, 4)
    .join("_") || "do";

/** Replaces each slot value in `n` (at the given spans) with {name}. */
function templateOf(n: string, spans: { name: string; start: number; end: number }[]): string {
  let out = n;
  for (const sp of [...spans].sort((a, b) => b.start - a.start)) out = `${out.slice(0, sp.start)}{${sp.name}}${out.slice(sp.end)}`;
  return out;
}

/** Slots of a catalog example: the named groups of the first pattern it matches, with where they sit. */
function catalogSlots(e: CatalogEntry, n: string, compile: ToolSource["compile"]) {
  for (const p of e.phrases) {
    const re = new RegExp(compile(p).source, "d");
    const m = re.exec(n) as (RegExpExecArray & { indices?: { groups?: Record<string, [number, number] | undefined> } }) | null;
    if (!m) continue;
    const spans: { name: string; start: number; end: number }[] = [];
    const values: Record<string, string> = {};
    for (const [k, v] of Object.entries(m.groups ?? {})) {
      const at = m.indices?.groups?.[k];
      if (v === undefined || !at) continue;
      // Trim the span to the trimmed value (groups are lazy, so they rarely carry spaces).
      const lead = v.length - v.trimStart().length;
      spans.push({ name: k, start: at[0] + lead, end: at[0] + lead + v.trim().length });
      values[k] = v.trim();
    }
    return { spans, values };
  }
  return null;
}

/** Slots of a plain-rule example: text details whose words appear in what was said. */
function actionSlots(def: ActionDef, step: Step, n: string) {
  const spans: { name: string; start: number; end: number }[] = [];
  const values: Record<string, string> = {};
  for (const p of def.params) {
    if (p.type !== "text") continue;
    const v = step.args[p.name];
    if (typeof v !== "string" || !v.trim()) continue;
    const low = v.toLowerCase().trim();
    const at = n.lastIndexOf(low);
    if (at < 0 || spans.some((s) => at < s.end && at + low.length > s.start)) continue;
    spans.push({ name: p.name, start: at, end: at + low.length });
    values[p.name] = low;
  }
  return { spans, values };
}

/** Every distinct thing Omnex can do by voice, generated from the live command lists. Deterministic. */
export function buildIntents(src: ToolSource): Intent[] {
  const byKey = new Map<string, Intent>();
  const order: Intent[] = [];
  const add = (describe: string, n: string, spans: { name: string; start: number; end: number }[], values: Record<string, string>, step: Step, words: string, generic = false) => {
    if (NEVER.has(step.action) || step.missing || DESTRUCTIVE.test(describe)) return;
    const template = templateOf(n, spans);
    const slots = [...spans].sort((a, b) => a.start - b.start).map((s) => s.name);
    // Rendering the template with the example's own values must give the same step back.
    const back = src.match(render(template, values));
    const key = keyOf(step, Object.values(values));
    if (!back || keyOf(back, Object.values(values)) !== key) return;
    const bag = wordsOf(`${describe} ${words} ${n}`);
    const old = byKey.get(key);
    if (old) {
      if (old.examples.length < 2 && !old.examples.includes(n)) old.examples.push(n);
      old.words = [...new Set([...old.words, ...bag])];
      // The action list's own wording is the general one ("Start a timer" beats "a timer it holds").
      if (generic && !old.generic && [...slots].sort().join() === [...old.slots].sort().join()) Object.assign(old, { describe: describe.replace(/\s+/g, " ").trim(), template, slots, generic: true, examples: [n, ...old.examples.filter((x) => x !== n)].slice(0, 2) });
      return;
    }
    const it: Intent = { id: "", describe: describe.replace(/\s+/g, " ").trim(), template, slots, examples: [n], key, action: step.action, words: bag, generic };
    byKey.set(key, it);
    order.push(it);
  };
  for (const e of src.catalog) {
    const n = src.norm(e.example);
    const found = catalogSlots(e, n, src.compile);
    if (!found) continue;
    const step = e.to(found.values);
    // The example must reach this entry through the full matcher (an earlier rule may own the words).
    const real = src.match(e.example);
    if (!step || !real || keyOf(real, Object.values(found.values)) !== keyOf(step, Object.values(found.values))) continue;
    add(e.describe, n, found.spans, found.values, step, e.phrases.join(" "));
  }
  for (const def of src.actions) {
    for (const ex of def.examples) {
      const n = src.norm(ex);
      const step = src.match(ex);
      if (!step || step.action !== def.id) continue;
      const found = actionSlots(def, step, n);
      // A long text detail that isn't a slot would be baked in ("find the bluetooth settings" every time).
      if (Object.entries(step.args).some(([k, v]) => typeof v === "string" && v.includes(" ") && !(k in found.values))) continue;
      add(def.describe.split(/(?<=\.)\s/)[0].replace(/\.$/, ""), n, found.spans, found.values, step, def.examples.join(" "), true);
    }
  }
  // Readable, unique ids in a fixed order.
  const used = new Map<string, number>();
  for (const it of order) {
    const base = slug(it.describe);
    const k = (used.get(base) ?? 0) + 1;
    used.set(base, k);
    it.id = k === 1 ? base : `${base}_${k}`;
  }
  return order;
}

/** The plain words of phrasings and descriptions: pattern marks, {slots} and digits left out. */
export function wordsOf(s: string): string[] {
  return [...new Set(s.toLowerCase().replace(/\{\w+\}/g, " ").replace(/['’]/g, "").replace(/[^a-z]+/g, " ").split(" ").filter((w) => w.length > 1))];
}

/** A template with slot values put in ("set a timer for {duration}" + 5 minutes). Unknown slots stay empty. */
export function render(template: string, values: Record<string, string>): string {
  return template
    .replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? "").trim())
    .replace(/\s+/g, " ")
    .trim();
}

/** One line per intent for the prompt: `id(slot,…): what it does. e.g. "phrase"`. */
export function intentLine(it: Intent): string {
  const args = it.slots.length ? `(${it.slots.join(",")})` : "";
  return `${it.id}${args}: ${it.describe}. e.g. ${it.examples.map((x) => `"${x}"`).join(" / ")}`;
}

/** The tool list as Ollama `tools` (function calling): one function per intent. */
export function ollamaTools(list: Intent[]) {
  return list.map((it) => ({
    type: "function",
    function: {
      name: it.id,
      description: `${it.describe}. Example: "${it.examples[0]}"`,
      parameters: { type: "object", properties: Object.fromEntries(it.slots.map((s) => [s, { type: "string" }])), required: it.slots },
    },
  }));
}

/** A JSON schema that only allows these intent ids (Ollama `format`): the model can't invent one. */
export function choiceSchema(list: Intent[]) {
  const slotNames = [...new Set(list.flatMap((i) => i.slots))];
  return {
    type: "object",
    properties: {
      intent: { type: "string", enum: [...list.map((i) => i.id), "chat", "none"] },
      slots: { type: "object", properties: Object.fromEntries(slotNames.map((s) => [s, { type: "string" }])) },
      sure: { type: "number" },
    },
    required: ["intent", "sure"],
  };
}
