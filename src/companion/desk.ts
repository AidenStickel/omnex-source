// The companion window's Part 1d desk play (runtime.ts calls the hooks): peeking out from behind windows, climbing a
// window's side to sit on its title bar, napping in a corner of the window you're using, pushing small windows a few
// pixels (a setting, off by default), the cursor games (tag, hide and seek, follow the laser), travelling between
// screens (the three-way setting), stacking pixel blocks on the taskbar over time, and comments on what you're doing.
// The rules are pure in src/lib/companion/deskPlay.ts, screens.ts and comments.ts. Rust gives the windows, the
// screens, the laser key and the small click-through overlay windows (the laser dot, the block tower).
import { invoke } from "@tauri-apps/api/core";
import { api } from "../lib/api";
import type { Signals } from "../lib/companion/brain";
import { commentFor, newComments } from "../lib/companion/comments";
import { climbPlan, napSpot, peekSpot, pushPick, tagStep, tagTarget, TAG_GAME_MS, type Peek, type Rect, type TagState, type Win } from "../lib/companion/deskPlay";
import type { Area, Edge } from "../lib/companion/roam";
import { crossing, landingSpot, nearestScreen, screenAt, screenMove } from "../lib/companion/screens";
import { companionKey } from "../lib/companion/settings";
import type { StateId } from "../lib/companion/types";
import type { CompanionRuntime } from "./runtime";
import { commentsAt } from "../lib/companion/talk";
import { tune } from "../lib/companion/tune";
import { every, say } from "./tuned";

type Act =
  | { kind: "peek"; p: Peek; until: number; arrived: boolean }
  | { kind: "seek"; p: Peek; since: number }
  | { kind: "climb"; phase: "walk" | "up" | "step"; x: number; y: number; toY: number; sitX: number; until: number }
  | { kind: "sit"; until: number; nextPush: number }
  | { kind: "nap"; edge: Edge; since: number; slept: boolean }
  | { kind: "tag"; st: TagState; since: number; stSince: number }
  | { kind: "cross"; phase: "out" | "in"; exitX: number; exitY: number; enterX: number; enterY: number; walkTo: number; to: Area };

export class Desk {
  wins: Win[] = [];
  screens: Area[] = [];
  private rt: CompanionRuntime;
  private act: Act | null = null;
  /** When it may start desk play on its own (0 = not set yet: the first think sets it, once the tunables load). */
  private nextIdle = 0;
  private mouseScreen = -1;
  private mouseSince = 0;
  private laserOn = false;
  private lastJump = 0;
  private comments = newComments();
  private appKind = "";
  private appSince = Date.now();
  private wasIdle = 0;
  private lastBlock = performance.now();
  private blocksShown = -1;

  constructor(rt: CompanionRuntime) {
    this.rt = rt;
  }

  private alive = () => !this.rt.isStopped();
  private play = (s: StateId) => this.rt.engine.play(s, performance.now());
  private say = (t: string) => this.rt.extras.say(t);

  start() {
    const stopped = () => !this.alive();
    every(() => void this.pollWins(), () => tune("desk.winPollMs"), stopped);
    every(() => void this.pollScreens(), () => tune("desk.screenPollMs"), stopped);
    every(() => void this.pollLaser(), () => tune("desk.laserPollMs"), stopped);
    void this.pollScreens();
    void this.pollWins();
    window.setTimeout(() => this.alive() && this.showBlocks(), 3000);
  }

  stop() {
    void invoke("companion_laser", { key: "" }).catch(() => {});
    void invoke("companion_overlay", { name: "blocks", show: false, x: 0, y: 0, w: 1, h: 1, state: null }).catch(() => {});
  }

  private async pollWins() {
    if (!this.alive() || (!this.rt.s.winPlay && !this.act)) return;
    this.wins = await invoke<Win[]>("companion_windows").catch(() => this.wins);
  }

  private async pollScreens() {
    if (!this.alive()) return;
    this.screens = await invoke<Area[]>("companion_monitors").catch(() => this.screens);
  }

