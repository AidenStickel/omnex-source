// The companion window's Part 1d desk play (runtime.ts calls the hooks): peeking out from behind windows, climbing a
// window's side to sit on its title bar, napping in a corner of the window you're using, pushing small windows a few
// pixels (a setting, off by default), the cursor games (tag, hide and seek, follow the laser), travelling between
// screens (the three-way setting), stacking pixel blocks on the taskbar over time, and comments on what you're doing.
// Desk life (owner's answer 6): climbing and riding windows is perch.ts; several screens follow you, roam them all or
// stay on one, walking, hopping or popping over (screens.ts). The rules are pure in src/lib/companion/deskPlay.ts,
// perchMath.ts, screens.ts and comments.ts. Rust gives the windows, the screens, the laser key and the small
// click-through overlay windows (the laser dot, the block tower).
import { invoke } from "@tauri-apps/api/core";
import { api } from "../lib/api";
import type { Signals } from "../lib/companion/brain";
import { commentFor, newComments } from "../lib/companion/comments";
import { napSpot, peekSpot, pushPick, tagStep, tagTarget, TAG_GAME_MS, type Peek, type Rect, type TagState, type Win } from "../lib/companion/deskPlay";
import type { Edge } from "../lib/companion/roam";
import { crossHow, crossing, followScreen, hopY, landingSpot, nearestScreen, screenAt, screenMove, visitPick, type ScreenArea } from "../lib/companion/screens";
import { Perch } from "./perch";
import { companionKey } from "../lib/companion/settings";
import { isHolo } from "../lib/companion/holo/id";
import type { StateId } from "../lib/companion/types";
import type { CompanionRuntime } from "./runtime";
import { commentsAt } from "../lib/companion/talk";
import { tune } from "../lib/companion/tune";
import { every, say } from "./tuned";

type Act =
  | { kind: "peek"; p: Peek; until: number; arrived: boolean }
  | { kind: "seek"; p: Peek; since: number }
  | { kind: "nap"; edge: Edge; since: number; slept: boolean }
  | { kind: "tag"; st: TagState; since: number; stSince: number }
  | { kind: "cross"; phase: "out" | "hop" | "in"; exitX: number; exitY: number; enterX: number; enterY: number; walkTo: number; to: ScreenArea; hop: boolean };

export class Desk {
  wins: Win[] = [];
  screens: ScreenArea[] = [];
  /** Climbing, standing on and riding windows, falling when they go (perch.ts). */
  perch: Perch;
  private rt: CompanionRuntime;
  private act: Act | null = null;
  /** When it may start desk play on its own (0 = not set yet: the first think sets it, once the tunables load). */
  private nextIdle = 0;
  private mouseScreen = -1;
  private laserOn = false;
  private lastJump = 0;
  private comments = newComments();
  private appKind = "";
  private appSince = Date.now();
  private wasIdle = 0;
  private lastBlock = performance.now();
  private blocksShown = -1;
  /** Desk life: when he may climb a window on his own, visit another screen (all screens), push the window he's on. */
  private nextClimb = 0;
  private nextVisit = 0;
  private nextPush = 0;
  private wantScreen = -1;
  private wantSince = 0;
  private mouseAt = { x: NaN, y: NaN, since: 0 };

  constructor(rt: CompanionRuntime) {
    this.rt = rt;
    this.perch = new Perch(rt);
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
    if (!this.alive() || (!this.rt.s.winPlay && this.rt.s.climbOn === "off" && !this.act)) return;
    // Visible windows without Omnex's own, minimized, cloaked (other virtual desktops) and full-screen ones.
    this.wins = await invoke<Win[]>("companion_desk_wins").catch(() => invoke<Win[]>("companion_windows")).catch(() => this.wins);
    if (!this.perch.active()) this.perch.wins = this.wins;
  }

  private async pollScreens() {
    if (!this.alive()) return;
    // Work areas (floors) plus each screen's whole rectangle (which screens touch).
    this.screens = await invoke<ScreenArea[]>("companion_screens").catch(() => invoke<ScreenArea[]>("companion_monitors")).catch(() => this.screens);
  }

  /** Follow the laser: Rust moves the red dot with the mouse while the key is held; it chases the dot. */
  private async pollLaser() {
    if (!this.alive()) return;
    const key = this.rt.s.laserKey;
    if (!key && !this.laserOn) return;
    const held = await invoke<boolean>("companion_laser", { key }).catch(() => false);
    if (held && !this.laserOn) {
      this.perch.cancel(); // off the window: the laser is on the floor
      this.say(say("desk.laserLines"));
    }
    this.laserOn = held;
  }

