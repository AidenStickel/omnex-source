// The companion window's Part 1b skills (runtime.ts hands it every order it doesn't know): the countdown sign it
// holds, catch (it throws a pixel ball, you click it), fetch (you drag and throw the ball, it runs after it and
// brings it back), a cursor high five, pointing at a spot on screen (the What's New tour), flashes, sweating,
// lines in its bubble, party dancing and game mode hiding. Part 1c: the status card (Neon mini dashboard), the
// progress sign while a job runs, the working animation, usage moods and alert chimes. Everything it starts stops
// with the runtime (the `alive` check), so a second copy from React's double mount never runs it.
import { workingBase } from "../lib/companion/pools";
import { emit } from "@tauri-apps/api/event";
import { CMD_EVENT, STATE_EVENT } from "../lib/companion/events";
import { ballStep, throwBall, type Ball } from "../lib/companion/fun";
import { signText } from "../lib/companion/ctimers";
import { step, throwVelocity, type Body } from "../lib/companion/physics";
import type { Signals, UsageLevel } from "../lib/companion/brain";
import type { StateId } from "../lib/companion/types";
import type { CardData } from "../lib/companion/statusFmt";
import { USAGE_REACT, WORK_STATE } from "../lib/companion/statusLook";
import { playSound } from "../lib/companion/sounds";
import type { CompanionRuntime } from "./runtime";
import { tune, tuneDefault } from "../lib/companion/tune";
import { bubbleMs, say } from "./tuned";

export interface ExtrasView {
  sign: { label: string; text: string; pct?: number | null } | null;
  ball: { x: number; y: number } | null;
  flash: boolean;
  mode: string;
  /** Part 1c: the status card and whether it is pinned. */
  card: CardData | null;
  pinned: boolean;
}

/** The card auto-hides after this long (Card time "auto"), unless pinned; it refreshes every win.cardRefreshMs.
 *  Both are tunable (win.cardAutoMs); this is the default. */
export const CARD_AUTO_MS = tuneDefault("win.cardAutoMs");

const STATES: StateId[] = ["happy", "excited", "surprised", "sorry", "worried", "waving", "pointing", "yawn", "dizzy", "watch", "rare1", "rare2", "rare3"];

export class Extras {
  view: ExtrasView = { sign: null, ball: null, flash: false, mode: "", card: null, pinned: false };
  private rt: CompanionRuntime;
  private sign: { endsAt: number; label: string; doneAt: number } | null = null;
  private game: "catch" | "fetch" | null = null;
  private ball: Ball | null = null;
  private score = 0;
  private fetch: { phase: "ready" | "drag" | "chase" | "return"; samples: [number, number, number][]; land?: number } = { phase: "ready", samples: [] };
  private highFiveUntil = 0;
  private pointAt: { x: number; y: number } | null = null;
  private lookUntil = 0;
  private sawGame = false;
  private lastDance = 0;
  private lastState = 0;
  private sayTimer = 0;
  private prog: { label: string; pct: number | null; text: string } | null = null;
  private working = false;
  private usage: UsageLevel = "relaxed";
  private lastSweat = 0;
  private cardHide = 0;
  private cardTick = 0;

  constructor(rt: CompanionRuntime) {
    this.rt = rt;
  }

  private alive = () => !this.rt.isStopped();
  private play = (s: StateId) => this.rt.engine.play(s, performance.now());
  private later(ms: number, f: () => void) {
    window.setTimeout(() => this.alive() && f(), ms);
  }
  private changed() {
    this.rt.onView(this.rt.view);
  }

  /** A line in the bubble (hides after the bubble setting's seconds). */
  say(text: string) {
    this.rt.view = { ...this.rt.view, bubble: { said: "", reply: text, thinking: false } };
    this.changed();
    window.clearTimeout(this.sayTimer);
    const secs = this.rt.s.bubbleSecs || tune("bubble.lineSecs");
    this.sayTimer = window.setTimeout(() => {
      if (!this.alive() || this.rt.view.bubble?.reply !== text) return;
      this.rt.view = { ...this.rt.view, bubble: null };
      this.changed();
    }, bubbleMs(secs, text.length, tune("bubble.lineMaxMs")));
  }

