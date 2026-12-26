// The desktop companion's brain stem: one loop that moves the window (roaming, dragging, throws), lets clicks
// through except on the character's pixels, feeds the behaviour brain with real signals, follows the voice
// (listening / thinking / talking with the real speaking level) and plays the right animation and sound.
// Part 1c: the window grows while the status card shows; grabbing or throwing a sleeping companion wakes it.
// Part 1d: rough-handling reactions (play.ts), desk play (desk.ts) and toys and touch (toys.ts) hook in here.
import { musicMove, poolSwap } from "../lib/companion/pools";
import { invoke } from "@tauri-apps/api/core";
import { emit, listen, type UnlistenFn } from "@tauri-apps/api/event";
import { api } from "../lib/api";
import { appKind } from "../lib/companion/appKinds";
import { Brain, cueAction, parseLikes, type Signals, type VoiceMode } from "../lib/companion/brain";
import { CompanionEngine } from "../lib/companion/engine";
import { CMD_EVENT, CUES_EVENT, TELL_EVENT, VISIBLE_EVENT, VOICE_EVENT, type VoicePayload } from "../lib/companion/events";
import { step, throwSpeed, throwVelocity, type Body } from "../lib/companion/physics";
import { ANCHOR, STAGE } from "../lib/companion/pixels";
import { newRoam, roamStep, type Area, type Edge } from "../lib/companion/roam";
import { COMPANION_SETTINGS_EVENT, companionKey, decodeCompanion, parsePos, scaleFor, type CompanionSettings } from "../lib/companion/settings";
import { draw } from "../lib/companion/render";
import { playSound, soundFor } from "../lib/companion/sounds";
import type { CueAt } from "../lib/voice/v3/cues";
import { inHours, parseQuiet, QUIET_KEY } from "../lib/voice/v3/quiet";
import type { StateId } from "../lib/companion/types";
import { grabWakes, replyMood, tellState, visibleNow } from "./decide";
import { Extras } from "./extras";
import { Play } from "./play";
import { Desk } from "./desk";
import { Aware } from "./aware";
import { Toys } from "./toys";
import { Lyrics } from "./lyrics";
import { CamGame } from "./camGame";
import { MoodRt } from "./moodRt";
import { PhoneLink } from "./phoneLink";
import { applyMode } from "../lib/companion/modes";
import { camLook } from "./CameraDot";
import { applyTuneRaw, tune } from "../lib/companion/tune";
import { bubbleMs, every, tw } from "./tuned";

export interface View {
  bubble: { said: string; reply: string; thinking: boolean } | null;
  typing: boolean;
  why: string;
  poof: boolean;
}

interface Cursor { cx: number; cy: number; wx: number; wy: number; scale: number; area: [number, number, number, number] }

export class CompanionRuntime {
  s: CompanionSettings = decodeCompanion({});
  engine = new CompanionEngine("crt");
  brain = new Brain({ liveliness: 0.5, reactions: true, groups: { events: true, context: true, time: true, play: true } });
  roam = newRoam(800, 600);
  area: Area = { left: 0, top: 0, right: 1920, bottom: 1040 };
  edges: Edge[] = [];
  canvas: HTMLCanvasElement | null = null;
  view: View = { bubble: null, typing: false, why: "", poof: false };
  onView: (v: View) => void = () => {};
  /** DOM rects (window coords) that take clicks besides the character: bubble, type box. */
  solidRects: () => DOMRect[] = () => [];
  private voice: VoicePayload | null = null;
  private quietRaw = "";
  sense = { fullscreen: false, game: false, idleSecs: 0, front: "", title: "", media: "none" as Signals["media"] };
  cursor: Cursor | null = null;
  /** Part 1b skills: sign, ball games, high five, pointing, modes (extras.ts). */
  extras: Extras = new Extras(this);
  play = new Play(this);
  desk = new Desk(this);
  toys = new Toys(this);
  /** Lyrics and captions in its bubble; it sings along (lyrics.ts). */
  lyrics = new Lyrics(this);
  /** Camera Parts 2–3: expression and game animations, the game card. */
  cam = new CamGame(this);
  /** Emotions: moods build and fade from how you treat him and what happens (moodRt.ts). */
  moods = new MoodRt(this);
  /** Screen awareness: reacts to the app in front (aware.ts). */
  aware = new Aware(this);
  /** The phone: check-in reports, pokes and the hand-off (phoneLink.ts). */
  phone = new PhoneLink(this);
  /** The mouse is on the character's pixels. */
  hover = false;
  private flightHit = 0;
  private lastCursorMove = 0;
  private passthrough = true;
  private visible = true;
  private manualHidden = false;
  private forceSleep = false;
  private wakeUntil = 0;
  private lastActive = 0;
  private drag: { offX: number; offY: number; samples: [number, number, number][]; moved: boolean; downAt: number } | null = null;
  /** Grabbed while asleep: after it lands it is surprised, stretches and listens. */
  private thrownAwake = false;
  private body: Body | null = null;
  private lastFrame = 0;
  private lastPlace = 0;
  private placed = { x: NaN, y: NaN, w: 0, h: 0 };
  private lastBrain = 0;
  private hoverSince = 0;
  private pets = 0;
  private lastClick = 0;
  private talkUntil = 0;
  private bubbleTimer = 0;
  private quiet = false;
  private timers: number[] = [];
  private un: Promise<UnlistenFn>[] = [];
  private raf = 0;
  private lastSave = 0;
  private savedPos = "";

