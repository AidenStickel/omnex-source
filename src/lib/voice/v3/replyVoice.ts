// Fast Brain step 1, Task 5: which voice says a reply. Argus's voice is the owner's choice, so the default stays his
// cloned voice ("clone", unchanged behavior). "fast": Kokoro says everything (starts in about 0.1 s). "auto": the
// cloned voice for set lines (short replies, made ahead and cached) and Kokoro for answers written on the spot (the
// cloned voice makes speech at about 0.6× real time, so a long answer waits on it). In the start-up bundle (the
// controller asks on every reply), so it stays tiny. Tests: tests/ui/replyVoice.test.mjs.

export type ReplyVoice = "clone" | "fast" | "auto";
export const REPLY_VOICE_KEY = "device.voice.replyVoice";

let current: ReplyVoice = "clone";
export const parseReplyVoice = (v: string | undefined): ReplyVoice => (v === "fast" || v === "auto" ? v : "clone");
export const setReplyVoice = (v: string | undefined) => void (current = parseReplyVoice(v));
export const replyVoiceNow = () => current;

export function replyVoiceFor(kind: "set-line" | "answer", setting: ReplyVoice): "clone" | "kokoro" {
  if (setting === "fast") return "kokoro";
  if (setting === "auto") return kind === "answer" ? "kokoro" : "clone";
  return "clone";
}

/** The controller's speaking mode after the switch: only a cloned-voice ("server") reply can move to Kokoro, and only
 *  when Kokoro is ready. */
export function replyMode(mode: string, answer: boolean, naturalReady: boolean, setting: ReplyVoice = current): string {
  return mode === "server" && naturalReady && replyVoiceFor(answer ? "answer" : "set-line", setting) === "kokoro" ? "natural" : mode;
}