  /** Runs an order; false when it isn't one of these. */
  tell(op: string, arg: string): boolean {
    const now = performance.now();
    switch (op) {
      case "play":
        if (STATES.includes(arg as StateId)) this.play(arg as StateId);
        return true;
      case "say":
        if (arg) this.say(arg);
        return true;
      case "trick":
        this.play((["rare1", "rare2", "rare3"] as StateId[])[Math.floor(Math.random() * 3)]);
        return true;
      case "highfive":
        this.highFiveUntil = now + tune("play.highFiveMs");
        this.play("waving");
        return true;
      case "look":
        this.lookUntil = now + tune("play.lookMs");
        this.play("happy");
        return true;
      case "watch":
        this.lookUntil = now + tune("play.watchMs");
        this.rt.engine.sm.setBase("watch", now);
        return true;
      case "goodjob":
        this.rt.brain.like(this.rt.brain.shown.state, 1);
        this.rt.brain.moods.happiness = Math.min(1, this.rt.brain.moods.happiness + tune("play.goodJobJoy"));
        this.play("pet");
        return true;
      case "bad":
        this.rt.brain.like(this.rt.brain.shown.state, -1);
        this.play("sorry");
        return true;
      case "sign": {
        try {
          const v = JSON.parse(arg) as { endsAt: number; label: string };
          if (Number.isFinite(v.endsAt)) this.sign = { endsAt: v.endsAt, label: String(v.label || tune("play.signLabel")), doneAt: 0 };
        } catch {
          // not a sign
        }
        return true;
      }
      case "signoff":
        this.sign = null;
        this.view = { ...this.view, sign: null };
        this.changed();
        return true;
      case "catch":
      case "fetch":
        this.startGame(op);
        return true;
      case "gameend":
      case "halt":
        this.endGame();
        this.pointAt = null;
        if (op === "halt") this.rt.engine.sm.setBase("idle", now);
        return true;
      case "point": {
        const [x, y] = arg.split(",").map(Number);
        if (!Number.isFinite(x) || !Number.isFinite(y)) return true;
        this.pointAt = { x, y };
        const a = this.rt.area;
        const side = x + 220 < a.right ? 1 : -1;
        this.rt.roam.target = { x: x + side * tune("play.pointGapPx"), y: this.rt.engine.char.floats ? Math.min(a.bottom, y + 90) : a.bottom };
        return true;
      }
      case "pointoff":
        this.pointAt = null;
        return true;
      case "flash":
        this.view = { ...this.view, flash: true };
        this.changed();
        this.later(tune("play.flashMs"), () => ((this.view = { ...this.view, flash: false }), this.changed()));
        return true;
      case "sweat":
        this.play("worried");
        this.say(say("play.sweatLines"));
        return true;
      case "cheer":
        this.play("excited");
        this.later(tune("play.cheerMs"), () => this.play("happy"));
        return true;
      case "guard":
        this.rt.engine.sm.setBase("watch", now);
        return true;
      case "mode":
        this.sawGame = false;
        return true;
      default:
        return this.status(op, arg);
    }
  }

  // ---------- Part 1c: AI status ----------

