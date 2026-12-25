// Voice control: the microphone as float blocks (moved out of controller.ts for Voice control 3), with the
// browser's echo cancellation, noise suppression and level control on: the "noise cleanup" before recognition.
// (The measured gtcrn denoiser made recognition worse, so no second cleanup runs after it.)
import { errorText } from "../../api";
import { playEarcon, type Earcon } from "./sounds";

export function micError(e: unknown): string {
  const name = (e as { name?: string })?.name ?? "";
  if (name === "NotAllowedError" || name === "SecurityError")
    return "Omnex isn't allowed to use the microphone. When Omnex asks, choose Allow. On Windows also check Settings → Privacy & security → Microphone → “Let desktop apps access your microphone”. On a Mac: System Settings → Privacy & Security → Microphone → Omnex.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No microphone was found. Plug one in or pick a default microphone in your system's sound settings.";
  if (name === "NotReadableError") return "Another app is using the microphone. Close it and try again.";
  return `The microphone didn't start: ${errorText(e)}`;
}

export class Mic {
  stream: MediaStream | null = null;
  ctx: AudioContext | null = null;
  private node: ScriptProcessorNode | null = null;
  rate = 48000;
  frameMs = 43;

  async open(onFrame: (s: Float32Array) => void) {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    const ctx = new AudioContext();
    this.ctx = ctx;
    if (ctx.state === "suspended") await ctx.resume().catch(() => {});
    this.rate = ctx.sampleRate;
    const src = ctx.createMediaStreamSource(this.stream);
    // 2048-sample blocks (~43 ms): the end of speech is noticed sooner than with bigger blocks.
    const node = ctx.createScriptProcessor(2048, 1, 1);
    this.frameMs = (2048 / this.rate) * 1000;
    node.onaudioprocess = (e) => onFrame(new Float32Array(e.inputBuffer.getChannelData(0)));
    const mute = ctx.createGain();
    mute.gain.value = 0;
    src.connect(node);
    node.connect(mute);
    mute.connect(ctx.destination);
    this.node = node;
  }

  close() {
    if (this.node) this.node.onaudioprocess = null;
    this.node?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.ctx?.close().catch(() => {});
    this.node = null;
    this.stream = null;
    this.ctx = null;
  }

  /** A short sound: listening, understood, didn't understand, still thinking, a question. */
  sound(kind: Earcon) {
    playEarcon(this.ctx, kind);
  }
}
