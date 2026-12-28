// Argus Control: protocols run dramatically (owner's answer 7, 2026-12-27, spec
// docs/superpowers/specs/2026-12-27-jarvis-next.md). "Run House Party protocol": Argus announces it in the films'
// style ("Initiating House Party protocol, sir."), plays a short power-up sound, flashes a HUD card whose steps tick
// off as they run, and gives the lights a quick accent when SignalRGB is on; then the protocol's own closing line (or
// "House Party protocol complete, sir."). The ready-made protocols (Gaming, Work, Night, Focus, Movie) get it too.
// The "Dramatic protocols" switch (Control card) turns the show off: the steps then run as before, quietly.
// The work is plain code with helpers passed in, so tests use fakes: tests/ui/jarvisProtocols.test.mjs.
import type { Panel } from "../talk/hud.ts";
import type { CardRow, Meter } from "../talk/cardModel.ts";
import { witLine, type WitOpts } from "../../convo/wit.ts";
import { describeStep, titleName, type Protocol } from "./protocols.ts";
import { runStepOf, type RunDeps, type RunReport } from "./protocolRun.ts";

export type StepMark = "wait" | "run" | "ok" | "fail";
export const MARK: Record<StepMark, string> = { wait: "◦", run: "▸", ok: "✓", fail: "✗" };
/** The protocol card's id (one card, updated in place as steps tick off). */
export const PROTO_CARD = "protocol";
/** Pause between steps while the show runs, so the ticks can be seen (ms). */
export const STAGGER_MS = 280;
/** How long the finished card stays (ms). */
export const DONE_TTL = 9000;

export interface ShowOpts extends Pick<WitOpts, "address" | "name" | "wit" | "serious" | "rnd"> {
  /** The show: announcement, sound, card and light accent (off = plain run). */
  dramatic: boolean;
  /** The power-up sound (part of the show). */
  sound: boolean;
}

export interface ShowDeps {
  /** Speaks a line (resolves when said). Without it the lines come back in the result only. */
  speak?: (text: string) => Promise<void>;
  playSound: () => void;
  card: (p: Panel) => void;
  /** A quick light accent (only called when SignalRGB is on). */
  accent?: () => Promise<void>;
  wait: (ms: number) => Promise<void>;
}

export interface ShowResult { announce: string; line: string; report: RunReport }

/** The card: one row per step with its mark, a step meter, and a status line. */
export function protoCard(p: Protocol, marks: StepMark[], done: boolean, why: string[] = []): Panel {
  const work = p.steps.filter((s) => s.kind !== "say");
  const rows: CardRow[] = work.slice(0, 8).map((s, i) => ({ text: `${MARK[marks[i] ?? "wait"]} ${describeStep(s)}`, tag: "doing", ...(marks[i] === "fail" ? { level: "warn" as const } : {}) }));
  const ok = marks.filter((m) => m === "ok").length;
  const failed = marks.filter((m) => m === "fail").length;
  const meters: Meter[] = work.length ? [{ label: "Steps", pct: Math.round(((ok + failed) / work.length) * 100), value: `${ok + failed} / ${work.length}` }] : [];
  const status = !done ? "Running…" : failed ? `${failed === 1 ? "One step" : `${failed} steps`} didn't work${why[0] ? `: ${why[0]}` : ""}.` : "Complete.";
  return { id: PROTO_CARD, kind: "activity", title: `${titleName(p.name)} protocol`, lines: [], rows, meters, status, ...(done && failed ? { level: "warn" as const } : {}), ttlMs: done ? DONE_TTL : 0 };
}

/** What Argus says at the start. */
export const announceLine = (p: Protocol, o: ShowOpts) => witLine("protoStart", { ...o, p: titleName(p.name) });

/** What Argus says at the end: the protocol's own lines (the ready-made ones have them), else "complete", plus what
 *  didn't work. */
export function closingLine(p: Protocol, r: RunReport, o: ShowOpts): string {
  const own = r.say.join(" ").trim();
  const name = titleName(p.name);
  if (!r.failed.length) return own || witLine("protoDone", { ...o, p: name });
  const f = r.failed.slice(0, 2).map((x) => `${x.step} (${x.why.replace(/\.$/, "")})`).join("; ");
  const head = own || witLine("protoFailed", { ...o, p: name });
  return `${head} ${r.failed.length === 1 ? "One step" : `${r.failed.length} steps`} didn't work: ${f}.`;
}

/** Runs a protocol with the show: announce (spoken while the steps start), sound, card ticking off, light accent. */
export async function runShow(p: Protocol, d: RunDeps, show: ShowDeps, o: ShowOpts): Promise<ShowResult> {
  const work = p.steps.filter((s) => s.kind !== "say");
  const marks: StepMark[] = work.map(() => "wait");
  const report: RunReport = { done: [], failed: [], say: p.steps.filter((s) => s.kind === "say").map((s) => s.value ?? "") };
  const announce = o.dramatic ? announceLine(p, o) : "";
  let speaking: Promise<void> = Promise.resolve();
  if (o.dramatic) {
    if (o.sound) show.playSound();
    show.card(protoCard(p, marks, false));
    if (show.accent) void show.accent().catch(() => {});
    if (show.speak) speaking = show.speak(announce).catch(() => {});
  }
  for (let i = 0; i < work.length; i++) {
    const s = work[i];
    if (o.dramatic) {
      marks[i] = "run";
      show.card(protoCard(p, marks, false));
    }
    try {
      await runStepOf(s, d);
      report.done.push(describeStep(s));
      marks[i] = "ok";
    } catch (e) {
      report.failed.push({ step: describeStep(s), why: e instanceof Error ? e.message : typeof e === "string" ? e : "it didn't work" });
      marks[i] = "fail";
    }
    if (o.dramatic) {
      show.card(protoCard(p, marks, false));
      if (i < work.length - 1) await show.wait(STAGGER_MS);
    }
  }
  await speaking;
  if (o.dramatic) show.card(protoCard(p, marks, true, report.failed.map((f) => f.step)));
  return { announce, line: closingLine(p, report, o), report };
}

// ---------------------------------------------------------------- the sound and the light accent (browser only)

/** A short, calm power-up: two soft rising tones and a shimmer, made on the spot (no sound file, nothing downloaded). */
export function powerUp(volume = 0.18): void {
  try {
    const AC = (globalThis as unknown as { AudioContext?: typeof AudioContext }).AudioContext;
    if (!AC) return;
    const ac = new AC();
    const t0 = ac.currentTime + 0.02;
    const tone = (from: number, to: number, at: number, len: number, type: OscillatorType, gain: number) => {
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = type;
      o.frequency.setValueAtTime(from, t0 + at);
      o.frequency.exponentialRampToValueAtTime(to, t0 + at + len);
      g.gain.setValueAtTime(0.0001, t0 + at);
      g.gain.exponentialRampToValueAtTime(gain * volume, t0 + at + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len);
      o.connect(g).connect(ac.destination);
      o.start(t0 + at);
      o.stop(t0 + at + len + 0.05);
    };
    tone(180, 520, 0, 0.55, "sine", 1);
    tone(270, 780, 0.12, 0.5, "triangle", 0.6);
    tone(1400, 2200, 0.45, 0.35, "sine", 0.25);
    window.setTimeout(() => void ac.close().catch(() => {}), 1400);
  } catch {
    /* no sound device: the show goes on without it */
  }
}

/** The light accent's brightness steps (percent), then back to what it was. */
export const ACCENT_STEPS = [100, 35, 100];
