// Companion Part 1d voice commands, run in the main window (loaded when one runs): opens the companion when it's
// off, saves any setting change, tells the window what to do and answers. The plan is pure in plan1d.ts.
import type { RunResult } from "../voice/registry";
import { loadCompanion, openCompanion, saveCompanion, tell } from "./cmdKit";
import { plan1d } from "./plan1d";

export async function run1d(op: string, arg: string): Promise<RunResult> {
  const s = await loadCompanion();
  const opened = !s.on;
  if (opened) await openCompanion(s);
  const p = plan1d(op, arg, s);
  await saveCompanion(p.set);
  // A new window needs a moment before it listens.
  if (p.tell) tell(p.tell.op, p.tell.arg ?? "", opened ? 2500 : 0);
  return { say: p.say, quiet: !p.say };
}