  /** Window size for the current sprite size. */
  dims() {
    const sc = scaleFor(this.s.size);
    const stage = STAGE * sc;
    return { sc, stage, w: Math.max(stage, tw("minWidthPx")), h: stage + tune("bubble.roomPx") + (this.extras?.view.card || this.cam?.card ? tw("cardRoomPx") : 0) };
  }

  /** The foot's position inside the window. */
  footInWindow() {
    const d = this.dims();
    return { x: d.w / 2 + (ANCHOR.x - STAGE / 2) * d.sc, y: d.h - (STAGE - ANCHOR.y) * d.sc };
  }

  /** Set by stop(). start() awaits before it sets anything up, so a stop() during those awaits (React's
   *  double mount in development does exactly that) must keep this copy from starting a second loop, which
   *  made two copies fight over the window position (seen live: ±45 px jumps every 10–20 ms). */
  private stopped = false;
  isStopped = () => this.stopped;

  async start() {
    await this.loadSettings();
    if (this.stopped) return;
    const p = parsePos(this.s.pos);
    const c = await invoke<Cursor>("companion_cursor").catch(() => null);
    if (this.stopped) return;
    if (c) this.applyCursor(c);
    this.roam = newRoam(p?.x ?? this.area.right - 220, p?.y ?? this.area.bottom);
    if (!this.engine.char.floats || this.s.roam === "edges") this.roam.y = Math.min(this.area.bottom, this.roam.y);
    this.engine.sm.onChange = (st, prev) => this.changed(st, prev);
    this.un.push(
      listen<VoicePayload>(VOICE_EVENT, (e) => this.onVoice(e.payload)),
      listen<{ cues: CueAt[]; text: string }>(CUES_EVENT, (e) => this.onCues(e.payload.cues)),
      listen<{ op: string; arg?: string }>(TELL_EVENT, (e) => this.onTell(e.payload.op, e.payload.arg ?? "")),
      listen<{ ok: boolean }>("omnex://download-done", (e) => this.react(e.payload?.ok ? "downloadDone" : "downloadFailed")),
      listen(COMPANION_SETTINGS_EVENT, () => void this.loadSettings()),
    );
    every(() => void this.pollCursor(), () => tw("cursorPollMs"), this.isStopped);
    every(() => void this.pollSense(), () => tw("sensePollMs"), this.isStopped);
    every(() => void this.pollEdges(), () => tw("edgesPollMs"), this.isStopped);
    every(() => void this.pollMedia(), () => tw("mediaPollMs"), this.isStopped);
    void this.pollSense();
    void this.pollEdges();
    this.desk.start();
    void emit(CMD_EVENT, { op: "hello" });
    this.setVisible(true);
    this.engine.play("waving", performance.now());
    this.loop();
  }

  stop() {
    this.stopped = true;
    cancelAnimationFrame(this.raf);
    this.timers.forEach((t) => window.clearInterval(t));
    this.desk.stop();
    this.lyrics.stop();
    this.phone.stop();
    this.un.forEach((u) => void u.then((f) => f()));
    void emit(VISIBLE_EVENT, false);
  }

