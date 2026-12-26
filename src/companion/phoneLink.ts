// Companion window: CRT Bot and the phone (row 9 of the camera / companion spec). Reports what he's doing for the
// phone's check-in (src-tauri/src/companion/phone.rs), acts out pokes, waves and "hi" from the phone, and the
// hand-off: "he walked over to your phone" (he walks to the screen's edge and is gone; the phone shows him) and back
// again when you use the PC (or the phone sends him back). Pure rules: lib/companion/phoneKit.ts. Kept out of
// runtime.ts (near its size cap).
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { CAMERA_SEE_EVENT, type CameraSee } from "../lib/camera/events";
import { buildReport, playAnim, pokePlan, reportDue, returnDue, WALK_OFF_MS } from "../lib/companion/phoneKit";
import type { CompanionRuntime } from "./runtime";

export class PhoneLink {
  /** He's on the phone (walked off this screen). */
  onPhone = false;
  private rt: CompanionRuntime;
  private since = 0;
  private seenAt = 0;
  private last = { key: "", at: 0 };
  private un: Promise<UnlistenFn> | null = null;
  private timer = 0;

  constructor(rt: CompanionRuntime) {
    this.rt = rt;
    // The camera saw you (the main window's vision loop tells the companion where you are).
    this.un = listen<CameraSee>(CAMERA_SEE_EVENT, (e) => {
      if (e.payload?.look) this.seenAt = Date.now();
    });
    // Its own clock: the window's frame loop pauses while he is away on the phone (hidden).
    this.timer = window.setInterval(() => this.tick(), 1000);
  }

  stop() {
    window.clearInterval(this.timer);
    void this.un?.then((f) => f()).catch(() => {});
  }

  /** Orders from the main window; "phone" ones come from the phone through the live link. */
  tell(op: string, arg: string): boolean {
    if (op !== "phone") return false;
    const game = playAnim(arg);
    if (game) {
      // A camera game on the phone, linked to the PC: he plays the same move here.
      if (this.onPhone) this.comeBack("");
      this.rt.engine.play(game, performance.now());
    } else if (arg === "handoff") this.walkOff();
    else if (arg === "back") this.comeBack("I'm back from your phone!");
    else {
      const p = pokePlan(arg, this.rt.s.userName);
      if (!p) return true;
      if (this.onPhone) this.comeBack("");
      const now = performance.now();
      if (this.rt.engine.sm.asleep) this.rt.engine.sm.wake(now);
      if (p.state === "poke") {
        this.rt.engine.sm.poke(now);
        this.rt.brain.event("poke", Date.now());
      } else this.rt.engine.play(p.state, now);
      this.rt.onTell("say", p.say);
    }
    this.report(true);
    return true;
  }

  /** Every second: come back when you use the PC again, and keep the phone's check-in fresh. */
  private tick() {
    if (this.rt.isStopped()) return;
    if (returnDue(this.onPhone, this.rt.sense.idleSecs, Date.now() - this.since)) this.comeBack("Welcome back! I came back from your phone.");
    this.report(false);
  }

  private walkOff() {
    if (this.onPhone || !this.rt.s.phoneHandoff) return;
    this.onPhone = true;
    this.since = Date.now();
    const a = this.rt.area;
    const right = this.rt.roam.x > (a.left + a.right) / 2;
    this.rt.onTell("say", "Going over to your phone!");
    this.rt.roam.target = { x: right ? a.right - 4 : a.left + 4, y: a.bottom };
    window.setTimeout(() => {
      if (this.onPhone) this.rt.onTell("hide", "");
    }, WALK_OFF_MS);
  }

  private comeBack(line: string) {
    if (!this.onPhone) return;
    this.onPhone = false;
    const a = this.rt.area;
    // He walks back in from the edge he left by.
    this.rt.roam.target = { x: this.rt.roam.x > (a.left + a.right) / 2 ? a.right - 160 : a.left + 160, y: a.bottom };
    this.rt.onTell("show", "");
    if (line) this.rt.onTell("say", line);
  }

  private report(force: boolean) {
    const sm = this.rt.engine.sm;
    const m = this.rt.moods.core.now();
    const r = buildReport({ state: sm.cur, emo: m.emo, k: m.k, asleep: sm.asleep, visible: document.visibilityState !== "hidden" && !this.onPhone, onPhone: this.onPhone, seenAt: this.seenAt, mode: this.rt.s.mode });
    const key = `${r.state}|${r.emo}|${r.asleep}|${r.onPhone}`;
    const now = Date.now();
    if (!force && !reportDue(this.last, key, now)) return;
    this.last = { key, at: now };
    void invoke("companion_phone_report", { report: r }).catch(() => {});
  }
}
