// One-press local AI setup: the spoken commands. "set up my local AI" / "find the best models for my PC" opens the
// Local AI Center's "Best models for this PC" panel and scans (nothing installs until the owner says yes there).
// Registered into the action list like calibrateActions.ts; onePressRun.ts runs it. Tests: tests/ui/onePress.test.mjs.
import { addActions, type ActionDef, type Step } from "../commands.ts";

export const ONEPRESS_ACTIONS: ActionDef[] = [
  { id: "local_ai_setup", describe: "Find the best local AI models for this PC and offer to install and set them all up.", params: [], risk: "safe", examples: ["set up my local AI", "find the best models for my PC", "check for better local models"], group: "Omnex pages and chat" },
];

const SETUP = /^(?:please |can you |could you )?(?:set ?up|setup|configure|install) (?:my |the |all (?:of )?(?:my |the )?)?(?:local|offline|home) (?:ai|a i|models|brains?)(?: for me| on (?:this|my) (?:pc|computer))?(?: please)?$/;
const FIND = /^(?:please |can you |could you )?(?:find|pick|choose|get|show me|what are) (?:me )?(?:the )?(?:best|smartest|fastest|right)(?:,? (?:smartest|fastest))*(?: and (?:smartest|fastest))? (?:local )?(?:ai )?models? (?:for|on) (?:my|this) (?:pc|computer|machine)(?: please)?$/;
const BETTER = /^(?:please )?(?:check|look) for (?:better|newer) (?:local )?(?:ai )?models(?: now)?$/;

/** The step for a one-press phrase, or null. */
export function onePressStep(text: string): Step | null {
  const n = text.toLowerCase().replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim();
  return SETUP.test(n) || FIND.test(n) || BETTER.test(n) ? { action: "local_ai_setup", args: {} } : null;
}

export function describeOnePress(s: Step): string | null {
  return s.action === "local_ai_setup" ? "Find the best local AI models for this PC" : null;
}

let added = false;
export function installOnePressActions() {
  if (added) return;
  added = true;
  addActions(ONEPRESS_ACTIONS, [(n, s) => onePressStep(s || n)], describeOnePress);
}
installOnePressActions();
