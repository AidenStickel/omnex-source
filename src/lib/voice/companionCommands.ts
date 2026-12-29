// The desktop companion by voice (tests: tests/ui/companionVoice.test.mjs). Built-in phrasings (zero tokens) for
// the companion action; the character's name or "companion" may come first ("Bot, come here"). registry.ts runs the
// action through src/lib/companion/voiceOps.ts (loaded when used). Loaded right after start-up (VoiceControl.tsx
// calls installCompanion), so the start-up script stays inside its budget; Part 1b is companionCommands1b.ts,
// Part 1c (AI status) companionCommands1c.ts.
import { addActions, matchCommand, type ArgValue, type Step } from "./commands.ts";
import { addCatalog, type CatalogEntry } from "./catalog.ts";
import { SYNONYMS } from "./v3/synonyms.ts";
import { live } from "../companion/live.ts";
import { COMPANION_1B, COMPANION_SYNONYMS, firstRules, teachRule, withoutName } from "./companionCommands1b.ts";
import { COMPANION_1C, COMPANION_1C_SYNONYMS, askRule } from "./companionCommands1c.ts";
import { COMPANION_1D } from "./companionCommands1d.ts";
import { COMPANION_MOOD } from "./companionCommandsMood.ts";
import { COMPANION_SCREEN } from "./companionCommandsScreen.ts";
import { screenFlags } from "../companion/screenHelp.ts";
import { COMPANION_MEM, memRule } from "./companionCommandsMem.ts";
import { COMPANION_PHONE } from "./companionCommandsPhone.ts";
import { ARGUS_TALK } from "../argus/talk/talkCommands.ts";

type Slots = Record<string, string>;
/** The character's name (CRT Bot, Argus) or "companion" may come first. */
const N = "[crt bot|crt|robot|bot|argus|hologram|companion|buddy] ";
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
  E("switch character (CRT Bot or Argus)", "switch the companion to CRT Bot or Argus", ["(switch|change) [the] companion to {who}", "turn into {who}", "become {who}"], (s) => st("companion", { op: "switch", arg: s.who ?? "" })),
  E("dance", "do a dance", [N + "[do a] dance [for me]"], () => st("companion", { op: "dance" })),
  E("wave", "wave at me", [N + "wave [at me|hello|hi]"], () => st("companion", { op: "wave" })),
  E("spin", "do a spin", [N + "(do a spin|spin [around])"], () => st("companion", { op: "spin" })),
  E("cut it out", "cut it out", ["cut it out", "knock it off", "stop doing that"], () => st("companion", { op: "stop" })),
];

let installed = false;
/** Puts the companion phrases in (once) and keeps the live flags (on, its own name, mode) in step with the settings. */
export function installCompanion(raw: Record<string, string | undefined> = {}) {
  live.on = raw["companion.on"] === "1";
  live.name = (raw["companion.name"] ?? "").trim().toLowerCase();
  live.mode = (raw["companion.mode"] ?? "") as typeof live.mode;
  screenFlags.help = (raw["companion.screenAware"] ?? "help") === "help";
  if (installed) return;
  installed = true;
  addCatalog([...ARGUS_TALK, ...COMPANION_PHONE, ...COMPANION_CATALOG, ...COMPANION_1B, ...COMPANION_1C, ...COMPANION_1D, ...COMPANION_MOOD, ...COMPANION_SCREEN, ...COMPANION_MEM]);
  // His mood, for "how are you feeling?" and the Companion page (sent by the companion window).
  if (typeof window !== "undefined") void import("../companion/moodLive.ts").then((m) => m.startMoodLive()).catch(() => {});
  addActions([], firstRules(matchCommand), () => null, true);
  // Part 1c: a status question's answer (yes / no, switch / pause / keep going) comes before everything else.
  addActions([], [askRule((n) => withoutName(n, live.name))], () => null, true);
  // Memory of you and lessons: a lesson's next / repeat / stop and quiz answers, "forget that", "quiz me" (first of all).
  addActions([], [memRule((n) => withoutName(n, live.name))], () => null, true);
  addActions([], [teachRule(matchCommand)], () => null);
  SYNONYMS.push(...COMPANION_SYNONYMS, ...COMPANION_1C_SYNONYMS);
  if (typeof window !== "undefined") void import("./argusMindCommands.ts").then((m) => m.installArgusMind()).catch(() => {}); // Argus Mind (part 5)
  // Reactions to other commands (screenshot flash, the timer sign, music); the reacting code loads on first use.
  if (typeof window !== "undefined")
    void import("./registry.ts").then(({ ranHooks }) => ranHooks.push((st, r) => {
      if (live.on) void import("../companion/react").then((m) => m.reactTo(st, r)).catch(() => {});
    })).catch(() => {});
}
