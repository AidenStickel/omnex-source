// Argus, the hologram, in the companion window's runtime (runtime.ts calls these when Argus is the character).
// It floats where you drag it (tilt, light trail, shockwave on drop), glides only to a spot a voice command
// picked, never walks, plays with toys or does desk play, and makes no sprite chirps. The sprite engine's state
// machine still keeps sleep and wake (the brain decides those). Its drawing (holoRt.ts) is its own lazy chunk.
import { emit } from "@tauri-apps/api/event";
import { CMD_EVENT } from "../lib/companion/events";
import type { Signals } from "../lib/companion/brain";
import { clampHoloSize, holoCanvasPx, HOLO_SKIP_OPS, isHolo } from "../lib/companion/holo/id";
import { glideStep, holoClamp, holoSpot } from "../lib/companion/holo/move";
import { tune } from "../lib/companion/tune";
import type { HoloRt } from "./holoRt";
import type { ArgusTalkWin } from "./argusTalkWin";
import type { CompanionRuntime } from "./runtime";
import { tw } from "./tuned";

export class HoloDrive {
  /** Argus's drawing, loaded the first time it is the character. */
  holo: HoloRt | null = null;
  /** Argus Talk: HUD panels and the monitors setting (argusTalkWin.ts, its own chunk). */
  talk: ArgusTalkWin | null = null;
  constructor(private rt: CompanionRuntime) {}

  /** Argus is the character (its drawing may still be loading). */
  on = () => isHolo(this.rt.s.character);

  /** The window: the ring plus room for the ripple, the bubble above and a status card. */
  dims(card: number) {
    const size = clampHoloSize(this.rt.s.holoSize);
    const stage = holoCanvasPx(size);
    // HUD panels: room on both sides, so the ring stays in the middle of the window.
    const room = this.talk?.room() ?? 0;
    // Popup cards: taller than the window (a small ring) → the window grows upward to fit them.
    const h = stage + tune("bubble.roomPx") + card;
    const want = room ? (this.talk?.wantH ?? 0) + 16 : 0;
    return { sc: 1, stage, w: Math.max(stage, tw("minWidthPx")) + room * 2, h: Math.max(h, want), top: (stage - size) / 2, size };
  }

  /** It stays on the screen (its center at least half a ring from every edge). */
  clamp() {
    const r = this.rt.roam;
    Object.assign(r, holoClamp(r, this.rt.area, this.rt.dims().size));
  }

  /** Settings loaded: switching to Argus stops any throw or desk play and boots it up; back to CRT Bot, he drops. */
  loaded(prevChar: string) {
    const rt = this.rt;
    if (!this.on()) {
      if (isHolo(prevChar)) rt.body = { x: rt.roam.x, y: rt.roam.y, vx: 0, vy: 0 };
      this.talk?.stop();
      this.talk = null;
      return;
    }
    if (!this.talk)
      void import("./argusTalkWin").then((m) => {
        if (rt.isStopped() || this.talk || !this.on()) return;
        this.talk = new m.ArgusTalkWin(rt);
        this.talk.start();
      }).catch(() => {});
    rt.body = null;
    rt.desk.cancel();
    if (this.holo && prevChar !== rt.s.character) this.holo.model.reboot();
    if (!this.holo)
      void import("./holoRt").then((m) => {
        if (rt.isStopped() || this.holo) return;
        this.holo = new m.HoloRt();
        this.clamp();
        rt.onView(rt.view);
      }).catch(() => {});
    this.clamp();
  }

  /** A companion order: sprite play is ignored; come and corner pick a spot it glides to. True = handled. */
  tell(op: string, arg: string): boolean {
    if (HOLO_SKIP_OPS.has(op)) return true;
    if (op === "celebrate") return this.celebrate();
    if (op !== "come" && op !== "corner") return false;
    const rt = this.rt;
    if (op === "come") rt.play.returnNow();
    const c = rt.cursor;
    const spot = holoSpot(op, arg, c ? { x: c.cx, y: c.cy } : null, rt.area, rt.dims().size);
    if (spot) rt.roam.target = spot;
    return true;
  }

