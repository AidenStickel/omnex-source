// Calibration framework: where progress, profiles and the calibration settings are kept (per computer, in
// device.* settings that never sync) and the window events. Progress: device.calibrate.<tool>, per profile via
// profileKey ("…@sam"). The only file of the framework that talks to Omnex's backend.
import { api } from "../api";
import { parseProgress, serializeProgress } from "./progress";
import { activeProfile, parseProfiles, profileKey, PROFILES_KEY, type ProfileList } from "./profiles";
import { LENGTH_KEY, REMIND_KEY } from "./events";
import type { CalTool, Length, Progress } from "./types";
import { parseRemind, type RemindPick } from "./remind";
export { CALIBRATE_OPEN, openCalibration, PROFILE_CHANGED, saveProfiles } from "./events";

export const progressKey = (tool: string, profile: string) => profileKey(`device.calibrate.${tool}`, profile);

export interface CalSettings { profiles: ProfileList; profile: string; length: Length; remind: RemindPick; raw: Record<string, string> }

export async function loadSettings(): Promise<CalSettings> {
  const raw = await api.settingsAll().catch(() => ({}) as Record<string, string>);
  const profiles = parseProfiles(raw[PROFILES_KEY]);
  const l = raw[LENGTH_KEY];
  return { profiles, profile: activeProfile(profiles), length: l === "normal" || l === "thorough" ? l : "quick", remind: parseRemind(raw[REMIND_KEY]), raw };
}

export const loadProgress = (raw: Record<string, string>, tool: CalTool, profile: string): Progress => parseProgress(raw[progressKey(tool.id, profile)], tool.id, profile, tool);

export const saveProgress = (p: Progress) => api.settingsSet(progressKey(p.tool, p.profile), serializeProgress(p));


export const saveLength = (l: Length) => api.settingsSet(LENGTH_KEY, l);
export const saveRemind = (r: RemindPick) => api.settingsSet(REMIND_KEY, r);