  async loadSettings() {
    const raw = await api.settingsAll().catch(() => ({} as Record<string, string>));
    const prev = this.s;
    this.s = applyMode(decodeCompanion(raw));
    applyTuneRaw(raw); // Tune everything: the owner's values, live in this window
    this.quietRaw = raw[QUIET_KEY] ?? "";
    this.brain.opts = { ...this.brain.opts, liveliness: this.s.liveliness, reactions: this.s.reactions, groups: { events: this.s.reactEvents, context: this.s.reactContext, time: this.s.reactTime, play: this.s.reactPlay } };
    this.brain.likes = parseLikes(this.s.likes);
    if (prev.character !== this.s.character) this.engine.setCharacter(this.s.character);
    this.engine.setFps(this.s.fps);
    this.placed.w = 0; // size may have changed
    this.play.loaded();
    this.desk.showBlocks();
    this.lyrics.loaded();
    this.aware.loaded();
  }

  private applyCursor(c: Cursor) {
    this.cursor = c;
    this.area = { left: c.area[0], top: c.area[1], right: c.area[2], bottom: c.area[3] };
  }

  // ---------- signals ----------

  private async pollCursor() {
    const c = await invoke<Cursor>("companion_cursor").catch(() => null);
    if (!c) return;
    if (this.cursor && Math.hypot(c.cx - this.cursor.cx, c.cy - this.cursor.cy) > 1) this.lastCursorMove = performance.now();
    this.applyCursor(c);
    if (this.drag || this.extras.dragging() || this.toys.dragging()) return;
    // Click-through except on the character's pixels and the bubble / type box.
    const lx = c.cx - c.wx;
    const ly = c.cy - c.wy;
    const d = this.dims();
    const f = this.footInWindow();
    const cellX = (lx - (f.x - ANCHOR.x * d.sc)) / d.sc;
    const cellY = (ly - (f.y - ANCHOR.y * d.sc)) / d.sc;
    const onChar = this.visible && this.engine.hit(cellX, cellY, 1);
    if (onChar) this.extras.touched();
    this.hover = onChar;
    const onUi = this.solidRects().some((r) => lx >= r.left && lx <= r.right && ly >= r.top && ly <= r.bottom);
    this.setPassthrough(!(onChar || onUi));
    // Petting: the mouse rests on it.
    const now = performance.now();
    this.toys.hoverTick(onChar, c.cx, c.cy, now);
    if (onChar) {
      if (!this.hoverSince) this.hoverSince = now;
      if (now - this.hoverSince > tw("petHoverMs") && this.pets < tw("petsMax") && this.engine.sm.cur !== "pet" && this.engine.sm.cur !== "drag") {
        this.pets++;
        this.react("pet");
        this.play.petted();
        this.hoverSince = now + tw("petGapMs");
      }
    } else {
      this.hoverSince = 0;
      this.pets = 0;
    }
    // Mouse near a sleeping companion wakes it.
    const near = Math.hypot(c.cx - this.roam.x, c.cy - (this.roam.y - d.stage / 3)) < d.stage * tw("wakeNear");
    if (near && this.engine.sm.asleep && !this.forceSleep) {
      this.wakeUntil = Date.now() + tw("mouseWakeMs");
      this.engine.sm.wake(now);
    }
  }

  private async pollSense() {
    const r = await invoke<{ fullscreen: boolean; game: boolean; idleSecs: number; frontExe: string; frontTitle: string }>("companion_sense").catch(() => null);
    if (!r) return;
    this.sense = { ...this.sense, fullscreen: r.fullscreen, game: r.game, idleSecs: r.idleSecs, front: r.frontExe, title: r.frontTitle };
    this.extras.sense(r.game);
    this.updateVisible();
  }

  private async pollMedia() {
    if (!this.s.reactContext) return;
    const c = await invoke<{ media: string }>("voice3_context").catch(() => null);
    if (c) this.sense.media = (["playing", "paused", "none"].includes(c.media) ? c.media : "unknown") as Signals["media"];
  }

  private async pollEdges() {
    if (this.s.roam !== "edges" && this.engine.char.floats) return;
    this.edges = await invoke<Edge[]>("companion_edges").catch(() => this.edges);
  }

  private voiceMode(now: number): VoiceMode {
    const v = this.voice;
    if (!v || v.phase === "off") return "off";
    if (v.speaking || v.phase === "speaking") this.talkUntil = now + tw("talkHoldMs");
    if (now < this.talkUntil) return "talking";
    if (v.phase === "command" || v.phase === "confirm" || v.phase === "ask" || v.phase === "slot") return "listening";
    if (v.phase === "working") return "thinking";
    return "idle";
  }

