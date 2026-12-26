// CRT Bot and the phone by voice (row 9 of the camera / companion spec): "go to my phone" walks him off this screen
// and over to the phone (the hand-off), "come back from my phone" brings him back. Zero tokens. Tests:
// tests/ui/phoneCompanion.test.mjs. Installed by companionCommands.ts.
import type { ArgValue, Step } from "./commands.ts";
import type { CatalogEntry } from "./catalog.ts";

type Slots = Record<string, string>;
const N = "[hey] [crt bot|crt|robot|bot|companion|buddy] ";
const st = (action: string, args: Record<string, ArgValue>): Step => ({ action, args });
const E = (describe: string, example: string, phrases: string[], to: (s: Slots) => Step | null): CatalogEntry => ({ group: "Companion", describe, example, phrases: phrases.map((p) => N + p), to });

export const COMPANION_PHONE: CatalogEntry[] = [
  E("go over to my phone", "go to my phone", ["(go|walk|move|hop) (over|across) to my phone", "go to my phone", "come with me (to my phone|on my phone)", "(jump|switch) to my phone"], () => st("companion", { op: "phone", arg: "handoff" })),
  E("come back from my phone", "come back from my phone", ["come back from (my|the) phone", "(leave|get off) my phone", "come back to (my|the) (pc|computer|desktop)"], () => st("companion", { op: "phone", arg: "back" })),
];
