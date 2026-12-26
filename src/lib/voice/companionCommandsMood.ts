// Companion voice commands for his emotions (spec "Emotions and more animations", owner's 4th answer: commands
// trigger moods): "be sad", "act angry", "show me bored", "look grumpy", "pretend to be scared", "cheer up",
// "snap out of it". "How are you feeling?" is Part 1b's ("feel"); it now answers with his mood. Only feelings he
// knows match (emotions.ts emotionWord), so "be quiet" and "show me your menu" still reach their own commands.
// Tests: tests/ui/companionMoods.test.mjs. Installed by companionCommands.ts.
import type { ArgValue, Step } from "./commands.ts";
import type { CatalogEntry } from "./catalog.ts";
import { emotionWord } from "../companion/emotions.ts";

type Slots = Record<string, string>;
const N = "[hey] [crt bot|crt|robot|bot|companion|buddy] ";
const st = (action: string, args: Record<string, ArgValue>): Step => ({ action, args });
const E = (describe: string, example: string, phrases: string[], to: (s: Slots) => Step | null): CatalogEntry => ({ group: "Companion", describe, example, phrases: phrases.map((p) => N + p), to });
const feeling = (s: Slots) => {
  const e = emotionWord(s.feeling ?? "");
  return e ? st("companion", { op: "mood", arg: e }) : null;
};

export const COMPANION_MOOD: CatalogEntry[] = [
  E("show an emotion", "be sad", ["(be|act|look|get|feel) [really|very|so|super|a bit|a little] {feeling}", "(pretend|try) to be {feeling}", "show me [how you look when you are|you being|your] {feeling} [face]", "(make|do|give me) [a|your] {feeling} face", "how do you look when you are {feeling}"], feeling),
  E("cheer up", "cheer up", ["cheer up", "be happy again", "smile for me"], () => st("companion", { op: "mood", arg: "joyful" })),
  E("drop the mood", "snap out of it", ["snap out of it", "(stop|quit) (being|acting) [so] {feeling}", "back to normal", "no more moods", "(stop|quit) acting"], () => st("companion", { op: "moodoff" })),
];
