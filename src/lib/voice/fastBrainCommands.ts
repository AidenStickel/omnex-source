// Fast Brain step 1 by voice (zero tokens to match): "what's new" (a quick briefing, owner 2026-12-28), "speed check"
// and Argus's HUD panels ("show PC details", "hide messages": argus/talk/morePanels.ts). Installed once
// after start-up (v3/fastBoot.ts), ahead of the older phrases: plain "what's new" used to open the What's New page ("what's new in
// Omnex" still does). The handlers load on first use (v3/fastOps.ts). Tests: tests/ui/fastBrainCommands.test.mjs.
import { addActions, type Step } from "./commands.ts";
import { addCatalog, CATALOG, type CatalogEntry } from "./catalog.ts";
import { talkLive } from "../argus/talk/talkCommands.ts";

type Slots = Record<string, string>;
const N = "[hey|ok|okay] [argus|omnex|pal] ";
const op = (o: string, arg = ""): Step => ({ action: "argus_fast", args: { op: o, arg } });
const E = (describe: string, example: string, phrases: string[], to: (s: Slots) => Step | null): CatalogEntry => ({ group: "Argus", describe, example, phrases: phrases.map((p) => N + p), to });

/** Spoken panel names → panel ids (src/lib/argus/talk/morePanels.ts). */
export const PANEL_WORDS: Record<string, string> = {
  reminders: "reminders", "my reminders": "reminders", timers: "reminders", "my timers": "reminders", "reminders and timers": "reminders",
  messages: "messages", "my messages": "messages", reports: "messages", "messages and reports": "messages", alerts: "messages", "my alerts": "messages",
  "whats new": "omnex", "whats new in omnex": "omnex", "omnex changes": "omnex", updates: "omnex",
  "pc details": "pc", "pc stats": "pc", "my pc": "pc", "computer details": "pc", "system details": "pc",
  "music plus": "music", "music panel": "music", "up next": "music", "whats up next": "music", queue: "music", "the queue": "music", lyrics: "music", "the lyrics": "music",
  "camera view": "camera", "the camera view": "camera", "camera panel": "camera",
  answers: "answers", "the answer": "answers", "answer facts": "answers", facts: "answers", "the facts": "answers",
};
/** The panel a spoken name means; only while Argus is the companion (otherwise the older meanings answer). */
const panelOf = (w: string | undefined) => (w && talkLive.argus ? (PANEL_WORDS[w.trim()] ?? PANEL_WORDS[w.trim().replace(/ panel$/, "")] ?? null) : null);

export const FAST_BRAIN: CatalogEntry[] = [
  E("speed check (how fast Argus answers)", "speed check", ["speed check", "how fast are you [answering]", "(whats|what is) your speed", "(read|tell me) [your] (speed|answer times)"], () => op("speed")),
  E("show a HUD panel", "show pc details", ["(show|bring up|pop up) [me] {panel}"], (s) => { const p = panelOf(s.panel); return p ? op("panel", `show|${p}`) : null; }),
  E("hide a HUD panel", "hide pc details", ["(hide|dismiss) {panel}", "close [the] {panel} panel"], (s) => { const p = panelOf(s.panel); return p ? op("panel", `hide|${p}`) : null; }),
  E("what's new (a quick briefing)", "whats new", ["(whats|what is) new [with you|today]", "(whats|what is) up", "anything new", "what did i miss", "catch me up", "fill me in", "(give me|any) updates"], () => op("whatsnew")),
];

let installed = false;
/** Puts the phrases in (once), ahead of the page names and the older companion phrases, and the action. */
export function installFastBrain(): void {
  if (installed) return;
  installed = true;
  addActions(
    [{ id: "argus_fast", describe: "Argus: what's new (a quick briefing), speed check, show or hide a HUD panel.", params: [{ name: "op", type: "text", required: true, describe: "whatsnew|speed|panel" }, { name: "arg", type: "text", required: false, describe: "details" }], risk: "safe", examples: ["whats new", "speed check", "show pc details"], group: "Argus" }],
    [],
    (s) => (s.action === "argus_fast" ? (s.args.op === "whatsnew" ? "What's new" : `Argus: ${String(s.args.op)}`) : null),
  );
  addCatalog(FAST_BRAIN);
  for (const e of FAST_BRAIN) CATALOG.splice(CATALOG.indexOf(e), 1);
  const at = CATALOG.findIndex((e) => e.group === "Omnex pages");
  CATALOG.splice(at < 0 ? 0 : at, 0, ...FAST_BRAIN);
  if (typeof window !== "undefined")
    void import("./registry.ts").then(({ EXTRA }) => {
      EXTRA.argus_fast = async (a, ctx) => (await import("./v3/fastOps")).fastOp(String(a.op), String(a.arg ?? ""), ctx);
    }).catch(() => {});
}
