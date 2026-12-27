// Argus Mind by voice: every example matches its own entry, the main phrases reach the right op, weather / news /
// calendar answer here only while live answers / a calendar are on (else the companion's older phrases still do),
// "send it" only with a draft waiting (it asks first), and the older companion and camera phrases keep their meaning.
// Run: node --test tests/ui
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { forms, matchCommand, ACTIONS } from "../../src/lib/voice/commands.ts";
import { compilePhrase } from "../../src/lib/voice/catalog.ts";
import "../../src/lib/voice/v3/teachActions.ts";
import "../../src/lib/voice/cameraCommands.ts";
import "../../src/lib/voice/gameCommands.ts";
import { installCompanion } from "../../src/lib/voice/companionCommands.ts";
import { ARGUS_MIND, installArgusMind } from "../../src/lib/voice/argusMindCommands.ts";
import { mindFlags } from "../../src/lib/argus/mind/settings.ts";
import { mind } from "../../src/lib/argus/mind/state.ts";
import { live, resetLive } from "../../src/lib/companion/live.ts";

installCompanion({ "companion.on": "1" });
installArgusMind();
beforeEach(() => {
  resetLive();
  live.on = true;
  Object.assign(mindFlags, { live: true, calendar: true, memory: true });
  mind.draft = null;
  mind.fix = null;
});

const op = (t) => {
  const s = matchCommand(t);
  if (!s) return null;
  if (s.action === "argus_mind") return [s.args.op, s.args.arg];
  if (s.action === "argus_send") return ["send:" + s.args.what, s.args.arg ?? ""];
  return [s.action, String(s.args?.op ?? "")];
};

test("every Argus Mind example matches its own entry", () => {
  mind.draft = { kind: "mail", to: "a@b.c", toName: "A", subject: "s", body: "b", inReplyTo: null };
  mind.fix = { summary: "", steps: [{ describe: "x", command: "y", risky: false }], problem: "", done: [] };
  for (const e of ARGUS_MIND) {
    const s = matchCommand(e.example);
    assert.ok(s && (s.action === "argus_mind" || s.action === "argus_send"), `not an Argus step: ${e.example} → ${JSON.stringify(s)}`);
    assert.ok(e.phrases.some((p) => compilePhrase(p).test(forms(e.example).n)), `not its own pattern: ${e.example}`);
  }
  assert.equal(ACTIONS.find((a) => a.id === "argus_send")?.risk, "confirm", "sending always asks first");
});

test("memory and answers", () => {
  assert.deepEqual(op("what did I say about the GPU last week"), ["recall", "what did i say about the gpu last week"]);
  assert.deepEqual(op("Argus, what did you say about my backup yesterday"), ["recall", "what did you say about my backup yesterday"]);
  assert.deepEqual(op("what did we talk about yesterday"), ["recall", "what did we talk about yesterday"]);
  assert.deepEqual(op("stop remembering our conversations"), ["memoff", ""]);
  assert.deepEqual(op("forget all our conversations"), ["send:forgetall", ""]);
  assert.deepEqual(op("forget everything"), ["companion", "memwipe"], "the companion's own memory phrase keeps its meaning");
  assert.deepEqual(op("ask claude how black holes form"), ["ask", "ask claude how black holes form"]);
  assert.deepEqual(op("think hard about the trolley problem"), ["askcloud", "the trolley problem"]);
  assert.deepEqual(op("keep everything local"), ["cloudoff", ""]);
});

