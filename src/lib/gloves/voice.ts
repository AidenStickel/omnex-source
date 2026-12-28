// Smart gloves by voice (zero tokens): "calibrate my gloves", "calibrate the left glove", "glove settings".
// Opens Settings → Gloves and starts calibrating there. Installed by gloves/boot.ts. Tests: tests/ui/gloves.test.mjs.
import { addActions, type ActionDef, type Step } from "../voice/commands.ts";
import { CALIBRATE_EVENT, CALIBRATE_KEY } from "./protocol.ts";

export const GLOVE_ACTIONS: ActionDef[] = [
  { id: "gloves", describe: "Smart gloves: calibrate them or open their settings.", params: [{ name: "op", type: "text", required: true, describe: "calibrate or settings" }], risk: "safe", examples: ["calibrate my gloves", "calibrate the left glove", "glove settings"], group: "Camera" },
];

const CAL = /^(?:please |can you |let's |lets )?(?:re ?)?calibrate (?:my |the )?(?:(left|right) )?(?:smart )?gloves?(?: again| now| please)?$/;
const SET = /^(?:open |show (?:me )?)?(?:my |the )?(?:smart )?gloves? settings$/;

/** The step for a glove phrase, or null. */
export function gloveStep(text: string): Step | null {
  const n = text.toLowerCase().replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim();
  const m = n.match(CAL);
  if (m) return { action: "gloves", args: { op: "calibrate", hand: m[1] === "left" ? "L" : m[1] === "right" ? "R" : "" } };
  if (SET.test(n)) return { action: "gloves", args: { op: "settings" } };
  return null;
}

export function describeGlove(s: Step): string | null {
  if (s.action !== "gloves") return null;
  return s.args.op === "calibrate" ? "Calibrate the gloves" : "Open the glove settings";
}

/** Opens Settings with the Gloves group open (and, for calibrate, asks the card to start). */
export function openGloves(calibrate: boolean, hand = "") {
  try {
    const open = JSON.parse(localStorage.getItem("omnex.settingsOpen") || "[]");
    const list = Array.isArray(open) ? open : [];
    if (!list.includes("gloves")) localStorage.setItem("omnex.settingsOpen", JSON.stringify([...list, "gloves"]));
    if (calibrate) localStorage.setItem(CALIBRATE_KEY, hand || "any");
  } catch {
    /* storage off: the page still opens */
  }
  window.dispatchEvent(new window.CustomEvent("omnex:navigate", { detail: "settings" }));
  if (calibrate) window.setTimeout(() => window.dispatchEvent(new window.CustomEvent(CALIBRATE_EVENT, { detail: hand })), 400);
}

let added = false;
export function installGloveVoice() {
  if (added) return;
  added = true;
  addActions(GLOVE_ACTIONS, [(n, s) => gloveStep(s || n)], describeGlove);
  if (typeof window !== "undefined")
    void import("../voice/registry.ts").then(({ EXTRA }) => {
      EXTRA.gloves = async (a) => {
        const cal = a.op === "calibrate";
        openGloves(cal, String(a.hand ?? ""));
        return { say: cal ? "Opening the glove calibration. Follow the steps on screen." : "Here are the glove settings." };
      };
    }).catch(() => {});
}
