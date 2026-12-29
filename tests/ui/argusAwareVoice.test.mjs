// Argus awareness and the day log by voice: every example reaches its own entry, the day-log questions carry their
// words, "take a look" and "start it" answer only while something waits, deleting the whole log asks first, and the
// older Argus Mind and camera phrases keep their meaning. Run: node --test tests/ui
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { forms, matchCommand, ACTIONS } from "../../src/lib/voice/commands.ts";
import { compilePhrase } from "../../src/lib/voice/catalog.ts";
import "../../src/lib/voice/cameraCommands.ts";
import { installCompanion } from "../../src/lib/voice/companionCommands.ts";
import { installArgusMind } from "../../src/lib/voice/argusMindCommands.ts";
import { ARGUS_AWARE, installArgusAware } from "../../src/lib/voice/argusAwareCommands.ts";
import { awareLive } from "../../src/lib/argus/aware/state.ts";
import { mindFlags } from "../../src/lib/argus/mind/settings.ts";
import { live, resetLive } from "../../src/lib/companion/live.ts";

installCompanion({ "companion.on": "1" });
installArgusMind();
installArgusAware();
const NOW = Date.now();
beforeEach(() => {
  resetLive();
  live.on = true;
  Object.assign(mindFlags, { live: true, calendar: true, memory: true });
  awareLive.signal = null;
  awareLive.offer = null;
});

const op = (t) => {
  const s = matchCommand(t);
  if (!s) return null;
  if (s.action === "argus_aware") return [s.args.op, s.args.arg];
  if (s.action === "argus_aware_send") return ["send:" + s.args.what];
  return [s.action, String(s.args?.op ?? "")];
};
const waitLook = () => Object.assign(awareLive, { signal: { key: "k", kind: "failed", what: "the build", line: "x", source: "build", exe: "cargo" }, signalAt: Date.now() });
const waitOffer = (act) => Object.assign(awareLive, { offer: { say: "", act, name: "X", kind: "game", gameId: "steam:1" }, offerAt: Date.now() });

test("every awareness example matches its own entry", () => {
  for (const e of ARGUS_AWARE) {
    waitLook();
    waitOffer(/reading/.test(e.example) ? "reading" : /search/.test(e.example) ? "search" : "game");
    const s = matchCommand(e.example);
    assert.ok(s && (s.action === "argus_aware" || s.action === "argus_aware_send"), `not an awareness step: ${e.example} → ${JSON.stringify(s)}`);
    assert.ok(e.phrases.some((p) => compilePhrase(p).test(forms(e.example).n)), `not its own pattern: ${e.example}`);
  }
  assert.equal(ACTIONS.find((a) => a.id === "argus_aware_send")?.risk, "confirm", "deleting the whole log asks first");
});

test("the day-log questions", () => {
  assert.deepEqual(op("Argus, what did I work on Tuesday?"), ["day", "what did i work on tuesday"]);
  assert.deepEqual(op("what did i do yesterday"), ["day", "what did i work on yesterday"]);
  assert.deepEqual(op("what did i do"), ["day", "what did i work on today"]);
  assert.deepEqual(op("when did I last play Stalker"), ["day", "when did i last play stalker"]);
  assert.deepEqual(op("when was the last time I played valorant"), ["day", "when did i last play valorant"]);
  assert.deepEqual(op("when did i last work on omnex"), ["day", "when did i last work on omnex"]);
  assert.deepEqual(op("how long did I game this week"), ["day", "how long did i game this week"]);
  assert.deepEqual(op("how many hours did i play valorant this week"), ["day", "how long did i play valorant this week"]);
  assert.deepEqual(op("how long did i work today"), ["day", "how long did i work today"]);
  assert.deepEqual(op("how long was i on the computer last week"), ["day", "how long was i on the pc last week"]);
  assert.notDeepEqual(op("what did i do wrong")?.[0], "day", "not a time: belongs elsewhere");
  assert.deepEqual(op("pause my day log"), ["logoff", ""]);
  assert.deepEqual(op("start logging my day again"), ["logon", ""]);
  assert.deepEqual(op("delete today from my day log"), ["logtoday", ""]);
  assert.deepEqual(op("delete my whole day log"), ["send:logclear"]);
});

test("take a look only after Argus mentioned a problem", () => {
  assert.notDeepEqual(op("take a look")?.[0], "look");
  waitLook();
  assert.deepEqual(op("take a look"), ["look", ""]);
  assert.deepEqual(op("what's wrong"), ["look", ""]);
  assert.deepEqual(op("yes please have a look"), ["look", ""]);
});

test("start it / add it / search for it only while that suggestion waits", () => {
  assert.notDeepEqual(op("start it")?.[0], "do");
  waitOffer("game");
  assert.deepEqual(op("start it"), ["do", "game"]);
  assert.notDeepEqual(op("add it to my reading list")?.[0], "do", "the waiting one is a game");
  waitOffer("reading");
  assert.deepEqual(op("add it to my reading list"), ["do", "reading"]);
  waitOffer("search");
  assert.deepEqual(op("look it up"), ["do", "search"]);
});

test("the older phrases keep their meaning", () => {
  assert.equal(op("what did I say about the GPU last week")[0], "argus_mind");
  assert.equal(matchCommand("what's wrong with my pc")?.args?.op, "fixpc");
  assert.notEqual(matchCommand("what is this")?.action, "argus_aware", "the camera or screen help answer it (show and act hooks in there)");
  assert.ok(NOW > 0);
});
