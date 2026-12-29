// CRT Bot's mood system (owner, 2026-12-26: "the mood system is a setting: moods build and fade (default) or
// reactions only"). Every emotion has a score 0..1: triggers add to it (times the mood strength), it fades by half
// every fade time (per group), and the strongest one is his mood once it reaches "shows from". A new mood taking
// over is the moment he plays its reaction. With "reactions only" the scores still run (so reactions still come at
// the right moments) but his idle, walk and talk never change. Asked-for moods ("be sad") jump to full and hold
// for a while before they fade. Pure (no timers, no DOM): tests/ui/companionMoods.test.mjs.
import { EMO_SPEED, groupOf, type EmotionId } from "./emotions.ts";
import { tune, type TuneKey } from "./tune.ts";

export interface MoodNow {
  /** The mood showing now (null = none, or reactions only). */
  emo: EmotionId | null;
  /** Its strength 0..1. */
  k: number;
  /** What put him in it ("petted", "you asked"…). */
  why: string;
}
export interface FeelResult {
  /** This emotion just became his mood (the moment for its reaction). */
  took: boolean;
}

export const moodOn = (e: EmotionId) => tune(`mood.on.${e}` as TuneKey) as unknown as boolean;
export const fadeMs = (e: EmotionId) => tune("mood.fadeSecs") * 1000 * (tune(`mood.fade.${groupOf(e)}` as TuneKey) as unknown as number);
export const fading = () => tune("mood.mode") === "fade";

/** Negative and positive feelings soften each other: a nice moment takes some of the sadness away, and so on. */
const OPPOSITE: Partial<Record<string, string>> = { negative: "positive", positive: "negative" };

export class MoodCore {
  scores: Partial<Record<EmotionId, number>> = {};
  why: Partial<Record<EmotionId, string>> = {};
  top: EmotionId | null = null;
  private at = -1;
  private hold: { e: EmotionId; until: number } | null = null;

  /** Fades every score to `now`. */
  tick(now: number) {
    if (this.at < 0) this.at = now;
    const dt = Math.max(0, now - this.at);
    this.at = now;
    if (dt > 0)
      for (const e of Object.keys(this.scores) as EmotionId[]) {
        if (this.hold && this.hold.e === e && now < this.hold.until) continue;
        const v = (this.scores[e] ?? 0) * 0.5 ** (dt / Math.max(1000, fadeMs(e)));
        if (v < 0.01) delete this.scores[e];
        else this.scores[e] = v;
      }
    if (this.hold && now >= this.hold.until) this.hold = null;
    this.pickTop();
  }

  private pickTop() {
    let best: EmotionId | null = null;
    let bv = 0;
    for (const e of Object.keys(this.scores) as EmotionId[]) {
      const v = this.scores[e] ?? 0;
      if (v > bv && (moodOn(e) || this.hold?.e === e)) [best, bv] = [e, v];
    }
    this.top = best;
  }

  /** Something made him feel `e` by `amount` (0..1, before the mood strength). */
  feel(e: EmotionId, amount: number, now: number, why = ""): FeelResult {
    this.tick(now);
    if (!moodOn(e) || amount <= 0) return { took: false };
    const add = amount * tune("mood.strength");
    const was = this.top;
    const wasShowing = was !== null && (this.scores[was] ?? 0) >= tune("mood.showAt");
    this.scores[e] = Math.min(1, (this.scores[e] ?? 0) + add);
    if (why) this.why[e] = why;
    const opp = OPPOSITE[groupOf(e)];
    if (opp)
      for (const o of Object.keys(this.scores) as EmotionId[])
        if (groupOf(o) === opp && this.hold?.e !== o) this.scores[o] = Math.max(0, (this.scores[o] ?? 0) - add * 0.5);
    this.pickTop();
    const shows = (this.scores[e] ?? 0) >= tune("mood.showAt");
    return { took: this.top === e && shows && (was !== e || !wasShowing) };
  }

  /** "Be sad": full strength now, held for the asked-for time, then it fades like any mood. Works even when the
   *  emotion is switched off (the switches only stop it building by itself). */
  set(e: EmotionId, now: number, why = "you asked") {
    this.tick(now);
    this.scores[e] = 1;
    this.why[e] = why;
    this.hold = { e, until: now + tune("mood.cmdSecs") * 1000 };
    this.top = e;
  }

  /** Back to no mood at all ("snap out of it", Reset). */
  clear() {
    this.scores = {};
    this.hold = null;
    this.top = null;
  }

  /** His mood now as the rig shows it (none with "reactions only"). */
  now(): MoodNow {
    const e = this.top;
    const k = e ? (this.scores[e] ?? 0) : 0;
    if (!e || k < tune("mood.showAt") || !fading()) return { emo: null, k: 0, why: "" };
    return { emo: e, k, why: this.why[e] ?? "" };
  }

  /** Walk speed in this mood (1 = normal). */
  speed(): number {
    const m = this.now();
    return m.emo && tune("mood.walkSpeed") && m.k >= tune("mood.mediumAt") ? EMO_SPEED[m.emo] : 1;
  }

  /** "sad 0.62 (petted)" for the "Show why" line and the page. */
  line(): string {
    const m = this.now();
    return m.emo ? `${m.emo} ${m.k.toFixed(2)}${m.why ? ` (${m.why})` : ""}` : "no mood";
  }
}

