// The companion window's Part 1d toys and touch (runtime.ts calls the hooks): a ball and a ball of yarn it plays with
// on its own (you can toss them: it runs after them and brings them back), the right-click radial menu, a file
// dropped on it (it catches it and asks what to do), photo mode (it poses; a transparent PNG goes to
// Pictures\Omnex), the hover games (shy, ticklish, a pose when you hold still) and the mic sound reactions (double
// clap, laugh, whistle; detected in the main window's voice microphone). Pure parts: src/lib/companion/interact.ts.
import { invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import type { Signals } from "../lib/companion/brain";
import { CMD_EVENT } from "../lib/companion/events";
import { DROP_CHOICES, dropPlan, fileName, HoverTrack, PHOTO_POSES, photoName, radialPlan, type DropChoice } from "../lib/companion/interact";
import { step, throwVelocity, type Body } from "../lib/companion/physics";
import { pickFresh } from "../lib/companion/fun";
import type { StateId } from "../lib/companion/types";
import type { CompanionRuntime } from "./runtime";
import { tune } from "../lib/companion/tune";
import { say } from "./tuned";

/** A toy on screen (screen px; y = its bottom). */
export interface Toy { kind: "ball" | "yarn"; x: number; y: number; vx: number; vy: number }

export interface ToysView {
  toy: { kind: "ball" | "yarn"; x: number; y: number } | null;
  radial: "main" | "play" | "games" | "words" | "puzzles" | null;
  drop: { path: string; name: string } | null;
  dropHover: boolean;
}

export class Toys {
  view: ToysView = { toy: null, radial: null, drop: null, dropHover: false };
  private rt: CompanionRuntime;
  private toy: Toy | null = null;
  private playUntil = 0;
  /** When it may get out a toy on its own (0 = not set yet: the first think sets it, once the tunables load). */
  private nextToy = 0;
  private lastKick = 0;
  private drag: { samples: [number, number, number][] } | null = null;
  private fetching: { kind: Toy["kind"]; x: number } | null = null;
  private hover = new HoverTrack();
  private radialTimer = 0;
  private seen = new Set<string>();

  constructor(rt: CompanionRuntime) {
    this.rt = rt;
  }

  private alive = () => !this.rt.isStopped();
  private play = (s: StateId) => this.rt.engine.play(s, performance.now());
  private say = (t: string) => this.rt.extras.say(t);
  private later(ms: number, f: () => void) {
    window.setTimeout(() => this.alive() && f(), ms);
  }
  private changed() {
    this.rt.onView(this.rt.view);
  }

  /** A toy or the snack is being dragged (the window keeps the mouse). */
  dragging = () => !!this.drag || this.rt.play.snackHeld();

  // ---------- orders ----------

  tell(op: string, arg: string): boolean {
    switch (op) {
      case "toy":
        this.startToy(arg === "yarn" ? "yarn" : "ball");
        return true;
      case "photo":
        void this.photo();
        return true;
      case "radial":
        this.openRadial();
        return true;
      case "sound":
        this.sound(arg);
        return true;
      case "gameend":
      case "halt":
        this.endToy();
        return false;
      default:
        return false;
    }
  }

  // ---------- toys ----------

  private startToy(kind: Toy["kind"]) {
    const r = this.rt.roam;
    const side = r.facing;
    this.toy = { kind, x: r.x + side * 50, y: this.rt.area.bottom, vx: side * 120, vy: -200 };
    this.playUntil = performance.now() + tune("toys.playMs");
    this.play("excited");
  }

  private endToy() {
    this.toy = null;
    this.fetching = null;
    this.drag = null;
    if (this.view.toy) {
      this.view = { ...this.view, toy: null };
      this.changed();
    }
  }

  /** Toy physics and its own play: walks to the toy and kicks (ball) or bats (yarn) it, staying near its window. */
  private toyFrame(now: number, dt: number) {
    const t = this.toy;
    const rt = this.rt;
    if (!t || this.drag) return;
    const floor = rt.area.bottom;
    t.vy += tune("toys.gravity") * dt;
    t.x += t.vx * dt;
    t.y += t.vy * dt;
    if (t.y >= floor) {
      t.y = floor;
      t.vy = Math.abs(t.vy) > 120 ? -Math.abs(t.vy) * tune("toys.bounce") : 0;
      t.vx *= tune(t.kind === "yarn" ? "toys.yarnRoll" : "toys.ballRoll");
    }
    // It stays within reach of the character (the window is only so wide).
    const max = rt.dims().w / 2 - 14;
    if (Math.abs(t.x - rt.roam.x) > max) {
      t.x = rt.roam.x + Math.sign(t.x - rt.roam.x) * max;
      t.vx = -t.vx * 0.5;
    }
    if (now > this.playUntil || rt.engine.sm.asleep) return this.endToy();
    const dx = t.x - rt.roam.x;
    if (Math.abs(dx) > 34 && !rt.desk.busy()) rt.roam.target = { x: t.x - Math.sign(dx) * 26, y: floor };
    else if (Math.abs(dx) <= 40 && now - this.lastKick > tune("toys.kickGapMs") && t.y >= floor - 2) {
      this.lastKick = now;
      const dir = Math.random() < tune("toys.kickForwardOdds") ? Math.sign(dx) || 1 : -(Math.sign(dx) || 1);
      t.vx = dir * tune(t.kind === "ball" ? "toys.ballKick" : "toys.yarnKick");
      t.vy = -tune(t.kind === "ball" ? "toys.ballHop" : "toys.yarnHop");
      this.play(t.kind === "ball" ? "jump" : "poke");
    }
  }

  /** Toy position in the window, for drawing. */
  private toyView() {
    const t = this.toy;
    if (!t) return null;
    const f = this.rt.footInWindow();
    return { kind: t.kind, x: Math.round(f.x + (t.x - this.rt.roam.x)), y: Math.round(f.y + (t.y - this.rt.roam.y)) };
  }

  toyDown(e: PointerEvent) {
    if (!this.toy) return;
    this.drag = { samples: [[performance.now(), e.screenX, e.screenY]] };
    (e.target as Element).setPointerCapture?.(e.pointerId);
  }

  toyMove(e: PointerEvent) {
    if (!this.drag || !this.toy) return;
    this.drag.samples.push([performance.now(), e.screenX, e.screenY]);
    if (this.drag.samples.length > 8) this.drag.samples.shift();
    this.toy.x = e.screenX;
    this.toy.y = e.screenY + 8;
  }

  /** Let go: a toss flies across the screen; it runs after it and brings it back. */
  toyUp() {
    const d = this.drag;
    this.drag = null;
    if (!d || !this.toy) return;
    const v = throwVelocity(d.samples);
    if (Math.hypot(v.vx, v.vy) < tune("toys.throwMinSpeed")) return;
    const a = this.rt.area;
    const last = d.samples[d.samples.length - 1];
    const b: Body = { x: last[1], y: last[2], vx: v.vx, vy: v.vy };
    for (let i = 0; i < 600 && !step(b, 1 / 60, { left: a.left, right: a.right, top: a.top, floor: a.bottom }, 6, 12).settled; i++);
    this.fetching = { kind: this.toy.kind, x: b.x };
    this.toy = null;
    this.rt.roam.target = { x: b.x, y: a.bottom };
    this.play("excited");
  }

  // ---------- radial menu ----------

  openRadial(ring: "main" | "play" | "games" | "words" | "puzzles" = "main") {
    this.view = { ...this.view, radial: ring };
    this.changed();
    window.clearTimeout(this.radialTimer);
    this.radialTimer = window.setTimeout(() => this.alive() && this.closeRadial(), tune("toys.menuCloseMs"));
  }

  closeRadial() {
    if (!this.view.radial) return;
    this.view = { ...this.view, radial: null };
    this.changed();
  }

  /** A radial button: Talk, Pet, Play (its ring), Feed, Hide, Sleep, Settings, and the games. */
  radial(id: string) {
    const p = radialPlan(id);
    if (p.ring) return this.openRadial(p.ring);
    this.closeRadial();
    if (p.cmd) void emit(CMD_EVENT, p.text ? { op: p.cmd, text: p.text } : { op: p.cmd }).catch(() => {});
    if (p.page) void invoke("app_show_main", { page: p.page }).catch(() => {});
    if (p.tell) this.rt.onTell(p.tell.op, p.tell.arg ?? "");
  }

  // ---------- file drop ----------

  /** Tauri's drag-and-drop on the window: it opens its arms while a file hovers, catches it on drop. */
  dragDrop(p: { type: string; paths?: string[] }) {
    if (p.type === "enter" || p.type === "over") {
      if (!this.view.dropHover) {
        this.view = { ...this.view, dropHover: true };
        this.play("surprised");
        this.changed();
      }
    } else if (p.type === "leave") {
      this.view = { ...this.view, dropHover: false };
      this.changed();
    } else if (p.type === "drop" && p.paths?.length) {
      const path = p.paths[0];
      this.view = { ...this.view, dropHover: false, drop: { path, name: fileName(path) } };
      this.play("excited");
      this.say(say(p.paths.length > 1 ? "toys.dropManyLines" : "toys.dropOneLines"));
      this.changed();
    }
  }

  /** A drop choice: summarize, explain, convert, teach me this, file in Library. The main window does the work. */
  dropChoice(c: DropChoice | "cancel") {
    const d = this.view.drop;
    this.view = { ...this.view, drop: null };
    this.changed();
    if (!d || c === "cancel") return;
    const plan = dropPlan(c, d.path);
    this.say(plan.say);
    this.play("thumbsup");
    void emit(CMD_EVENT, { op: "file", text: JSON.stringify({ choice: c, path: d.path }) }).catch(() => {});
  }

  readonly dropChoices = DROP_CHOICES;

  // ---------- photo mode ----------

  /** It poses, says cheese, and saves a transparent PNG of itself to Pictures\Omnex, then says where. */
  async photo() {
    const pose = PHOTO_POSES[Math.floor(Math.random() * PHOTO_POSES.length)];
    this.say(say("toys.photoLines"));
    this.later(tune("toys.photoPoseMs"), () => this.play(pose));
    await new Promise((r) => window.setTimeout(r, tune("toys.photoSnapMs")));
    if (!this.alive()) return;
    const buf = this.rt.engine.buf;
    const scale = tune("toys.photoScale");
    const c = document.createElement("canvas");
    c.width = buf.w * scale;
    c.height = buf.h * scale;
    const src = document.createElement("canvas");
    src.width = buf.w;
    src.height = buf.h;
    const sctx = src.getContext("2d");
    const ctx = c.getContext("2d");
    if (!sctx || !ctx) return;
    const img = sctx.createImageData(buf.w, buf.h);
    new Uint32Array(img.data.buffer).set(buf.px);
    sctx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(src, 0, 0, c.width, c.height);
    const data = c.toDataURL("image/png").split(",")[1] ?? "";
    const name = photoName(this.rt.engine.char.name, new Date(), "png");
    try {
      const path = await invoke<string>("companion_save_photo", { name, data });
      this.play("thumbsup");
      this.say(say("toys.photoSavedLines", { name }));
      void path;
    } catch {
      this.play("sorry");
      this.say(say("toys.photoFailLines"));
    }
  }

  // ---------- hover and sounds ----------

  /** Every cursor poll: shy when hovered long, ticklish on a fast wiggle, a pose when you hold still. */
  hoverTick(onChar: boolean, x: number, y: number, now: number) {
    if (!this.rt.s.hoverPlay) return;
    const ev = this.hover.feed(onChar, x, y, now);
    if (ev === "tickle") {
      this.play("excited");
      this.say(pickFresh([...tune("toys.tickleLines")], this.seen));
    } else if (ev === "pose") this.play(PHOTO_POSES[Math.floor(Math.random() * PHOTO_POSES.length)]);
    else if (ev === "shy") {
      this.play("sorry");
      this.say(say("toys.shyLines"));
    }
  }

  /** Mic reactions: a double clap → it jumps and comes; laughing → it laughs along; a whistle → it looks up and runs over. */
  sound(kind: string) {
    const rt = this.rt;
    if (!rt.s.micReact) return;
    const now = performance.now();
    if (rt.engine.sm.asleep && kind !== "laugh") rt.engine.sm.wake(now);
    const come = () => {
      const c = rt.cursor;
      if (c) rt.roam.target = { x: c.cx + 50, y: rt.area.bottom };
    };
    if (kind === "clap") {
      this.play("jump");
      this.say(say("toys.clapLines"));
      this.later(tune("toys.clapComeMs"), come);
    } else if (kind === "laugh") {
      this.play("excited");
      this.say(say("toys.laughLines"));
    } else if (kind === "whistle") {
      this.play("surprised");
      this.say(say("toys.whistleLines"));
      this.later(tune("toys.whistleComeMs"), come);
    }
  }

  // ---------- the brain's tick and frames ----------

  think(now: number, sig: Signals) {
    const rt = this.rt;
    if (!this.nextToy) this.nextToy = now + tune("toys.firstSecs") * 1000;
    // Never while music plays: CRT Bot's chained music moves keep going.
    if (!rt.s.toys || this.toy || this.fetching || sig.voice !== "idle" || sig.media === "playing" || rt.engine.sm.asleep || rt.desk.busy() || rt.s.mode === "focus") return;
    if (now > this.nextToy && sig.idleSecs < tune("toys.idleMaxSecs")) {
      this.nextToy = now + (tune("toys.everySecs") + Math.random() * tune("toys.everyRangeSecs")) * 1000;
      this.startToy(Math.random() < tune("toys.ballOdds") ? "ball" : "yarn");
    }
  }

  frame(now: number, dt: number) {
    this.toyFrame(now, dt);
    const f = this.fetching;
    if (f && Math.abs(this.rt.roam.x - f.x) < 26 && !this.rt.roam.target) {
      this.fetching = null;
      this.startToy(f.kind);
      this.say(say("toys.fetchBackLines"));
    }
    const tv = this.toyView();
    const v = this.view.toy;
    if (tv?.x !== v?.x || tv?.y !== v?.y || tv?.kind !== v?.kind) {
      this.view = { ...this.view, toy: tv };
      this.changed();
    }
  }
}
