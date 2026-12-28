// Voice control: the on/off switch for every voice feature, plus the microphone and speaker this computer
// uses (owner, 2026-12-25: "allow for all voice settings to be toggled", "change audio input and output").
// Saved per computer (device.voice.*); every switch is on by default, so nothing changes until you turn one off.
// Plain data with no browser calls, so the learning code and the tests can read it too.

export interface VoiceSwitch { id: SwitchId; label: string; hint: string }

export type SwitchId = "sounds" | "bargeIn" | "askAgain" | "learnFixes" | "memory" | "hotkey" | "micButton" | "downloadVoice";

/** Each switch, as the Voice page lists it. */
export const SWITCHES: VoiceSwitch[] = [
  { id: "sounds", label: "Feedback sounds", hint: "short beeps when Omnex starts listening, understands, or didn't understand" },
  { id: "bargeIn", label: "Talk over replies", hint: "speaking while Omnex talks stops it and takes your new command" },
  { id: "askAgain", label: "Ask again when unsure", hint: "“Sorry, say that again?” and listening again without the wake phrase" },
  { id: "learnFixes", label: "Learn from my corrections", hint: "remembers what you meant when it misheard, and your own ways of saying things" },
  { id: "memory", label: "Remember what I use", hint: "the last thing, favorites and routines, for “open it again” and filling in blanks" },
  { id: "hotkey", label: "Hotkey", hint: "the keyboard shortcut starts listening" },
  { id: "micButton", label: "Mic button", hint: "the round 🎙 button in the corner of every page" },
  { id: "downloadVoice", label: "Say when downloads finish", hint: "“LM Studio finished downloading”, and when one fails" },
];

export const SWITCH_PREFIX = "device.voice.sw.";
export const MIC_KEY = "device.voice.micId";
/** The picked microphone's name too (owner, 2026-12-28: "voice control is bypassing my muted mic"): the window's
 *  device ids are scrambled per copy of Omnex and can change, so when the saved id isn't found the name finds it. */
export const MIC_LABEL_KEY = "device.voice.micLabel";
export const SPEAKER_KEY = "device.voice.speakerId";
export const GAIN_KEY = "device.voice.micGain";

/** Mic boost: 1× (as the microphone sends it) up to 4×. */
export const GAIN_MIN = 1;
export const GAIN_MAX = 4;

export interface AudioSetup {
  /** Empty = the system's default device. */
  micId: string;
  /** The picked microphone's name ("" = none saved). */
  micLabel: string;
  speakerId: string;
  micGain: number;
}

const on: Record<SwitchId, boolean> = Object.fromEntries(SWITCHES.map((s) => [s.id, true])) as Record<SwitchId, boolean>;
const audio: AudioSetup = { micId: "", micLabel: "", speakerId: "", micGain: 1 };

/** Is this feature on? (On unless the owner turned it off.) */
export const switchOn = (id: SwitchId): boolean => on[id];

export const audioSetup = (): AudioSetup => ({ ...audio });

export function parseGain(v: string | undefined): number {
  const n = Number(v);
  return v === undefined || v.trim() === "" || !Number.isFinite(n) ? 1 : Math.min(GAIN_MAX, Math.max(GAIN_MIN, n));
}

/** Reads the switches and the devices from settings; says whether the microphone setup changed. */
export function applyVoiceSettings(raw: Record<string, string>): { micChanged: boolean; speakerChanged: boolean } {
  for (const s of SWITCHES) on[s.id] = raw[SWITCH_PREFIX + s.id] !== "0";
  const next: AudioSetup = { micId: (raw[MIC_KEY] ?? "").trim(), micLabel: (raw[MIC_LABEL_KEY] ?? "").trim(), speakerId: (raw[SPEAKER_KEY] ?? "").trim(), micGain: parseGain(raw[GAIN_KEY]) };
  const micChanged = next.micId !== audio.micId || next.micLabel !== audio.micLabel || next.micGain !== audio.micGain;
  const speakerChanged = next.speakerId !== audio.speakerId;
  Object.assign(audio, next);
  return { micChanged, speakerChanged };
}

/** What to ask the browser for: the chosen microphone, with its own cleanup on. */
export function micConstraints(micId = audio.micId): MediaTrackConstraints {
  const base: MediaTrackConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 };
  return micId ? { ...base, deviceId: { exact: micId } } : base;
}

/** Sent by the Downloads tracker when a download finishes or fails ({ name, ok, error? }). */
export const DOWNLOAD_DONE = "omnex:download-done";

/** What the voice says about a finished download. */
export function downloadLine(d: { name?: string; ok?: boolean }): string {
  const name = (d.name ?? "").trim() || "A download";
  return d.ok === false ? `${name} didn't finish downloading.` : `${name} finished downloading.`;
}
