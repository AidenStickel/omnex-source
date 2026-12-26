// Companion voice commands ("Vio, come here", "follow me", "go to the top left corner", "bigger", "switch the
// companion to Axolotl", "do a dance"…). planVoiceOp is pure: what to say, which settings change (so the
// Companion page stays in step) and what the companion window should do. Part 1b commands (jokes, games,
// timers, modes, routines, the What's New tour…) run in ops1b.ts; Part 1c (AI status) in ops1c.ts. Loaded when
// such a command runs.
import type { RunCtx, RunResult } from "../voice/registry";
import { confirmSay, loadCompanion, openCompanion, saveCompanion, tell } from "./cmdKit";
import { planVoiceOp, type CompanionOp } from "./voicePlan";

/** Part 1c: AI status, job control, account switching (ops1c.ts). */
const PART1C = new Set(["status", "jobs", "switchacct", "statusask", "limitpick"]);
const PART1 = new Set(["come", "corner", "perch", "follow", "stay", "wander", "hide", "show", "sleep", "wake", "bigger", "smaller", "switch", "dance", "wave", "spin", "stop"]);

/** Runs a companion voice command: saves the settings, opens the window if needed, tells it what to do. */
export async function companionVoice(op: string, arg = "", ctx?: RunCtx): Promise<RunResult> {
  if (PART1C.has(op)) return run1c(op, arg, ctx);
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
