// The companion window's Part 1d rough-handling reactions (runtime.ts calls the hooks): the patience meter's lines
// in the chosen style (spoken + bubble / bubble / sound), the stage animations, dizzy stars, the bandage and steam
// as pixel effects, the fed-up modes (sulk, storm off and hide, a pixel thrown back at the cursor), making up (pet,
// "sorry", a treat or a pixel snack dragged to it, or waiting), the light memory and the toss game. The rules are
// pure in src/lib/companion/rough.ts. Everything stops with the runtime (the `alive` check).
import { invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import { api } from "../lib/api";
import { CMD_EVENT } from "../lib/companion/events";
import { anger, bandage, stars, steam } from "../lib/companion/fx";
import { dayKey, decodeDay, encodeDay, Patience, type MakeUp, type Reaction, type RoughKind } from "../lib/companion/rough";
import { companionKey } from "../lib/companion/settings";
import { playSound, type SoundKind } from "../lib/companion/sounds";
import { POKES_DIZZY } from "../lib/companion/state";
import type { Layer, StateId } from "../lib/companion/types";
import type { CompanionRuntime } from "./runtime";

export interface PlayView {
  /** A pixel snack you can drag onto it (window coordinates). */
  snack: { x: number; y: number } | null;
}

const STAGE_SOUND: SoundKind[] = ["poke", "poke", "worried", "worried", "sleep"];

export class Play {
  pat = new Patience();
  view: PlayView = { snack: null };
  private rt: CompanionRuntime;
  private dragAt = 0;
  private dragLong = false;
  private lastSpoke = 0;
  private lastTick = 0;
  private lastSulk = 0;
  private throwX = 0;
  private stormHidden = false;
  private joke = "";
  private snackDrag: { dx: number; dy: number } | null = null;
  /** The next line is already spoken by a voice command's answer: show it, don't say it again. */
  private quietOnce = false;

  constructor(rt: CompanionRuntime) {
    this.rt = rt;
    rt.engine.overlay = (t) => this.overlay(t);
  }

  private alive = () => !this.rt.isStopped();
  private now = () => performance.now();
  private play = (s: StateId | null) => s && this.rt.engine.play(s, this.now());
  private later(ms: number, f: () => void) {
    window.setTimeout(() => this.alive() && f(), ms);
  }
  private changed() {
    this.rt.onView(this.rt.view);
  }

  /** After the settings load: today's count and the best toss come back. */
  loaded() {
    const s = this.rt.s;
    this.pat.day = decodeDay(s.roughDay, dayKey(new Date()));
    this.pat.toss.best = Math.max(this.pat.toss.best, s.tossBest);
  }

  /** A line in the chosen style: spoken (instant cached voice) + bubble, bubble only, or a sound only. */
  say(line: string, stage = 1) {
    if (!line) return;
    const s = this.rt.s;
    if (s.reactStyle === "sound") {
      if (s.soundsOn) playSound(STAGE_SOUND[Math.max(0, Math.min(4, stage - 1))], this.rt.engine.char.id, s.volume);
      return;
    }
    this.rt.extras.say(line);
    const now = this.now();
    const quiet = this.quietOnce;
    this.quietOnce = false;
    if (s.reactStyle === "voice" && !quiet && now - this.lastSpoke > 1200) {
      this.lastSpoke = now;
      void emit(CMD_EVENT, { op: "speak", text: line }).catch(() => {});
    }
  }

  private out(r: Reaction | null) {
    if (!r) return;
    if (r.anim) this.play(r.anim);
    if (r.line) this.say(r.line, r.stage);
    if (r.joke) this.joke = r.joke;
    if (r.line && this.joke) {
      const j = this.joke;
      this.joke = "";
      this.later(2200, () => this.say(j, 1));
    }
    if (r.record) void api.settingsSet(companionKey("tossBest"), String(this.pat.toss.best)).catch(() => {});
    if (r.fedUp) this.later(1600, () => this.fedUp(r.fedUp!));
  }

  private hit(kind: RoughKind, power = 0) {
    const r = this.pat.hit(kind, this.now(), this.rt.s.fedUp, power);
    // While music, lyrics or captions play, being carried around gets a face, not a line in the bubble (owner,
    // 2026-12-26: "when i move the companion around it constantly pops up with where are we going").
    if (r && this.musicOn() && (kind === "drag" || kind === "dragLong" || kind === "edge" || kind === "land")) r.line = "";
    this.out(r);
  }

  private musicOn(): boolean {
    return (this.rt.engine.inputs.beat ?? 0) > 0 || this.rt.lyrics.view.mode !== "off";
  }

  // ---------- hooks from the runtime ----------

  dragStart() {
    this.dragAt = this.now();
    this.dragLong = false;
    if (!this.pat.toss.on) this.hit("drag");
  }

  /** Every frame while it is carried: a long carry is rough too ("Put me down!"). */
  dragging(now: number) {
    if (!this.dragLong && this.dragAt && now - this.dragAt > 3500 && !this.pat.toss.on) {
      this.dragLong = true;
      this.hit("dragLong");
    }
  }

  thrown(x: number) {
    this.throwX = x;
    this.dragAt = 0;
    const r = this.pat.hit("throw", this.now(), this.rt.s.fedUp);
    if (r?.joke) this.joke = r.joke;
    void api.settingsSet(companionKey("roughDay"), encodeDay(this.pat.day)).catch(() => {});
  }

  /** It hit a wall (side or top) this hard while flying. */
  bounced(hit: number) {
    if (hit > 900) this.hit("edge");
  }

  /** It came to rest after a throw or a drop: `hit` = its last impact speed, `x` = where it stopped. */
  landed(hit: number, x: number) {
    this.dragAt = 0;
    this.hit("land", this.pat.toss.on ? Math.abs(x - this.throwX) : hit);
  }

  poked(count: number) {
    if (count >= POKES_DIZZY) this.hit("poke");
  }

  /** Petted (the mouse rests on it): making up if it was upset. */
  petted() {
    const line = this.pat.makeUp("pet", this.now());
    if (line) this.forgiven(line, "hearteyes");
  }

  /** The snack is being dragged. */
  snackHeld = () => !!this.snackDrag;

  /** Sulking: a click gets a snub instead of listening. */
  sulking(): boolean {
    return this.pat.fed?.mode === "sulk";
  }

  snub() {
    this.play("shrug");
    this.say("Hmph.", 2);
  }

  /** Storming off: hidden until it comes back. */
  hidden(): boolean {
    return this.stormHidden;
  }

  // ---------- fed up and making up ----------

  private fedUp(mode: "sulk" | "storm" | "pixel") {
    const rt = this.rt;
    if (mode === "sulk") {
      this.say("Hmph. I'm not talking to you.", 5);
      this.sulkFace();
    } else if (mode === "storm") {
      this.say("I'm out of here!", 5);
      const a = rt.area;
      const left = rt.roam.x - a.left < a.right - rt.roam.x;
      rt.roam.target = { x: left ? a.left - 160 : a.right + 160, y: a.bottom };
      this.later(4500, () => {
        if (!this.pat.fed) return;
        this.stormHidden = true;
        rt.roam.target = null;
      });
    } else {
      this.say("Take that!", 5);
      this.play("laser");
      this.later(500, () => void this.throwPixel());
      this.later(2400, () => this.play("shrug"));
    }
  }

  /** Turns its back on you (faces away from the mouse) under its rain cloud. */
  private sulkFace() {
    const c = this.rt.cursor;
    if (c) this.rt.roam.facing = c.cx > this.rt.roam.x ? -1 : 1;
    this.play("raincloud");
  }

  /** A red pixel flies from its head to the mouse (a small click-through overlay window), then pops. */
  private async throwPixel() {
    const c = this.rt.cursor;
    if (!c) return;
    const d = this.rt.dims();
    const x0 = this.rt.roam.x;
    const y0 = this.rt.roam.y - d.stage * 0.6;
    const steps = 14;
    for (let i = 0; i <= steps && this.alive(); i++) {
      const p = i / steps;
      const x = x0 + (c.cx - x0) * p - 6;
      const y = y0 + (c.cy - y0) * p - Math.sin(p * Math.PI) * 60 - 6;
      await invoke("companion_overlay", { name: "dot", show: true, x, y, w: 12, h: 12, state: { look: "pixel" } }).catch(() => {});
      await new Promise((r) => window.setTimeout(r, 28));
    }
    window.setTimeout(() => void invoke("companion_overlay", { name: "dot", show: false, x: 0, y: 0, w: 12, h: 12, state: null }).catch(() => {}), 160);
  }

  private forgiven(line: string, anim: StateId) {
    const wasStorm = this.stormHidden;
    this.stormHidden = false;
    if (wasStorm) this.comeBack();
    this.play(anim);
    this.say(line, 1);
  }

  /** "Come back" / "come here" / "show yourself" end a storm-off at once (live 2026-12-26: it stayed away and
   *  "come back" did nothing). True when it was away. */
  returnNow(): boolean {
    if (!this.stormHidden) return false;
    this.makeUp("sorry");
    return true;
  }

  /** The Companion page's Reset: forgive everything at once, quietly (no line, no animation of its own). */
  reset() {
    this.pat.makeUp("sorry", this.now());
    this.stormHidden = false;
  }

  /** Back from storming off: in from the nearest side. */
  private comeBack() {
    const rt = this.rt;
    const a = rt.area;
    const left = rt.roam.x < (a.left + a.right) / 2;
    rt.roam.x = left ? a.left + 10 : a.right - 10;
    rt.roam.y = a.bottom;
    rt.roam.target = { x: left ? a.left + 220 : a.right - 220, y: a.bottom };
  }

  /** "sorry" / "my bad", a treat. */
  makeUp(how: MakeUp) {
    const line = this.pat.makeUp(how, this.now());
    this.forgiven(line || (how === "pet" ? "" : "Thanks!"), how === "treat" ? "hearteyes" : "thumbsup");
  }

  // ---------- orders ----------

  tell(op: string, rawArg: string): boolean {
    // "sorry:voice": a voice command already answered out loud.
    const [arg, from] = rawArg.split(":");
    if (["makeup", "toss"].includes(op)) {
      this.quietOnce = from === "voice";
      window.setTimeout(() => (this.quietOnce = false), 0);
    }
    switch (op) {
      case "makeup":
        this.makeUp(arg === "treat" ? "treat" : arg === "pet" ? "pet" : "sorry");
        return true;
      case "pet":
        this.play("pet");
        this.petted();
        return true;
      case "snack":
        this.spawnSnack();
        return true;
      case "toss":
        if (arg === "off") {
          this.pat.setToss(false);
          this.say(this.pat.toss.throws ? `Good game! Best throw: ${this.pat.toss.best.toLocaleString("en-US")} px.` : "Okay, no more tossing.", 1);
        } else if (arg === "best") this.say(this.pat.toss.best ? `Your best toss is ${this.pat.toss.best.toLocaleString("en-US")} px!` : "No tosses yet. Say “let's play toss”!", 1);
        else {
          this.pat.setToss(true);
          this.stormHidden = false;
          this.play("excited");
          this.say("Toss me! As far as you can!", 1);
        }
        return true;
      case "roughcount": {
        const n = this.pat.day.thrown;
        this.say(n ? `You've thrown me ${n} time${n === 1 ? "" : "s"} today!` : "You haven't thrown me at all today. Thanks!", 1);
        return true;
      }
      default:
        return false;
    }
  }

  // ---------- the pixel snack ----------

  private spawnSnack() {
    const d = this.rt.dims();
    const f = this.rt.footInWindow();
    this.view = { snack: { x: Math.min(d.w - 16, f.x + d.stage / 2 + 18), y: f.y - 14 } };
    this.say("Ooh, is that for me? Drag it over!", 1);
    this.changed();
  }

  snackDown(e: PointerEvent) {
    const s = this.view.snack;
    if (!s) return;
    this.snackDrag = { dx: e.clientX - s.x, dy: e.clientY - s.y };
    (e.target as Element).setPointerCapture?.(e.pointerId);
  }

  snackMove(e: PointerEvent) {
    if (!this.snackDrag) return;
    this.view = { snack: { x: e.clientX - this.snackDrag.dx, y: e.clientY - this.snackDrag.dy } };
    this.changed();
  }

  snackUp() {
    const s = this.view.snack;
    this.snackDrag = null;
    if (!s) return;
    // Eaten when it lands on the character (its box in the window).
    const d = this.rt.dims();
    const f = this.rt.footInWindow();
    const box = this.rt.engine.char.box;
    const onIt = Math.abs(s.x - f.x) < (box.w / 2 + 6) * d.sc && s.y < f.y + 8 && s.y > f.y - (box.h + 6) * d.sc;
    if (!onIt) return;
    this.view = { snack: null };
    this.changed();
    this.makeUp("treat");
  }

  /** Every frame: forgiving after the wait, sulking under the cloud, effects. */
  frame(now: number) {
    if (now - this.lastTick < 500) return;
    this.lastTick = now;
    const line = this.pat.tick(now);
    if (line) this.forgiven(line, "shrug");
    if (this.sulking() && now - this.lastSulk > 4200) {
      this.lastSulk = now;
      this.sulkFace();
    }
  }

  /** Dizzy stars, the bandage, steam and the anger mark (pixel effects over any animation). */
  private overlay(t: number): Layer[] {
    const f = this.pat.fx(this.now());
    if (!f.length) return [];
    const h = this.rt.engine.char.box.h;
    const out: Layer[] = [];
    if (f.includes("stars")) out.push(...stars(t, 0, -h - 3, 9));
    if (f.includes("bandage")) out.push(...bandage(3, -h + 5));
    if (f.includes("steam")) out.push(...steam(t, -10, 8, -h - 1), ...anger(t, 6, -h - 7));
    return out;
  }
}