  private status(op: string, arg: string): boolean {
    switch (op) {
      case "card":
        try {
          const v = JSON.parse(arg) as { d: CardData; keep?: boolean };
          this.showCard(v.d, !!v.keep);
        } catch {
          // not a card
        }
        return true;
      case "cardoff":
        this.hideCard();
        return true;
      // Part 1d: the global shortcut opens the type box beside the companion (it goes to the companion chat).
      case "typebox":
        this.rt.onTell("show", "");
        this.rt.openTyping(true);
        return true;
      case "progress":
        try {
          this.prog = JSON.parse(arg);
        } catch {
          this.prog = null;
        }
        return true;
      case "progressoff":
        this.prog = null;
        return true;
      case "working":
        this.working = arg === "1";
        return true;
      case "usagemood": {
        const b = this.rt.brain;
        if (arg === "cheer") {
          this.usage = "relaxed";
          const st = b.event("limitReset", Date.now());
          if (st) this.play(st);
          this.later(tune("play.limitCheerMs"), () => this.play("happy"));
          return true;
        }
        const was = this.usage;
        this.usage = b.usage = (["relaxed", "worried", "sweating"].includes(arg) ? arg : "relaxed") as UsageLevel;
        if (this.usage !== "relaxed" && this.usage !== was) {
          const st = b.event("nearLimit", Date.now()) ?? USAGE_REACT[this.usage];
          if (st) this.play(st);
        }
        return true;
      }
      case "chime": {
        const n = Math.max(1, Math.min(3, Number(arg) || 1));
        if (this.rt.s.soundsOn) playSound(`chime${n}` as "chime1", this.rt.engine.char.id, this.rt.s.volume);
        return true;
      }
      default:
        return false;
    }
  }

  private showCard(d: CardData, keep: boolean) {
    // A refresh keeps the alert on top until it is answered or closed.
    const card = keep && this.view.card ? { ...d, alert: this.view.card.alert } : d;
    const opened = !this.view.card;
    this.view = { ...this.view, card };
    this.changed();
    if (!keep) this.armHide();
    if (opened) {
      window.clearInterval(this.cardTick);
      this.cardTick = window.setInterval(() => {
        if (!this.alive() || !this.view.card) return window.clearInterval(this.cardTick);
        void emit(CMD_EVENT, { op: "status", text: "refresh" }).catch(() => {});
      }, tune("win.cardRefreshMs"));
    }
  }

  private armHide() {
    window.clearTimeout(this.cardHide);
    if (this.view.pinned || this.rt.s.cardTime === "closed") return;
    this.cardHide = window.setTimeout(() => this.alive() && this.hideCard(), tune("win.cardAutoMs"));
  }

  hideCard() {
    window.clearTimeout(this.cardHide);
    window.clearInterval(this.cardTick);
    this.view = { ...this.view, card: null, pinned: false };
    this.changed();
  }

  pinCard() {
    this.view = { ...this.view, pinned: !this.view.pinned };
    this.changed();
    this.armHide();
  }

  /** A card button: Open Usage, Switch (after its Yes), Pause / Resume, Open the job, an alert's buttons. */
  cardAction(a: string) {
    if (a.startsWith("alert|") && this.view.card) this.view = { ...this.view, card: { ...this.view.card, alert: undefined } };
    this.changed();
    this.armHide();
    void emit(CMD_EVENT, { op: "status", text: a }).catch(() => {});
  }

  /** The working animation while a code session or agent runs (null = the brain's own choice). */
  workBase(): StateId | null {
    return this.working && !this.rt.engine.sm.asleep ? workingBase(this.rt.engine.char.pools, WORK_STATE[this.rt.engine.char.id]) : null;
  }

  /** The mouse touched the character (high five). */
  touched() {
    if (performance.now() > this.highFiveUntil) return;
    this.highFiveUntil = 0;
    this.play("excited");
    this.say(say("play.highFiveLines"));
  }

  /** Where to look and point: the tour's spot, else the mouse (null = the runtime's default). */
  aim(): { x: number; y: number } | null {
    return this.pointAt;
  }

  /** It is on its way somewhere for a skill (the tour, fetch): keeps moving while it talks. */
  moving(): boolean {
    return !!this.pointAt || this.fetch.phase === "chase" || this.fetch.phase === "return";
  }

