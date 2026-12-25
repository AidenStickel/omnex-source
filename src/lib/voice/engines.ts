// Voice control: settings and which engine runs each stage (tested in tests/ui/voiceEngines.test.mjs).
// Rules: off by default; the wake phrase is only ever heard on this computer; offline mode makes every
// stage local; a missing local engine is never silently replaced by a cloud one.

export type Stage = "local" | "cloud";

export interface VoicePrefs {
  enabled: boolean;
  /** "hotkey": listen only after the hotkey or the mic button. "wake": also listen for the wake phrase. */
  start: "hotkey" | "wake";
  wakePhrase: string;
  hotkey: string;
  hearing: Stage;
  /** The AI that turns requests the command list doesn't know into actions ("off" = commands only). */
  understanding: Stage | "off";
  /** "providerId::model", empty = the first local model that is running. */
  localModel: string;
  /** "providerId::model". */
  cloudModel: string;
  speaking: Stage | "off";
  cloudVoice: "elevenlabs" | "openai";
  /** Keep each command's recording in the Omnex data folder (voice/commands). Off by default. */
  saveAudio: boolean;
}

export const DEFAULT_WAKE = "Hey Omnex";
export const DEFAULT_HOTKEY = "Ctrl+Shift+Space";

export const DEFAULT_PREFS: VoicePrefs = {
  enabled: false,
  start: "wake",
  wakePhrase: DEFAULT_WAKE,
  hotkey: DEFAULT_HOTKEY,
  hearing: "local",
  understanding: "local",
  localModel: "",
  cloudModel: "",
  speaking: "local",
  cloudVoice: "elevenlabs",
  saveAudio: false,
};

/** "device." settings stay on this computer (sync skips them): each computer has its own microphone. */
export const PREF_KEYS: Record<keyof VoicePrefs, string> = {
  enabled: "device.voice.enabled",
  start: "device.voice.start",
  wakePhrase: "device.voice.wakePhrase",
  hotkey: "device.voice.hotkey",
  hearing: "device.voice.hearing",
  understanding: "device.voice.understanding",
  localModel: "device.voice.localModel",
  cloudModel: "device.voice.cloudModel",
  speaking: "device.voice.speaking",
  cloudVoice: "device.voice.cloudVoice",
  saveAudio: "device.voice.saveAudio",
};

/** Sent after the settings change, so the running voice control reloads them. */
export const VOICE_PREFS_CHANGED = "omnex:voice-prefs-changed";

const pick = <T extends string>(v: string | undefined, allowed: readonly T[], def: T): T => (allowed.includes(v as T) ? (v as T) : def);

export function decodePrefs(raw: Record<string, string>): VoicePrefs {
  const get = (k: keyof VoicePrefs) => raw[PREF_KEYS[k]];
  const wake = (get("wakePhrase") ?? "").trim().slice(0, 40);
  const hotkey = (get("hotkey") ?? "").trim();
  return {
    enabled: get("enabled") === "1",
    start: pick(get("start"), ["hotkey", "wake"] as const, DEFAULT_PREFS.start),
    wakePhrase: wake || DEFAULT_WAKE,
    hotkey: hotkey && parseHotkey(hotkey) ? hotkey : DEFAULT_HOTKEY,
    hearing: pick(get("hearing"), ["local", "cloud"] as const, "local"),
    understanding: pick(get("understanding"), ["local", "cloud", "off"] as const, "local"),
    localModel: (get("localModel") ?? "").trim(),
    cloudModel: (get("cloudModel") ?? "").trim(),
    speaking: pick(get("speaking"), ["local", "cloud", "off"] as const, "local"),
    cloudVoice: pick(get("cloudVoice"), ["elevenlabs", "openai"] as const, "elevenlabs"),
    saveAudio: get("saveAudio") === "1",
  };
}

export function encodePref(v: VoicePrefs[keyof VoicePrefs]): string {
  return typeof v === "boolean" ? (v ? "1" : "0") : String(v);
}

/** What is available on this computer right now. */
export interface EngineEnv {
  offline: boolean;
  /** The local whisper.cpp server answers. */
  localHearing: boolean;
  openaiKey: boolean;
  elevenlabsKey: boolean;
}