  private onVoice(p: VoicePayload) {
    const prev = this.voice;
    this.voice = p;
    const now = performance.now();
    if (p.phase === "command" && prev?.phase !== "command") {
      this.lastActive = Date.now();
      this.forceSleep = false;
      this.brain.event("wakeWord", Date.now());
      if (this.manualHidden) this.onTell("show", "");
      if (this.engine.sm.asleep) this.engine.sm.wake(now);
    }
    if (p.error && p.error !== prev?.error) this.react("voiceError");
    if (p.reply && p.reply !== prev?.reply) this.engine.inputs.mood = replyMood(p.reply);
    this.updateBubble(p, prev);
    this.updateVisible();
  }

  private onCues(cues: CueAt[]) {
    const now = performance.now();
    const talking = () => this.voiceMode(performance.now()) === "talking";
    for (const c of cues) {
      const a = cueAction(c.cue);
      const fire = () => {
        if (talking()) {
          if (a.gesture !== "none") this.engine.gesture(a.gesture, performance.now());
          if (a.mood) this.engine.inputs.mood = a.mood;
        } else this.engine.play(a.oneShot, performance.now());
      };
      // Sentence timing: about 14 characters a second of speech.
      this.timers.push(window.setTimeout(fire, Math.max(0, (c.at / tw("cueCharsPerSec")) * 1000)) as unknown as number);
    }
    void now;
  }

  private react(e: Parameters<Brain["event"]>[0]) {
    const s = this.brain.event(e, Date.now());
    if (s) this.engine.play(s, performance.now());
  }

  // ---------- voice commands for the companion ----------

  onTell(op: string, arg: string) {
    const now = performance.now();
    const c = this.cursor;
    const r = tellState(op);
    switch (op) {
      case "come":
        this.play.returnNow();
        if (c) this.roam.target = { x: c.cx + 40, y: this.engine.char.floats ? c.cy + 50 : this.area.bottom };
        break;
      case "corner": {
        const a = this.area;
        const m = this.dims().stage / 2;
        const x = arg.endsWith("l") ? a.left + m : a.right - m;
        const y = arg.startsWith("t") && this.engine.char.floats ? a.top + this.dims().stage : a.bottom;
        this.roam.target = { x, y };
        break;
      }
      case "perch": {
        const e = this.edges[0];
        if (e) this.roam.target = { x: Math.max(e.x0 + 30, Math.min(e.x1 - 30, c?.cx ?? e.x0 + 60)), y: e.y };
        break;
      }
      case "hide":
        this.manualHidden = true;
        this.brain.event("hidden", Date.now());
        this.updateVisible();
        break;
      case "show":
        this.play.returnNow();
        this.manualHidden = false;
        this.updateVisible();
        this.engine.play("waving", now);
        break;
      case "sleep":
        this.forceSleep = true;
        this.engine.sm.sleep(now);
        break;
      case "wake":
        this.forceSleep = false;
        this.wakeUntil = Date.now() + tw("wakeCmdMs");
        this.engine.sm.wake(now);
        break;
      case "stop":
        this.react("stopThat");
        break;
      case "reset":
        this.resetAll(now);
        break;
      case "poof":
        this.view = { ...this.view, poof: true };
        this.onView(this.view);
        window.setTimeout(() => void this.loadSettings().then(() => this.engine.play("surprised", performance.now())), 220);
        window.setTimeout(() => ((this.view = { ...this.view, poof: false }), this.onView(this.view)), 600);
        break;
      case "chirp":
        if (this.s.soundsOn) playSound("hello", this.engine.char.id, this.s.volume);
        break;
      default:
        if (![this.moods, this.extras, this.play, this.toys, this.desk, this.lyrics, this.cam, this.aware, this.phone].some((x) => x.tell(op, arg)) && r) this.engine.play(r, now);
    }
  }

