// The companion window's desk life (owner's answer 6, "sits and climbs on windows"): he walks to the side of a window,
// climbs up it hand over hand (the "climb" animation), steps onto the title bar and stands there. While he stands on
// it, the window's rectangle is read every frame (Rust companion_win_rect, ~1 ms), so when you drag the window he rides
// it with no lag or jitter. When the window closes, minimizes, gets covered or goes off the top of the screen, he falls
// (the thrown pose, a capped speed, then a dead stop on the next window top the setting allows or the taskbar, with
// the landing animation only after a real drop). After a while he climbs down by himself the same way. A full-screen
// program in front: he never starts. The rules are pure in src/lib/companion/perchMath.ts (and deskPlay.climbPlan).
import { invoke } from "@tauri-apps/api/core";
import { climbPlan, type Rect, type Win } from "../lib/companion/deskPlay";
import { climbable, fallStep, fallTarget, hardLanding, perchSpot, rideStep, stepOffX, topEdges, type Fall } from "../lib/companion/perchMath";
import { tune } from "../lib/companion/tune";
import type { CompanionRuntime } from "./runtime";

type Phase =
  | { kind: "walk"; id: number; offX: number; sitOff: number; until: number }
  | { kind: "pop"; id: number; offX: number; until: number }
  | { kind: "up"; id: number; offX: number; sitOff: number; until: number }
  | { kind: "step"; id: number; sitOff: number; until: number }
  | { kind: "ride"; id: number; offX: number; until: number }
  | { kind: "down"; id: number; toX: number }
  | { kind: "fall"; f: Fall; toY: number; toId: number | null };

export class Perch {
  /** The windows (front first), refreshed about 10 times a second while he is on or climbing one. */
  wins: Win[] = [];
  private rt: CompanionRuntime;
  private ph: Phase | null = null;
  private rect: Rect | null = null;
  private rectId = -1;
  private asking = false;
  private lastWins = 0;

  constructor(rt: CompanionRuntime) {
    this.rt = rt;
  }

  /** Busy climbing, standing on a window or falling. */
  active = () => !!this.ph;
  /** Standing on a window's title bar (the window id), else -1. */
  ridingId = () => (this.ph?.kind === "ride" ? this.ph.id : -1);

  private dims() {
    const d = this.rt.dims();
    return { halfW: (this.rt.engine.char.box.w / 2) * d.sc, height: this.rt.engine.char.box.h * d.sc, speed: this.rt.engine.char.speed * (d.sc / 4) };
  }

  /** Starts a climb onto a window the setting allows (the one you use by default). False when none fits. */
  climb(wins: Win[], asked = false): boolean {
    const rt = this.rt;
    // Asked by voice, he climbs even with the setting off (any window); on his own, only as the setting allows.
    const mode = rt.s.climbOn === "off" ? (asked ? "any" : "off") : rt.s.climbOn;
    if (mode === "off" || rt.sense.fullscreen || this.ph) return false;
    this.wins = wins;
    const { halfW, height } = this.dims();
    const c = climbPlan(climbable(wins, mode), topEdges(wins), rt.area, halfW, height, Math.random);
    const w = c && wins.find((x) => Math.abs(x.y - c.toY) <= 3 && c.edge.x0 < x.x + x.w && c.edge.x1 > x.x);
    if (!c || !w) {
      // No side to climb from the floor: walk under the title bar and pop up onto it.
      const sp = perchSpot(wins, mode, rt.area, halfW, height, Math.random);
      const pw = sp && wins.find((x) => x.id === sp.id);
      if (!sp || !pw) return false;
      this.ph = { kind: "pop", id: pw.id, offX: sp.x - pw.x, until: performance.now() + tune("desk.climbMaxMs") };
      this.rect = { x: pw.x, y: pw.y, w: pw.w, h: pw.h };
      this.rectId = pw.id;
      return true;
    }
    this.ph = { kind: "walk", id: w.id, offX: c.x - w.x, sitOff: c.sitX - w.x + Math.sign(c.sitX - c.x) * tune("desk.climbStepPx"), until: performance.now() + tune("desk.climbMaxMs") };
    this.rect = { x: w.x, y: w.y, w: w.w, h: w.h };
    this.rectId = w.id;
    return true;
  }

  /** Grabbed, or another activity took over: stop at once (a fall in progress lets go of the thrown pose). */
  cancel() {
    if (this.ph?.kind === "fall") this.rt.engine.sm.release(performance.now());
    this.ph = null;
  }

  /** Climbs down now ("get down", the ride timer, or he wants to go elsewhere). */
  getDown() {
    const p = this.ph;
    if (p?.kind !== "ride" || !this.rect) return void this.cancel();
    this.ph = { kind: "down", id: p.id, toX: stepOffX(this.rect, this.rt.roam.x, this.dims().halfW, this.rt.area) };
  }

  private poll(now: number, id: number) {
    if (!this.asking) {
      this.asking = true;
      void invoke<Rect | null>("companion_win_rect", { id })
        .then((r) => {
          this.rect = r;
          this.rectId = id;
        })
        .catch(() => {}) // an IPC hiccup keeps the last rectangle; only "gone" (null) makes him fall
        .finally(() => (this.asking = false));
    }
    if (now - this.lastWins > tune("desk.perchPollMs")) {
      this.lastWins = now;
      void invoke<Win[]>("companion_desk_wins").then((w) => (this.wins = w)).catch(() => {});
    }
  }