export interface Engines {
  wake: boolean;
  hotkey: boolean;
  hearing: Stage | null;
  understanding: { engine: Stage; model: string } | null;
  speaking: Stage | "off";
  cloudVoice: VoicePrefs["cloudVoice"];
  /** Plain-words reasons when something differs from the settings. */
  notes: string[];
}

export const LOCAL_HEARING_HELP = "Local hearing needs the whisper.cpp speech server on this computer (Settings → General → Push-to-talk shows how to start it).";

export function chooseEngines(p: VoicePrefs, env: EngineEnv): Engines {
  const notes: string[] = [];
  if (!p.enabled) return { wake: false, hotkey: false, hearing: null, understanding: null, speaking: "off", cloudVoice: p.cloudVoice, notes };
  const local = env.localHearing ? "local" : null;

  let hearing: Stage | null;
  if (env.offline) {
    hearing = local;
    if (p.hearing === "cloud") notes.push("Offline mode is on, so hearing runs on this computer.");
  } else if (p.hearing === "cloud") {
    hearing = env.openaiKey ? "cloud" : local;
    if (!env.openaiKey) notes.push("Cloud hearing needs an OpenAI API key (AI & Setup → Connections), so local hearing is used.");
  } else hearing = local;
  if (!hearing) notes.push(LOCAL_HEARING_HELP);

  const wake = p.start === "wake" && env.localHearing;
  if (p.start === "wake" && !env.localHearing) notes.push("The wake phrase is only heard on this computer and needs the local speech server. Until it runs, use the hotkey or the mic button.");

  let understanding: Engines["understanding"] = null;
  if (p.understanding !== "off") {
    if (env.offline || p.understanding === "local") {
      understanding = { engine: "local", model: p.localModel || "auto" };
      if (env.offline && p.understanding === "cloud") notes.push("Offline mode is on, so a local AI understands requests.");
    } else if (p.cloudModel) understanding = { engine: "cloud", model: p.cloudModel };
    else notes.push("Pick a cloud AI for understanding in Settings → General → Voice control. Until then only the built-in commands work.");
  }

  let speaking: Engines["speaking"] = p.speaking;
  if (p.speaking === "cloud") {
    const hasKey = p.cloudVoice === "openai" ? env.openaiKey : env.elevenlabsKey;
    if (env.offline) {
      speaking = "local";
      notes.push("Offline mode is on, so replies use this computer's voices.");
    } else if (!hasKey) {
      speaking = "local";
      notes.push(p.cloudVoice === "openai" ? "OpenAI voices need an OpenAI API key; this computer's voices are used." : "ElevenLabs voices need ElevenLabs connected (Accounts → ElevenLabs); this computer's voices are used.");
    }
  }
  return { wake, hotkey: true, hearing, understanding, speaking, cloudVoice: p.cloudVoice, notes };
}

export interface Hotkey {
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
  meta: boolean;
  /** Lowercase key name: "space", "v", "f9". */
  key: string;
}

export function parseHotkey(s: string): Hotkey | null {
  const parts = s.split("+").map((p) => p.trim().toLowerCase());
  const k: Hotkey = { ctrl: false, shift: false, alt: false, meta: false, key: "" };
  const keys: string[] = [];
  for (const p of parts) {
    if (p === "ctrl" || p === "control") k.ctrl = true;
    else if (p === "shift") k.shift = true;
    else if (p === "alt" || p === "option") k.alt = true;
    else if (p === "meta" || p === "cmd" || p === "win" || p === "super") k.meta = true;
    else keys.push(p);
  }
  if (keys.length !== 1 || !keys[0]) return null;
  k.key = keys[0] === " " ? "space" : keys[0];
  return k;
}

export function hotkeyMatches(h: Hotkey | null, e: { ctrlKey: boolean; shiftKey: boolean; altKey: boolean; metaKey: boolean; key: string; code: string }): boolean {
  if (!h || e.ctrlKey !== h.ctrl || e.shiftKey !== h.shift || e.altKey !== h.alt || e.metaKey !== h.meta) return false;
  const key = e.key.toLowerCase();
  if (h.key === "space") return e.code === "Space" || key === " ";
  if (h.key.length === 1 && /[a-z]/.test(h.key)) return key === h.key || e.code === `Key${h.key.toUpperCase()}`;
  if (h.key.length === 1 && /[0-9]/.test(h.key)) return key === h.key || e.code === `Digit${h.key}`;
  return key === h.key;
}
