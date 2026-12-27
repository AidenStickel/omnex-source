// Moving Argus to another monitor with the camera (owner, 2026-12-27): the pure monitor helpers, the gesture
// default rules (look + gesture, fingers = monitor, point left / right; settings on and off, a waiting question,
// music and tour contexts, a gesture retargeted in the hub), the settings and the voice phrases.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { camIndex, leftToRight, mainScreen, MANUAL_HOLD_MS, moveTarget, nthScreen, stepScreen, yawScreen } from "../../src/lib/argus/talk/monitors.ts";
import { argusCam, argusMoveDefault, argusPoint, camNow, cleanReq, DEFAULT_LOOK, LOOK_GESTURES, monitorNum, moveReqOf, moveSay } from "../../src/lib/argus/talk/camMove.ts";
import { decodeTalk, encodeTalk, talkKey, TALK_DEFAULTS } from "../../src/lib/argus/talk/settings.ts";
import { handActions, moveActions } from "../../src/lib/camera/gestureRun.ts";
import { ACTIONS, ACTION_LABEL, itemOf, setAction, validAction } from "../../src/lib/camera/gestureCfg.ts";
import { offers, toggleAct } from "../../src/lib/camera/hub/acts.ts";
import { defaultText } from "../../src/lib/camera/gestureList.ts";
import { actionOf } from "../../src/lib/camera/hub/voiceParse.ts";
import { ARGUS_TALK, talkLive } from "../../src/lib/argus/talk/talkCommands.ts";
import { compilePhrase } from "../../src/lib/voice/catalog.ts";
import { normalize } from "../../src/lib/voice/text.ts";

// The owner's four 1920x1080 monitors in one row, listed out of order (the second from the left holds 0,0).
const scr = (left) => ({ left, top: 0, right: left + 1920, bottom: 1040 });
const ROW = [scr(0), scr(3840), scr(-1920), scr(1920)];
// Left to right: -1920 (index 2), 0 (index 0), 1920 (index 3), 3840 (index 1).

test("monitors: left to right by center, monitor n, one step without wrapping", () => {
  assert.deepEqual(leftToRight(ROW), [2, 0, 3, 1]);
  assert.equal(nthScreen(ROW, 1), 2);
  assert.equal(nthScreen(ROW, 2), 0);
  assert.equal(nthScreen(ROW, 4), 1);
  assert.equal(nthScreen(ROW, 5), -1, "no fifth monitor");
  assert.equal(nthScreen(ROW, 0), -1);
  assert.equal(nthScreen(ROW, 1.5), -1);
  assert.equal(stepScreen(ROW, 0, 1), 3);
  assert.equal(stepScreen(ROW, 0, -1), 2);
  assert.equal(stepScreen(ROW, 2, -1), -1, "the leftmost doesn't wrap");
  assert.equal(stepScreen(ROW, 1, 1), -1, "the rightmost doesn't wrap");
  assert.equal(stepScreen(ROW, -1, 1), -1, "unknown here");
});

test("monitors: the camera's monitor (setting, else the main screen) and the head's direction", () => {
  assert.equal(mainScreen(ROW), 0);
  assert.equal(mainScreen([scr(100), scr(2020)]), 0, "nothing holds 0,0: the first");
  assert.equal(mainScreen([]), -1);
  assert.equal(camIndex(ROW, -1), 0, "default: the main screen");
  assert.equal(camIndex(ROW, 2), 0, "monitor 2 is the main screen here");
  assert.equal(camIndex(ROW, 1), 2);
  assert.equal(camIndex(ROW, 4), 1);
  assert.equal(camIndex(ROW, 9), 0, "a monitor that isn't there: the main screen");
  assert.equal(camIndex(ROW, 0), 0);
  // Camera on monitor 2: straight ahead = monitor 2, turned right twice = monitor 4, left = monitor 1.
  const cam = camIndex(ROW, 2);
  assert.equal(yawScreen(ROW, 0, cam), 0);
  assert.equal(yawScreen(ROW, 0.3, cam), 1);
  assert.equal(yawScreen(ROW, -0.2, cam), 2);
  // Camera on monitor 4 instead: straight ahead is the rightmost.
  assert.equal(yawScreen(ROW, 0, camIndex(ROW, 4)), 1);
});

