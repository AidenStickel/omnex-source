// The companion window's screen awareness (owner's answer 4: "reactions + help on ask"). The program in front comes
// from Rust (companion_sense, local only: its name and window title). He reacts in character to the kind of app
// (appReact.ts: a cheer for a game and then quiet, sitting to watch a video and dozing off in a long one, a wave to a
// chat app…), rate-limited and following "How much it talks": his line shows in the bubble and is spoken only at
// Normal and More (the main window checks). Your own app list and "never react to these apps" come from the
// Companion page. While the main window reads the screen for "what's this?", he looks closely ("screenlook").
import { emit } from "@tauri-apps/api/event";
import type { Signals } from "../lib/companion/brain";
import { CMD_EVENT } from "../lib/companion/events";
import { appKind, exeName, parseAppMap, parseNever, setAppRows } from "../lib/companion/appKinds";
import { appReaction, newAware, videoNap } from "../lib/companion/appReact";
import type { CompanionRuntime } from "./runtime";
import { say } from "./tuned";

export class Aware {
  private rt: CompanionRuntime;
  private st = newAware();
  private never: string[] = [];
  private rowsRaw = "\u0000";
  private napped = false;

  constructor(rt: CompanionRuntime) {
    this.rt = rt;
  }

  /** The owner's app list and never-list changed (settings loaded). */
  loaded() {
    const s = this.rt.s;
    if (s.appMap !== this.rowsRaw) {
      this.rowsRaw = s.appMap;
      setAppRows(parseAppMap(s.appMap));
    }
    this.never = parseNever(s.appNever);
  }

  tell(op: string, arg: string): boolean {
    if (op !== "screenlook") return false;
    if (arg === "on") this.rt.engine.play("binoculars", performance.now());
    return true;
  }

  think(now: number, sig: Signals) {
    const rt = this.rt;
    const s = rt.s;
    if (s.appMap !== this.rowsRaw) this.loaded();
    const exe = exeName(rt.sense.front);
    const kind = appKind(rt.sense.front, rt.sense.title);
    const hush = rt.engine.sm.asleep || sig.quietHours || s.mode === "focus" || s.mode === "game" || sig.voice !== "idle";
    const r = appReaction(this.st, Date.now(), { aware: s.screenAware, exe, kind, never: this.never, talk: s.talk, hush });
    if (r) {
      rt.engine.play(r.anim, now);
      if (r.line) {
        rt.extras.say(r.line);
        void emit(CMD_EVENT, { op: "speak", text: r.line }).catch(() => {});
      }
    }
    // A long video and nobody at the mouse or keys: he dozes off (and wakes when the video goes or you're back).
    const nap = videoNap(this.st, Date.now(), rt.sense.idleSecs, s.screenAware) && !this.never.includes(exe);
    if (nap && !this.napped && !rt.engine.sm.asleep) {
      this.napped = true;
      rt.extras.say(say("aware.line.videoNap"));
      rt.onTell("sleep", "");
    } else if (this.napped && (this.st.kind !== "video" || rt.sense.idleSecs < 3)) {
      this.napped = false;
      if (rt.engine.sm.asleep) rt.onTell("wake", "");
    }
  }
}
