// Argus awareness and the private day log by voice (spec 2026-12-27-jarvis-next.md; zero tokens to match): "What did I
// work on Tuesday?", "When did I last play Stalker?", "How long did I game this week?", "pause my day log", "what's
// wrong?" / "take a look" (only right after Argus mentioned a problem on screen), and "start it" / "add it" /
// "search for it" (only while a show-and-act suggestion waits). Installed from argusMindCommands.ts; the handlers load
// on first use (src/lib/argus/aware/actions.ts). Tests: tests/ui/argusAwareVoice.test.mjs.
import { addActions, type ArgValue, type Step } from "./commands.ts";
import { addCatalog, CATALOG, type CatalogEntry } from "./catalog.ts";
import { lookWaiting, offerWaiting, awareLive } from "../argus/aware/state.ts";

type Slots = Record<string, string>;
const N = "[hey] [argus|omnex|computer|companion] ";
const op = (o: string, arg = ""): Step => ({ action: "argus_aware", args: { op: o, arg } as Record<string, ArgValue> });
const E = (describe: string, example: string, phrases: string[], to: (s: Slots) => Step | null): CatalogEntry => ({ group: "Argus", describe, example, phrases: phrases.map((p) => N + p), to });
/** A time phrase the day log understands (anything else belongs to other commands: "what did I do wrong"). */
const WHEN = /^(today|so far( today)?|yesterday|the day before yesterday|this week|last week|so far this week|this month|in the (past|last) (7|seven) days|(on |last |this )?(mon|tues|wednes|thurs|fri|satur|sun)day|\d{1,2} days? ago|(on )?(january|february|march|april|may|june|july|august|september|october|november|december) \d{1,2}(st|nd|rd|th)?|(on )?\d{1,2}\/\d{1,2})$/;
const when = (w: string | undefined) => (w === undefined ? "today" : WHEN.test(w.trim()) ? w.trim() : null);
const day = (lead: string) => (s: Slots) => {
  const w = when(s.when);
  return w === null ? null : op("day", `${lead} ${w}`);
};
const real = (t: string | undefined) => !!t && !/^(this|that|it|here|there|me|you|something|games?)$/.test(t.trim());

export const ARGUS_AWARE: CatalogEntry[] = [
  // ---- the day log (answer 14) ----
  E("what did I work on …", "what did i work on tuesday", ["what did i (work on|do|get done) [on my (pc|computer)] [{when}]", "what have i (worked on|done|been working on|been doing) [{when}]"], day("what did i work on")),
  E("when did I last play …", "when did i last play stalker", ["when did i last play {game}", "when was the last time i played {game}"], (s) => (real(s.game) ? op("day", `when did i last play ${s.game}`) : null)),
  E("when did I last work on …", "when did i last work on omnex", ["when did i last (work on|code on) {what}", "when was the last time i worked on {what}"], (s) => (real(s.what) ? op("day", `when did i last work on ${s.what}`) : null)),
  E("when did I last use …", "when did i last use photoshop", ["when did i last (use|open) {what}", "when was the last time i used {what}"], (s) => (real(s.what) ? op("day", `when did i last use ${s.what}`) : null)),
  E("how long did I game …", "how long did i game this week", ["how (long|much|many hours) (did i|have i) (game|gamed|play games|play video games|been gaming) [{when}]"], day("how long did i game")),
  E("how long did I play …", "how long did i play valorant this week", ["how (long|much|many hours) did i play {game}"], (s) => (real(s.game) ? op("day", `how long did i play ${s.game}`) : null)),
  E("how long did I work …", "how long did i work today", ["how (long|much|many hours) (did i|have i) (work|worked|code|coded|been working) [{when}]"], day("how long did i work")),
  E("how long was I on the PC …", "how long was i on the pc yesterday", ["how (long|much time) (was i|have i been|did i spend) on (the|my) (pc|computer) [{when}]"], day("how long was i on the pc")),
  E("pause my day log", "pause my day log", ["(pause|stop|turn off) (my|the) day log", "stop logging my day"], () => op("logoff")),
  E("resume my day log", "resume my day log", ["(resume|restart|turn on) (my|the) day log", "start (logging my day|my day log) [again]"], () => op("logon")),
  E("delete today from my day log", "delete today from my day log", ["(delete|forget|erase) today from (my|the) day log", "(delete|forget|erase) todays day log"], () => op("logtoday")),
  E("delete my whole day log (asks first)", "delete my whole day log", ["(delete|erase|wipe|clear) (my whole|my entire|the whole|all of my|all my|my) day log"], () => ({ action: "argus_aware_send", args: { what: "logclear" } })),
  // ---- gentle screen watching (answer 8): only right after Argus said "Want me to look?" ----
  E("what's wrong? (after Argus mentions a problem)", "take a look", ["(whats|what is) wrong", "what (happened|went wrong)", "(take|have) a look", "yes [please] (take a look|look|have a look)", "look into it", "[go ahead and] look at it"], () => (lookWaiting() ? op("look") : null)),
  // ---- show and act (answer 13): only while a suggestion waits ----
  E("start it (the game Argus saw)", "start it", ["[yes] [please] (start|play|launch|open) it", "[yes] [please] (start|play|launch) the game"], () => (offerWaiting() && awareLive.offer?.act === "game" ? op("do", "game") : null)),
  E("add it to my reading list", "add it to my reading list", ["[yes] [please] add it [to my reading list]", "add (that|this) book [to my reading list]"], () => (offerWaiting() && awareLive.offer?.act === "reading" ? op("do", "reading") : null)),
  E("search for it (what Argus saw)", "search for it", ["[yes] [please] (search for|look up) (it|that)", "[yes] [please] look it up"], () => (offerWaiting() && awareLive.offer?.act === "search" ? op("do", "search") : null)),
];

let installed = false;
/** Puts the awareness phrases in (once), ahead of the Argus Mind ones, and the two actions. */
export function installArgusAware() {
  if (installed) return;
  installed = true;
  addActions(
    [
      { id: "argus_aware", describe: "Argus's awareness and day log: what you worked on, when you last played a game, how long you gamed, pausing the log, looking at a problem on screen, and acting on what you held up.", params: [{ name: "op", type: "text", required: true, describe: "day|look|do|logoff|logon|logtoday" }, { name: "arg", type: "text", required: false, describe: "the question or the action" }], risk: "safe", examples: ["what did i work on tuesday"], group: "Argus" },
      { id: "argus_aware_send", describe: "Delete the whole day log (always asks first).", params: [{ name: "what", type: "text", required: true, describe: "logclear" }], risk: "confirm", examples: ["delete my whole day log"], group: "Argus" },
    ],
    [],
    (s) => (s.action === "argus_aware" ? `Argus: ${s.args.op}` : s.action === "argus_aware_send" ? "Delete the whole day log" : null),
  );
  addCatalog(ARGUS_AWARE);
  for (const e of ARGUS_AWARE) CATALOG.splice(CATALOG.indexOf(e), 1);
  const at = CATALOG.findIndex((e) => e.group === "Argus");
  CATALOG.splice(at < 0 ? 0 : at, 0, ...ARGUS_AWARE);
  if (typeof window !== "undefined")
    void import("./registry.ts").then(({ EXTRA }) => {
      EXTRA.argus_aware = async (a, ctx) => (await import("../argus/aware/actions")).awareVoiceOp(String(a.op), String(a.arg ?? ""), ctx);
      EXTRA.argus_aware_send = async (a, ctx) => (await import("../argus/aware/actions")).awareVoiceOp(String(a.what), "", ctx);
    }).catch(() => {});
}
