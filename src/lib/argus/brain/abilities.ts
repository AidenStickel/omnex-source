// Argus JARVIS brain, part 1, Task 1: universal abilities as tools (plan 2026-12-28-argus-jarvis-brain-part1.md;
// owner: "I don't want to constantly be making new commands"). An ability is one thing Argus can do or look up,
// described for the local model as an Ollama tool (OpenAI-style function schema) and run with Omnex's existing code
// (a voice action step, a quiet built-in phrase or a Tauri command), never reimplemented here. The hand-made groups
// live in abilities/*.ts; every other voice action Omnex knows is turned into an ability automatically (generated.ts),
// so the list grows with Omnex and the owner never writes or sees one. Pure. Tests: tests/ui/brainAbilities.test.mjs.
import type { Step } from "../../voice/commands.ts";

/** safe: only looks. undoable: changes something that's easy to undo (runs without asking). ask: always the owner's yes. */
export type Risk = "safe" | "undoable" | "ask";

export interface Prop {
  type: "string" | "number" | "integer" | "boolean" | "array";
  description?: string;
  enum?: (string | number)[];
  minimum?: number;
  maximum?: number;
  items?: { type: "string" };
}
export interface JSONSchema {
  type: "object";
  properties: Record<string, Prop>;
  required?: string[];
}

/** A HUD panel to show beside Argus (Answers, steps, details). */
export interface PanelSpec {
  id: string;
  title: string;
  lines: string[];
  /** Where the facts came from ("Offline Wikipedia: Eiffel Tower"). */
  source?: string;
}

export interface AbilityResult {
  ok: boolean;
  /** What happened or what was found, in words (fed back to the model, never spoken as is). */
  say?: string;
  panel?: PanelSpec;
  data?: unknown;
  undo?: () => Promise<void>;
  /** The short line to say when this step ends the request ("Clicked Save."; `say` keeps the details for the model). */
  spoken?: string;
  /** The model must read this before answering (a list of controls): never the last word by itself. */
  more?: boolean;
}

/** What a voice action said back. */
export interface StepOut {
  ok: boolean;
  say: string;
  undo?: Step;
}

/** What abilities may use: Omnex's own code, passed in (tests pass fakes). */
export interface AbilityCtx {
  /** Runs one voice action with the same code as saying it. */
  step: (st: Step) => Promise<StepOut>;
  /** Runs a built-in phrase without speaking (`readOnly`: only a command that looks). */
  phrase: (text: string, readOnly: boolean) => Promise<{ ok: boolean; say: string }>;
  /** A Tauri command. */
  call: <T>(cmd: string, args: Record<string, unknown>) => Promise<T>;
  /** A short question with 2-3 choices; the choice said, or null. */
  ask?: (question: string, choices: string[]) => Promise<string | null>;
  /** Undoes the last thing the brain did (its own undo list, then voice control's). */
  undo?: () => Promise<string>;
  /** Extra helpers the driver adds (memory, knowledge, skills); looked up by name. */
  ext?: Record<string, (args: Record<string, unknown>) => Promise<AbilityResult>>;
  now: () => number;
}

export type Args = Record<string, unknown>;

export interface Ability {
  /** snake_case, unique. */
  name: string;
  /** For the model: what it does (at most 160 characters). */
  description: string;
  params: JSONSchema;
  risk: Risk;
  /** Risk that depends on the arguments (closing with unsaved work, pressing "Delete"). */
  riskOf?: (args: Args) => Risk;
  /** Extra words people use for it (the deterministic picker and the routing tests). */
  words?: string[];
  /** The voice actions it covers (so generated.ts doesn't add them twice). */
  covers?: string[];
  /** The step in plain words, for the HUD and the yes/no question. */
  label?: (args: Args) => string;
  /** Work on screen or on a website: such a request may take more steps (part 2, Task 3). */
  long?: boolean;
  run: (args: Args, ctx: AbilityCtx) => Promise<AbilityResult>;
}

export const MAX_DESCRIPTION = 160;
export const NAME_RE = /^[a-z][a-z0-9_]{1,47}$/;

/** Ollama's /api/chat `tools` list. */
export function toOllamaTools(list: Ability[]): object[] {
  return list.map((a) => ({ type: "function", function: { name: a.name, description: a.description, parameters: a.params } }));
}

/** Sending, deleting, posting, buying or anything permanent always asks, whatever the ability says (owner A7). */
const RISKY = /\b(?:delete|remove|erase|wipe|send|post|publish|buy|purchase|pay|order|checkout|uninstall|format|empty|shutdown|shut_down|restart|permanent)/;
export function riskOf(a: Ability, args: Args): Risk {
  const r = a.riskOf?.(args) ?? a.risk;
  return r !== "ask" && RISKY.test(a.name.replace(/_/g, " ")) ? "ask" : r;
}

const isInt = (v: unknown) => typeof v === "number" && Number.isInteger(v);