  /** Follow the laser: Rust moves the red dot with the mouse while the key is held; it chases the dot. */
  private async pollLaser() {
    if (!this.alive()) return;
    const key = this.rt.s.laserKey;
    if (!key && !this.laserOn) return;
    const held = await invoke<boolean>("companion_laser", { key }).catch(() => false);
    if (held && !this.laserOn) this.say(say("desk.laserLines"));
    this.laserOn = held;
  }

  /** It is busy with a desk activity that holds its spot (others keep playing their own way). */
  busy = () => !!this.act;

  /** Grabbed: whatever it was doing stops. */
  cancel() {
    if (this.act?.kind === "tag") this.say(say("desk.noFairLines"));
    this.act = null;
  }

  /** A click on it: hide and seek found it. True when the click was for a game. */
  clicked(): boolean {
    if (this.act?.kind !== "seek") return false;
    const secs = Math.max(1, Math.round((performance.now() - this.act.since) / 1000));
    this.act = null;
    this.play("excited");
    this.say(say("desk.foundLines", { secs }));
    return true;
  }

  /** The canvas area behind a window (peeking, hiding), in screen px, or null. */
  maskRect(): Rect | null {
    const a = this.act;
    if ((a?.kind === "peek" && a.arrived) || a?.kind === "seek") return a.p.mask;
    return null;
  }

  // ---------- orders ----------

  tell(op: string, arg: string): boolean {
    switch (op) {
      case "cursorgame":
        if (arg === "tag") {
          this.act = { kind: "tag", st: "chase", since: performance.now(), stSince: performance.now() };
          this.say(say("desk.tagStartLines"));
        } else if (arg === "seek") this.hideAndSeek();
        else if (arg === "laser") this.say(this.rt.s.laserKey ? say("desk.laserHowLines", { key: this.rt.s.laserKey.toUpperCase() }) : say("desk.noLaserKeyLines"));
        return true;
      case "peek":
        this.startPeek();
        return true;
      case "climb":
        this.startClimb();
        return true;
      case "toscreen":
        this.jumpTo(this.mouseScreen, true);
        return true;
      case "blocks":
        this.addBlock(true);
        return true;
      case "gameend":
      case "halt":
        if (this.act?.kind === "tag" || this.act?.kind === "seek") this.say(say("desk.gameOverLines"));
        this.act = null;
        return false; // extras ends its games too
      default:
        return false;
    }
  }

  private hideAndSeek() {
    const d = this.rt.dims();
    const p = peekSpot(this.wins, this.rt.area, (this.rt.engine.char.box.w / 2) * d.sc, Math.random, tune("desk.seekHidden"));
    this.say(say("desk.seekStartLines"));
    window.setTimeout(() => {
      if (!this.alive()) return;
      this.rt.onTell("poof", "");
      this.rt.roam.x = p.x;
      this.rt.roam.y = p.y;
      this.rt.roam.target = null;
      this.rt.roam.facing = p.facing;
      this.act = { kind: "seek", p, since: performance.now() };
    }, tune("desk.seekHideMs"));
  }

  private startPeek() {
    const d = this.rt.dims();
    const p = peekSpot(this.wins, this.rt.area, (this.rt.engine.char.box.w / 2) * d.sc, Math.random, tune("desk.peekHidden"));
    this.act = { kind: "peek", p, until: performance.now() + tune("desk.peekMs"), arrived: false };
  }

  private startClimb() {
    const d = this.rt.dims();
    const c = climbPlan(this.wins, this.rt.edges, this.rt.area, (this.rt.engine.char.box.w / 2) * d.sc, this.rt.engine.char.box.h * d.sc, Math.random);
    if (!c) return this.startPeek();
    this.act = { kind: "climb", phase: "walk", x: c.x, y: c.fromY, toY: c.toY, sitX: c.sitX, until: performance.now() + tune("desk.climbMaxMs") };
  }

  // ---------- every frame ----------