  /** The Companion page's Reset button (owner, 2026-12-26: "reset if he's stuck / not doing what you want"):
   *  straight, awake, visible, forgiven, back on the main screen near the bottom middle, then a wave. */
  private resetAll(now: number) {
    document.documentElement.style.setProperty("--cam-tilt", "0deg");
    this.play.reset();
    this.moods.core.clear();
    this.manualHidden = false;
    this.forceSleep = false;
    this.wakeUntil = Date.now() + tw("wakeCmdMs");
    this.engine.sm.wake(now);
    const a = this.area;
    this.roam = newRoam((a.left + a.right) / 2, a.bottom);
    this.view = { ...this.view, bubble: null, typing: false, poof: false };
    this.onView(this.view);
    this.updateVisible();
    this.place(now);
    this.engine.play("waving", now);
  }

  // ---------- visibility, bubble ----------

  private updateVisible() {
    const v = visibleNow(this.s.show, { fullscreen: this.sense.fullscreen, voiceOn: !!this.voice && this.voice.phase !== "off", active: Date.now() - this.lastActive < tw("activeMs") || this.voiceMode(performance.now()) !== "idle", manualHidden: this.manualHidden || this.extras.hidden() || this.play.hidden() });
    this.setVisible(v);
  }

  private lastSaid = 0;

  private setVisible(v: boolean) {
    // Re-announce every 5 s too: the main window may have (re)started after the last change and missed it.
    if (v === this.visible && this.placed.w) {
      if (Date.now() - this.lastSaid > 5000) {
        this.lastSaid = Date.now();
        void emit(VISIBLE_EVENT, v);
      }
      return;
    }
    this.lastSaid = Date.now();
    this.visible = v;
    void invoke("companion_visible", { visible: v }).catch(() => {});
    void emit(VISIBLE_EVENT, v);
    if (!v) this.setPassthrough(true);
  }

  private setPassthrough(ignore: boolean) {
    if (ignore === this.passthrough) return;
    this.passthrough = ignore;
    void invoke("companion_passthrough", { ignore }).catch(() => {});
  }

  private updateBubble(p: VoicePayload, prev: VoicePayload | null) {
    const said = this.s.bubbleSaid ? p.partial || p.heard : "";
    const reply = this.s.bubbleAnswer ? p.reply : "";
    const thinking = this.s.bubbleThinking && p.phase === "working";
    const changed = said !== (prev?.partial || prev?.heard || "") || reply !== (prev?.reply ?? "") || thinking !== (prev?.phase === "working");
    if (!changed) return;
    this.view = { ...this.view, bubble: said || reply || thinking ? { said, reply, thinking } : null };
    this.onView(this.view);
    window.clearTimeout(this.bubbleTimer);
    if (this.s.bubbleSecs > 0 && (reply || said) && !thinking) this.bubbleTimer = window.setTimeout(() => ((this.view = { ...this.view, bubble: null }), this.onView(this.view)), bubbleMs(this.s.bubbleSecs, reply.length, tune("bubble.replyMaxMs")));
  }

  private changed(st: StateId, prev: StateId) {
    this.brain.noteShown(st, Date.now());
    const k = soundFor(st);
    if (k && this.s.soundsOn && !this.quiet && this.visible) playSound(k, this.engine.char.id, this.s.volume);
    if (st === "annoyed" && prev !== "annoyed") this.brain.pokeSpam(Date.now());
  }

  // ---------- pointer (only reaches us on the character) ----------

  pointerDown(e: PointerEvent) {
    if (e.button !== 0) return; // right click: the radial menu
    this.drag = { offX: e.screenX - this.roam.x, offY: e.screenY - this.roam.y, samples: [[performance.now(), e.screenX, e.screenY]], moved: false, downAt: performance.now() };
    (e.target as Element).setPointerCapture?.(e.pointerId);
  }

  pointerMove(e: PointerEvent) {
    const d = this.drag;
    if (!d) return;
    const now = performance.now();
    d.samples.push([now, e.screenX, e.screenY]);
    if (d.samples.length > 8) d.samples.shift();
    if (!d.moved && Math.hypot(e.screenX - d.samples[0][1], e.screenY - d.samples[0][2]) > tw("dragStartPx")) {
      d.moved = true;
      this.body = null;
      if (grabWakes(this.engine.sm.asleep, this.stopped)) {
        this.thrownAwake = true;
        this.forceSleep = false;
        this.wakeUntil = Date.now() + tw("grabWakeMs");
        this.brain.event("wakeWord", Date.now());
        this.engine.sm.wake(now);
      }
      this.engine.play("drag", now);
      this.brain.event("drag", Date.now());
      this.desk.cancel();
      this.play.dragStart();
    }
    if (d.moved) {
      const nx = e.screenX - d.offX;
      this.engine.inputs.vx = (nx - this.roam.x) * 60;
      this.roam.x = nx;
      this.roam.y = e.screenY - d.offY;
      this.roam.target = null;
      this.roam.edge = null;
    }
  }

