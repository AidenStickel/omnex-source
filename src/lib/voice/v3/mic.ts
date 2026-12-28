// Voice control: the microphone as float blocks (moved out of controller.ts for Voice control 3), with the
// browser's echo cancellation, noise suppression and level control on: the "noise cleanup" before recognition.
// (The measured gtcrn denoiser made recognition worse, so no second cleanup runs after it.)
// The Voice page picks which microphone (and speaker) and a mic boost; changing them reopens open mics.
import { errorText } from "../../api";
import { routeOutput } from "./devices";
import { playEarcon, type Earcon } from "./sounds";
import { audioSetup, micConstraints, switchOn } from "./switches";
import { softClipCurve } from "./hearGuard";

export function micError(e: unknown): string {
  const name = (e as { name?: string })?.name ?? "";
  if (name === "NotAllowedError" || name === "SecurityError")
    return "Omnex isn't allowed to use the microphone. When Omnex asks, choose Allow. On Windows also check Settings → Privacy & security → Microphone → “Let desktop apps access your microphone”. On a Mac: System Settings → Privacy & Security → Microphone → Omnex.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No microphone was found. Plug one in or pick a default microphone in your system's sound settings.";
  if (name === "NotReadableError") return "Another app is using the microphone. Close it and try again.";
  return `The microphone didn't start: ${errorText(e)}`;
}

/** The chosen microphone, or the default one when it's unplugged or gone. */
export async function openMicStream(): Promise<MediaStream> {
  const want = audioSetup().micId;
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: micConstraints(want) });
  } catch (e) {
    const name = (e as { name?: string })?.name ?? "";
    if (!want || (name !== "OverconstrainedError" && name !== "NotFoundError")) throw e;
    return navigator.mediaDevices.getUserMedia({ audio: micConstraints("") });
  }
}

const openMics = new Set<Mic>();

/** Listeners that also see every microphone block (the companion's local clap / laugh / whistle reactions).
 *  Nothing is recorded or sent: the blocks are only measured, on this PC. */
export const micTaps = new Set<(s: Float32Array, rate: number) => void>();

/** After the microphone or the boost changes: every open mic switches over (a failure keeps the old one closed and says so). */
export async function reopenMics(): Promise<void> {
  await Promise.all([...openMics].map((m) => m.reopen().catch(() => {})));
}

/** After the speaker changes: the beeps move too. */
export function rerouteMics(): void {
  openMics.forEach((m) => void routeOutput(m.ctx));
}

export class Mic {
  stream: MediaStream | null = null;
  ctx: AudioContext | null = null;
  private node: ScriptProcessorNode | null = null;
  private onFrame: ((s: Float32Array) => void) | null = null;
  rate = 48000;
  frameMs = 43;

  async open(onFrame: (s: Float32Array) => void) {
    this.onFrame = onFrame;
    this.stream = await openMicStream();
    const ctx = new AudioContext();
    this.ctx = ctx;
    if (ctx.state === "suspended") await ctx.resume().catch(() => {});
    void routeOutput(ctx);
    this.rate = ctx.sampleRate;
    const src = ctx.createMediaStreamSource(this.stream);
    // Mic boost for quiet microphones: louder blocks for both "is someone talking?" and recognition.
    const boost = ctx.createGain();
    boost.gain.value = audioSetup().micGain;
    // 2048-sample blocks (~43 ms): the end of speech is noticed sooner than with bigger blocks.
    const node = ctx.createScriptProcessor(2048, 1, 1);
    this.frameMs = (2048 / this.rate) * 1000;
    node.onaudioprocess = (e) => {
      const b = new Float32Array(e.inputBuffer.getChannelData(0));
      onFrame(b);
      micTaps.forEach((t) => t(b, this.rate));
    };
    const mute = ctx.createGain();
    mute.gain.value = 0;
    // Limiter (2026-12-27: the owner's 1.5x boost peaked at 1.5 and clipped): half the level into a soft-clip curve
    // drawn for ±2, so loud words bend smoothly under 1 instead of being cut off.
    const half = ctx.createGain();
    half.gain.value = 0.5;
    const limit = ctx.createWaveShaper();
    limit.curve = softClipCurve() as Float32Array<ArrayBuffer>;
    src.connect(boost);
    boost.connect(half);
    half.connect(limit);
    limit.connect(node);
    node.connect(mute);
    mute.connect(ctx.destination);
    this.node = node;
    openMics.add(this);
  }

  /** Same listener, new microphone or boost. */
  async reopen() {
    const f = this.onFrame;
    if (!f || !this.stream) return;
    this.close();
    await this.open(f);
  }

  close() {
    openMics.delete(this);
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
    if (switchOn("sounds")) playEarcon(this.ctx, kind);
  }
}
