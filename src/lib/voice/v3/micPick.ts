// Voice control: which microphone to open and what to say about the one in use (owner, 2026-12-28: "voice control
// is bypassing my muted mic": no mic was saved in the main Omnex, so it heard through the webcam while the Yeti was
// muted). The saved id is tried first, then the saved name (device.voice.micLabel: ids differ between copies of
// Omnex), else the system default. Pure, loaded when a mic opens. Tests: tests/ui/voiceMicInUse.test.mjs.

/** A microphone name compared loosely: Windows' "Default - " / "Communications - " stand-ins and a trailing USB
 *  id like "(046d:0825)" don't count, nor case or spacing. */
export function micLabelKey(label: string): string {
  return label
    .trim()
    .replace(/^(default|communications)\s*-\s*/i, "")
    .replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, "")
    .replace(/\s+/g, " ")
    .toLowerCase();
}

export type MicHow = "id" | "label" | "default";

/** Which microphone to open: the saved id when it's here, else the one with the saved name, else the system
 *  default ("default": nothing picked, or the picked one isn't here). */
export function pickMic(mics: { deviceId: string; label: string }[], id: string, label: string): { id: string; how: MicHow } {
  if (id && mics.some((m) => m.deviceId === id)) return { id, how: "id" };
  const key = micLabelKey(label);
  if (key) {
    const real = mics.filter((m) => m.deviceId && m.deviceId !== "default" && m.deviceId !== "communications");
    const hit = real.find((m) => micLabelKey(m.label) === key);
    if (hit) return { id: hit.deviceId, how: "label" };
  }
  return { id: "", how: "default" };
}

export interface MicInUse {
  /** The name of the microphone actually open. */
  label: string;
  how: MicHow;
  /** What the owner picked (empty = nothing picked). */
  picked: { id: string; label: string };
}

/** What the Voice page and the voice panel say about the microphone in use; `warn` when it isn't the picked one. */
export function micNote(m: MicInUse | null): { text: string; warn: boolean } | null {
  if (!m) return null;
  const name = m.label || "an unnamed microphone";
  if (!m.picked.id && !m.picked.label) return { text: `Listening through the system default mic: ${name}. Pick your mic on the Voice page (Mic & switches) so muting it mutes Omnex too.`, warn: true };
  if (m.how === "default") return { text: `The mic you picked (${m.picked.label || "your mic"}) isn't here, so Omnex is listening through ${name}. Muting your mic won't stop Omnex hearing through this one.`, warn: true };
  return { text: `Listening through ${name}.`, warn: false };
}
