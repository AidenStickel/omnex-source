// The desktop companion by voice (tests: tests/ui/companionVoice.test.mjs). Built-in phrasings (zero tokens) for
// the companion action; the character's name or "companion" may come first ("Vio, come here"). registry.ts runs the
// action through src/lib/companion/voiceOps.ts (loaded when used).
import type { ArgValue, Step } from "./commands.ts";
import type { CatalogEntry } from "./catalog.ts";

type Slots = Record<string, string>;
/** The character's name or "companion" may come first. */
const N = "[vio|axo|axolotl|holo|holo cube|crt bot|bot|companion|buddy] ";
const st = (action: string, args: Record<string, ArgValue>): Step => ({ action, args });
const E = (describe: string, example: string, phrases: string[], to: (s: Slots) => Step | null): CatalogEntry => ({ group: "Companion", describe, example, phrases, to });

export const COMPANION_CATALOG: CatalogEntry[] = [
  E("come here", "come here", [N + "come (here|over here|to me)"], () => st("companion", { op: "come" })),
  E("go to a corner", "go to the top left corner", [N + "go to the {where} corner", N + "go to the corner", N + "go (to|in) [the] corner"], (s) => st("companion", { op: "corner", arg: s.where ?? "" })),
  E("sit on this window", "sit on this window", [N + "[go] (sit|perch) on (this|the|that) window"], () => st("companion", { op: "perch" })),
  E("follow me", "follow me", [N + "follow me"], () => st("companion", { op: "follow" })),
  E("stay there", "stay there", [N + "stay (there|here|put)"], () => st("companion", { op: "stay" })),
  E("wander around", "wander around", [N + "(wander|roam) [around]", N + "go explore"], () => st("companion", { op: "wander" })),
  E("hide", "go away", [N + "(go away|hide|hide yourself|disappear)"], () => st("companion", { op: "hide" })),
  E("come back", "come back", [N + "(come back|show yourself|appear)"], () => st("companion", { op: "show" })),
  E("take a nap", "take a nap", [N + "(take a nap|nap time|go to bed)"], () => st("companion", { op: "sleep" })),
  E("wake up", "wake up", [N + "(wake up|rise and shine)"], () => st("companion", { op: "wake" })),
  E("bigger", "get bigger", [N + "(get|grow|be) bigger", "make (yourself|the companion) bigger"], () => st("companion", { op: "bigger" })),
  E("smaller", "get smaller", [N + "(get|shrink|be) smaller", "make (yourself|the companion) smaller"], () => st("companion", { op: "smaller" })),
  E("switch character", "switch the companion to axolotl", ["(switch|change) [the] companion to {who}", "turn into {who}", "become {who}"], (s) => st("companion", { op: "switch", arg: s.who ?? "" })),
  E("dance", "do a dance", [N + "[do a] dance [for me]"], () => st("companion", { op: "dance" })),
  E("wave", "wave at me", [N + "wave [at me|hello|hi]"], () => st("companion", { op: "wave" })),
  E("spin", "do a spin", [N + "(do a spin|spin [around])"], () => st("companion", { op: "spin" })),
  E("cut it out", "cut it out", ["cut it out", "knock it off", "stop doing that"], () => st("companion", { op: "stop" })),
];
