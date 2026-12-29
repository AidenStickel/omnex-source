// Hands on by voice (zero tokens): point and talk while hands on screen or mouse mode is on: "click that", "double
// click that" / "open this", "right click that", "drag this there", "close those two (three)"; and at any time "show /
// hide gesture hints", "coach me" / "stop coaching me". Checked first (with the held-window phrases), and the pointing
// ones only while hands on runs, so "open this" and "click" keep their other meanings otherwise. "Close this" and "put
// that there" stay Argus's own (argus/brain/point.ts). Work: camera/voiceOps.ts → handsplus/pointTalk.ts / voice.ts.
// Tests: tests/ui/handsPlusPoint.test.mjs.
import type { Step } from "./commands.ts";
import { hsFlag } from "../camera/handscreen/flag.ts";

const PRE = "(?:(?:hey|ok|okay) )?(?:(?:argus|omnex|computer) )?";
const IT = "(?:that|this|there|here|it)";

export const HS_POINT: [RegExp, string][] = [
  [new RegExp(`^${PRE}(?:double click|double tap) ${IT}$`), "double"],
  [new RegExp(`^${PRE}open (?:that|this|it)$`), "double"],
  [new RegExp(`^${PRE}right click ${IT}$`), "right"],
  [new RegExp(`^${PRE}(?:click|tap|press) ${IT}$`), "click"],
  [new RegExp(`^${PRE}drag (?:this|that|it) (?:over )?(?:there|here)$`), "drag"],
  [new RegExp(`^${PRE}close (?:those|these|the) (?:two|2)(?: windows)?$`), "close2"],
  [new RegExp(`^${PRE}close (?:those|these|the) (?:three|3)(?: windows)?$`), "close3"],
];

const TOGGLES: [RegExp, string][] = [
  [new RegExp(`^${PRE}(?:show|turn on) (?:the )?gesture hints$|^${PRE}gesture hints on$`), "hints:on"],
  [new RegExp(`^${PRE}(?:hide|turn off) (?:the )?gesture hints$|^${PRE}gesture hints off$`), "hints:off"],
  [new RegExp(`^${PRE}(?:stop coaching me|(?:gesture )?coaching off|turn off (?:gesture )?coaching|no more (?:gesture )?tips)$`), "coach:off"],
  [new RegExp(`^${PRE}(?:coach me|(?:gesture )?coaching on|turn on (?:gesture )?coaching)$`), "coach:on"],
];

const step = (arg: string): Step => ({ action: "camera", args: { op: "hands", arg } });

export function handsPointFirst(n: string): Step | null {
  for (const [re, arg] of TOGGLES) if (re.test(n)) return step(arg);
  if (!hsFlag.on && !hsFlag.mouse) return null;
  for (const [re, op] of HS_POINT) if (re.test(n)) return step(`pt:${op}`);
  return null;
}
