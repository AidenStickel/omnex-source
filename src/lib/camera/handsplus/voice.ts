// Hands on by voice (camera/voiceOps.ts "hands" with "pt:…", "hints:on|off", "coach:on|off"): point and talk, and
// turning the hints panel or coaching on or off (the settings change, and a running hands on picks it up).
import { pointDo, pointOpOf } from "./pointTalk";

export async function handsPlusVoice(arg: string): Promise<string> {
  const [k, v] = arg.split(":");
  if (k === "pt") {
    const op = pointOpOf(v);
    return op ? pointDo(op) : "I didn't catch what to do there.";
  }
  const key = k === "hints" ? "hints" : "coach";
  const on = v === "on";
  const [{ api }, { emit }, { CAMERA_SETTINGS_EVENT }, { plusKey }] = await Promise.all([import("../../api"), import("@tauri-apps/api/event"), import("../settings"), import("./cfg")]);
  await api.settingsSet(plusKey(key), on ? "1" : "0").catch(() => {});
  await emit(CAMERA_SETTINGS_EVENT, {}).catch(() => {});
  if (key === "hints") return on ? "Gesture hints on." : "Gesture hints off.";
  return on ? "Okay, I'll suggest the right gesture when one keeps failing." : "Okay, no more gesture tips.";
}