  pointerUp() {
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    const now = performance.now();
    if (!d.moved) return this.click(now);
    const v = throwVelocity(d.samples);
    const sm = this.engine.sm;
    const settles = !this.engine.char.floats || this.s.roam === "edges";
    this.flightHit = 0;
    if (Math.hypot(v.vx, v.vy) > throwSpeed()) {
      sm.release(now, "thrown");
      this.brain.event("thrown", Date.now());
      this.play.thrown(this.roam.x);
      this.body = { x: this.roam.x, y: this.roam.y, vx: v.vx, vy: v.vy };
    } else if (settles) {
      sm.release(now, "thrown");
      this.body = { x: this.roam.x, y: this.roam.y, vx: 0, vy: 0 };
    } else {
      sm.release(now, "drop");
      this.savePos(true);
      this.landedAwake();
    }
  }

  /** Thrown or carried awake: surprised on landing, then the wake stretch, then it listens (as a click does). */
  private landedAwake() {
    if (!this.thrownAwake) return;
    this.thrownAwake = false;
    const later = (ms: number, f: () => void) => window.setTimeout(() => !this.stopped && f(), ms);
    later(tw("landSurpriseMs"), () => this.engine.play("surprised", performance.now()));
    later(tw("landWakeMs"), () => this.engine.play("wake", performance.now()));
    later(tw("landListenMs"), () => void emit(CMD_EVENT, { op: "wakeup", text: this.s.callClick ? "listen" : "" }));
  }

  private click(now: number) {
    if (this.desk.clicked()) return;
    if (this.play.sulking()) return this.play.snub();
    const got = this.engine.sm.poke(now);
    this.play.poked(this.engine.sm.pokeCount);
    this.brain.event("poke", Date.now());
    // A single click (not a poke spree) also starts listening.
    if (this.s.callClick && got === "poke" && now - this.lastClick > tw("clickListenGapMs") && this.voiceMode(now) !== "listening") void emit(CMD_EVENT, { op: "listen" });
    this.lastClick = now;
  }

  openTyping(on: boolean) {
    if (on && !this.s.callType) return;
    this.view = { ...this.view, typing: on };
    this.onView(this.view);
    if (on) void invoke("companion_focus", { on: true }).catch(() => {});
  }

  sendTyped(text: string) {
    void emit(CMD_EVENT, { op: "typed", text });
    this.openTyping(false);
  }

  // ---------- the loop ----------

