// Calibration: running the spoken commands (calibrateActions.ts) and applying the active person's voice
// profile. "calibrate my voice" opens the calibration window (components/calibrate/CalibrateHost.tsx listens);
// "it's Sam" switches the profile. applyVoiceProfile runs on every settings load (VoiceControl.tsx): the
// person's brain (voice3/brain@<id>.json), wake sensitivity, hearing words and wake sound-alikes. A person
// without their own value uses the owner's.
import { activeProfile, addProfile, parseProfiles, profileKey, profileName, PROFILES_KEY, setActive } from "../../calibrate/profiles";
import { openCalibration, saveProfiles } from "../../calibrate/events";
import { api } from "../../api";
import { VOICE_PREFS_CHANGED } from "../engines";
import { EXTRA, type RunResult } from "../registry";
import type { BrainStore } from "./brainStore";
import { setProfileNames } from "./calibrateActions";
import { setLearnedAlikes } from "./wake";

export const WAKE_KEY = "device.voice.wakeSensitivity";
export const WORDS_KEY = "device.voice.promptWords";
export const ALIKES_KEY = "device.voice.wakeAlikes";

/** A setting for this person (their own value, else the owner's). */
export const profileValue = (raw: Record<string, string>, key: string, id: string): string | undefined => raw[profileKey(key, id)] ?? raw[key];

export function parseWordList(v: string | undefined): string[] {
  try {
    const x = JSON.parse(v || "[]");
    return Array.isArray(x) ? x.filter((w): w is string => typeof w === "string" && !!w.trim()).slice(0, 60) : [];
  } catch {
    return [];
  }
}

export function parseAlikes(v: string | undefined): Record<string, string[]> {
  try {
    const x = JSON.parse(v || "{}");
    if (!x || typeof x !== "object" || Array.isArray(x)) return {};
    const out: Record<string, string[]> = {};
    for (const [k, list] of Object.entries(x)) if (Array.isArray(list)) out[k] = list.filter((s): s is string => typeof s === "string").slice(-20);
    return out;
  } catch {
    return {};
  }
}

type ProfileCtl = { v3: { sensitivity: number }; setPromptWords: (w: string[]) => void; store: BrainStore };

/** The active person's voice settings and brain, applied to the controller. */
export function applyVoiceProfile(ctl: ProfileCtl, raw: Record<string, string>) {
  const pl = parseProfiles(raw[PROFILES_KEY]);
  const id = activeProfile(pl);
  setProfileNames(pl);
  ctl.v3.sensitivity = Number(profileValue(raw, WAKE_KEY, id)) || 4;
  ctl.setPromptWords(parseWordList(profileValue(raw, WORDS_KEY, id)));
  setLearnedAlikes(parseAlikes(profileValue(raw, ALIKES_KEY, id)));
  const kind = profileKey("brain", id);
  if (ctl.store.kind !== kind) void ctl.store.use(kind);
}

const str = (v: unknown) => (typeof v === "string" ? v : "");

Object.assign(EXTRA, {
  async calibrate(a): Promise<RunResult> {
    const t = str(a.tool);
    const tool = t === "camera" || t === "gesture" ? t : "voice";
    openCalibration(tool);
    return { say: tool === "camera" ? "Opening the camera calibration." : tool === "gesture" ? "Let's teach me a new gesture. Name it, pick what it does, then show it to me five times." : "Let's calibrate your voice. I'll take you through it step by step; stop whenever you like." };
  },
  async profile_switch(a): Promise<RunResult> {
    let pl = parseProfiles((await api.settingsAll().catch(() => ({}) as Record<string, string>))[PROFILES_KEY]);
    let id = str(a.id);
    let made = false;
    if (a.create === "1" && !pl.list.some((p) => p.id === id)) {
      const r = addProfile(pl, str(a.name), Date.now());
      if (!r.id) return { say: "I can't add another profile. Remove one in the calibration window first." };
      made = r.list !== pl;
      pl = r.list;
      id = r.id;
    }
    if (!pl.list.some((p) => p.id === id)) return { say: `I don't know ${str(a.name) || "them"} yet. Say “new profile for ${str(a.name) || "Sam"}”.` };
    pl = setActive(pl, id);
    await saveProfiles(pl);
    window.dispatchEvent(new Event(VOICE_PREFS_CHANGED));
    const name = profileName(pl, id);
    if (made) return { say: `Hi ${name}, I made you a profile. Say “calibrate my voice” so I learn how you talk.` };
    return { say: id === "me" ? "Back to your profile." : `Hi ${name}. I'm using your profile now.` };
  },
} satisfies typeof EXTRA);
