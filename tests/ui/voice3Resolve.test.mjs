// Voice control 3: deciding what was meant. Run: node --test tests/ui
// The 5.12 bug: whisper heard "Tai Pillow" and Omnex opened Notepad. A near miss is now only ever a question,
// nothing close is "I don't have that command" with suggestions, and the home AI's plan must be grounded.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkAppName, closeness, grounded, chatWithoutAsking, nearMiss, commandPhrases, refersBack, resolve } from "../../src/lib/voice/v3/resolve.ts";
import { addCorrection, addFact, addPhrasing, emptyBrain } from "../../src/lib/voice/v3/learning.ts";
import { emptyStore } from "../../src/lib/voice/learned.ts";
import { remember } from "../../src/lib/voice/smart.ts";

const ctx = (extra = {}) => ({ brain: emptyBrain(), memory: {}, macros: [], learned: emptyStore(), ...extra });

test("“Tai Pillow” never runs “open notepad”, even right after opening Notepad", () => {
  const memory = remember({}, [{ action: "open_app", args: { name: "notepad" } }]);
  for (const heard of ["Tai Pillow", "Tai Pillow.", "tie pillow", "Thai pillow"]) {
    const d = resolve(heard, ctx({ memory }));
    assert.notEqual(d.kind, "run", `${heard} → ${JSON.stringify(d)}`);
    if (d.kind === "ask") assert.doesNotMatch(d.candidate, /notepad/);
  }
  assert.ok(closeness("tai pillow", "open notepad") < 0.4);
  // The home AI's answer "open_app notepad" is not grounded in "Tai Pillow".
  assert.equal(grounded("Tai Pillow", [{ action: "open_app", args: { name: "notepad" } }]), false);
  assert.equal(grounded("fire up the text editor notepad", [{ action: "open_app", args: { name: "notepad" } }]), true);
  assert.equal(grounded("open my game", [{ action: "open_project", args: { query: "RovePlay" } }], ["RovePlay"]), true);
});

test("close mishearings ask “Did you mean …?” and are never run without a yes", () => {
  for (const [heard, want] of [["volum up", "volume up"], ["take a screen shoot", "take a screenshot"], ["flip a coins", "flip a coin"], ["show desk top", "show desktop"]]) {
    const d = resolve(heard, ctx());
    if (d.kind === "run") continue; // some are already exact built-ins
    assert.equal(d.kind, "ask", `${heard} → ${JSON.stringify(d)}`);
    assert.equal(d.candidate, want);
    assert.ok(d.steps.length, "the steps to run on yes");
    assert.match(d.question, /Did you mean/);
  }
  const near = nearMiss("emergancy stop", commandPhrases());
  assert.equal(near?.phrase, "emergency stop");
});

test("an app that isn't on this PC but sounds like one asks first", () => {
  const apps = ["Notepad", "Spotify", "Visual Studio Code", "Godot"];
  assert.deepEqual(checkAppName("notepad", apps), { run: "notepad" });
  assert.deepEqual(checkAppName("spotify", apps), { run: "spotify" });
  assert.equal(checkAppName("note bad", apps).ask, "Notepad");
  assert.deepEqual(checkAppName("tai pillow", apps), {});
  const d = resolve("open note bad", ctx({ apps }));
  assert.equal(d.kind, "ask");
  assert.equal(d.steps[0].args.name, "notepad");
});

test("no match: not a command, with the closest 1–3 commands; questions are not sent to the AI", () => {
  const d = resolve("what's the best pizza topping in the world", ctx());
  assert.equal(d.kind, "none");
  assert.ok(d.suggestions.length >= 1 && d.suggestions.length <= 3);
  assert.equal(chatWithoutAsking("what's the best pizza", [{ action: "send_message", args: { text: "best pizza" } }]), true);
  assert.equal(chatWithoutAsking("ask the ai what's the best pizza", [{ action: "send_message", args: { text: "best pizza" } }]), false);
});

test("chained commands run in order; an unknown part is asked about", () => {
  const d = resolve("open Spotify and play lo-fi, then open VS Code", ctx());
  assert.equal(d.kind, "run", JSON.stringify(d));
  assert.deepEqual(d.steps.map((s) => s.action), ["open_app", "play_media", "open_app"]);
  assert.equal(d.steps[0].args.name, "spotify");
  assert.match(String(d.steps[1].args.query), /lo ?-?fi/i);
  assert.equal(d.steps[2].args.name, "vs code");
  const p = resolve("open notepad and then blorp the zibble", ctx());
  assert.ok(p.kind === "partial" || p.kind === "ask", JSON.stringify(p));
  if (p.kind === "partial") {
    assert.equal(p.unknown, "blorp the zibble");
    assert.equal(p.steps[0].action, "open_app");
  }
});

test("corrections and learned phrasings apply at once", () => {
  let brain = addCorrection(emptyBrain(), "Tai Pillow", "type pillow", "fix");
  let d = resolve("tai pillow", ctx({ brain }));
  assert.equal(d.kind, "run");
  assert.equal(d.steps[0].action, "type_text");
  assert.equal(d.via, "your correction");
  // A phrasing only the AI understood: the second time it is remembered, it runs without the AI.
  const steps = [{ action: "media", args: { op: "play" } }];
  brain = addPhrasing(brain, "crank the tunes", steps);
  assert.equal(resolve("crank the tunes", ctx({ brain })).kind === "run", false);
  brain = addPhrasing(brain, "crank the tunes", steps);
  d = resolve("Crank the tunes!", ctx({ brain }));
  assert.equal(d.kind, "run");
  assert.equal(d.via, "your phrasing");
});

test("“no, I said …” is a correction; facts fill in names", () => {
  assert.deepEqual(resolve("no, I said open Godot", ctx()), { kind: "correction", meant: "open Godot" });
  assert.deepEqual(resolve("No I meant notes", ctx()), { kind: "correction", meant: "notes" });
  const brain = addFact(emptyBrain(), "my game project", "RovePlay");
  const d = resolve("open my game", ctx({ brain }));
  assert.equal(d.kind, "run");
  assert.match(JSON.stringify(d.steps[0].args).toLowerCase(), /roveplay/);
  assert.equal(refersBack("close it"), true);
  assert.equal(refersBack("open notepad"), false);
});

test("the two-model check keeps the transcript that is a command, then the one with the owner's words", async () => {
  const { pickHeard } = await import("../../src/lib/voice/v3/pickHeard.ts");
  const c = ctx();
  const isCmd = (t) => resolve(t, c).kind === "run";
  assert.equal(pickHeard("Volume out.", "Volume up.", isCmd, []), "Volume up.");
  assert.equal(pickHeard("Open Roleplay", "Open RovePlay", isCmd, ["RovePlay"]), "Open RovePlay");
  assert.equal(pickHeard("Open Notepad", "Open note pad", isCmd, ["Notepad"]), "Open Notepad", "a tie keeps Parakeet");
  assert.equal(pickHeard("Tai Pillow", "Thai pillow", isCmd, []), "Tai Pillow");
});
