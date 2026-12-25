// Voice meaning ladder: the spoken commands for self-teaching. "train yourself" (practise and learn new
// wordings, tune itself; only ever when the owner says), "retrain your brain" (the small model), "forget that"
// (the last thing it learned by itself). Registered into the action list like actions3.ts; teach.ts runs them.
// Tests: tests/ui/voiceTrain.test.mjs.
import { addActions, type ActionDef, type Step } from "../commands.ts";

export const TEACH_ACTIONS: ActionDef[] = [
  { id: "voice_teach", describe: "Self-teaching: practise and learn new wordings (train yourself), retrain the small model, or forget the last thing it learned by itself.", params: [{ name: "op", type: "enum", values: ["train", "retrain", "forget"], required: true, describe: "what to do" }], risk: "safe", examples: ["train yourself", "retrain your brain", "forget that"], group: "Voice" },
];

const st = (op: string): Step => ({ action: "voice_teach", args: { op } });

export const TEACH_RULES: ((n: string, s: string) => Step | null)[] = [
  (n) => (/^(?:go )?(?:train|teach|school) yourself(?: now)?$|^(?:practice|practise)(?: your commands| your words)?(?: now)?$|^get smarter$/.test(n) ? st("train") : null),
  (n) => (/^retrain (?:your |the )?(?:brain|model)(?: now)?$|^retrain yourself$/.test(n) ? st("retrain") : null),
  (n) => (/^forget (?:that|it|what you (?:just )?learned|the last thing you learned)$|^unlearn that$/.test(n) ? st("forget") : null),
];

export function describeTeach(s: Step): string | null {
  if (s.action !== "voice_teach") return null;
  return s.args.op === "train" ? "Practise and learn new wordings" : s.args.op === "retrain" ? "Retrain the small model" : "Forget the last thing it learned";
}

let added = false;
export function installTeachActions() {
  if (added) return;
  added = true;
  addActions(TEACH_ACTIONS, TEACH_RULES, describeTeach);
}
installTeachActions();
