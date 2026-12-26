// Calibration profiles per person (owner's answer 5): the camera's learned data (tracking profile, networks,
// history) follows the active person. Reads the profile list at start and switches when the calibration window,
// a game or "it's Sam" changes it (PROFILE_CHANGED). No face recognition.
import { api } from "../../api";
import { PROFILE_CHANGED } from "../../calibrate/events";
import { activeProfile, parseProfiles, PROFILES_KEY } from "../../calibrate/profiles";
import { personNow } from "./smart";

let started = false;

async function switchTo(id: string) {
  if (id === personNow()) return;
  (await import("./learn")).setPerson(id);
}

export function startPersonSync() {
  if (started || typeof window === "undefined") return;
  started = true;
  void api.settingsAll().then((raw) => switchTo(activeProfile(parseProfiles(raw[PROFILES_KEY])))).catch(() => {});
  window.addEventListener(PROFILE_CHANGED, (e) => void switchTo(String((e as CustomEvent<string>).detail || "me")));
}
