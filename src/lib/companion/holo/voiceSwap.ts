// Argus's own voice (owner, 2026-12-27): while the companion is on and Argus is the character, Omnex speaks in
// Argus's voice (default the British male clone "clone:omnex-justin" on the gated server); switching back to CRT Bot
// (or turning the companion off) restores the voice from before. Pure: it returns the settings to write.
// The voice from before is kept in a "device." key, so sync never carries it to another computer.
// Tests: tests/ui/companionHolo.test.mjs.
import { HOLO_VOICE_URL } from "./id.ts";

export const VOICE_KEYS = { speaking: "device.voice.speaking", serverUrl: "device.voice.serverUrl", serverVoice: "device.voice.serverVoice" } as const;
export const BEFORE_KEY = "device.companion.voiceBefore";

interface Before { speaking: string; serverUrl: string; serverVoice: string; applied: string }

function parseBefore(raw: string | undefined): Before | null {
  if (!raw) return null;
  try {
    const b = JSON.parse(raw) as Partial<Before>;
    return typeof b?.applied === "string" ? { speaking: String(b.speaking ?? ""), serverUrl: String(b.serverUrl ?? ""), serverVoice: String(b.serverVoice ?? ""), applied: b.applied } : null;
  } catch {
    return null;
  }
}

/**
 * The settings to write now (null = nothing). `active`: the companion is on and Argus is the character.
 * `voice`: Argus's voice setting ("" = keep Omnex's own voice).
 * - becoming active: remember the current voice, then switch to Argus's;
 * - Argus's voice setting changed while active: switch to the new one;
 * - no longer active: put the old voice back, unless the owner picked another voice meanwhile (then keep theirs).
 */
export function voiceSwap(raw: Record<string, string | undefined>, o: { active: boolean; voice: string }): Record<string, string> | null {
  const before = parseBefore(raw[BEFORE_KEY]);
  const want = o.active ? o.voice.trim() : "";
  const cur = (raw[VOICE_KEYS.serverVoice] ?? "").trim();
  const argus = (v: string) => ({ [VOICE_KEYS.speaking]: "server", [VOICE_KEYS.serverUrl]: HOLO_VOICE_URL, [VOICE_KEYS.serverVoice]: v });
  if (want) {
    if (!before) {
      const b: Before = { speaking: raw[VOICE_KEYS.speaking] ?? "", serverUrl: raw[VOICE_KEYS.serverUrl] ?? "", serverVoice: raw[VOICE_KEYS.serverVoice] ?? "", applied: want };
      return { [BEFORE_KEY]: JSON.stringify(b), ...argus(want) };
    }
    if (before.applied !== want) return { [BEFORE_KEY]: JSON.stringify({ ...before, applied: want }), ...argus(want) };
    return null;
  }
  if (!before) return null;
  if (cur !== before.applied) return { [BEFORE_KEY]: "" };
  return { [BEFORE_KEY]: "", [VOICE_KEYS.speaking]: before.speaking, [VOICE_KEYS.serverUrl]: before.serverUrl, [VOICE_KEYS.serverVoice]: before.serverVoice };
}