test("monitors: where a move sends Argus (stays when it's there, at an end or nothing is known)", () => {
  const none = { look: -1, active: -1 };
  assert.equal(moveTarget(ROW, 0, { kind: "to", n: 3 }, none), 3);
  assert.equal(moveTarget(ROW, 3, { kind: "to", n: 3 }, none), -1, "already there");
  assert.equal(moveTarget(ROW, 0, { kind: "to", n: 5 }, none), -1, "no such monitor");
  assert.equal(moveTarget(ROW, 0, { kind: "step", dir: 1 }, none), 3);
  assert.equal(moveTarget(ROW, 2, { kind: "step", dir: -1 }, none), -1);
  assert.equal(moveTarget(ROW, 0, { kind: "look" }, { look: 1, active: 3 }), 1, "where the head points");
  assert.equal(moveTarget(ROW, 0, { kind: "look" }, { look: -1, active: 3 }), 3, "no face: the window in front");
  assert.equal(moveTarget(ROW, 0, { kind: "look" }, none), -1, "nothing known: stays");
  assert.equal(moveTarget(ROW, 1, { kind: "look" }, { look: 1, active: 3 }), -1, "already where you look");
  assert.equal(moveTarget(ROW, -1, { kind: "to", n: 1 }, none), 2, "off every screen still goes");
  assert.ok(MANUAL_HOLD_MS >= 5000);
});

test("move requests: actions, cleaned payloads, spoken replies, number words", () => {
  assert.deepEqual(moveReqOf("argusLook"), { kind: "look" });
  assert.deepEqual(moveReqOf("argusLeft"), { kind: "step", dir: -1 });
  assert.deepEqual(moveReqOf("argusRight"), { kind: "step", dir: 1 });
  assert.deepEqual(moveReqOf("argusMon3"), { kind: "to", n: 3 });
  assert.equal(moveReqOf("nextSong"), null);
  assert.deepEqual(cleanReq({ kind: "to", n: 2 }), { kind: "to", n: 2 });
  assert.equal(cleanReq({ kind: "to", n: 0 }), null);
  assert.equal(cleanReq({ kind: "step", dir: 2 }), null);
  assert.equal(cleanReq("look"), null);
  assert.deepEqual(moveSay({ kind: "to", n: 5 }, 4), { go: false, text: "There's no monitor 5. You have 4 monitors." });
  assert.equal(moveSay({ kind: "to", n: 2 }, 1).go, false);
  assert.ok(moveSay({ kind: "to", n: 3 }, 4).go);
  assert.ok(moveSay({ kind: "to", n: 3 }, 0).go, "unknown count: try");
  assert.equal(moveSay({ kind: "step", dir: -1 }, 0).text, "One monitor left.");
  for (const [w, n] of [["3", 3], ["three", 3], ["third", 3], ["the second", 2], ["2nd", 2], ["one", 1], ["left", 0], ["", 0], ["ten", 0]]) assert.equal(monitorNum(w), n, w);
});

const ON = { look: "sign:pinch", fingers: true, point: true };
const cfg0 = { items: {} };
const hand = (g, extra = {}) => handActions(cfg0, g, { phase: "idle", speaking: false, tour: false, details: false, gctx: "desktop", ...extra });
const move = (id, extra = {}, cfg = cfg0) => moveActions(cfg, id, { asking: false, gctx: "desktop", ...extra });

