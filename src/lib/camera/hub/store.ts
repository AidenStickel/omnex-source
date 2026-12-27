// Gestures hub: reading and saving the gesture settings and profiles together (the hub, the quick menu and voice
// share it). Saving emits the camera's settings event, so the vision loop, the Gestures tab and every open hub
// follow at once.
import { emit } from "@tauri-apps/api/event";
import { api } from "../../api";
import { cameraKey, CAMERA_SETTINGS_EVENT } from "../settings";
import { decodeGestures, encodeGestures, GESTURES_SETTING, type GestureCfg } from "../gestureCfg";
import { SIGN_IDS } from "../gestureList";
import { decodeProfiles, encodeProfiles, PROFILES_SETTING, type ProfState } from "./profiles";
import { invalidateCtx } from "./ctxNow";

export async function loadHub(): Promise<{ cfg: GestureCfg; prof: ProfState; raw: Record<string, string | undefined> }> {
  const raw = await api.settingsAll().catch(() => ({}) as Record<string, string | undefined>);
  return { cfg: decodeGestures(raw, SIGN_IDS), prof: decodeProfiles(raw), raw };
}

/** Saves the gesture settings and/or the profiles, then tells everyone. */
export async function saveHub(o: { cfg?: GestureCfg; prof?: ProfState }) {
  if (o.cfg) await api.settingsSet(cameraKey(GESTURES_SETTING), encodeGestures(o.cfg)).catch(() => {});
  if (o.prof) await api.settingsSet(cameraKey(PROFILES_SETTING), encodeProfiles(o.prof)).catch(() => {});
  invalidateCtx();
  await emit(CAMERA_SETTINGS_EVENT, {}).catch(() => {});
}

/** Taught gestures' names (for labels and voice). */
export async function taughtNames(): Promise<{ id: string; name: string; cmd: string }[]> {
  const m = await import("../track/smart").catch(() => null);
  return m ? m.customGestures().map((c) => ({ id: c.id, name: c.name, cmd: c.cmd ?? "" })) : [];
}
