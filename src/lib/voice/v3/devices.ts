// Voice control: the microphones and speakers on this computer, and sending Omnex's voice to the chosen one.
// (This computer's built-in Windows voices can't be moved to another speaker: they use the system default.)
import { audioSetup } from "./switches";

export interface AudioDevice { id: string; label: string }
export interface AudioDevices { mics: AudioDevice[]; speakers: AudioDevice[] }

/** Lists them; asks for the microphone once first, because device names stay hidden until it's allowed. */
export async function listAudioDevices(): Promise<AudioDevices> {
  const md = navigator.mediaDevices;
  if (!md?.enumerateDevices) return { mics: [], speakers: [] };
  let all = await md.enumerateDevices();
  if (all.some((d) => d.kind === "audioinput" && !d.label)) {
    const s = await md.getUserMedia({ audio: true }).catch(() => null);
    s?.getTracks().forEach((t) => t.stop());
    if (s) all = await md.enumerateDevices();
  }
  // "default" and "communications" are Windows' stand-ins for a real device: the empty choice covers them.
  const real = (kind: MediaDeviceKind) =>
    all.filter((d) => d.kind === kind && d.deviceId && d.deviceId !== "default" && d.deviceId !== "communications").map((d, i) => ({ id: d.deviceId, label: d.label || `${kind === "audioinput" ? "Microphone" : "Speaker"} ${i + 1}` }));
  return { mics: real("audioinput"), speakers: real("audiooutput") };
}

type Sinkable = { setSinkId?: (id: string) => Promise<void> };

/** Sends a player or an audio context to the chosen speaker (the default one when none is chosen). */
export async function routeOutput(target: HTMLMediaElement | AudioContext | null, speakerId = audioSetup().speakerId): Promise<void> {
  const t = target as unknown as Sinkable | null;
  if (!t?.setSinkId || !speakerId) return;
  await t.setSinkId(speakerId).catch(() => {});
}

/** A short tone on the chosen speaker: "can you hear this?". */
export async function testSpeaker(speakerId: string): Promise<void> {
  const ctx = new AudioContext();
  await routeOutput(ctx, speakerId);
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.frequency.value = 660;
  g.gain.value = 0.08;
  o.connect(g).connect(ctx.destination);
  o.start();
  o.stop(ctx.currentTime + 0.35);
  await new Promise((r) => setTimeout(r, 450));
  await ctx.close().catch(() => {});
}
