// Autonomy by voice (owner's answer 17, 2026-12-28; zero tokens): "Argus, stop all work" / "stop all autonomous
// work" / "pause the worker" makes G:\OmnexWork\auto\STOP, so the 24/7 worker and the update pipeline stop before
// their next step; "resume work" / "start working again" removes it. The rule runs before every other phrase, so
// the older "stop" commands (speech, timers, the agent's turn) never catch these. Installed lazily from
// VoiceControl.tsx; the work runs through src/lib/auto/api.ts. "Show / hide the automation widget" opens or closes the
// floating widget (src/lib/auto/widget.ts). Tests: tests/ui/autonomy.test.mjs, tests/ui/autoWidget.test.mjs.
import { addActions, type Step } from "./commands.ts";

const LEAD = "(?:(?:hey|ok|okay) )?(?:(?:argus|omnex|computer|jarvis) )?(?:please |can you |could you )?";
const TAIL = "(?: (?:now|right now|please|for now))*";
const STOP = new RegExp(`^${LEAD}(?:stop|pause|halt|end|freeze) (?:all )?(?:of )?(?:the |your )?(?:autonomous |background |automatic |auto |self[- ]?improvement )?(?:work|worker|working|building|builder|updates and work)${TAIL}$`);
const STOP2 = new RegExp(`^${LEAD}(?:stop|pause) (?:all )?(?:the )?(?:autonomy|autopilot worker|24 ?7 worker|24 7 work)${TAIL}$`);
const WIDGET = "(?:the |my )?(?:floating )?(?:automation|autonomy|auto|worker|autopilot) (?:widget|button|pill)";
const W_SHOW = new RegExp(`^${LEAD}(?:show|open|bring back|turn on|put up|display) ${WIDGET}${TAIL}$|^${LEAD}${WIDGET} on${TAIL}$`);
const W_HIDE = new RegExp(`^${LEAD}(?:hide|close|turn off|remove|get rid of|put away) ${WIDGET}${TAIL}$|^${LEAD}${WIDGET} off${TAIL}$`);
const RESUME = new RegExp(`^${LEAD}(?:(?:resume|restart|unpause|continue) (?:all )?(?:the |your )?(?:autonomous |background |auto )?(?:work|worker|working|building|autonomy)|(?:start|get back to) work(?:ing)? again|go back to work)${TAIL}$`);

/** Words to the one spelling the rules read (lower case, no punctuation, single spaces). */
export function autoNorm(text: string): string {
  return text.toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
}

/** The step for "stop all work" / "resume work", or null. */
export function autoStep(text: string): Step | null {
  const n = autoNorm(text);
  if (STOP.test(n) || STOP2.test(n)) return { action: "auto_work", args: { op: "stop" } };
  if (RESUME.test(n)) return { action: "auto_work", args: { op: "resume" } };
  if (W_SHOW.test(n)) return { action: "auto_widget", args: { op: "show" } };
  if (W_HIDE.test(n)) return { action: "auto_widget", args: { op: "hide" } };
  return null;
}

export function describeAuto(s: Step): string | null {
  if (s.action === "auto_widget") return s.args.op === "hide" ? "Hide the automation widget" : "Show the automation widget";
  if (s.action !== "auto_work") return null;
  return s.args.op === "resume" ? "Resume the autonomous work" : "Stop all autonomous work";
}

/** What Argus says after the step ran (`changed` = the STOP file was made or removed just now). */
export function autoReply(op: string, changed: boolean): string {
  if (op === "resume") return changed ? "Okay, the worker may start again." : "Nothing was stopped; the worker is free to run.";
  return changed ? "Stopped. All autonomous work is paused until you say resume work." : "Already stopped. Say resume work when you want it back.";
}

/** What Argus says after showing or hiding the widget. */
export function widgetReply(on: boolean): string {
  return on ? "Here's the automation widget. Drag it anywhere." : "Hid the automation widget. Say show the automation widget to bring it back.";
}

let installed = false;
export function installAutonomyCommands() {
  if (installed) return;
  installed = true;
  addActions(
    [
      { id: "auto_work", describe: "Stop or resume the 24/7 worker and update pipeline (the STOP file).", params: [{ name: "op", type: "text", required: true, describe: "stop|resume" }], risk: "safe", examples: ["argus stop all work", "pause the worker", "resume work"], group: "Omnex pages and chat" },
      { id: "auto_widget", describe: "Show or hide the floating Automation widget.", params: [{ name: "op", type: "text", required: true, describe: "show|hide" }], risk: "safe", examples: ["show the automation widget", "hide the automation widget"], group: "Omnex pages and chat" },
    ],
    [(n, s) => autoStep(s || n)],
    describeAuto,
    true,
  );
  if (typeof window !== "undefined")
    void import("./registry.ts").then(({ EXTRA }) => {
      EXTRA.auto_work = async (a) => {
        const { auto } = await import("../auto/api");
        const op = a.op === "resume" ? "resume" : "stop";
        try {
          const changed = op === "resume" ? await auto.resume() : await auto.stop("voice");
          return { say: autoReply(op, changed) };
        } catch {
          return { say: op === "resume" ? "I couldn't remove the stop file. Try the Resume button on the Autonomy page." : "I couldn't write the stop file. Press Stop all work on the Autonomy page." };
        }
      };
      EXTRA.auto_widget = async (a) => {
        const { widget } = await import("../auto/widget");
        const on = a.op !== "hide";
        try {
          await widget.show(on);
          return { say: widgetReply(on) };
        } catch {
          return { say: "I couldn't change the automation widget. Use the Floating widget switch on the Autonomy page." };
        }
      };
    }).catch(() => {});
}
