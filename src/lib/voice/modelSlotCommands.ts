// Model slots by voice (tests: tests/ui/modelSlots.test.mjs). Built-in phrasings (zero tokens) for the
// model_slots action: "switch thinking to Qwen 30B", "use the faster hearing model", "use the fast preset".
// catalog.ts puts MODEL_CATALOG first; registry.ts runs the action through modelSlotsRun.ts.
import type { ArgValue, Step } from "./commands.ts";
import type { CatalogEntry } from "./catalog.ts";
import { parseSlot } from "./modelSlots.ts";

const st = (args: Record<string, ArgValue>): Step => ({ action: "model_slots", args });
const withSlot = (slot: string | undefined, args: Record<string, ArgValue>): Step | null => {
  const key = parseSlot(slot ?? "");
  return key ? st({ ...args, slot: key }) : null;
};

export const MODEL_OPS = ["switch", "faster", "better", "preset", "rollback", "open", "status"];

export const MODEL_CATALOG: CatalogEntry[] = [
  {
    group: "Voice models", describe: "Switch a voice task to another model (tests it first)", example: "switch thinking to qwen 30b",
    phrases: ["(switch|change|set|move) [the|my] {slot} [model] to {model}", "use {model} for [the|my] {slot}"],
    to: (s) => withSlot(s.slot, { op: "switch", model: s.model }),
  },
  {
    group: "Voice models", describe: "Use the faster model for a task", example: "use the faster hearing model",
    phrases: ["(use|switch to|pick) [a|the] (faster|fastest|quicker|quickest) {slot} model", "make [the|my] {slot} faster"],
    to: (s) => withSlot(s.slot, { op: "faster" }),
  },
  {
    group: "Voice models", describe: "Use the better model for a task", example: "use the better thinking model",
    phrases: ["(use|switch to|pick) [a|the] (better|best|smarter|smartest|more accurate) {slot} model", "make [the|my] {slot} (smarter|better|more accurate)"],
    to: (s) => withSlot(s.slot, { op: "better" }),
  },
  {
    group: "Voice models", describe: "Use a model preset (Fastest, Best quality, Balanced, Gaming or your own)", example: "use the fast preset",
    phrases: ["(use|switch to|load|apply|pick) [the|my] {name} preset", "(use|switch to) [the|my] {name} models"],
    to: (s) => (s.name && !/^(voice|ai)$/.test(s.name) ? st({ op: "preset", name: s.name }) : null),
  },
  {
    group: "Voice models", describe: "Go back to the previous model for a task", example: "go back to the old hearing model",
    phrases: ["(go back to|undo|restore|switch back to) [the|my] (old|previous|last|earlier) {slot} model", "undo [the|my] {slot} (switch|change)"],
    to: (s) => withSlot(s.slot, { op: "rollback" }),
  },
  {
    group: "Voice models", describe: "Show the voice models (Models section)", example: "show my voice models",
    phrases: ["(show|open) [me] [the|my] (voice models|model slots|models section|ai models for voice)"],
    to: () => st({ op: "open" }),
  },
  {
    group: "Voice models", describe: "Which models voice control uses", example: "which models are you using",
    phrases: ["(which|what) models (are you|is omnex|am i) using", "what model (are you|is omnex) using for {slot}"],
    to: (s) => (s.slot ? withSlot(s.slot, { op: "status" }) : st({ op: "status" })),
  },
];

/** The plan line shown before it runs ("Omnex will: …"). */
export function describeModelStep(a: Record<string, ArgValue>): string {
  const slot = typeof a.slot === "string" ? a.slot : "";
  switch (a.op) {
    case "switch": return `Test ${a.model} and switch ${slot} to it`;
    case "faster": return `Test the faster ${slot} model and switch`;
    case "better": return `Test the better ${slot} model and switch`;
    case "preset": return `Use the ${a.name} preset`;
    case "rollback": return `Go back to the previous ${slot} model`;
    case "open": return "Open the voice models";
    default: return "Say which models voice control uses";
  }
}