/** Model answers are loose: "40" for 40, "true" for true, a JSON string for the whole object. */
export function coerceArgs(a: Ability, raw: unknown): Args {
  let v = raw;
  if (typeof v === "string") {
    try {
      v = JSON.parse(v);
    } catch {
      v = {};
    }
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const out: Args = {};
  for (const [k, x] of Object.entries(v as Args)) {
    const p = a.params.properties[k];
    if (!p || x === null || x === undefined || x === "") continue;
    if ((p.type === "number" || p.type === "integer") && typeof x === "string" && /^-?\d+(?:\.\d+)?%?$/.test(x.trim())) out[k] = Number(x.trim().replace("%", ""));
    else if (p.type === "boolean" && typeof x === "string" && /^(?:true|false)$/i.test(x)) out[k] = x.toLowerCase() === "true";
    else if (p.type === "string" && typeof x === "number") out[k] = String(x);
    else if (p.type === "string" && typeof x === "string" && p.enum && !p.enum.includes(x)) out[k] = p.enum.find((e) => String(e).toLowerCase() === x.toLowerCase().trim()) ?? x;
    else out[k] = x;
  }
  return out;
}

/** Null when the arguments fit the ability's schema; otherwise what is wrong, in words the model can fix. */
export function validateArgs(a: Ability, args: unknown): string | null {
  if (!args || typeof args !== "object" || Array.isArray(args)) return "The arguments must be an object.";
  const o = args as Args;
  for (const k of a.params.required ?? []) if (o[k] === undefined || o[k] === "") return `Missing "${k}".`;
  for (const [k, v] of Object.entries(o)) {
    const p = a.params.properties[k];
    if (!p) return `There is no "${k}" for ${a.name}.`;
    const ok =
      p.type === "string" ? typeof v === "string" :
      p.type === "number" ? typeof v === "number" && Number.isFinite(v) :
      p.type === "integer" ? isInt(v) :
      p.type === "boolean" ? typeof v === "boolean" :
      Array.isArray(v) && v.every((x) => typeof x === "string");
    if (!ok) return `"${k}" must be ${p.type === "array" ? "a list of words" : `a ${p.type}`}.`;
    if (p.enum && !p.enum.includes(v as string | number)) return `"${k}" must be one of: ${p.enum.join(", ")}.`;
    if (typeof v === "number" && ((p.minimum !== undefined && v < p.minimum) || (p.maximum !== undefined && v > p.maximum))) return `"${k}" must be between ${p.minimum ?? "-"} and ${p.maximum ?? "-"}.`;
    if (typeof v === "string" && v.length > 400) return `"${k}" is too long.`;
  }
  return null;
}

/** A schema from [name, prop, required?] rows. */
export function schema(rows: [string, Prop, boolean?][]): JSONSchema {
  const properties: Record<string, Prop> = {};
  const required: string[] = [];
  for (const [n, p, req] of rows) {
    properties[n] = p;
    if (req !== false) required.push(n);
  }
  return required.length ? { type: "object", properties, required } : { type: "object", properties };
}
export const str = (description: string, e?: string[]): Prop => (e ? { type: "string", description, enum: e } : { type: "string", description });
export const num = (description: string, minimum?: number, maximum?: number): Prop => ({ type: "number", description, ...(minimum !== undefined ? { minimum } : {}), ...(maximum !== undefined ? { maximum } : {}) });
export const NONE: JSONSchema = { type: "object", properties: {} };

const text = (r: StepOut | { ok: boolean; say: string }) => r.say.replace(/\s+/g, " ").trim();

/** An ability that runs one voice action (the step's own rules, undo and log apply). */
export function act(name: string, description: string, params: JSONSchema, toStep: (a: Args) => Step, o: { risk?: Risk; words?: string[]; riskOf?: (a: Args) => Risk; label?: (a: Args) => string; covers?: string[] } = {}): Ability {
  // A broad action (Spotify, camera, Argus Control, Argus Mind) keeps its own generated ability too: covers [].
  const covers = o.covers ?? [toStep(sample(params)).action];
  return {
    name, description, params, risk: o.risk ?? "undoable", riskOf: o.riskOf, words: o.words, covers, label: o.label,
    run: async (a, ctx) => {
      const r = await ctx.step(toStep(a));
      return { ok: r.ok, say: text(r) || (r.ok ? "Done." : "That didn't work."), undo: r.undo ? async () => void (await ctx.step(r.undo!)) : undefined };
    },
  };
}

/** An ability answered by a built-in phrase that only looks (the weather, what's playing, how the PC is doing). */
export function look(name: string, description: string, params: JSONSchema, toPhrase: (a: Args) => string, words?: string[], covers?: string[]): Ability {
  return {
    name, description, params, risk: "safe", words, covers,
    run: async (a, ctx) => {
      const r = await ctx.phrase(toPhrase(a), true);
      return { ok: r.ok, say: text(r) || "Nothing came back." };
    },
  };
}

/** An ability done by a built-in phrase that changes something (camera on, HUD on). */
export function phraseAct(name: string, description: string, params: JSONSchema, toPhrase: (a: Args) => string, words?: string[]): Ability {
  return {
    name, description, params, risk: "undoable", words,
    run: async (a, ctx) => {
      const r = await ctx.phrase(toPhrase(a), false);
      return { ok: r.ok, say: text(r) || (r.ok ? "Done." : "That didn't work.") };
    },
  };
}

/** An ability the driver supplies (memory, knowledge, skills): `ctx.ext[name]`. */
export function ext(name: string, description: string, params: JSONSchema, risk: Risk, words?: string[]): Ability {
  return {
    name, description, params, risk, words,
    run: async (a, ctx) => (ctx.ext?.[name] ? ctx.ext[name](a) : { ok: false, say: "That isn't available right now." }),
  };
}

/** Placeholder arguments (to read which action a step builder makes). */
function sample(p: JSONSchema): Args {
  const o: Args = {};
  for (const [k, v] of Object.entries(p.properties)) o[k] = v.enum ? v.enum[0] : v.type === "string" ? "x" : v.type === "boolean" ? true : v.type === "array" ? [] : 1;
  return o;
}

/** The ability by name (exact, then ignoring case and dashes: models write "Open-App"). */
export function findAbility(list: Ability[], name: string): Ability | undefined {
  const n = name.trim();
  return list.find((a) => a.name === n) ?? list.find((a) => a.name === n.toLowerCase().replace(/[\s-]+/g, "_"));
}
