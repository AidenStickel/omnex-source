// Hands on screen by voice, for the window a hand holds (or let go of a few seconds ago): "maximize" / "full screen",
// "half left", "half right", "restore" (zero tokens). Checked first, and only then (flag.ts heldWindow), so voice
// control's own "maximize" keeps meaning the window in front the rest of the time. Installed with the Argus hands
// phrases (argusHandsCommands.ts); the work runs in camera/voiceOps.ts → handscreen/snapRun.ts. Tests:
// tests/ui/handsSnapVoice.test.mjs.
import type { Step } from "./commands.ts";
import { heldWindow } from "../camera/handscreen/flag.ts";

const PRE = "(?:(?:hey|ok|okay) )?(?:(?:argus|omnex|computer) )?";
const IT = "(?: (?:it|this|that|this window|that window|the window))?";
const SIDE = (s: string) => `(?:half ${s}|${s} half|snap${IT} (?:to the )?${s}|(?:put|move)${IT} (?:on|to) the ${s}(?: half| side)?|${s} side)`;

export const HS_WINDOW: [RegExp, "max" | "left" | "right" | "restore"][] = [
  [new RegExp(`^${PRE}(?:maximi[sz]e${IT}|full screen${IT}|make${IT} full screen|fill the screen|go full screen)$`), "max"],
  [new RegExp(`^${PRE}${SIDE("left")}$`), "left"],
  [new RegExp(`^${PRE}${SIDE("right")}$`), "right"],
  [new RegExp(`^${PRE}(?:restore${IT}|un ?maximi[sz]e${IT}|normal size|make${IT} normal(?: size)?|exit full screen)$`), "restore"],
];

/** The snap for the held window, or null (no window held lately, or something else was said). */
export function hsWindowFirst(n: string): Step | null {
  if (!heldWindow(Date.now())) return null;
  for (const [re, kind] of HS_WINDOW) if (re.test(n)) return { action: "camera", args: { op: "hands", arg: `snap:${kind}` } };
  return null;
}
