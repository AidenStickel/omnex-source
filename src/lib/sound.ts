// Intro sound, synthesized with the Web Audio API: no audio file, no license,
// identical on every machine. A soft rising chord with a shimmer tail.

let ctx: AudioContext | null = null;

export function playIntroSound(volume = 0.6): () => void {
  try {
    ctx ??= new AudioContext();
    const ac = ctx;
    if (ac.state === "suspended") void ac.resume();
    const t0 = ac.currentTime + 0.05;

    const master = ac.createGain();
    master.gain.setValueAtTime(0, t0);
    master.gain.linearRampToValueAtTime(Math.max(0, Math.min(1, volume)) * 0.35, t0 + 0.08);
    master.gain.setTargetAtTime(0, t0 + 1.6, 0.45);

    // Gentle low-pass sweep gives the "opening" feel.
    const filter = ac.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(600, t0);
    filter.frequency.exponentialRampToValueAtTime(5200, t0 + 1.2);
    filter.connect(master);
    master.connect(ac.destination);

    // D major add9, staggered: D3 A3 D4 F#4 E5 A5
    const notes = [146.83, 220.0, 293.66, 369.99, 659.25, 880.0];
    const nodes: OscillatorNode[] = [];
    notes.forEach((f, i) => {
      const start = t0 + i * 0.09;
      for (const detune of [-6, 6]) {
        const osc = ac.createOscillator();
        osc.type = i < 2 ? "sine" : "triangle";
        osc.frequency.value = f;
        osc.detune.value = detune;
        const g = ac.createGain();
        g.gain.setValueAtTime(0, start);
        g.gain.linearRampToValueAtTime(i < 2 ? 0.5 : 0.28, start + 0.06);
        g.gain.exponentialRampToValueAtTime(0.001, start + 2.4);
        osc.connect(g).connect(filter);
        osc.start(start);
        osc.stop(start + 2.5);
        nodes.push(osc);
      }
    });

    return () => {
      const now = ac.currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setTargetAtTime(0, now, 0.05);
      nodes.forEach((n) => {
        try {
          n.stop(now + 0.3);
        } catch {
          /* already stopped */
        }
      });
    };
  } catch {
    return () => {};
  }
}