  /** The ball is being dragged (the window must keep taking the mouse). */
  dragging(): boolean {
    return this.fetch.phase === "drag";
  }

  /** Game mode: hidden until the game that started closes. */
  hidden(): boolean {
    return this.rt.s.mode === "game";
  }

  sense(game: boolean) {
    if (this.rt.s.mode !== "game") return;
    if (game) this.sawGame = true;
    else if (this.sawGame) {
      this.sawGame = false;
      void emit(CMD_EVENT, { op: "typed", text: "stop game mode" }).catch(() => {});
    }
  }

  /** Party mode: dances when music plays (or now and then). */
  think(now: number, sig: Signals) {
    if (this.rt.s.mode === "party" && now - this.lastDance > tune(sig.media === "playing" ? "play.partyMusicMs" : "play.partyQuietMs") && sig.voice === "idle") {
      this.lastDance = now;
      this.play("rare2");
    }
    // Near a limit it sweats now and then while idle.
    if (this.usage === "sweating" && sig.voice === "idle" && now - this.lastSweat > tune("play.sweatEveryMs")) {
      this.lastSweat = now;
      this.play("worried");
    }
    if (now - this.lastState > 4000) {
      this.lastState = now;
      void emit(STATE_EVENT, { moods: this.rt.brain.moods, why: this.rt.brain.why, asleep: this.rt.engine.sm.asleep }).catch(() => {});
    }
  }

  /** Every frame: the sign's countdown, the ball, pointing on arrival, fetch chasing. */
  frame(now: number, dt: number) {
    const v = this.view;
    let dirty = false;
    if (v.mode !== this.rt.s.mode) ((this.view = { ...this.view, mode: this.rt.s.mode }), (dirty = true));
    if (this.sign) {
      const left = this.sign.endsAt - Date.now();
      if (left <= 0 && !this.sign.doneAt) {
        this.sign.doneAt = now;
        this.play("waving");
        this.later(1200, () => this.play("excited"));
      }
      const text = left > 0 ? signText(left) : tune("play.timesUp");
      if (this.sign.doneAt && now - this.sign.doneAt > tune("play.signDoneMs")) this.sign = null;
      const next = this.sign ? { label: this.sign.label, text } : null;
      if (next?.text !== v.sign?.text || next?.label !== v.sign?.label) ((this.view = { ...this.view, sign: next }), (dirty = true));
    } else {
      // Part 1c: the progress sign while a job runs (the countdown sign comes first).
      const p = this.prog;
      if (p?.text !== v.sign?.text || p?.label !== v.sign?.label || (p?.pct ?? null) !== (v.sign?.pct ?? null)) ((this.view = { ...this.view, sign: p ? { label: p.label, text: p.text, pct: p.pct } : null }), (dirty = true));
    }
    if (this.game === "catch" && this.ball) {
      const d = this.rt.dims();
      const r = ballStep(this.ball, dt, d.w, this.floorY());
      this.ball = r.ball;
      if (r.missed) {
        this.ball = null;
        this.play("sorry");
        this.say(say("play.missLines", { n: this.score }));
        this.later(tune("play.catchAgainMs"), () => this.throwIt());
      }
      this.view = { ...this.view, ball: this.ball ? { x: this.ball.x, y: this.ball.y } : null };
      dirty = true;
    }
    if (this.game === "fetch") dirty = this.fetchFrame() || dirty;
    if (this.pointAt && !this.rt.roam.target && this.rt.engine.sm.cur !== "pointing" && now - this.lookUntil > tune("play.pointEveryMs")) {
      this.lookUntil = now;
      this.play("pointing");
    }
    if (dirty) this.changed();
  }

  private startGame(kind: "catch" | "fetch") {
    this.game = kind;
    this.score = 0;
    if (kind === "catch") this.later(tune("play.catchStartMs"), () => this.throwIt());
    else this.readyBall();
  }

