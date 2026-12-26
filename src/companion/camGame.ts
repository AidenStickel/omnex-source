// Companion window, camera Parts 2 and 3: plays the expression and game animations the main window sends (by
// name, with a fallback until the new animations land), shows the small Neon game card, and turns calmer when a
// long mood says "just adapt". He never rotates or leans sideways for any of it (owner).
import { emit } from "@tauri-apps/api/event";
import { CMD_EVENT } from "../lib/companion/events";
import { playOr, unpackAnim } from "../lib/companion/playOr";
import type { GameCardData } from "../lib/camera/games/card";
import type { CompanionRuntime } from "./runtime";
import { tune } from "../lib/companion/tune";
import { setGuestTalk } from "../lib/companion/talk";

export class CamGame {
  card: GameCardData | null = null;
  private rt: CompanionRuntime;
  private hideTimer = 0;

  constructor(rt: CompanionRuntime) {
    this.rt = rt;
  }

  private changed() {
    this.rt.onView(this.rt.view);
  }

  /** Runs an order; false when it isn't one of these. */
  tell(op: string, arg: string): boolean {
    switch (op) {
      // Camera guest mode: fewer comments ("polite") or none ("quiet") while a second person is in view.
      case "guest":
        setGuestTalk(arg);
        return true;
      case "anim": {
        const [id, fb] = unpackAnim(arg);
        if (id) playOr(this.rt.engine, id, fb);
        return true;
      }
      case "gamecard": {
        window.clearTimeout(this.hideTimer);
        try {
          this.card = arg ? (JSON.parse(arg) as GameCardData) : null;
        } catch {
          this.card = null;
        }
        // A card nobody updates for a minute goes away (the game ended without saying so).
        if (this.card) this.hideTimer = window.setTimeout(() => ((this.card = null), this.changed()), tune("game.cardIdleMs"));
        this.changed();
        return true;
      }
      case "cammood":
        if (arg === "calm") {
          const m = this.rt.brain.moods;
          m.energy = Math.min(m.energy, 0.35);
          m.boredom = Math.min(m.boredom, 0.2);
        }
        return true;
      default:
        return false;
    }
  }

  /** Part 5: a click on the card's board or answers ("cell:4", "pick:2"), for the game in the main window. */
  op(o: string) {
    void emit(CMD_EVENT, { op: "camgame", text: `op:${o}` }).catch(() => {});
  }

  /** The card's Stop button. */
  stop() {
    this.card = null;
    this.changed();
    void emit(CMD_EVENT, { op: "camgame", text: "stop" }).catch(() => {});
  }
}