  /** Moves him for this frame. True while it does (desk and roaming skip the frame). */
  drive(now: number, dt: number): boolean {
    const p = this.ph;
    if (!p) return false;
    const rt = this.rt;
    const r = rt.roam;
    const { halfW, height, speed } = this.dims();
    if (p.kind === "fall") return this.fall(p, dt);
    this.poll(now, p.id);
    const rect = this.rectId === p.id ? this.rect : null;
    if (!rect) return this.startFall(p.id);
    // A full-screen program came to the front: get out of its way.
    if (rt.sense.fullscreen && p.kind !== "down") return this.startFall(p.id);
    switch (p.kind) {
      case "walk":
        if (now > p.until) return ((this.ph = null), false);
        if (this.walk(rect.x + p.offX, rt.area.bottom, speed * tune("desk.climbWalkSpeed"), dt)) this.ph = { ...p, kind: "up" };
        return true;
      case "pop":
        if (now > p.until) return ((this.ph = null), false);
        if (this.walk(rect.x + p.offX, rt.area.bottom, speed * tune("desk.climbWalkSpeed"), dt)) {
          rt.onTell("poof", "");
          r.y = rect.y;
          this.ph = { kind: "ride", id: p.id, offX: p.offX, until: now + tune("desk.rideMs") };
        }
        return true;
      case "up": {
        if (now > p.until) return this.startFall(p.id);
        // Straight up the side: no sideways wobble (the owner hates jitter); the climb animation does the work.
        r.x = rect.x + p.offX;
        r.y = Math.max(rect.y, r.y - speed * tune("desk.climbSpeed") * dt);
        r.vx = 0;
        if (rt.engine.sm.cur !== "climb") rt.engine.play("climb", now);
        if (r.y <= rect.y + 0.5) {
          r.y = rect.y;
          this.ph = { kind: "step", id: p.id, sitOff: p.sitOff, until: p.until };
        }
        return true;
      }
      case "step":
        if (this.walk(rect.x + p.sitOff, rect.y, speed, dt)) {
          this.ph = { kind: "ride", id: p.id, offX: r.x - rect.x, until: now + tune("desk.rideMs") };
          rt.engine.play("sit", now);
        }
        return true;
      case "ride": {
        const out = rideStep({ id: p.id, offX: p.offX }, rect, this.wins, rt.area, halfW, height);
        if ("fall" in out) return this.startFall(p.id);
        // Riding: exactly where the window puts him, every frame.
        r.vx = (out.x - r.x) / Math.max(dt, 0.001);
        r.x = out.x;
        r.y = out.y;
        r.target = null;
        if (now > p.until) this.getDown();
        return true;
      }
      case "down":
        if (this.walk(p.toX, rect.y, speed, dt)) this.startFall(p.id);
        return true;
    }
  }

  /** Walks flat toward (x, y): x moves, y snaps to the surface (floor or title bar). True on arrival. */
  private walk(x: number, y: number, speed: number, dt: number): boolean {
    const r = this.rt.roam;
    const sm = this.rt.engine.sm;
    r.y = y;
    const dx = x - r.x;
    if (Math.abs(dx) < 2) {
      r.x = x;
      r.vx = 0;
      if (sm.base === "moving") sm.setBase("idle", performance.now());
      return true;
    }
    const step = Math.sign(dx) * Math.min(Math.abs(dx), speed * dt);
    r.x += step;
    r.vx = step / Math.max(dt, 0.001);
    r.facing = dx > 0 ? 1 : -1;
    this.rt.engine.inputs.facing = r.facing;
    this.rt.engine.inputs.vx = r.vx;
    if (sm.base !== "moving" && !sm.asleep) sm.setBase("moving", performance.now());
    return false;
  }

  private startFall(leftId: number): boolean {
    const rt = this.rt;
    const r = rt.roam;
    const { halfW } = this.dims();
    const to = fallTarget(r.x, r.y, this.wins, rt.s.climbOn, rt.area.bottom, halfW, leftId);
    r.edge = null;
    r.target = null;
    if (to.y - r.y < 2) {
      // Already level with the floor (the window went below the taskbar): just stand there.
      r.y = to.y;
      this.ph = null;
      return false;
    }
    rt.engine.play("thrown", performance.now());
    this.ph = { kind: "fall", f: { y: r.y, vy: 0, fromY: r.y }, toY: to.y, toId: to.id };
    return true;
  }

  private fall(p: Extract<Phase, { kind: "fall" }>, dt: number): boolean {
    const rt = this.rt;
    const now = performance.now();
    if (!fallStep(p.f, dt, p.toY)) {
      rt.roam.y = p.f.y;
      rt.roam.vx = 0;
      return true;
    }
    rt.roam.y = p.toY;
    rt.engine.sm.release(now, hardLanding(p.f.fromY, p.toY) ? "drop" : undefined);
    // Landed on another window he may stand on: ride that one; else he's back on the taskbar.
    const w = p.toId !== null ? this.wins.find((x) => x.id === p.toId) : undefined;
    this.ph = w ? { kind: "ride", id: w.id, offX: rt.roam.x - w.x, until: now + tune("desk.rideMs") } : null;
    if (w) (this.rect = { x: w.x, y: w.y, w: w.w, h: w.h }), (this.rectId = w.id);
    return true;
  }
}
