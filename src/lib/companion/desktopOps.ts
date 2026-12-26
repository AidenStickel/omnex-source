// Companion desktop life and screen awareness, run in the main window (loaded when one of these voice commands
// runs): "what's this?" / "help me here" / "explain this error" take a screenshot of the window in front and ask the
// LOCAL vision model (Rust companion_screen_look: in memory only, never saved, never uploaded) while the companion
// shows a small eye; the answer goes back as the reply, so it shows in his bubble and is spoken per "How much it
// talks". The settings commands ("follow me between screens", "climb on any window"…) save and confirm. The pure
// part is screenHelp.ts.
import { invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import type { RunResult } from "../voice/registry";
import { loadCompanion, saveCompanion, tell } from "./cmdKit";
import { helpAllowed, helpQuestion, planDesktop, screenFlags, SCREEN_EYE_EVENT, type HelpKind } from "./screenHelp";
import type { CompanionSettings } from "./settings";

const errText = (e: unknown) => (typeof e === "string" ? e : e instanceof Error ? e.message : String(e));

export async function runDesktop(op: string, arg: string): Promise<RunResult> {
  const s = await loadCompanion();
  if (op === "screenhelp") return screenHelp((["what", "help", "error", "looking"].includes(arg) ? arg : "what") as HelpKind, s);
  const p = planDesktop(op, arg, s);
  await saveCompanion(p.set);
  if ("screenAware" in p.set) screenFlags.help = p.set.screenAware === "help";
  return { say: p.say, quiet: !p.say };
}

async function screenHelp(kind: HelpKind, s: CompanionSettings): Promise<RunResult> {
  if (!helpAllowed(s))
    return { say: s.screenAware === "off" ? "Screen awareness is off. Turn it on in Companion, Desktop and screen." : "I only react to your apps right now. Pick “Reactions + help on ask” on the Companion page and I'll read your screen when you ask." };
  // The eye shows while the screenshot is read; he looks closely.
  void emit(SCREEN_EYE_EVENT, { on: true }).catch(() => {});
  if (s.on) tell("screenlook", "on");
  try {
    const r = await invoke<{ answer: string; model: string; ms: number }>("companion_screen_look", { question: helpQuestion(kind) });
    return { say: r.answer.trim() || "I couldn't make that out. Try again in a moment." };
  } catch (e) {
    return { say: errText(e) };
  } finally {
    void emit(SCREEN_EYE_EVENT, { on: false }).catch(() => {});
    if (s.on) tell("screenlook", "off");
  }
}
