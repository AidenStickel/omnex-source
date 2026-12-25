// Voice control 3: short, distinct sounds (owner's answer 10). Listening started: two rising notes. Understood /
// done: one bright short note. Didn't understand: two falling low notes. Still thinking: one soft mid note.
// Simple commands make only a sound; answers and errors are also spoken. Tests: tests/ui/voice3Choice.test.mjs.

export type Earcon = "listen" | "ok" | "error" | "thinking" | "ask";

/** [frequency Hz, start s, length s] per note. Kept short (under 0.25 s) so it never talks over the owner. */
export const EARCONS: Record<Earcon, [number, number, number][]> = {
  listen: [[660, 0, 0.06], [990, 0.07, 0.07]],
  ok: [[1320, 0, 0.06]],
  error: [[440, 0, 0.08], [330, 0.1, 0.11]],
  thinking: [[740, 0, 0.05]],
  ask: [[880, 0, 0.05], [880, 0.08, 0.05]],
};

/** Plays one sound on `ctx` (the microphone's audio context). Volume stays low. */
export function playEarcon(ctx: AudioContext | null, kind: Earcon, volume = 0.05) {
  if (!ctx || ctx.state === "closed") return;
  for (const [freq, at, len] of EARCONS[kind]) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const t = ctx.currentTime + at;
    g.gain.setValueAtTime(volume, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.frequency.value = freq;
    o.connect(g);
    g.connect(ctx.destination);
    o.start(t);
    o.stop(t + len + 0.01);
  }
}

/** Longest sound, ms (the microphone ignores this long after a sound so it never hears itself). */
export const earconMs = (kind: Earcon) => Math.ceil(Math.max(...EARCONS[kind].map(([, at, len]) => at + len)) * 1000);
