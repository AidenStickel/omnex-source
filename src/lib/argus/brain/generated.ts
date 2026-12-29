// Argus JARVIS brain, Task 1 (owner A2: "I generate the huge ability list; the owner doesn't review"): every voice
// action Omnex knows that no hand-made ability covers becomes an ability by itself, read from the live action list
// (commands.ts ACTIONS, which the lazily installed command packs add to: Spotify, camera, Argus Mind, Control…).
// The action's own confirm rules decide its risk. The full list is the brain's registry: `allAbilities()`.
// Pure. Tests: tests/ui/brainAbilities.test.mjs.
import { ACTIONS, needsConfirm, PAGE_IDS, type ActionDef, type ArgValue, type ParamDef, type Step } from "../../voice/commands.ts";
import { MAX_DESCRIPTION, NAME_RE, type Ability, type Args, type JSONSchema, type Prop } from "./abilities.ts";
import { PC_ABILITIES } from "./abilities/pc.ts";
import { OMNEX_ABILITIES } from "./abilities/omnex.ts";
import { MIND_ABILITIES } from "./abilities/mind.ts";
import { HOME_ABILITIES } from "./abilities/home.ts";
import { SCREEN_ABILITIES } from "./abilities/screen.ts";
import { WEB_ABILITIES } from "./abilities/web.ts";
import { AWARE_ABILITIES, FILE_ABILITIES, POINT_ABILITIES, WATCH_ABILITIES } from "./abilities/more.ts";

/** Voice actions that aren't abilities: voice control's own controls (the reflex layer has them), the owner's command
 *  lists (never part of using Argus), and what the model already knows (the time and date are in its instructions). */
const SKIP = new Set(["stop", "voice_sleep", "help", "undo", "repeat", "greet", "tell_time", "tell_date", "macro_create", "macro_rename", "macro_list", "macro_delete", "voice_update_commands", "remember_fact", "forget_fact", "open_target"]);

const propOf = (p: ParamDef): Prop => {
  const description = p.describe.slice(0, 120);
  switch (p.type) {
    case "bool": return { type: "boolean", description };
    case "page": return { type: "string", description, enum: PAGE_IDS };
    case "theme": return { type: "string", description, enum: ["dark", "light"] };
    case "direction": return { type: "string", description, enum: ["up", "down", "top", "bottom"] };
    case "enum": return p.values?.length ? { type: "string", description, enum: p.values } : { type: "string", description };
    default: return { type: "string", description };
  }
};

export function schemaOf(def: ActionDef): JSONSchema {
  const properties: Record<string, Prop> = {};
  const required: string[] = [];
  for (const p of def.params) {
    properties[p.name] = propOf(p);
    if (p.required) required.push(p.name);
  }
  return required.length ? { type: "object", properties, required } : { type: "object", properties };
}

export const stepOf = (id: string, a: Args): Step => {
  const args: Record<string, ArgValue> = {};
  for (const [k, v] of Object.entries(a)) if (v !== undefined && v !== null) args[k] = typeof v === "boolean" ? v : String(v);
  return { action: id, args };
};

const cut = (t: string) => (t.length > MAX_DESCRIPTION ? `${t.slice(0, t.lastIndexOf(" ", MAX_DESCRIPTION - 2))}…` : t);

/** One ability for a voice action. */
export function fromAction(def: ActionDef, name = def.id): Ability {
  return {
    name,
    description: cut(def.describe),
    params: schemaOf(def),
    risk: def.risk === "confirm" ? "ask" : "undoable",
    riskOf: def.risk === "depends" ? (a) => (needsConfirm(stepOf(def.id, a)) ? "ask" : "undoable") : undefined,
    words: def.examples.slice(0, 4),
    covers: [def.id],
    label: undefined,
    run: async (a, ctx) => {
      const r = await ctx.step(stepOf(def.id, a));
      return { ok: r.ok, say: r.say || (r.ok ? "Done." : "That didn't work."), undo: r.undo ? async () => void (await ctx.step(r.undo!)) : undefined };
    },
  };
}

/** Abilities for the actions the hand-made ones don't cover. */
export function generateAbilities(actions: ActionDef[], made: Ability[]): Ability[] {
  const names = new Set(made.map((a) => a.name));
  const covered = new Set(made.flatMap((a) => a.covers ?? []));
  const out: Ability[] = [];
  for (const def of actions) {
    if (SKIP.has(def.id) || covered.has(def.id)) continue;
    const name = names.has(def.id) ? `do_${def.id}` : def.id;
    if (!NAME_RE.test(name) || names.has(name)) continue;
    names.add(name);
    out.push(fromAction(def, name));
  }
  return out;
}

/** The hand-made abilities, in order. */
export const HAND_MADE: Ability[] = [...PC_ABILITIES, ...OMNEX_ABILITIES, ...MIND_ABILITIES, ...HOME_ABILITIES, ...SCREEN_ABILITIES, ...WEB_ABILITIES, ...FILE_ABILITIES, ...AWARE_ABILITIES, ...POINT_ABILITIES, ...WATCH_ABILITIES];

/** Every ability now: the hand-made ones, then one for each other voice action Omnex knows. */
export function allAbilities(actions: ActionDef[] = ACTIONS): Ability[] {
  return [...HAND_MADE, ...generateAbilities(actions, HAND_MADE)];
}
