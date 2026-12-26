// Advanced calibration: picks the setup (camera + light) automatically. The scene check reports the light every few
// seconds; once a new light class has held for a minute (or the camera changed), the matching setup's learned data
// is loaded, a new setup starting as a copy of the one in use. The registry is per person, never synced.
import { DEFAULT_SETUP, decodeSetups, LightHold, lightClass, pickSetup, removeSetup, setupSuffix, SETUPS_KEY, type SetupList } from "./setups";
import { personKey as keyFor } from "./person";
import { personNow, setupNow } from "./smart";
import { PROFILE_KEY } from "./profile";

const hold = new LightHold();
let lastCamera = "";

const regKey = () => keyFor(SETUPS_KEY, personNow());
export function setupList(): SetupList {
  try {
    return decodeSetups(localStorage.getItem(regKey()));
  } catch {
    return decodeSetups(null);
  }
}
function saveList(sl: SetupList) {
  try {
    localStorage.setItem(regKey(), JSON.stringify(sl));
  } catch {
    // private mode
  }
}

/** The scene check's light and the camera now. Switches the setup when they settled on a different one. */
export async function noteSetup(light: string | undefined, camera: string, camLabel: string, now = Date.now()) {
  const steady = hold.update(lightClass(light), now);
  const camChanged = camera !== lastCamera;
  if (!steady && !camChanged) return;
  if (camChanged && !steady && lastCamera) return;
  lastCamera = camera;
  const r = pickSetup(setupList(), camera || "default", steady ?? lightClass(light), camLabel, now);
  saveList(r.list);
  if (r.id !== setupNow()) (await import("./learn")).setSetup(r.id, r.created);
}

/** Merges another setup into the one in use, then removes it (the dashboard). */
export async function mergeSetup(id: string) {
  if (id === setupNow()) return;
  let text: string | null = null;
  try {
    text = localStorage.getItem(keyFor(PROFILE_KEY, personNow()) + setupSuffix(id));
  } catch {
    text = null;
  }
  (await import("./learn")).mergeFrom(text);
  deleteSetup(id);
}

/** Deletes a setup and its learned data (never the one in use or the last one). */
export function deleteSetup(id: string) {
  if (id === setupNow() || id === DEFAULT_SETUP) return;
  const sl = setupList();
  saveList(removeSetup(sl, id));
  try {
    const base = keyFor(PROFILE_KEY, personNow()) + setupSuffix(id);
    localStorage.removeItem(base);
    localStorage.removeItem(keyFor("omnex.camera.smart.v1", personNow()) + setupSuffix(id));
    localStorage.removeItem(keyFor("omnex.camera.smart.v1", personNow()) + setupSuffix(id) + ".body");
  } catch {
    // nothing to remove
  }
}