  /** "Wake up, daddy's home": awake, then the boot-up again with pulse bursts on his rings (holo/celebrate.ts). */
  private celebrate(): boolean {
    const rt = this.rt;
    if (rt.engine.sm.asleep) {
      rt.forceSleep = false;
      rt.wakeUntil = Date.now() + tw("wakeCmdMs");
      rt.engine.sm.wake(performance.now());
    }
    this.holo?.model.celebrate();
    return true;
  }

  /** The mouse at (lx, ly) in the window: on the ring? The mouse near it while it sleeps wakes it. */
  cursorAt(lx: number, ly: number, sx: number, sy: number): boolean {
    const rt = this.rt;
    const d = rt.dims();
    const f = rt.footInWindow();
    const now = performance.now();
    if (Math.hypot(sx - rt.roam.x, sy - rt.roam.y) < d.size * 0.6 && rt.engine.sm.asleep && !rt.forceSleep) {
      rt.wakeUntil = Date.now() + tw("mouseWakeMs");
      rt.engine.sm.wake(now);
    }
    return !!this.holo?.hit(lx - f.x, ly - f.y, d.size);
  }

  /** Dragged: it tilts toward the move and leaves a faint light trail. */
  dragged(samples: [number, number, number][]) {
    const n = samples.length;
    if (!this.holo || !this.on() || n < 2) return;
    const [t0, x0, y0] = samples[n - 2];
    const [t1, x1, y1] = samples[n - 1];
    const ms = Math.max(8, t1 - t0);
    this.holo.model.drag(this.rt.roam.x, this.rt.roam.y, (x1 - x0) / ms, (y1 - y0) / ms);
  }

  /** Let go: it floats right there with a shockwave ripple (no throw). */
  dropped() {
    this.holo?.model.drop();
    this.clamp();
    this.rt.savePos(true);
    this.rt.landedAwake();
  }

  /** A click wakes it, else it listens. */
  click(now: number) {
    const rt = this.rt;
    if (rt.engine.sm.asleep) {
      rt.forceSleep = false;
      rt.wakeUntil = Date.now() + tw("wakeCmdMs");
      rt.engine.sm.wake(now);
    } else if (rt.s.callClick && now - rt.lastClick > tw("clickListenGapMs") && rt.voiceMode(now) !== "listening") void emit(CMD_EVENT, { op: "listen" });
    rt.lastClick = now;
  }

  /** Each frame: glide to a commanded spot, cards and signs, the window, the drawing. */
  frame(now: number, dt: number) {
    const rt = this.rt;
    rt.engine.sm.update(now);
    const t = rt.roam.target;
    if (t && !rt.drag) {
      const g = glideStep(rt.roam, t, dt);
      rt.roam.x = g.x;
      rt.roam.y = g.y;
      if (g.arrived) ((rt.roam.target = null), rt.savePos(true));
    }
    this.talk?.frame();
    if (!rt.drag && !this.talk?.travel) this.clamp();
    rt.extras.frame(now, dt);
    rt.place(now);
    const h = this.holo;
    if (h && rt.canvas) h.frame(now, rt.canvas, { voice: rt.voice, talking: rt.voiceMode(now) === "talking", awake: !rt.engine.sm.asleep, size: rt.dims().size, dragging: !!rt.drag?.moved, x: rt.roam.x, y: rt.roam.y });
  }

  /** The brain only decides sleep and wake: no tricks, music moves, desk play, toys or sprite moods. */
  think(now: number, sleep: boolean, sig: Signals) {
    const rt = this.rt;
    const sm = rt.engine.sm;
    if (sleep) sm.sleep(now);
    else if (sm.asleep) sm.wake(now);
    rt.extras.think(now, sig);
    rt.aware.think(now, sig);
    const why = rt.s.showWhy ? rt.brain.line() : "";
    if (why !== rt.view.why) {
      rt.view = { ...rt.view, why };
      rt.onView(rt.view);
    }
  }
}