  private loop = () => {
    if (this.stopped) return;
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now();
    const dt = Math.min(0.05, (now - (this.lastFrame || now)) / 1000);
    this.lastFrame = now;
    if (!this.visible) return;
    const sm = this.engine.sm;
    if (now - this.lastBrain > tw("brainTickMs")) this.think(now, (now - (this.lastBrain || now)) / 1000);
    const d = this.dims();
    const halfW = (this.engine.char.box.w / 2) * d.sc;
    const height = this.engine.char.box.h * d.sc;
    if (this.body) {
      const floor = this.engine.char.floats && this.s.roam !== "edges" ? this.area.bottom : this.landing();
      const r = step(this.body, dt, { left: this.area.left, right: this.area.right, top: this.area.top, floor }, halfW, height);
      this.roam.x = this.body.x;
      this.roam.y = this.body.y;
      this.engine.inputs.vx = this.body.vx;
      if (r.hit > tw("dropSoundHit")) playSound("drop", this.engine.char.id, this.s.soundsOn && !this.quiet ? this.s.volume * tw("dropVolume") : 0);
      // Part 1d: a side or top wall says "Boing!"; the hardest floor hit counts for the landing.
      const wall = this.body.x <= this.area.left + halfW + 0.5 || this.body.x >= this.area.right - halfW - 0.5 || this.body.y - height <= this.area.top + 0.5;
      if (r.hit && wall) this.play.bounced(r.hit);
      else this.flightHit = Math.max(this.flightHit, r.hit);
      if (r.settled) {
        const hard = Math.abs(this.body.vx) + Math.abs(this.body.vy) > 0 || sm.cur === "thrown";
        this.body = null;
        sm.release(now, "drop");
        if (hard && Math.random() < tw("dizzyOdds")) window.setTimeout(() => this.engine.play("dizzy", performance.now()), tw("dizzyDelayMs"));
        this.roam.edge = this.edges.find((e) => Math.abs(e.y - this.roam.y) < 2 && e.x0 <= this.roam.x && e.x1 >= this.roam.x) ?? null;
        this.savePos(true);
        this.landedAwake();
        this.play.landed(this.flightHit, this.roam.x);
      }
    } else if (!this.drag && !this.desk.drive(now, dt)) {
      const vm = this.voiceMode(now);
      const busy = vm === "listening" || vm === "talking" || vm === "thinking";
      const moving = roamStep(this.roam, {
        mode: this.s.roam, floats: this.engine.char.floats, speed: this.engine.char.speed * (d.sc / 4) * (0.7 + this.s.liveliness * 0.6) * this.moods.speed(), area: this.area, edges: this.edges,
        cursor: this.cursor ? { x: this.cursor.cx, y: this.cursor.cy } : null, wantMove: this.wantMove, dt, rng: Math.random, halfW, height,
        hold: (busy && !this.extras.moving()) || sm.asleep || ["drop", "poke", "dizzy", "annoyed", "pet"].includes(sm.cur),
      });
      if (moving && sm.base !== "moving" && !sm.asleep && !busy) sm.setBase("moving", now);
      if (!moving && sm.base === "moving") sm.setBase(this.wantBase, now);
      this.engine.inputs.facing = this.roam.facing;
      this.engine.inputs.vx = this.roam.vx;
      this.savePos(false);
    }
    if (this.drag?.moved) this.play.dragging(now);
    this.extras.frame(now, dt);
    this.play.frame(now);
    this.toys.frame(now, dt);
    // Where to look: the tour's spot, else the mouse.
    const p = this.extras.aim();
    const c = p ? { ...(this.cursor ?? { wx: 0, wy: 0, scale: 1, area: [0, 0, 0, 0] as Cursor["area"] }), cx: p.x, cy: p.y } : this.cursor;
    if (c) {
      const r = tw("lookRangePx");
      const dx = (c.cx - this.roam.x) / r;
      const dy = (c.cy - (this.roam.y - d.stage / 3)) / r;
      this.engine.inputs.look = { x: Math.max(-1, Math.min(1, dx)), y: Math.max(-1, Math.min(1, dy)) };
      const m = Math.hypot(c.cx - this.roam.x, c.cy - this.roam.y) || 1;
      this.engine.inputs.aim = { x: (c.cx - this.roam.x) / m, y: (c.cy - (this.roam.y - d.stage / 3)) / m };
    }
    // Camera: it looks at you when the webcam sees you (unless the tour points somewhere).
    const cam = p ? null : camLook();
    if (cam) this.engine.inputs.look = cam;
    this.engine.inputs.level = this.voice?.speaking ? this.voice.speakLevel : this.voice?.phase === "command" ? this.voice.level : 0;
    this.engine.inputs.sing = this.lyrics.mouth();
    this.place(now);
    if (this.engine.frame(now) && this.canvas) {
      draw(this.canvas, this.engine.buf, d.sc);
      this.maskBehind();
    }
  };

  private wantMove = false;
  private lastMusicMove = 0;
  private lastMusic: StateId | null = null;
  private wantBase: StateId = "idle";