test("live answers only while they're on", () => {
  assert.deepEqual(op("what's the weather"), ["weather", ""]);
  assert.deepEqual(op("what's the weather in chicago"), ["weather", "chicago"]);
  assert.deepEqual(op("what's the weather tomorrow"), ["weathertomorrow", ""]);
  assert.deepEqual(op("what's in the news"), ["news", ""]);
  assert.deepEqual(op("how did the lakers do"), ["scores", "lakers|lakers"]);
  assert.deepEqual(op("nba scores"), ["scores", "nba|"]);
  assert.deepEqual(op("who is ada lovelace"), ["fact", "ada lovelace"]);
  assert.notEqual(op("who is this")?.[0], "fact", "the camera's 'who is this' stays the camera's");
  assert.deepEqual(op("my city is portland"), ["city", "portland"]);
  mindFlags.live = false;
  assert.deepEqual(op("what's the weather"), ["companion", "weather"], "live answers off: the companion's browser weather");
  assert.deepEqual(op("what's in the news"), ["companion", "news"]);
  mindFlags.calendar = false;
  assert.deepEqual(op("what's on my calendar"), ["companion", "calendar"]);
});

test("research, game tips, inbox and calendar", () => {
  assert.deepEqual(op("deep research on solid state batteries"), ["research", "solid state batteries"]);
  assert.deepEqual(op("research home solar in depth"), ["research", "home solar"]);
  assert.notDeepEqual(op("research the web")?.[0], "research", "the chat's web research switch keeps its phrase");
  assert.deepEqual(op("give me tips for this game"), ["tips", ""]);
  assert.deepEqual(op("how do i beat margit in this game"), ["tips", "beat margit"]);
  assert.deepEqual(op("tips for elden ring"), ["tipsfor", "elden ring|"]);
  assert.deepEqual(op("check my email"), ["mail", ""]);
  assert.deepEqual(op("summarize my emails"), ["mailsum", ""]);
  assert.deepEqual(op("reply to the email from sam saying friday works"), ["draft", "sam|friday works"]);
  assert.deepEqual(op("text sam back saying on my way"), ["msgdraft", "sam|on my way"]);
  assert.deepEqual(op("read my discord messages"), ["msgs", "discord"]);
  assert.deepEqual(op("read my texts"), ["msgs", "phone"]);
  assert.deepEqual(op("check my inbox"), ["open_page", ""], "Omnex's own Inbox page keeps its phrase");
  assert.deepEqual(op("what's on my calendar tomorrow"), ["agenda", "tomorrow"]);
  assert.deepEqual(op("add dentist tomorrow at 3 pm to my calendar"), ["addevent", "dentist tomorrow at 3 pm"]);
});

test("send it: only with a draft waiting, and it asks first", () => {
  assert.notEqual(op("send it")?.[0], "send:draft", "no draft: 'send it' keeps its old meaning");
  mind.draft = { kind: "msg", app: "discord", who: "Alex", body: "gg" };
  assert.deepEqual(op("send it"), ["send:draft", ""]);
  assert.deepEqual(op("throw away the draft"), ["dropdraft", ""]);
});

test("builder, fix steps, own skills, self-improvement", () => {
  assert.deepEqual(op("build me a timer app"), ["build", "a timer app"]);
  assert.deepEqual(op("make me an app that tracks my water"), ["build", "an app that tracks my water"]);
  assert.deepEqual(op("fix my pc problem the sound keeps cutting out"), ["fixpc", "the sound keeps cutting out"]);
  assert.deepEqual(op("what's wrong with my computer"), ["fixpc", ""]);
  assert.notEqual(op("run fix step 1")?.[0], "send:fix", "no plan: nothing to run");
  mind.fix = { summary: "", steps: [{ describe: "x", command: "y", risky: true }], problem: "", done: [] };
  assert.deepEqual(op("run fix step 1"), ["send:fix", "1"]);
  assert.deepEqual(op("learn how to rename my screenshots"), ["learn", "rename my screenshots"]);
  assert.deepEqual(op("improve yourself"), ["improve", ""]);
  assert.deepEqual(op("improve yourself overnight"), ["improvemode", "overnight"]);
  assert.deepEqual(op("improve yourself automatically"), ["improvemode", "auto"]);
  assert.deepEqual(op("only improve yourself when I ask"), ["improvemode", "asked"]);
  assert.deepEqual(op("any new skills"), ["skills", ""]);
  assert.deepEqual(op("approve the new skill"), ["skillyes", ""]);
  assert.deepEqual(op("build your tower"), ["companion", "blocks"], "the companion's block tower stays");
});
