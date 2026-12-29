// Companion voice commands ("Bot, come here", "follow me", "go to the top left corner", "bigger", "do a
// dance"…). planVoiceOp is pure: what to say, which settings change (so the
// Companion page stays in step) and what the companion window should do. Part 1b commands (jokes, games,
// timers, modes, routines, the What's New tour…) run in ops1b.ts; Part 1c (AI status) in ops1c.ts. Loaded when
// such a command runs.
import type { RunCtx, RunResult } from "../voice/registry";
import { confirmSay, loadCompanion, openCompanion, saveCompanion, tell } from "./cmdKit";
import { planVoiceOp, type CompanionOp } from "./voicePlan";
import { PART1D_OPS } from "./plan1d";

/** Part 1c: AI status, job control, account switching (ops1c.ts). */
const PART1C = new Set(["status", "jobs", "switchacct", "statusask", "limitpick"]);
/** Part 1d: making up, the toss game, cursor games, photo, toys, the menu, screens, comments (ops1d.ts). */
const PART1D = new Set(PART1D_OPS);
/** Desktop life and screen awareness: help on ask, screens, climbing, screen awareness (desktopOps.ts). */
const DESKTOP = new Set(["screenhelp", "screens", "climbon", "aware"]);
const PART1 = new Set(["come", "corner", "perch", "follow", "stay", "wander", "hide", "show", "sleep", "wake", "bigger", "smaller", "switch", "dance", "wave", "spin", "stop"]);

/** Runs a companion voice command: saves the settings, opens the window if needed, tells it what to do. */
export async function companionVoice(op: string, arg = "", ctx?: RunCtx): Promise<RunResult> {
  if (PART1C.has(op)) return run1c(op, arg, ctx);
  if (op === "lyrics") return (await import("./opsLyrics")).runLyrics(arg);
  if (op === "skill") return (await import("../localSkillsVoice")).runVoiceSkill(arg);
  if (op === "mood" || op === "moodoff") return runMood(op, arg);
  if (DESKTOP.has(op)) return (await import("./desktopOps")).runDesktop(op, arg);
  if (op === "phone") return runPhone(arg);
  if (PART1D.has(op)) return (await import("./ops1d")).run1d(op, arg);
  // Memory of you and lessons (owner's 7th and 10th answers): memory/memOps.ts, lessons/lessonOps.ts.
  if (op.startsWith("mem")) return (await import("./memory/memOps")).memVoice(op, arg);
  if (op.startsWith("lesson")) return (await import("./lessons/lessonOps")).lessonVoice(op, arg);
  if (op.startsWith("atalk")) return (await import("../argus/talk/talkOps")).talkVoice(op, arg); // Argus: talk
  if (!PART1.has(op)) return (await import("./ops1b")).run1b(op, arg, ctx);
  const s = await loadCompanion();
  const p = planVoiceOp(op as CompanionOp, arg, s);
  await saveCompanion(p.set);
  if (p.open) await openCompanion(s);
  // A new window needs a moment before it listens.
  if (p.tell) tell(p.tell.op, p.tell.arg, p.open ? 2500 : 0);
  const say = confirmSay(s, p.say, p.say, p.open);
  return { say, quiet: !say };
}

/** Part 1c commands open the companion when it's off (like Part 1b), then answer. */
async function run1c(op: string, arg: string, ctx?: RunCtx): Promise<RunResult> {
  const s = await loadCompanion();
  const m = import("./ops1c");
  if (!s.on && op === "status") {
    await openCompanion(s);
    // A new window needs a moment before it can show the card.
    await new Promise((r) => window.setTimeout(r, 2000));
  }
  return (await m).run1c(op, arg, ctx);
}

/** Emotions: "be sad" (the mood, held a while, and its reaction) or "snap out of it". Opens the companion if off. */
async function runMood(op: string, arg: string): Promise<RunResult> {
  const s = await loadCompanion();
  if (!s.on) await openCompanion(s);
  tell(op, arg, s.on ? 0 : 2500);
  return { say: "", quiet: true };
}

/** The phone: "go to my phone" (he walks off this screen and shows up on the phone) or "come back from my phone". */
async function runPhone(arg: string): Promise<RunResult> {
  const s = await loadCompanion();
  if (arg === "handoff" && !s.phoneHandoff) return { say: "Going to the phone is off. Turn it on in Companion, Phone." };
  if (!s.on) await openCompanion(s);
  tell("phone", arg === "back" ? "back" : "handoff", s.on ? 0 : 2500);
  return { say: "", quiet: true };
}