  private think(now: number, dt: number) {
    this.lastBrain = now;
    const vm = this.voiceMode(now);
    const hour = new Date().getHours();
    const quietHours = inHours(parseQuiet(this.quietRaw)) && Date.now() > this.wakeUntil;
    const sig: Signals = {
      now: Date.now(), hour, voice: vm, idleSecs: Date.now() < this.wakeUntil ? 0 : this.sense.idleSecs,
      typing: this.sense.idleSecs <= 1 && now - this.lastCursorMove > 1500, fullscreen: this.sense.fullscreen, media: this.sense.media,
      app: appKind(this.sense.front, this.sense.title), quietHours: quietHours || this.forceSleep, roam: this.s.roam, sleepAfter: this.s.sleepAfter,
    };
    const dec = this.brain.tick(sig, Math.min(2, dt), this.engine.sm.asleep);
    this.quiet = dec.quiet || (this.voice?.quiet ?? false);
    // While music plays it stays and dances instead of wandering off (owner: music moves constantly).
    this.wantMove = dec.wantMove && !dec.beat;
    this.engine.inputs.beat = dec.beat;
    const sm = this.engine.sm;
    // Part 1c: the working animation while a code session or agent runs (voice and sleep still come first).
    const work = this.extras.workBase();
    if (work && (dec.base === "idle" || dec.base === "watch")) dec.base = work;
    if (dec.base === "sleeping") sm.sleep(now);
    else {
      if (sm.asleep) sm.wake(now);
      this.wantBase = dec.base;
      if (sm.base !== "moving" || ["listening", "thinking", "talking"].includes(dec.base)) sm.setBase(dec.base, now);
    }
    // A character's own context animations (CRT Bot's pools) stand in for the general pick some of the time.
    const pools = this.engine.char.pools;
    // Random idle tricks don't cut into the music moves.
    if (dec.play && !(dec.beat && /^rare/.test(dec.play))) this.engine.play(poolSwap(dec.play, pools), now);
    // Music playing: a music move now and then (headphones, robot dance), never while it talks or listens.
    // Only once the last move has finished (the machine is back on its base), so the moves chain without cutting.
    const free = sm.cur === sm.base;
    if (!free && this.lastMusic && sm.cur === this.lastMusic) this.lastMusicMove = now;
    const mv = free && !(dec.play && !/^rare/.test(dec.play)) && !sm.asleep && sm.base !== "moving" && !["listening", "thinking", "talking"].includes(dec.base) ? musicMove(dec.beat, pools, now, this.lastMusicMove, Math.random, this.lastMusic) : null;
    if (mv) {
      this.lastMusicMove = now;
      this.lastMusic = mv;
      this.engine.play(mv, now);
    }
    this.extras.think(now, sig);
    this.desk.think(now, sig);
    this.toys.think(now, sig);
    this.moods.think(now, sig);
    this.aware.think(now, sig);
    const why = this.s.showWhy ? this.brain.line() : "";
    if (why !== this.view.why) {
      this.view = { ...this.view, why };
      this.onView(this.view);
    }
  }

  /** Part 1d: peeking or hiding behind a window, the part of the sprite behind it is cleared. */
  private maskBehind() {
    const m = this.desk.maskRect();
    const ctx = m && this.canvas?.getContext("2d");
    if (!m || !ctx) return;
    const f = this.footInWindow();
    const d = this.dims();
    const ox = this.roam.x - f.x + (d.w - d.stage) / 2;
    const oy = this.roam.y - f.y + d.h - d.stage;
    ctx.clearRect(m.x - ox, m.y - oy, m.w, m.h);
  }

  /** The surface under the character (an edge or the floor). */
  private landing(): number {
    let y = this.area.bottom;
    for (const e of this.edges) if (e.x0 <= this.roam.x && e.x1 >= this.roam.x && e.y >= this.roam.y - 1 && e.y < y) y = e.y;
    return y;
  }

  private place(now: number) {
    // Move with every screen frame (moving the window takes ~1 ms): at ~30 moves a second it hopped 7 px at a
    // time, which looked like stutter on a 144 Hz screen.
    if (now - this.lastPlace < 6) return;
    const d = this.dims();
    const f = this.footInWindow();
    const x = Math.round(this.roam.x - f.x);
    const y = Math.round(this.roam.y - f.y);
    if (x === this.placed.x && y === this.placed.y && d.w === this.placed.w && d.h === this.placed.h) return;
    this.lastPlace = now;
    const sized = d.w !== this.placed.w || d.h !== this.placed.h;
    this.placed = { x, y, w: d.w, h: d.h };
    void invoke("companion_place", sized ? { x, y, w: d.w, h: d.h } : { x, y }).catch(() => {});
  }

  private savePos(now: boolean) {
    const t = Date.now();
    if (!now && t - this.lastSave < 20000) return;
    this.lastSave = t;
    const v = JSON.stringify({ x: Math.round(this.roam.x), y: Math.round(this.roam.y) });
    if (v === this.savedPos) return;
    this.savedPos = v;
    void api.settingsSet(companionKey("pos"), v).catch(() => {});
    void api.settingsSet(companionKey("likes"), JSON.stringify(this.brain.likes)).catch(() => {});
  }
}
