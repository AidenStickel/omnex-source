// Calibration framework: the light part that loads at start-up (the app shell, voice control and the buttons):
// the window events, opening a calibration, the setting names and saving the profile list. Everything else of
// the framework loads with the calibration window.
import { api } from "../api";
import { activeProfile, PROFILES_KEY, type ProfileList } from "./profiles";

/** Window event: open a calibration (detail: { tool: "voice" | "camera", only?: string[] }). */
export const CALIBRATE_OPEN = "omnex:calibrate-open";
/** Window event: the active profile changed (detail: profile id). */
export const PROFILE_CHANGED = "omnex:profile-changed";
export const REMIND_KEY = "device.calibrate.remind";
export const LENGTH_KEY = "device.calibrate.length";

/** Opens the calibration window for a tool (optionally only some sections). */
export const openCalibration = (tool: string, only?: string[]) => window.dispatchEvent(new CustomEvent(CALIBRATE_OPEN, { detail: { tool, only } }));

/** Saves the profile list and tells voice control (and the camera) to switch to the active person's data. */
export async function saveProfiles(pl: ProfileList) {
  await api.settingsSet(PROFILES_KEY, JSON.stringify(pl));
  window.dispatchEvent(new CustomEvent(PROFILE_CHANGED, { detail: activeProfile(pl) }));
}