  /** Moves it for a desk activity. True when it did (the runtime's roaming skips this frame). */
  drive(now: number, dt: number): boolean {
    const a = this.act;
    const rt = this.rt;
    if (this.laserOn) return this.laser(dt);
    if (!a) return false;
    const speed = rt.engine.char.speed * (rt.dims().sc / 4);
    switch (a.kind) {
      case "peek": {
        if (!a.arrived) {
          a.arrived = this.walk(a.p.x, a.p.y, speed * tune("desk.peekSpeed"), dt);
          if (a.arrived) (rt.roam.facing = a.p.facing), this.play("binoculars");
          return true;
        }
        if (now > a.until) this.act = null;
        return true;
      }
      case "seek":
        if (now - a.since > tune("desk.seekGiveUpMs")) {
          this.act = null;
          this.play("waving");
          this.say(say("desk.seekGiveUpLines"));
        }
        return true;
      case "climb":
        return this.climb(a, now, speed, dt);
      case "sit":
        if (now > a.until) this.act = null;
        else if (rt.s.pushWindows && now > a.nextPush) this.push(a);
        return !!this.act;
      case "nap":
        // Walking there with the normal roaming; once there it holds the spot until it has slept and woken.
        if (rt.roam.target) return false;
        if (!rt.roam.edge) rt.roam.edge = a.edge;
        if (rt.engine.sm.asleep) a.slept = true;
        else if (a.slept || now - a.since > tune("desk.napMaxMs")) this.act = null;
        return !!this.act;
      case "tag":
        return this.tag(a, now, speed, dt);
      case "cross":
        return this.cross(a, speed, dt);
    }
  }

  /** Walks (or hops) toward a spot on the floor or an edge. True on arrival. */
  private walk(x: number, y: number, speed: number, dt: number): boolean {
    const r = this.rt.roam;
    const sm = this.rt.engine.sm;
    const dx = x - r.x;
    if (Math.abs(dx) < 2 && Math.abs(y - r.y) < 2) {
      r.x = x;
      r.y = y;
      r.vx = 0;
      if (sm.base === "moving") sm.setBase("idle", performance.now());
      return true;
    }
    const step = Math.sign(dx) * Math.min(Math.abs(dx), speed * dt);
    r.x += step;
    r.vx = step / Math.max(dt, 0.001);
    if (Math.abs(dx) > 1) r.facing = dx > 0 ? 1 : -1;
    r.y += Math.sign(y - r.y) * Math.min(Math.abs(y - r.y), speed * 2 * dt);
    this.rt.engine.inputs.facing = r.facing;
    this.rt.engine.inputs.vx = r.vx;
    if (sm.base !== "moving" && !sm.asleep) sm.setBase("moving", performance.now());
    return false;
  }

  private climb(a: Extract<Act, { kind: "climb" }>, now: number, speed: number, dt: number): boolean {
    const rt = this.rt;
    if (now > a.until) return ((this.act = null), false);
    if (a.phase === "walk") {
      if (this.walk(a.x, a.y, speed * tune("desk.climbWalkSpeed"), dt)) a.phase = "up";
      return true;
    }
    if (a.phase === "up") {
      // Straight up the window's side, a little wobble each step.
      rt.roam.y = Math.max(a.toY, rt.roam.y - speed * tune("desk.climbSpeed") * dt);
      rt.roam.x = a.x + Math.sin(now / 90) * 1.2;
      if (rt.engine.sm.base !== "moving") rt.engine.sm.setBase("moving", now);
      if (rt.roam.y <= a.toY) (a.phase = "step"), (rt.roam.y = a.toY);
      return true;
    }
    if (this.walk(a.sitX, a.toY, speed, dt)) {
      rt.roam.edge = rt.edges.find((e) => Math.abs(e.y - a.toY) <= 3 && e.x0 <= a.sitX && e.x1 >= a.sitX) ?? null;
      this.act = { kind: "sit", until: now + tune("desk.sitMs"), nextPush: now + tune("desk.pushFirstMs") + Math.random() * tune("desk.pushFirstRangeMs") };
      this.play("sit");
    }
    return true;
  }

  /** Playfully pushes the small window it sits on (a setting; never the one you're typing in). */
  private push(a: Extract<Act, { kind: "sit" }>) {
    a.nextPush = performance.now() + tune("desk.pushEveryMs") + Math.random() * tune("desk.pushRangeMs");
    const rt = this.rt;
    const typing = rt.sense.idleSecs <= 3;
    const p = pushPick(this.wins, rt.roam.x, rt.roam.y, rt.roam.facing, typing, Math.random);
    if (!p) return;
    this.play("jump");
    void invoke("companion_nudge", { id: p.id, dx: p.dx, dy: 0 }).catch(() => {});
    rt.roam.x += p.dx;
  }