test("gestures: point left / right moves Argus one monitor, but not in music, a tour, lessons or slides", () => {
  assert.deepEqual(hand("pointRight", { argus: ON }), ["argusRight"]);
  assert.deepEqual(hand("pointLeft", { argus: ON }), ["argusLeft"]);
  assert.deepEqual(hand("pointRight", { argus: ON, gctx: "music" }), ["nextSong"], "music keeps the song meaning");
  assert.deepEqual(hand("pointLeft", { argus: ON, tour: true }), ["tourBack"], "a tour keeps its meaning");
  assert.deepEqual(hand("pointRight", { argus: ON, gctx: "present" }), ["slideNext"]);
  assert.deepEqual(hand("pointRight", { argus: ON, gctx: "lesson" }), ["lessonNext"]);
  assert.deepEqual(hand("swipeRight", { argus: ON }), ["nextSong"], "swipes stay song controls");
  // Off, or Argus not out: exactly the old meaning.
  assert.deepEqual(hand("pointRight", { argus: { ...ON, point: false } }), ["nextSong"]);
  assert.deepEqual(hand("pointRight"), ["nextSong"]);
  assert.equal(argusPoint("thumbsUp", { tour: false, argus: ON }), null);
  // Retargeted in the hub: the owner's choice stays.
  assert.deepEqual(handActions(setAction(cfg0, "pointRight", "volumeUp"), "pointRight", { phase: "idle", speaking: false, tour: false, details: false, argus: ON }), ["volumeUp"]);
});

test("gestures: 1-4 fingers move Argus to that monitor; a question still picks an option", () => {
  assert.deepEqual(move("count:1", { argus: ON }), ["argusMon1"]);
  assert.deepEqual(move("count:4", { argus: ON }), ["argusMon4"]);
  assert.deepEqual(move("count:5", { argus: ON }), [], "five does nothing new");
  assert.deepEqual(move("count:3", { argus: ON, asking: true }), ["say:3"], "while Omnex asks, fingers pick");
  assert.deepEqual(move("count:3", { argus: { ...ON, fingers: false } }), []);
  assert.deepEqual(move("count:3"), [], "Argus not out: as before");
  assert.deepEqual(move("count:2", { argus: ON }, setAction(cfg0, "count:2", "mute")), ["mute"], "the hub's choice stays");
  // A hub list with the default ticked plus another action runs both.
  const both = toggleAct(cfg0, "count:2", "volumeUp", true);
  assert.deepEqual(move("count:2", { argus: ON }, both), ["argusMon2", "volumeUp"]);
});

test("gestures: the look gesture (pinch by default) moves Argus to the monitor looked at", () => {
  assert.equal(DEFAULT_LOOK, "sign:pinch");
  assert.equal(TALK_DEFAULTS.camLookGesture, DEFAULT_LOOK);
  // Every look gesture does nothing by default outside a question, so nothing is lost.
  for (const [id] of LOOK_GESTURES) assert.deepEqual(move(id), [], id);
  assert.deepEqual(move("sign:pinch", { argus: ON }), ["argusLook"]);
  assert.deepEqual(move("sign:rockOn", { argus: ON }), [], "only the chosen gesture");
  assert.deepEqual(move("sign:rockOn", { argus: { ...ON, look: "sign:rockOn" } }), ["argusLook"]);
  assert.deepEqual(move("sign:pinch", { argus: { ...ON, look: "" } }), [], "look + gesture off");
  assert.deepEqual(move("sign:ok", { argus: { ...ON, look: "sign:ok" }, asking: true }), ["say:yes"], "OK still answers a question");
  assert.deepEqual(move("sign:pinch", { argus: ON }, setAction(cfg0, "sign:pinch", "pauseMedia")), ["pauseMedia"]);
  assert.equal(argusMoveDefault("sign:pinch", {}), null);
});

test("settings: camera-move keys decode, clamp and fall back", () => {
  const d = decodeTalk({});
  assert.ok(d.camLook && d.camFingers && d.camPoint);
  assert.equal(d.camScreen, -1);
  const s = decodeTalk({ [talkKey("camLook")]: "0", [talkKey("camFingers")]: "0", [talkKey("camPoint")]: "false", [talkKey("camScreen")]: "2", [talkKey("camLookGesture")]: "sign:rockOn" });
  assert.ok(!s.camLook && !s.camFingers && !s.camPoint);
  assert.equal(s.camScreen, 2);
  assert.equal(s.camLookGesture, "sign:rockOn");
  assert.equal(decodeTalk({ [talkKey("camLookGesture")]: "wave" }).camLookGesture, "sign:pinch", "not a look gesture");
  assert.equal(decodeTalk({ [talkKey("camScreen")]: "99" }).camScreen, 16);
  assert.equal(decodeTalk({ [talkKey("camScreen")]: "x" }).camScreen, -1);
  assert.equal(encodeTalk(false), "0");
  assert.deepEqual(argusCam(true, s), { look: "", fingers: false, point: false });
  assert.deepEqual(argusCam(true, d), { look: "sign:pinch", fingers: true, point: true });
  assert.equal(argusCam(false, d), undefined, "Argus not out");
});