  /** It is busy with a desk activity that holds its spot (others keep playing their own way). */
  busy = () => !!this.act || this.perch.active();

  /** Grabbed: whatever it was doing stops. */
  cancel() {
    if (this.act?.kind === "tag") this.say(say("desk.noFairLines"));
    this.act = null;
    this.perch.cancel();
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
        this.startClimb(true);
        return true;
      case "getdown":
        this.perch.getDown();
        return true;
      case "toscreen":
        this.jumpTo(this.mouseScreen, true);
        return true;
      case "blocks":
        this.addBlock(true);
        return true;
      case "blocksclear":
        this.clearBlocks();
        return true;
      case "gameend":
      case "halt":
        if (this.act?.kind === "tag" || this.act?.kind === "seek") this.say(say("desk.gameOverLines"));
        this.act = null;
        if (op === "halt") this.perch.getDown();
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

  /** Climbs a window (perch.ts). Asked by voice ("climb that window"), it climbs any window even with the setting
   *  off; nothing to climb: it peeks instead. */
  private startClimb(asked = false) {
    this.act = null;
    if (!this.perch.climb(this.wins, asked) && asked) this.startPeek();
  }

  // ---------- every frame ----------

  /** Moves it for a desk activity. True when it did (the runtime's roaming skips this frame). */
  drive(now: number, dt: number): boolean {
    const a = this.act;
    const rt = this.rt;
    if (this.laserOn) return this.laser(dt);
    if (this.perch.drive(now, dt)) return true;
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

  /** Playfully pushes the small window it stands on (a setting; never the one you're typing in). Riding carries him
   *  along with it. */
  private push(now: number) {
    if (!this.nextPush) this.nextPush = now + tune("desk.pushFirstMs") + Math.random() * tune("desk.pushFirstRangeMs");
    if (now < this.nextPush) return;
    this.nextPush = now + tune("desk.pushEveryMs") + Math.random() * tune("desk.pushRangeMs");
    const rt = this.rt;
    const typing = rt.sense.idleSecs <= 3;
    const p = pushPick(this.perch.wins, rt.roam.x, rt.roam.y, rt.roam.facing, typing, Math.random);
    if (!p) return;
    this.play("tinker");
    void invoke("companion_nudge", { id: p.id, dx: p.dx, dy: 0 }).catch(() => {});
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
      // Walks off its screen's side, then comes in from the next screen's side (a hop when the floors differ).
      if (this.walk(a.exitX, a.exitY, speed * tune("desk.crossSpeed"), dt)) {
        if (a.hop) a.phase = "hop";
        else {
          rt.roam.x = a.enterX;
          rt.roam.y = a.enterY;
          rt.roam.edge = null;
          rt.area = { left: a.to.left, top: a.to.top, right: a.to.right, bottom: a.to.bottom };
          a.phase = "in";
        }
      }
      return true;
    }
    if (a.phase === "hop") {
      // One smooth arc from the old floor down (or up) to the new one, across the seam.
      const dx = a.enterX - rt.roam.x;
      const step = Math.sign(dx) * Math.min(Math.abs(dx), speed * tune("desk.crossSpeed") * dt);
      rt.roam.x += step;
      const total = Math.abs(a.enterX - a.exitX) || 1;
      rt.roam.y = hopY(a.exitY, a.enterY, Math.abs(rt.roam.x - a.exitX) / total);
      if (rt.engine.sm.cur !== "jump") rt.engine.play("jump", performance.now());
      if (Math.abs(a.enterX - rt.roam.x) < 1) {
        rt.roam.y = a.enterY;
        rt.area = { left: a.to.left, top: a.to.top, right: a.to.right, bottom: a.to.bottom };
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
    this.rt.area = { left: to.left, top: to.top, right: to.right, bottom: to.bottom };
    this.act = null;
  }

  // ---------- the brain's tick ----------

  think(now: number, sig: Signals) {
    const rt = this.rt;
    if (!this.nextIdle) this.nextIdle = now + tune("desk.firstPlaySecs") * 1000;
    const c = rt.cursor;
    // Screens: follow me / all screens / this screen only.
    if (c && this.screens.length > 1 && !this.perch.active()) this.screenTick(now, sig, c);
    // Desk life: riding a small window, he may push it (a setting).
    if (this.perch.ridingId() >= 0 && rt.s.pushWindows) this.push(now);
    else this.nextPush = 0;
    this.commentTick(sig);
    // Idle desk play never starts while music plays (CRT Bot's chained music moves keep going).
    if (sig.voice !== "idle" || rt.engine.sm.asleep || this.act || this.perch.active() || rt.s.mode === "focus" || sig.media === "playing") return;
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
    const lively = 1.3 - rt.s.liveliness * 0.6;
    if (now > this.nextIdle && sig.idleSecs < 120) {
      this.nextIdle = now + (tune("desk.playEverySecs") + Math.random() * tune("desk.playRangeSecs")) * 1000 * lively;
      if (rt.s.winPlay && Math.random() < tune("desk.peekOdds")) this.startPeek();
    }
    // Climb on windows (a setting: the window you use by default), on its own timer; never over a full-screen app.
    if (!this.nextClimb) this.nextClimb = now + tune("desk.climbEverySecs") * 1000 * lively;
    if (now > this.nextClimb && !this.act && sig.idleSecs < 300) {
      this.nextClimb = now + (tune("desk.climbEverySecs") + Math.random() * tune("desk.climbRangeSecs")) * 1000 * lively;
      if (rt.s.climbOn !== "off" && !rt.sense.fullscreen) this.perch.climb(this.wins);
    }
    if (rt.s.toys && now - this.lastBlock > tune("desk.blockEverySecs") * 1000 && sig.idleSecs < 300) this.addBlock(false);
  }

  /** Several screens. Follow me: the screen with the mouse (or, once it rests, the window you use), after a short
   *  wait; walks (or hops) when the screens touch, else pops over. All screens: visits another screen now and then.
   *  This screen only: keeps to its screen (or the picked one). */
  private screenTick(now: number, sig: Signals, c: { cx: number; cy: number }) {
    const rt = this.rt;
    if (c.cx !== this.mouseAt.x || c.cy !== this.mouseAt.y) this.mouseAt = { x: c.cx, y: c.cy, since: now };
    const ms = screenAt(this.screens, c.cx, c.cy);
    const f = this.wins.find((w) => w.focused);
    const fs = f ? screenAt(this.screens, f.x + f.w / 2, f.y + Math.min(f.h / 2, 40)) : -1;
    const want = followScreen(ms, now - this.mouseAt.since, fs);
    if (want !== this.wantScreen) (this.wantScreen = want), (this.wantSince = now);
    this.mouseScreen = ms;
    const me = nearestScreen(this.screens, rt.roam.x, rt.roam.y - 5);
    const free = !this.act && sig.voice === "idle" && !rt.engine.sm.asleep;
    let mv = free ? screenMove(rt.s.screens, this.screens, me, want, now - this.wantSince, rt.s.screenPick) : null;
    if (!mv && free && rt.s.screens === "all") {
      if (!this.nextVisit) this.nextVisit = now + tune("desk.allEverySecs") * 1000;
      if (now > this.nextVisit) {
        this.nextVisit = now + (tune("desk.allEverySecs") + Math.random() * tune("desk.allRangeSecs")) * 1000;
        const to = visitPick(this.screens, me, Math.random);
        if (to >= 0) mv = { to, how: crossHow(this.screens[me], this.screens[to]) === "jump" ? "jump" : "walk" };
      }
    }
    if (!mv) return;
    if (mv.how === "jump") return this.jumpTo(mv.to, rt.s.screens === "follow");
    const from = this.screens[me];
    const to = this.screens[mv.to];
    const k = crossing(from, to, (rt.engine.char.box.w / 2) * rt.dims().sc);
    rt.roam.edge = null;
    this.act = { kind: "cross", phase: "out", exitX: k.exitX, exitY: from.bottom, enterX: k.enterX, enterY: k.enterY, walkTo: k.walkTo, to, hop: crossHow(from, to) === "hop" };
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

  /** "Knock down your tower": back to no blocks (owner, 2026-12-27). */
  private clearBlocks() {
    const rt = this.rt;
    rt.s = { ...rt.s, blocks: 0 };
    void api.settingsSet(companionKey("blocks"), "0").catch(() => {});
    this.showBlocks();
  }

  /** The block tower: a small click-through window standing on the taskbar at the left of its screen. Argus has
   *  no sprite toys, so his window never shows CRT Bot's saved tower. */
  showBlocks() {
    const rt = this.rt;
    const n = rt.s.toys && !isHolo(rt.s.character) ? rt.s.blocks : 0;
    if (n === this.blocksShown) return;
    this.blocksShown = n;
    const a = this.screens[0] ?? rt.area;
    const h = Math.max(8, n * 10 + 4);
    void invoke("companion_overlay", { name: "blocks", show: n > 0, x: a.left + 96, y: a.bottom - h, w: 40, h, state: { blocks: n } }).catch(() => {});
  }
}
