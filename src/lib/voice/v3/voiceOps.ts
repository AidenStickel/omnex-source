// Voice control: changing the voice by voice ("speak faster", "use a British voice", "switch to the storyteller
// voice", "list voices"). Moved out of controller.ts for Voice control 3; behaviour unchanged.
import { NAVIGATE, api, errorText } from "../../api";
import { encodePref, PREF_KEYS, VOICE_PREFS_CHANGED, type EngineEnv, type VoicePrefs } from "../engines";
import { currentVoiceKey, ENGINE_LABEL, findVoice, isSlowEngine, quickSid, quickVoiceName, sortVoices, stepVoice, VOICE_LIBRARY_OPEN, VOICE_LIBRARY_OPEN_KEY, type LibraryVoice } from "../library";
import { loadLists, loadVoiceLibrary, makeMainVoice, playPreview, setFavorite } from "../libraryRuntime";
import type { RunResult } from "../registry";

export interface VoiceHost { prefs: VoicePrefs; env: EngineEnv }

export async function voiceSet(h: VoiceHost, what: string, value?: string): Promise<string> {
  const save = async <K extends keyof VoicePrefs>(k: K, v: VoicePrefs[K]) => {
    h.prefs = { ...h.prefs, [k]: v };
    await api.settingsSet(PREF_KEYS[k], encodePref(v));
    window.dispatchEvent(new Event(VOICE_PREFS_CHANGED));
  };
  // "Use a female voice" picks a Kokoro voice as the main voice (also when a speech-server voice was on).
  const sid = async (n: number, name: string) => {
    await save("naturalSid", n);
    if (h.prefs.speaking === "server") await save("speaking", "natural");
    return h.env.naturalVoice ? `Okay, this is ${name}.` : `Okay. ${name} plays once the natural voice is set up.`;
  };
  switch (what) {
    case "faster": await save("naturalSpeed", Math.min(2, Math.round((h.prefs.naturalSpeed + 0.15) * 100) / 100)); return "Okay, faster.";
    case "slower": await save("naturalSpeed", Math.max(0.5, Math.round((h.prefs.naturalSpeed - 0.15) * 100) / 100)); return "Okay, slower.";
    case "voice_female": return sid(3, "Heart");
    case "voice_male": return sid(16, "Michael");
    case "voice_british_female": return sid(21, "Emma");
    case "voice_british_male": return sid(26, "George");
    case "wake_phrase": {
      const p = (value ?? "").trim().slice(0, 40);
      if (!p) return "What should the wake phrase be?";
      await save("wakePhrase", p);
      return `Okay. Say “${p}” to wake me.`;
    }
    case "off": await save("enabled", false); return "Voice control is off. Turn it on again in Settings.";
    default: return "I can't change that.";
  }
}


/** Kokoro speaker id for quick replies and fallbacks (the main voice's fast twin when it has one). */
export function quickSidOf(h: VoiceHost): number {
  return quickSid(h.prefs, h.env.kokoroVoices ?? []);
}

export function quickName(h: VoiceHost): string {
  return quickVoiceName(quickSidOf(h), h.env.kokoroVoices ?? []);
}

export async function voiceLibrary(h: VoiceHost, op: string, query?: string): Promise<RunResult> {
  if (op === "open") {
    sessionStorage.setItem(VOICE_LIBRARY_OPEN_KEY, "1");
    window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "voicecontrol" }));
    window.setTimeout(() => window.dispatchEvent(new Event(VOICE_LIBRARY_OPEN)), 400);
    return { say: "Here's the voice library." };
  }
  const lib = await loadVoiceLibrary(h.prefs.serverUrl);
  const list = sortVoices(lib.voices, "name", []);
  const curKey = currentVoiceKey(h.prefs, lib.kokoroIds);
  const pick = (q?: string) => (q ? findVoice(list, q) : (list.find((v) => v.key === curKey) ?? null));
  const missing = (q?: string) => ({ say: q ? `I couldn't find a voice called “${q}”. Say “list voices” to hear them.` : "I don't know which voice is on right now." });
  switch (op) {
    case "list": {
      const { favorites } = await loadLists();
      const ready = list.filter((v) => v.available);
      const shown = [...ready.filter((v) => favorites.includes(v.key)), ...ready.filter((v) => !favorites.includes(v.key))].slice(0, 8);
      if (!ready.length) return { say: `${list.length} voices, but none can speak right now. Open the voice library to see why.` };
      return { say: `${list.length} voices, ${ready.length} ready now: ${shown.map((v) => v.name).join(", ")}${ready.length > shown.length ? ", and more" : ""}. Say “switch to the” and a name.` };
    }
    case "use": {
      const v = pick(query);
      return v ? { say: await switchVoice(h, v) } : missing(query);
    }
    case "next":
    case "previous": {
      const v = stepVoice(list, curKey, op === "next" ? 1 : -1);
      return v ? { say: await switchVoice(h, v) } : { say: "No other voice can speak right now." };
    }
    case "preview": {
      const v = pick(query);
      if (!v) return missing(query);
      try {
        await playPreview(v, h.prefs.naturalSpeed);
      } catch (e) {
        return { say: `I couldn't play ${v.name}: ${errorText(e)}` };
      }
      return { say: `Preview: ${v.name}.`, quiet: true };
    }
    case "favorite":
    case "unfavorite": {
      const v = pick(query);
      if (!v) return missing(query);
      await setFavorite(v.key, op === "favorite");
      return { say: op === "favorite" ? `${v.name} is a favorite now.` : `${v.name} isn't a favorite any more.` };
    }
    default:
      return { say: "I can't do that with the voice library." };
  }
}

async function switchVoice(h: VoiceHost, v: LibraryVoice): Promise<string> {
  const patch = await makeMainVoice(v);
  h.prefs = { ...h.prefs, ...patch };
  let say = `Okay, this is ${v.name}.`;
  if (isSlowEngine(v.engine)) {
    if (!v.available) say += ` ${ENGINE_LABEL[v.engine]} isn't running, so ${quickName(h)} speaks until it starts.`;
    else if (h.prefs.fastQuick) say += ` Quick replies stay on the fast voice; answers are read with ${v.name}.`;
  }
  return say;
}

