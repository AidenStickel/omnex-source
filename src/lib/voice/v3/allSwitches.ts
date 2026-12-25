// The Voice page's "Everything on/off" list: one switch for every voice setting (owner, 2026-12-25).
// Settings that are a choice (how replies are spoken, which AI understands, when Omnex makes commands) turn
// off to their "off" choice and back on to what you had before. Tested in tests/ui/voiceSwitches.test.mjs.
import { DEFAULT_PREFS, PREF_KEYS } from "../engines.ts";
import { AUTO_KEY, parseAutoPrefs } from "../autoCommands.ts";
import { SWITCH_PREFIX, SWITCHES } from "./switches.ts";

export interface SwitchRow { id: string; group: string; label: string; hint: string; on: boolean }

const BEFORE = "device.voice.before.";
const LIVE_WORDS = "device.voice.liveWords";

/** A setting that is a choice: its "off" value, and what to go back to when there's nothing remembered. */
const CHOICES: Record<string, { key: string; off: string; def: string }> = {
  wake: { key: PREF_KEYS.start, off: "hotkey", def: "wake" },
  speak: { key: PREF_KEYS.speaking, off: "off", def: DEFAULT_PREFS.speaking },
  understand: { key: PREF_KEYS.understanding, off: "off", def: DEFAULT_PREFS.understanding },
  shortReplies: { key: PREF_KEYS.replies, off: "silent", def: "short" },
};

const ROWS: Omit<SwitchRow, "on">[] = [
  { id: "enabled", group: "Voice control", label: "Voice control", hint: "everything below works only while this is on" },
  { id: "wake", group: "Starting", label: "Listen for the wake phrase", hint: "the microphone stays on and waits for “Hey Omnex”" },
  { id: "hotkey", group: "Starting", label: "Hotkey", hint: "" },
  { id: "micButton", group: "Starting", label: "Mic button", hint: "" },
  { id: "followUp", group: "Starting", label: "Listen for a follow-up", hint: "about 8 seconds after each command, no wake phrase needed" },
  { id: "liveWords", group: "Hearing", label: "Live words while I talk", hint: "and acting sooner on a known command" },
  { id: "askAgain", group: "Hearing", label: "", hint: "" },
  { id: "understand", group: "Understanding", label: "AI for requests that aren't commands", hint: "off: built-in and custom commands only" },
  { id: "speak", group: "Replies", label: "Speak replies", hint: "off: replies are shown only" },
  { id: "shortReplies", group: "Replies", label: "Say short replies for simple commands", hint: "off: they just happen; questions are still answered aloud" },
  { id: "fastQuick", group: "Replies", label: "Fast voice for quick replies", hint: "Kokoro says short replies at once when your main voice is slow" },
  { id: "sounds", group: "Replies", label: "", hint: "" },
  { id: "bargeIn", group: "Replies", label: "", hint: "" },
  { id: "downloadVoice", group: "Replies", label: "", hint: "" },
  { id: "learnFixes", group: "Learning", label: "", hint: "" },
  { id: "memory", group: "Learning", label: "", hint: "" },
  { id: "autoCommands", group: "Learning", label: "Omnex makes commands by itself", hint: "off: only when you say “update voice commands”" },
  { id: "saveAudio", group: "Privacy", label: "Keep each command's recording", hint: "WAV files in the Omnex data folder (voice/commands)" },
];

const SW = new Map(SWITCHES.map((s) => [s.id as string, s]));

/** Every switch with its state now. */
export function switchRows(raw: Record<string, string>): SwitchRow[] {
  return ROWS.map((r) => {
    const s = SW.get(r.id);
    return { ...r, label: r.label || s?.label || r.id, hint: r.hint || s?.hint || "", on: isOn(raw, r.id) };
  });
}

function isOn(raw: Record<string, string>, id: string): boolean {
  const c = CHOICES[id];
  if (c) return (raw[c.key] ?? c.def) !== c.off;
  if (SW.has(id)) return raw[SWITCH_PREFIX + id] !== "0";
  if (id === "enabled") return raw[PREF_KEYS.enabled] === "1";
  if (id === "saveAudio") return raw[PREF_KEYS.saveAudio] === "1";
  if (id === "followUp") return raw[PREF_KEYS.followUp] !== "0";
  if (id === "fastQuick") return raw[PREF_KEYS.fastQuick] !== "0";
  if (id === "liveWords") return raw[LIVE_WORDS] !== "false";
  if (id === "autoCommands") return parseAutoPrefs(raw[AUTO_KEY]).when !== "asked";
  return false;
}

/** The settings to save for turning one switch on or off. */
export function switchChange(raw: Record<string, string>, id: string, on: boolean): Record<string, string> {
  const c = CHOICES[id];
  if (c) {
    const now = raw[c.key] ?? c.def;
    if (!on) return now === c.off ? {} : { [c.key]: c.off, [BEFORE + id]: now };
    const back = raw[BEFORE + id];
    return { [c.key]: back && back !== c.off ? back : c.def };
  }
  if (SW.has(id)) return { [SWITCH_PREFIX + id]: on ? "1" : "0" };
  if (id === "enabled" || id === "saveAudio" || id === "followUp" || id === "fastQuick") return { [PREF_KEYS[id]]: on ? "1" : "0" };
  if (id === "liveWords") return { [LIVE_WORDS]: on ? "true" : "false" };
  if (id === "autoCommands") {
    const a = parseAutoPrefs(raw[AUTO_KEY]);
    const back = raw[BEFORE + id];
    const when = on ? (back === "daily" ? "daily" : "idle") : "asked";
    return { [AUTO_KEY]: JSON.stringify({ ...a, when }), ...(on || a.when === "asked" ? {} : { [BEFORE + id]: a.when }) };
  }
  return {};
}