test("hub: the new actions are in the vocabulary, offered on the right gestures, and said in words", () => {
  for (const a of ["argusLook", "argusLeft", "argusRight", "argusMon1", "argusMon4"]) {
    assert.ok(ACTIONS.includes(a) && validAction(a) && ACTION_LABEL[a], a);
  }
  assert.ok(offers("pointLeft", itemOf(cfg0, "pointLeft")).includes("argusLeft"));
  assert.ok(offers("sign:pinch", itemOf(cfg0, "sign:pinch")).includes("argusLook"));
  assert.ok(offers("count:3", itemOf(cfg0, "count:3")).includes("argusMon3"));
  assert.ok(!offers("count:5", itemOf(cfg0, "count:5")).some((a) => a.startsWith("argus")));
  assert.match(defaultText("count:2"), /moves Argus to monitor 2/);
  assert.match(defaultText("pointRight"), /one monitor right/);
  assert.match(defaultText(camNow.cfg.look), /monitor you look at/);
  assert.equal(actionOf("move argus to monitor 3"), "argusMon3");
  assert.equal(actionOf("move argus left"), "argusLeft");
  assert.equal(actionOf("move argus to the monitor i look at"), "argusLook");
});

test("voice: go to monitor 3, move to the left screen, come to this screen (only while Argus is out)", () => {
  const run = (text) => {
    const t = normalize(text);
    for (const e of ARGUS_TALK) {
      if (!e.phrases.some((p) => compilePhrase(p).test(t))) continue;
      const m = e.phrases.map((p) => t.match(compilePhrase(p))).find(Boolean);
      const step = e.to(m?.groups ?? {});
      if (step) return step.args;
    }
    return null;
  };
  talkLive.argus = true;
  try {
    assert.deepEqual(run("go to monitor 3"), { op: "atalkmove", arg: "3" });
    assert.deepEqual(run("Argus, move to monitor three"), { op: "atalkmove", arg: "3" });
    assert.deepEqual(run("go to the second screen"), { op: "atalkmove", arg: "2" });
    assert.deepEqual(run("move to the left screen"), { op: "atalkmove", arg: "left" });
    assert.deepEqual(run("move one monitor to the right"), { op: "atalkmove", arg: "right" });
    assert.deepEqual(run("come to this screen"), { op: "atalkmove", arg: "look" });
    assert.deepEqual(run("come to the screen I'm looking at"), { op: "atalkmove", arg: "look" });
    assert.equal(run("go to monitor purple"), null);
    talkLive.argus = false;
    assert.equal(run("go to monitor 3"), null, "CRT Bot: falls through");
  } finally {
    talkLive.argus = false;
  }
});

test("voice: the full command matcher sends the moves to Argus while it's out, CRT Bot's phrase otherwise", async () => {
  const { matchCommand } = await import("../../src/lib/voice/commands.ts");
  const { installCompanion } = await import("../../src/lib/voice/companionCommands.ts");
  installCompanion({ "companion.on": "1" });
  const args = (t) => {
    const m = matchCommand(t);
    return m?.args ?? m?.steps?.[0]?.args ?? null;
  };
  talkLive.argus = true;
  try {
    assert.deepEqual(args("go to monitor 3"), { op: "atalkmove", arg: "3" });
    assert.deepEqual(args("hey argus go to monitor two"), { op: "atalkmove", arg: "2" });
    assert.deepEqual(args("move to the right screen"), { op: "atalkmove", arg: "right" });
    assert.deepEqual(args("come to this screen"), { op: "atalkmove", arg: "look" });
    talkLive.argus = false;
    assert.deepEqual(args("come to this screen"), { op: "toscreen" }, "CRT Bot keeps its own");
  } finally {
    talkLive.argus = false;
  }
});
