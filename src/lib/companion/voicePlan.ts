// Companion voice commands, the pure part: one table of what each command says, which settings change (so the
// Companion page stays in step) and what the companion window does. Part 1b adds commands here.
// Tests: tests/ui/companionVoice.test.mjs.
import { charName } from "./characters.ts";
import { HOLO_ID, HOLO_SIZE_STEPS, isHolo } from "./holo/id.ts";
import type { CompanionCharacter, CompanionSettings } from "./settings.ts";

export type CompanionOp =
  | "come" | "corner" | "perch" | "follow" | "stay" | "wander" | "hide" | "show" | "sleep" | "wake"
  | "bigger" | "smaller" | "switch" | "dance" | "wave" | "spin" | "stop";

export interface OpPlan {
  say: string;
  set: Partial<CompanionSettings>;
  /** What the companion window does ({ op, arg }), or null. */
  tell: { op: string; arg?: string } | null;
  /** Open the companion window first (it was off). */
  open: boolean;
}

export const SIZE_STEPS = [48, 72, 96, 128, 160, 200, 256];
const CORNERS: Record<string, string> = { "top left": "tl", "top right": "tr", "bottom left": "bl", "bottom right": "br", left: "bl", right: "br", top: "tr", bottom: "br", "": "br" };

/** Character from what was said ("the crt bot", "robot", "Argus", "the hologram"…); old names are nobody. */
export function whoFrom(text: string): CompanionCharacter | null {
  const t = text.toLowerCase();
  if (/\bargus\b|\bhologram\b/.test(t)) return HOLO_ID;
  if (/crt|robot|\bbot\b|tv/.test(t)) return "crt";
  return null;
}

export function planVoiceOp(op: CompanionOp, arg: string, s: CompanionSettings): OpPlan {
  const plan = (say: string, set: Partial<CompanionSettings> = {}, tell: OpPlan["tell"] = { op }, open = false): OpPlan => ({ say, set, tell, open: open || !s.on });
  const name = charName(s.character);
  switch (op) {
    case "come": return plan("On my way!");
    case "corner": {
      const c = CORNERS[arg.toLowerCase().replace(/\s*corner\s*/, "").trim()] ?? "br";
      return plan("Heading to the corner.", { roam: "stay" }, { op, arg: c });
    }
    case "perch": return plan("I'll sit on this window.", { roam: "edges" });
    case "follow": return plan("Right behind you!", { roam: "follow" });
    case "stay": return plan("I'll stay right here.", { roam: "stay" });
    case "wander": return plan("Okay, I'll look around.", { roam: "wander" });
    case "hide": return { say: "See you later.", set: {}, tell: { op }, open: false };
    case "show": return plan("I'm back!", { on: true }, { op }, true);
    case "sleep": return plan("Good night.");
    case "wake": return plan("I'm up!");
    case "bigger":
    case "smaller": {
      // Argus (the hologram) has its own size, 120–400 px.
      const holo = isHolo(s.character);
      const steps = holo ? HOLO_SIZE_STEPS : SIZE_STEPS;
      const cur = holo ? s.holoSize : s.size;
      const next = op === "bigger" ? steps.find((v) => v > cur) : [...steps].reverse().find((v) => v < cur);
      if (next === undefined) return plan(op === "bigger" ? "That's as big as I get." : "That's as small as I get.", {}, null);
      return plan(op === "bigger" ? "Growing!" : "Shrinking!", holo ? { holoSize: next } : { size: next }, { op: "poof" });
    }
    case "switch": {
      // CRT Bot or Argus the hologram (owner, 2026-12-27).
      const who = whoFrom(arg);
      if (who === s.character) return plan(`I'm already ${name}.`, {}, { op: "wave" });
      if (who) return plan(`Switching to ${charName(who)}.`, { character: who }, { op: "poof" });
      return plan(`I can be CRT Bot or Argus. Right now I'm ${name}.`, {}, { op: "wave" });
    }
    case "dance": return plan("Watch this!");
    case "wave": return plan("");
    case "spin": return plan("Wheee!");
    case "stop": return plan("Sorry!");
    default: return plan("", {}, null);
  }
}

/** What the owner said that the companion acts on even when another command took it ("go to sleep", "stop that"). */
export function heardOp(text: string): "sleep" | "stop" | "wake" | "halt" | null {
  const t = text.toLowerCase().replace(/[^a-z' ]/g, "").trim();
  // "Stop" / "never mind": it stops what it is doing at once (a dance, the ball), without taking it as a dislike.
  if (/^(stop|never ?mind|cancel|forget it|stop now)$/.test(t)) return "halt";
  if (/^(go to sleep|go to bed|sleep now|take a nap|nap time)$/.test(t)) return "sleep";
  if (/^(stop that|stop it|cut it out|knock it off|stop doing that)$/.test(t)) return "stop";
  if (/^(wake up|rise and shine)$/.test(t)) return "wake";
  return null;
}