  private tag(a: Extract<Act, { kind: "tag" }>, now: number, speed: number, dt: number): boolean {
    const rt = this.rt;
    const c = rt.cursor;
    if (!c || now - a.since > TAG_GAME_MS) {
      this.act = null;
      this.say(say("desk.tagEndLines"));
      return false;
    }
    const halfW = (rt.engine.char.box.w / 2) * rt.dims().sc;
    const dist = Math.hypot(c.cx - rt.roam.x, Math.max(0, rt.roam.y - rt.dims().stage - c.cy));
    const s = tagStep(a.st, dist, rt.hover, now - a.stSince);
    if (s.st !== a.st) {
      a.st = s.st;
      a.stSince = now;
      this.say(s.line);
      this.play(s.st === "flee" ? "excited" : "happy");
    }
    this.walk(tagTarget(a.st, rt.roam.x, c.cx, rt.area, halfW), rt.area.bottom, speed * tune(a.st === "chase" ? "desk.tagChaseSpeed" : "desk.tagFleeSpeed"), dt);
    return true;
  }

  /** The laser dot: runs under it and jumps at it. */
  private laser(dt: number): boolean {
    const rt = this.rt;
    const c = rt.cursor;
    if (!c) return false;
    const halfW = (rt.engine.char.box.w / 2) * rt.dims().sc;
    const x = Math.max(rt.area.left + halfW, Math.min(rt.area.right - halfW, c.cx));
    const speed = rt.engine.char.speed * (rt.dims().sc / 4) * tune("desk.laserSpeed");
    const there = this.walk(x, rt.area.bottom, speed, dt);
    const now = performance.now();
    if (there && now - this.lastJump > tune("desk.laserJumpMs") && c.cy < rt.roam.y - 20) {
      this.lastJump = now;
      this.play("jump");
    }
    return true;
  }

  private cross(a: Extract<Act, { kind: "cross" }>, speed: number, dt: number): boolean {
    const rt = this.rt;
    if (a.phase === "out") {
      // Walks off its screen's side, then comes in from the next screen's side.
      if (this.walk(a.exitX, a.exitY, speed * tune("desk.crossSpeed"), dt)) {
        rt.roam.x = a.enterX;
        rt.roam.y = a.enterY;
        rt.roam.edge = null;
        rt.area = { ...a.to };
        a.phase = "in";
      }
      return true;
    }
    if (this.walk(a.walkTo, a.enterY, speed * tune("desk.crossSpeed"), dt)) this.act = null;
    return true;
  }

  /** Pops over to a screen (jump mode, "stay on one screen", "come to this screen"). */
  private jumpTo(i: number, near: boolean) {
    const to = this.screens[i];
    const c = this.rt.cursor;
    if (!to) return;
    const halfW = (this.rt.engine.char.box.w / 2) * this.rt.dims().sc;
    const p = near && c ? landingSpot(to, c.cx, halfW) : { x: (to.left + to.right) / 2, y: to.bottom };
    this.rt.onTell("poof", "");
    this.rt.roam.x = p.x;
    this.rt.roam.y = p.y;
    this.rt.roam.target = null;
    this.rt.roam.edge = null;
    this.rt.area = { ...to };
    this.act = null;
  }

  // ---------- the brain's tick ----------