  private endGame() {
    if (this.game) this.say(say(this.game === "catch" ? "play.catchEndLines" : "play.fetchEndLines", { n: this.score }));
    this.game = null;
    this.ball = null;
    this.fetch = { phase: "ready", samples: [] };
    this.view = { ...this.view, ball: null };
    this.changed();
  }

  private throwIt() {
    if (this.game !== "catch") return;
    const d = this.rt.dims();
    this.ball = throwBall(d.w, this.floorY());
    this.play("excited");
  }

  /** The ball was clicked (catch) or picked up (fetch). Window coordinates and the screen position. */
  ballDown(e: PointerEvent) {
    if (this.game === "catch" && this.ball) {
      this.ball = null;
      this.score++;
      this.view = { ...this.view, ball: null };
      this.changed();
      this.play("happy");
      this.say(say("play.caughtLines", { n: this.score }));
      this.later(tune("play.catchNextMs"), () => this.throwIt());
    } else if (this.game === "fetch" && this.fetch.phase === "ready") {
      this.fetch = { phase: "drag", samples: [[performance.now(), e.screenX, e.screenY]] };
      (e.target as Element).setPointerCapture?.(e.pointerId);
    }
  }

  ballMove(e: PointerEvent) {
    if (this.fetch.phase !== "drag") return;
    this.fetch.samples.push([performance.now(), e.screenX, e.screenY]);
    if (this.fetch.samples.length > 8) this.fetch.samples.shift();
    const r = (e.target as HTMLElement).parentElement?.getBoundingClientRect();
    if (r) this.view = { ...this.view, ball: { x: e.clientX - r.left, y: e.clientY - r.top } };
    this.changed();
  }

  ballUp() {
    if (this.fetch.phase !== "drag") return;
    const v = throwVelocity(this.fetch.samples);
    const last = this.fetch.samples[this.fetch.samples.length - 1];
    if (Math.hypot(v.vx, v.vy) < tune("play.throwMinSpeed")) return this.readyBall();
    // Where it lands on screen (the same physics as a thrown companion).
    const a = this.rt.area;
    const b: Body = { x: last[1], y: last[2], vx: v.vx, vy: v.vy };
    for (let i = 0; i < 600 && !step(b, 1 / 60, { left: a.left, right: a.right, top: a.top, floor: a.bottom }, 6, 12).settled; i++);
    this.fetch = { phase: "chase", samples: [], land: b.x };
    this.view = { ...this.view, ball: null };
    this.changed();
    this.rt.roam.target = { x: b.x, y: a.bottom };
    this.play("excited");
  }

  /** The floor inside the window: the character's feet. The window reaches below the feet (under the taskbar
   *  when it stands on the floor), so a ball placed at the window's bottom was out of reach (live 2026-12-26). */
  private floorY(): number {
    return Math.round(this.rt.footInWindow().y);
  }

  private readyBall() {
    const d = this.rt.dims();
    this.fetch = { phase: "ready", samples: [] };
    this.view = { ...this.view, ball: { x: d.w / 2 + Math.min(90, d.stage / 2 + 14), y: this.floorY() - 10 } };
    this.changed();
  }

  private fetchFrame(): boolean {
    const f = this.fetch;
    if (f.phase === "chase" && f.land !== undefined && Math.abs(this.rt.roam.x - f.land) < tune("play.fetchReachPx")) {
      this.play("happy");
      const c = this.rt.cursor;
      this.fetch = { phase: "return", samples: [] };
      this.rt.roam.target = c ? { x: c.cx + 60, y: this.rt.engine.char.floats ? c.cy + 60 : this.rt.area.bottom } : null;
      return false;
    }
    if (f.phase === "return" && !this.rt.roam.target) {
      this.score++;
      this.play("excited");
      this.say(say("play.fetchGotLines", { n: this.score }));
      this.readyBall();
      return true;
    }
    return false;
  }
}
