// Argus Guardian: the spoken commands (registered by one import in voice/v3/resolve.ts; in the start-up bundle,
// so it stays tiny). "guardian status", "close hogs", "close the hog SignalRGB" (always asks first), "guard my PC",
// "stop guarding", "what happened while I was away", "run a security check". "How's my PC doing" stays with voice
// control's PC status and "I'm back" / "I'm leaving" with the companion. voiceRun.ts runs them (loaded later).
// Tests: tests/ui/argusGuardian.test.mjs.
import { addActions, type ActionDef, type Step } from "../../voice/commands.ts";

const G = "Guardian";
export const GUARDIAN_ACTIONS: ActionDef[] = [
  { id: "guardian_status", describe: "Guardian's PC report: temperatures, graphics memory and hogs, RAM, disk, security.", params: [], risk: "safe", examples: ["guardian status", "how are my temps"], group: G },
  { id: "guardian_hogs", describe: "List the programs hogging graphics memory and offer to close them.", params: [], risk: "safe", examples: ["close hogs", "what's using my graphics card"], group: G },
  { id: "guardian_close", describe: "Close one program that hogs the graphics card or memory.", params: [{ name: "name", type: "text", required: true, describe: "program" }], risk: "confirm", pc: true, examples: ["close the hog SignalRGB"], group: G },
  { id: "guardian_away", describe: "Guard the PC while you're away (log anyone who uses it), or stop.", params: [{ name: "on", type: "text", required: true, describe: "1 or 0" }], risk: "safe", examples: ["guard my PC", "stop guarding"], group: G },
  { id: "guardian_brief", describe: "Say what the Guardian saved while you were away.", params: [], risk: "safe", examples: ["what happened while I was away"], group: G },
  { id: "guardian_security", describe: "Check startup items, new programs and failed sign-ins now.", params: [], risk: "safe", examples: ["run a security check"], group: G },
];

const PC = "(?:pc|computer|system|rig)";
const GPU = "(?:graphics card|gpu|graphics memory|video memory|vram)";
const RULES: [RegExp, (m: RegExpMatchArray) => Step][] = [
  [new RegExp(`^(?:guardian (?:status|report)|how are my temps|(?:what are|show) my temp(?:erature)?s|(?:give me )?(?:a |my )?(?:full )?${PC} health report)$`), () => ({ action: "guardian_status", args: {} })],
  [new RegExp(`^(?:close (?:the |all )?hogs|show (?:me )?(?:the )?hogs|(?:what's|whats|what is) (?:using|hogging|eating) (?:up )?my ${GPU}|free (?:up )?(?:my )?${GPU})$`), () => ({ action: "guardian_hogs", args: {} })],
  [/^close (?:the )?hog (.{2,40})$/, (m) => ({ action: "guardian_close", args: { name: m[1].trim() } })],
  [new RegExp(`^(?:(?:guard|watch) (?:my |the )?${PC}(?: while i'?m (?:gone|away|out))?|guardian on|start guarding(?: my| the)?(?: ${PC})?)$`),() => ({ action: "guardian_away", args: { on: "1" } })],
  [new RegExp(`^(?:stop guarding(?: my| the)?(?: ${PC})?|guardian off)$`), () => ({ action: "guardian_away", args: { on: "0" } })],
  [/^(?:what happened while i was (?:away|gone|out)|did anything happen while i was (?:away|gone|out)|(?:any|show) guardian alerts|guardian (?:log|briefing))$/, () => ({ action: "guardian_brief", args: {} })],
  [/^(?:run (?:a )?security (?:check|scan)|security (?:check|scan)|(?:check|scan) (?:my )?startup(?: items| programs| apps)?)$/, () => ({ action: "guardian_security", args: {} })],
];

/** The step for a Guardian phrase, or null. */
export function guardianStep(text: string): Step | null {
  const n = text.toLowerCase().replace(/’/g, "'").replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim();
  for (const [re, make] of RULES) {
    const m = n.match(re);
    if (m) return make(m);
  }
  return null;
}

export function describeGuardian(s: Step): string | null {
  switch (s.action) {
    case "guardian_status": return "Give the Guardian's PC report";
    case "guardian_hogs": return "List what's hogging the graphics card";
    case "guardian_close": return `Close ${String(s.args.name)}`;
    case "guardian_away": return s.args.on === "1" ? "Guard the PC while you're away" : "Stop guarding the PC";
    case "guardian_brief": return "Say what happened while you were away";
    case "guardian_security": return "Run a security check";
    default: return null;
  }
}

let added = false;
export function installGuardianActions() {
  if (added) return;
  added = true;
  addActions(GUARDIAN_ACTIONS, [(n, s) => guardianStep(s || n)], describeGuardian);
  // In the app: the handlers and the background watch load a moment later, in their own chunk.
  if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) void import("./voiceRun").catch(() => {});
}
installGuardianActions();