  think(now: number, sig: Signals) {
    const rt = this.rt;
    if (!this.nextIdle) this.nextIdle = now + tune("desk.firstPlaySecs") * 1000;
    const c = rt.cursor;
    // Screens: follow you / stay / jump.
    if (c && this.screens.length > 1) {
      const ms = screenAt(this.screens, c.cx, c.cy);
      if (ms !== this.mouseScreen) (this.mouseScreen = ms), (this.mouseSince = now);
      const me = nearestScreen(this.screens, rt.roam.x, rt.roam.y - 5);
      const mv = !this.act && sig.voice === "idle" && !rt.engine.sm.asleep ? screenMove(rt.s.screens, this.screens, me, ms, now - this.mouseSince, rt.s.screenPick) : null;
      if (mv?.how === "jump") this.jumpTo(mv.to, true);
      else if (mv) {
        const from = this.screens[me];
        const to = this.screens[mv.to];
        const k = crossing(from, to, (rt.engine.char.box.w / 2) * rt.dims().sc);
        rt.roam.edge = null;
        this.act = { kind: "cross", phase: "out", exitX: k.exitX, exitY: from.bottom, enterX: k.enterX, enterY: k.enterY, walkTo: k.walkTo, to };
      }
    }
    this.commentTick(sig);
    // Idle desk play never starts while music plays (CRT Bot's chained music moves keep going).
    if (sig.voice !== "idle" || rt.engine.sm.asleep || this.act || rt.s.mode === "focus" || sig.media === "playing") return;
    // Nap: shortly before it falls asleep, it walks to a top corner of your window.
    const sleepIn = rt.s.sleepAfter * 60 - sig.idleSecs;
    if (rt.s.winPlay && rt.s.sleepAfter > 0 && sleepIn > 0 && sleepIn < tune("desk.napLeadSecs")) {
      const d = rt.dims();
      const n = napSpot(this.wins, rt.edges, (rt.engine.char.box.w / 2) * d.sc);
      if (n) {
        rt.roam.target = { x: n.x, y: n.y };
        rt.roam.hop = { fromY: rt.roam.y, startX: rt.roam.x, dist: Math.abs(n.x - rt.roam.x) || 1 };
        rt.roam.edge = null;
        this.act = { kind: "nap", edge: n.edge, since: now, slept: false };
      }
      return;
    }
    if (now > this.nextIdle && sig.idleSecs < 120) {
      this.nextIdle = now + (tune("desk.playEverySecs") + Math.random() * tune("desk.playRangeSecs")) * 1000 * (1.3 - rt.s.liveliness * 0.6);
      if (rt.s.winPlay) Math.random() < tune("desk.peekOdds") ? this.startPeek() : this.startClimb();
    }
    if (rt.s.toys && now - this.lastBlock > tune("desk.blockEverySecs") * 1000 && sig.idleSecs < 300) this.addBlock(false);
  }

  private commentTick(sig: Signals) {
    const s = this.rt.s;
    const level = commentsAt(s.comments, s.talk);
    if (!level) return;
    const kind = String(sig.app);
    if (kind !== this.appKind) (this.appKind = kind), (this.appSince = Date.now());
    // Back after a break: the longest idle stretch, once input comes back.
    let back = 0;
    if (sig.idleSecs >= 5) this.wasIdle = Math.max(this.wasIdle, sig.idleSecs);
    else {
      if (this.wasIdle >= tune("desk.backAfterSecs")) back = this.wasIdle;
      this.wasIdle = 0;
    }
    const line = commentFor(level, { now: Date.now(), hour: sig.hour, app: sig.app, appFor: Date.now() - this.appSince, idleSecs: sig.idleSecs, backAfterSecs: back, media: sig.media, title: this.rt.sense.title }, this.comments);
    if (line) this.say(line);
  }

  // ---------- blocks on the taskbar ----------

  private addBlock(asked: boolean) {
    const rt = this.rt;
    this.lastBlock = performance.now();
    let n = rt.s.blocks + 1;
    if (n > tune("desk.maxBlocks")) {
      n = 0;
      this.play("surprised");
      this.say(say("desk.towerFellLines"));
    } else {
      this.play("tinker");
      if (asked || n % tune("desk.blockSayEvery") === 0) this.say(say("desk.blockLines", { n }));
    }
    rt.s = { ...rt.s, blocks: n };
    void api.settingsSet(companionKey("blocks"), String(n)).catch(() => {});
    this.showBlocks();
  }

  /** The block tower: a small click-through window standing on the taskbar at the left of its screen. */
  showBlocks() {
    const rt = this.rt;
    const n = rt.s.toys ? rt.s.blocks : 0;
    if (n === this.blocksShown) return;
    this.blocksShown = n;
    const a = this.screens[0] ?? rt.area;
    const h = Math.max(8, n * 10 + 4);
    void invoke("companion_overlay", { name: "blocks", show: n > 0, x: a.left + 96, y: a.bottom - h, w: 40, h, state: { blocks: n } }).catch(() => {});
  }
}
