// Hands on: dictation by hand (owner's answer 8: hold a gesture, local speech to text, typed into the app in front).
// The "L" held starts the microphone; letting it go stops it, the local hearing model (voice3/hearing.rs) writes it
// out, and voice control's type-text step types it where the cursor is (it refuses password boxes itself). Nothing
// leaves this PC. Main window; loaded on the first dictation.
import { invoke } from "@tauri-apps/api/core";
import { Recorder } from "../../speech";

let rec: Recorder | null = null;
let busy = false;

export const dictating = () => !!rec;

/** Starts listening. Returns what to show ("" when it couldn't start). */
export async function startDictation(): Promise<string> {
  if (rec || busy) return "";
  const r = new Recorder();
  try {
    await r.start();
  } catch {
    return "";
  }
  rec = r;
  return "Listening…";
}

/** Stops, writes it out and types it. Returns what happened, in a few words. */
export async function stopDictation(): Promise<string> {
  const r = rec;
  rec = null;
  if (!r) return "";
  busy = true;
  try {
    const wav = await r.stop();
    if (!wav) return "Didn't hear anything.";
    const heard = await invoke<{ text: string }>("hearing_transcribe", { wavBase64: wav, purpose: "dictation" }).catch(() => null);
    const text = (heard?.text ?? "").trim();
    if (!text) return "Didn't catch that.";
    await invoke("pc_action", { kind: "type_text", args: { text }, confirmed: true });
    return `Typed: ${text.length > 40 ? `${text.slice(0, 39)}…` : text}`;
  } catch (e) {
    return typeof e === "string" ? e : "Couldn't type that.";
  } finally {
    busy = false;
  }
}
