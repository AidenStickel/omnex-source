// Companion Part 1d voice commands, the pure part (ops1d.ts runs them): what it says, which settings change and what
// the companion window does, for making up ("sorry", "here's a treat"), the toss game, "how many times did I throw
// you?", the cursor games, photo mode, toys, the block tower, its radial menu, "come to this screen", comments and
// peekaboo / climbing. Tests: tests/ui/companionPlay.test.mjs.
import { dayKey, decodeDay } from "./rough.ts";
import type { CompanionSettings } from "./settings.ts";

export interface Plan1d {
  say: string;
  set: Partial<CompanionSettings>;
  tell: { op: string; arg?: string } | null;
}

export const PART1D_OPS = ["makeup", "toss", "roughcount", "cursorgame", "photo", "toy", "blocks", "blocksclear", "radial", "toscreen", "comments", "peek", "climb"];

const px = (n: number) => `${Math.round(n).toLocaleString("en-US")} px`;

export function plan1d(op: string, arg: string, s: CompanionSettings, now = new Date()): Plan1d {
  const p = (say: string, tell: Plan1d["tell"] = null, set: Partial<CompanionSettings> = {}): Plan1d => ({ say, set, tell });
  switch (op) {
    // ":voice" = the reply is spoken here, so the window only shows it (no second voice).
    case "makeup": return arg === "treat" ? p("Yum! Thank you!", { op, arg: "treat:voice" }) : p("Apology accepted!", { op, arg: "sorry:voice" });
    case "toss":
      if (arg === "off") return p("Okay, no more tossing.", { op, arg: "off:voice" });
      if (arg === "best") return p(s.tossBest ? `Your best toss is ${px(s.tossBest)}!` : "No tosses yet. Say “let's play toss”!");
      return p("Let's play toss! Throw me as far as you can.", { op, arg: "on:voice" });
    case "roughcount": {
      const n = decodeDay(s.roughDay, dayKey(now)).thrown;
      return p(n ? `You've thrown me ${n} time${n === 1 ? "" : "s"} today!` : "You haven't thrown me at all today. Thanks!");
    }
    case "cursorgame":
      if (arg === "seek") return p("Okay! Close your eyes and count to three.", { op, arg });
      if (arg === "laser") return p(s.laserKey ? `Hold ${s.laserKey.toUpperCase()} and I'll chase the laser!` : "Pick a laser key on the Companion page first.");
      return p("Tag! I'm it. Run!", { op, arg: "tag" });
    case "photo": return p("Say cheese!", { op });
    case "toy": return p(arg === "yarn" ? "Yarn time!" : "Ooh, my ball!", { op, arg: arg === "yarn" ? "yarn" : "ball" });
    case "blocks": return p("Adding a block to my tower!", { op });
    case "blocksclear": return p("Tower cleared!", { op });
    case "radial": return p("Here's my menu.", { op });
    case "toscreen": return p("Coming to this screen!", { op });
    case "comments": {
      const c = arg === "off" ? 0 : arg === "less" ? Math.max(0, s.comments - 1) : arg === "more" ? Math.min(3, s.comments + 1) : s.comments;
      const say = c === 0 ? "Okay, no more comments." : arg === "more" ? "I'll comment a bit more." : "I'll comment less.";
      return p(say, null, { comments: c });
    }
    case "peek": return p("Peekaboo!", { op });
    case "climb": return p("Up I go!", { op });
    default: return p("");
  }
}
