// Companion window: CRT Bot's moods live (spec "Emotions and more animations"). Feeds the pure mood core
// (lib/companion/mood.ts) from every trigger: the behaviour brain's events (petting, pokes, throws, downloads,
// failed jobs…; Brain.onEvent), the orders the main window sends (praise, scolding, making up, game results, your
// face on the camera, "be sad"), and what's going on (late nights, nothing to do, being ignored, music, you
// working). Each brain tick the mood goes to the rig (idle, walk and talk take its look), a new mood plays its
// reaction when he is free, and the page hears about it (MOOD_EVENT). Kept out of runtime.ts (near its size cap).
import { emit } from "@tauri-apps/api/event";
import type { BrainEvent, Signals } from "../lib/companion/brain";
import { emoReact, emotionFrom, isEmotion, type EmotionId } from "../lib/companion/emotions";
import { MOOD_EVENT, type MoodPayload } from "../lib/companion/events";
import { fading, MoodCore } from "../lib/companion/mood";
import { ANGRY_FROM_ANNOYED, around, camMood, EVENT_MOOD, tellMood, type Trigger } from "../lib/companion/moodTriggers";
import { tune } from "../lib/companion/tune";
import type { CompanionRuntime } from "./runtime";

const TOUCH: BrainEvent[] = ["pet", "poke", "drag", "thrown", "wakeWord", "stopThat"];
const FREE_BASES = ["idle", "watch", "moving"];

export class MoodRt {
  core = new MoodCore();
  private rt: CompanionRuntime;
  private pending: { e: EmotionId; until: number } | null = null;
  private lastReact = -Infinity;
  private lastThink = 0;
  private lastTouch = Date.now();
  private workSince = 0;
  private sent = { emo: "" as string | null, k: -1, at: 0 };

  constructor(rt: CompanionRuntime) {
    this.rt = rt;
    rt.brain.onEvent = (e) => this.event(e);
  }

  private feel([e, key, why]: Trigger, scale = 1, force = false) {
    const now = Date.now();
    const r = this.core.feel(e, (tune(key) as unknown as number) * scale, now, why);
    if (r.took) this.queue(e, force);
  }

  /** A reaction to play once he is free (at most one waiting; dice, the gap and the setting decide). */
  private queue(e: EmotionId, force = false) {
    const now = Date.now();
    if (!force && (Math.random() >= tune("mood.reactOdds") || now - this.lastReact < tune("mood.reactGapMs"))) return;
    this.pending = { e, until: now + 10000 };
  }

  private free(): boolean {
    const sm = this.rt.engine.sm;
    return !sm.asleep && sm.cur === sm.base && FREE_BASES.includes(sm.base);
  }

  private play(e: EmotionId) {
    this.pending = null;
    this.lastReact = Date.now();
    this.rt.engine.play(emoReact(e), performance.now());
  }

  /** Brain events: how you treat him and what happens in Omnex. */
  event(e: BrainEvent) {
    if (TOUCH.includes(e)) this.lastTouch = Date.now();
    const t = EVENT_MOOD[e];
    if (!t) return;
    // A failed job while he's still annoyed from the last one: now he's angry.
    if (e === "jobFailed" && (this.core.scores.annoyed ?? 0) >= ANGRY_FROM_ANNOYED) return this.feel(["angry", "mood.w.fail", "jobs keep failing"]);
    this.feel(t);
  }

  /** Orders from the main window. True only for the mood's own; the ones it just listens to go on to the others. */
  tell(op: string, arg: string): boolean {
    const now = Date.now();
    switch (op) {
      case "mood": {
        // "Be sad", "act angry", "show me bored".
        const e = isEmotion(arg) ? arg : emotionFrom(arg);
        if (!e) return true;
        this.lastTouch = now;
        if (fading()) this.core.set(e, now);
        this.play(e);
        this.publish(true);
        return true;
      }
      case "moodoff":
        this.core.clear();
        this.publish(true);
        return true;
      case "moodshow": {
        const e = this.core.now().emo;
        if (e) this.play(e);
        return true;
      }
      case "feel": {
        // Your face on the camera ("cam:<expression>").
        if (arg.startsWith("cam:")) {
          const e = camMood(arg.slice(4), tune("mood.cam.style"));
          if (e) this.feel([e, "mood.w.cam", "your face"]);
        }
        return true;
      }
      default: {
        const t = tellMood(op, arg);
        if (t) {
          if (op !== "anim") this.lastTouch = now;
          this.feel(t);
        }
        return false;
      }
    }
  }

  /** Every brain tick: the slow feelings, fading, the look on the rig, a waiting reaction, the page. */
  think(_now: number, sig: Signals) {
    const now = Date.now();
    const dtMin = this.lastThink ? Math.min(0.5, (now - this.lastThink) / 60000) : 0;
    this.lastThink = now;
    const working = sig.typing || sig.app === "coding";
    if (!working) this.workSince = 0;
    else if (!this.workSince) this.workSince = now;
    if (sig.voice === "listening" || sig.voice === "talking") this.lastTouch = now;
    if (dtMin > 0 && !this.rt.engine.sm.asleep) {
      const limits = { lateHour: tune("mood.lateHour"), grumpyHour: tune("mood.grumpyHour"), boredMins: tune("mood.boredMins"), lonelyMins: tune("mood.lonelyMins"), workMins: tune("mood.workMins") };
      const list = around({ hour: sig.hour, idleSecs: sig.idleSecs, music: sig.media === "playing", working, workMins: this.workSince ? (now - this.workSince) / 60000 : 0, sinceTouchMins: (now - this.lastTouch) / 60000 }, limits);
      for (const t of list) this.feel(t, dtMin);
    }
    this.core.tick(now);
    const m = this.core.now();
    const inp = this.rt.engine.inputs;
    inp.emo = m.emo;
    inp.emoK = m.k;
    // A strong mood plays its reaction again now and then.
    const again = tune("mood.replayMs");
    if (m.emo && again > 0 && m.k >= tune("mood.strongAt") && now - this.lastReact > again && !this.pending) this.pending = { e: m.emo, until: now + 10000 };
    if (this.pending && now > this.pending.until) this.pending = null;
    if (this.pending && this.free() && sig.voice !== "listening" && sig.voice !== "talking") this.play(this.pending.e);
    this.publish(false);
  }

  /** Walk speed in this mood (the roaming multiplies by it). */
  speed = () => this.core.speed();

  /** Tells the page (on a change, else every 4 s). */
  private publish(force: boolean) {
    const m = this.core.now();
    const now = Date.now();
    const changed = m.emo !== this.sent.emo || Math.abs(m.k - this.sent.k) >= 0.05;
    if (!force && !changed && now - this.sent.at < 4000) return;
    this.sent = { emo: m.emo, k: m.k, at: now };
    const p: MoodPayload = { emo: m.emo, k: Math.round(m.k * 100) / 100, why: m.why, mode: tune("mood.mode"), at: now };
    void emit(MOOD_EVENT, p).catch(() => {});
  }
}

