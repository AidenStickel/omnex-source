// Calibration: the spoken commands. "calibrate my voice" (or "… and commands") opens the voice tool,
// "calibrate my camera" the camera tool; "it's Sam" switches to Sam's profile (known names only, so "it's fine"
// stays ordinary talk), "new profile for Sam" adds one. Registered into the action list like teachActions.ts;
// calibrateRun.ts runs them. Tests: tests/ui/voiceCalibrate.test.mjs.
import { addActions, type ActionDef, type Step } from "../commands.ts";
import { parseProfiles, parseProfileSwitch, type ProfileList } from "../../calibrate/profiles.ts";

export const CALIBRATE_ACTIONS: ActionDef[] = [
  { id: "calibrate", describe: "Open a step-by-step calibration: voice and commands, or the camera.", params: [{ name: "tool", type: "enum", values: ["voice", "camera", "gesture"], required: true, describe: "which calibration" }], risk: "safe", examples: ["calibrate my voice", "calibrate my camera", "teach a new gesture"], group: "Voice" },
  { id: "profile_switch", describe: "Switch to a person's profile (their learned voice and camera data), or add one.", params: [{ name: "id", type: "text", required: true, describe: "profile id" }, { name: "name", type: "text", describe: "their name" }, { name: "create", type: "text", describe: "1 to add a new profile" }], risk: "safe", examples: ["it's Sam", "new profile for Sam"], group: "Voice" },
];

let profiles: ProfileList = parseProfiles("");
/** The profiles the "it's Sam" rule knows (VoiceControl sets them from settings). */
export const setProfileNames = (pl: ProfileList) => void (profiles = pl);

const VOICE = /^(?:please )?(?:re)?calibrate (?:my |the )?(?:voice|mic|microphone|wake word|hearing|commands|voice commands)(?: and (?:my |the )?(?:voice )?commands)?(?: now)?$|^(?:start |open )?(?:the )?voice (?:and command )?calibration$/;
const CAMERA = /^(?:please )?(?:re)?calibrate (?:my |the )?(?:camera|webcam|gestures|hands|face|expressions)(?: now)?$|^(?:start |open )?(?:the )?camera calibration$/;

const GESTURE = /^(?:please )?(?:(?:teach|show) (?:you |omnex |the camera )?(?:a |my )?(?:new |custom )gesture|(?:a )?new gesture|(?:make|add|create) (?:a )?(?:new |custom )gesture)(?: now)?$/;

/** The step for a calibration or profile phrase, or null. */
export function calibrateStep(text: string): Step | null {
  const n = text.toLowerCase().replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim();
  if (VOICE.test(n)) return { action: "calibrate", args: { tool: "voice" } };
  if (CAMERA.test(n)) return { action: "calibrate", args: { tool: "camera" } };
  if (GESTURE.test(n)) return { action: "calibrate", args: { tool: "gesture" } };
  const p = parseProfileSwitch(text, profiles);
  return p ? { action: "profile_switch", args: { id: p.id, name: p.name, create: p.create ? "1" : "0" } } : null;
}

export function describeCalibrate(s: Step): string | null {
  if (s.action === "calibrate") return s.args.tool === "camera" ? "Open the camera calibration" : s.args.tool === "gesture" ? "Teach a new gesture" : "Open the voice and command calibration";
  if (s.action === "profile_switch") return s.args.create === "1" ? `Add a profile for ${s.args.name}` : `Switch to ${s.args.name}'s profile`;
  return null;
}

let added = false;
export function installCalibrateActions() {
  if (added) return;
  added = true;
  addActions(CALIBRATE_ACTIONS, [(n, s) => calibrateStep(s || n)], describeCalibrate);
}
installCalibrateActions();
