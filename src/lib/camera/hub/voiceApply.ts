// Gestures hub by voice: a parsed change ("make", "also make", "turn off … for …", on / off) applied to the gesture
// settings. "Turn off swipe for windows" unticks the actions of that kind; when the default does that kind of thing
// only in one context (slides while presenting) it is turned off just there. Pure: tests/ui/gestureHub.test.mjs.
import { itemOf, setOn, type GestureCfg } from "../gestureCfg.ts";
import { listOf, pickAct, toggleAct, untickWhere } from "./acts.ts";
import { actionGroups, type Group } from "./guide.ts";
import { defaultMeanings } from "./meanings.ts";
import type { HubCmd } from "./voiceParse.ts";

type Change = Extract<HubCmd, { op: "set" | "add" | "drop" | "on" | "off" }>;
/** The context a group's default actions happen in, when there is just one (slides: presenting). */
const ONLY_IN: Partial<Record<Group, "present" | "music" | "lesson">> = { pc: "present" };

export function applyChange(cfg: GestureCfg, cmd: Change): GestureCfg {
  let next = cfg;
  for (const id of cmd.ids) {
    switch (cmd.op) {
      case "on":
      case "off":
        next = setOn(next, id, cmd.op === "on");
        break;
      case "set":
      case "add":
        next = cmd.op === "set" ? pickAct(next, id, cmd.a, cmd.when) : toggleAct(next, id, cmd.a, true, cmd.when ? [cmd.when] : undefined);
        if (!itemOf(next, id).on) next = setOn(next, id, true);
        break;
      case "drop": {
        const means = defaultMeanings(id);
        if (cmd.when) next = pickAct(next, id, "none", cmd.when);
        else if (cmd.group) {
          const g = cmd.group;
          const inG = (a: string) => actionGroups(a).includes(g);
          next = untickWhere(next, id, (s) => s.a !== "" && inG(s.a));
          const def = listOf(itemOf(next, id)).some((s) => s.a === "" && s.on && !s.when?.length);
          if (def && means.some(inG)) {
            const only = ONLY_IN[g];
            if (means.every(inG)) next = untickWhere(next, id, (s) => s.a === "" && !s.when?.length);
            else if (only) next = pickAct(next, id, "none", only);
          }
        } else if (cmd.a !== undefined) {
          const a = cmd.a;
          next = untickWhere(next, id, (s) => s.a === a || (s.a === "" && means.includes(a)));
        }
        break;
      }
    }
  }
  return next;
}
