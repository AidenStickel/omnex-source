// Companion sprite engine: ties a character, its state machine, the frame clock and the pixel buffer together.
// The desktop window and the page's live preview both drive one of these. No DOM here (render.ts draws it).
import { character } from "./characters.ts";
import { FrameClock, type Fps } from "./clock.ts";
import { compose, PixelBuffer, STAGE } from "./pixels.ts";
import { durScale, StateMachine } from "./state.ts";
import { tune } from "./tune.ts";
import type { CharacterDef, Gesture, Layer, Mood, Pose, RigIn, StateId } from "./types.ts";
import type { EmotionId } from "./emotions.ts";

export interface EngineInputs {
  level: number;
  /** Singing along to lyrics: how open the mouth is (0 = not singing). */
  sing?: number;
  look: { x: number; y: number };
  aim: { x: number; y: number };
  vx: number;
  vy: number;
  facing: 1 | -1;
  mood: Mood;
  grounded: boolean;
  /** Music beat to bob to (bpm, 0 = none). */
  beat: number;
  /** The mood he is in and how strong (mood.ts; idle, walk and talk take its look). */
  emo?: EmotionId | null;
  emoK?: number;
}

export class CompanionEngine {
  char: CharacterDef;
  readonly sm: StateMachine;
  readonly clock: FrameClock;
  readonly buf = new PixelBuffer(STAGE, STAGE);
  private scratch = new PixelBuffer(64, 64);
  private origin = -1;
  private gestureKind: Gesture = "none";
  private gestureAt = -1;
  inputs: EngineInputs = { level: 0, look: { x: 0, y: 0 }, aim: { x: 1, y: -0.3 }, vx: 0, vy: 0, facing: 1, mood: "neutral", grounded: true, beat: 0 };
  /** Part 1d: extra pixel effects on top of any state (dizzy stars, a bandage, steam), given ms since start. */
  overlay: ((t: number) => Layer[]) | null = null;
  /** The last pose drawn (for tests and the "why" line). */
  pose: Pose | null = null;
  frames = 0;

  constructor(id: string, fps: Fps = 24) {
    this.char = character(id);
    this.sm = new StateMachine(this.char.durations);
    this.clock = new FrameClock(fps);
  }

  setCharacter(id: string) {
    this.char = character(id);
    this.sm.setDurations(this.char.durations ?? {});
    this.clock.setFps(this.clock.fps);
  }

  setFps(fps: Fps) {
    this.clock.setFps(fps);
  }

  /** Acts out a gesture word while talking (point, wave, nod, bounce). */
  gesture(g: Gesture, now: number) {
    this.gestureKind = g;
    this.gestureAt = now;
  }

  /** The rig's input for `now` (times snapped to the frame clock). */
  rigIn(now: number): RigIn {
    if (this.origin < 0) this.origin = now;
    const tq = this.clock.snap(now - this.origin);
    // Tune everything: a stretched or sped-up state runs its drawing on the same stretched clock.
    const since = this.clock.snap(now - Math.max(this.origin, this.sm.since)) / durScale(this.sm.cur);
    const i = this.inputs;
    return {
      state: this.sm.cur, t: since, clock: tq, level: i.level, sing: i.sing ?? 0, look: i.look, aim: i.aim, vx: i.vx, vy: i.vy, facing: i.facing, mood: i.mood,
      gestureT: this.gestureAt < 0 ? -1 : this.clock.snap(now - this.gestureAt), gesture: this.gestureKind, grounded: i.grounded,
      emo: i.emo ?? null, emoK: i.emoK ?? 0,
    };
  }

  /** Draws a new frame when one is due. True when the buffer changed. */
  frame(now: number, force = false): boolean {
    if (this.origin < 0) this.origin = now;
    this.sm.update(now);
    if (!this.clock.due(now - this.origin) && !force) return false;
    const pose = this.char.rig(this.rigIn(now));
    const b = this.inputs.beat;
    if (b > 0 && (this.sm.cur === "idle" || this.sm.cur === "watch")) {
      const phase = (((now - this.origin) * b) / 60000) % 1;
      if (phase < tune("music.bobShare")) pose.body.dy -= 1;
      if (phase < 0.12) pose.body.sy = Math.max(pose.body.sy, tune("music.bobSquash"));
    }
    if (this.overlay) pose.fx.push(...this.overlay(this.clock.snap(now - this.origin)));
    compose(this.buf, pose, this.scratch);
    this.pose = pose;
    this.frames++;
    return true;
  }

  /** Plays a state now (base modes change the base). */
  play(s: StateId, now: number): boolean {
    return this.sm.play(s, now);
  }

  /** Is the point (stage cells) on the character? */
  hit(cx: number, cy: number, grow = 1): boolean {
    return this.buf.solid(cx, cy, grow);
  }
}
