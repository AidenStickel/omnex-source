// Companion: screen awareness, "help on ask" (owner's answer 4) and the desktop-life voice commands, the pure part.
// "What's this?", "help me here", "what am I looking at?", "explain this error": the question each one asks the
// LOCAL vision model about a screenshot of the window in front (Rust companion_screen_look; never saved, never
// uploaded), whether a screenshot is allowed at all (only with "Reactions + help on ask"), which of the camera and
// the screen a bare "what's this?" goes to (the camera while it's on, else the screen), and the settings the
// desktop commands change ("follow me between screens", "climb on any window", "stop watching my screen").
// Tests: tests/ui/companionDesktop.test.mjs.
import type { ClimbOn, CompanionSettings, ScreenAware, ScreenMode } from "./settings.ts";

export type HelpKind = "what" | "help" | "error" | "looking";

const BRIEF = "Answer in two or three short sentences of plain words, as a friendly desktop buddy.";

/** The question for the vision model. */
export function helpQuestion(kind: HelpKind): string {
  switch (kind) {
    case "error":
      return `Find the error message in this screenshot. Quote its key part, say what it means and the most likely fix. ${BRIEF}`;
    case "help":
      return `The user asks for help with what's in this screenshot. Say what they're doing and the most useful next step. ${BRIEF}`;
    case "looking":
      return `The user asks what they are looking at. Describe what this screenshot shows. ${BRIEF}`;
    default:
      return `What is this? Name the app and what it shows in this screenshot. ${BRIEF}`;
  }
}

/** A screenshot only with "Reactions + help on ask" (Rust checks the same setting again). */
export const helpAllowed = (s: Pick<CompanionSettings, "screenAware">) => s.screenAware === "help";

/** Main-window flags the phrase table reads without waiting: screen help is on (set from the companion settings
 *  once they load; off until then), the camera is on. */
export const screenFlags = { help: false, cameraOn: false };
/** A bare "what's this?" asks about the screen (screen help on and the camera off), else the camera. */
export const screenWins = () => screenFlags.help && !screenFlags.cameraOn;

export interface DesktopPlan { say: string; set: Partial<CompanionSettings> }

const SCREENS: Record<ScreenMode, string> = { follow: "I'll follow you from screen to screen.", all: "I'll roam all your screens.", stay: "I'll stay on this screen." };
const CLIMB: Record<ClimbOn, string> = { off: "Okay, no more climbing on windows.", active: "I'll only climb on the window you're using.", any: "I'll climb on any window!" };
const AWARE: Record<ScreenAware, string> = {
  off: "Okay, I won't watch what's on your screen.",
  react: "I'll react to your apps, but I won't read your screen.",
  help: "I'll react to your apps, and read your screen when you ask.",
};

/** A desktop-life setting by voice: op "screens" (follow | all | stay), "climbon" (off | active | any), "aware"
 *  (off | react | help). */
export function planDesktop(op: string, arg: string, s: CompanionSettings): DesktopPlan {
  if (op === "screens" && arg in SCREENS) return { say: SCREENS[arg as ScreenMode], set: arg === "stay" ? { screens: "stay", screenPick: -1 } : { screens: arg as ScreenMode } };
  if (op === "climbon" && arg in CLIMB) return { say: CLIMB[arg as ClimbOn], set: { climbOn: arg as ClimbOn } };
  if (op === "aware" && arg in AWARE) return { say: AWARE[arg as ScreenAware], set: { screenAware: arg as ScreenAware } };
  void s;
  return { say: "", set: {} };
}

/** Sent by the main window while it reads the screen: the companion shows a small eye. */
export const SCREEN_EYE_EVENT = "omnex://companion-eye";
