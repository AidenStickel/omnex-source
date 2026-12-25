// Commands Omnex makes by itself: from things said again and again, from requests it couldn't do, from chats;
// tidied (no clashes or near-duplicates), safe ones on at once and risky ones waiting, broken ones fixed or
// switched off, and what it says about them. src/lib/voice/autoCommands.ts. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { announcement, chatIdeas, DEFAULT_AUTO, failedRequests, fixBroken, parseAutoPrefs, repeatIdeas, tidy } from "../../src/lib/voice/autoCommands.ts";
import { makeCustom, putCustom } from "../../src/lib/voice/customStore.ts";
import { emptyStore } from "../../src/lib/voice/learned.ts";

const NOW = 1_800_000_000_000;
const MIN = 60_000;
const h = (minsAgo, heard, ok = true) => ({ at: NOW - minsAgo * MIN, heard, ok, plan: [] });

test("settings: how often, which AI, which sources (defaults: idle, home AI, all on)", () => {
  assert.deepEqual(parseAutoPrefs(""), DEFAULT_AUTO);
  assert.deepEqual(parseAutoPrefs('{"when":"daily","time":"07:30","brain":"cloud","sources":{"chats":false}}'), { when: "daily", time: "07:30", brain: "cloud", sources: { repeats: true, failures: true, installs: true, chats: false } });
  assert.equal(parseAutoPrefs('{"when":"hourly","time":"7"}').when, "idle");
});

test("said again and again: a multi-step sentence, or two commands back to back, becomes a routine", () => {
  const history = [
    h(3000, "open chrome and open godot"), h(2000, "open chrome and open godot"), h(1000, "open chrome and open godot"),
    h(905, "open spotify"), h(904, "volume up"), h(605, "open spotify"), h(604, "volume up"), h(305, "open spotify"), h(304, "volume up"),
    h(100, "open notepad"), h(50, "open notepad"), h(10, "open notepad"), // one step: already short
    h(30 * 24 * 60, "open chrome and open godot"), // too old
  ];
  const ideas = repeatIdeas(history, NOW);
  assert.equal(ideas.length, 2);
  assert.deepEqual(ideas[0].steps.map((s) => s.action), ["open_app", "open_app"]);
  assert.match(ideas[0].note, /3 times/);
  assert.deepEqual(ideas[1].steps.map((s) => s.action), ["open_app", "volume"]);
  assert.ok(ideas.every((i) => i.needsName && i.phrase));
});

test("requests it couldn't do, said twice, are handed to the home AI to build", () => {
  const f = failedRequests([h(50, "Open my RovePlay logs", false), h(20, "open my roveplay logs", false), h(10, "blah", false), h(5, "open chrome")], NOW);
  assert.deepEqual(f, [{ said: "open my roveplay logs", n: 2 }]);
});

test("the same chat request three times becomes 'start a chat with it'", () => {
  const ideas = chatIdeas(["Summarize my week please", "summarize my week   please", "Summarize my week please!", "hi", "hi", "hi", "write a poem"]);
  assert.equal(ideas.length, 1);
  assert.deepEqual(ideas[0].steps, [{ action: "new_chat", args: { text: "Summarize my week please" } }]);
  assert.equal(ideas[0].phrase, "ask summarize my week please");
});

test("tidy: no clashes or near-duplicates; safe ones on, risky ones wait for the OK", () => {
  const store = putCustom(emptyStore(), makeCustom("game time", [{ action: "open_app", args: { name: "steam" } }], "mine"));
  const made = tidy(store, [
    { phrase: "music time", steps: [{ action: "open_app", args: { name: "spotify" } }, { action: "volume", args: { op: "up" } }], note: "n", needsName: false },
    { phrase: "game times", steps: [{ action: "open_app", args: { name: "steam" } }], note: "near", needsName: false },
    { phrase: "open settings", steps: [{ action: "media", args: { op: "play" } }], note: "built-in", needsName: false },
    { phrase: "tidy up my desk", steps: [{ action: "window", args: { op: "close", name: "notepad" } }], note: "risky", needsName: false },
    { phrase: "music time", steps: [{ action: "media", args: { op: "play" } }], note: "same phrase twice", needsName: false },
  ], [], NOW);
  assert.deepEqual(made.map((c) => [c.phrase, c.on, c.status ?? "", c.origin]), [["music time", true, "", "auto"], ["tidy up my desk", false, "suggested", "auto"]]);
  assert.equal(made[0].made, NOW);
  assert.equal(announcement(made), "I made a new command: say “music time” to open the app “spotify” and more. 1 more waits for your OK in Settings → Voice control.");
});

test("broken commands: moved ones follow, gone ones switch off with a note", () => {
  const t = (id, name) => ({ id, kind: "project", name, path: `/${name}`, tags: [] });
  const open = (id) => [{ action: "open_target", args: { target: id } }];
  const store = {
    v: 1,
    targets: { "project:/a": t("project:/a", "A"), "project:/b": t("project:/b", "B"), "project:/c": t("project:/c", "C") },
    commands: [
      { phrase: "open a", kind: "project", steps: open("project:/a"), targets: ["project:/a"], source: "plain", on: true },
      { phrase: "open b", kind: "project", steps: open("project:/b"), targets: ["project:/b"], source: "plain", on: true },
      { phrase: "open c", kind: "project", steps: open("project:/c"), targets: ["project:/c"], source: "plain", on: true },
    ],
    scannedAt: 0,
  };
  const r = fixBroken(store, new Set(["project:/a", "project:/b"]), new Map([["project:/a", "project:/a2"]]));
  assert.deepEqual([r.fixed, r.off], [1, 1]);
  assert.equal(r.store.commands[0].steps[0].args.target, "project:/a2");
  assert.equal(r.store.commands[1].on, false);
  assert.match(r.store.commands[1].note, /B isn't on this computer/);
  assert.equal(r.store.commands[2], store.commands[2]);
});
