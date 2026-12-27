// Camera Part 6: the gesture manager. The defaults behave exactly as before, the old "Sign and move commands" setting
// migrates with no change, an off gesture runs nothing (and never blocks another), a changed action runs, delete and
// Restore defaults, the search filter, Try-it runs nothing, the context rules and the sensitivity mapping.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CUSTOM_ALL,
  customHoldMs,
  decodeGestures,
  encodeGestures,
  gestureSens,
  hiddenCount,
  hide,
  itemOf,
  migrateSigns,
  removeItem,
  restoreDefaults,
  sayAction,
  SENS_NUM,
  sensLevel,
  setAction,
  setOn,
  setSens,
  signGate,
  taught,
} from "../../src/lib/camera/gestureCfg.ts";
import { catalog, COUNT_IDS, defaultText, doesText, filterGestures, HAND_IDS, SIGN_IDS, summary } from "../../src/lib/camera/gestureList.ts";
import { countId, handAction, moveAction, onTry, route, setTryIt, tryOn } from "../../src/lib/camera/gestureRun.ts";
import { gestureMeaning } from "../../src/lib/camera/meaning.ts";
import { MAPPABLE, moveCommand } from "../../src/lib/camera/moveCmds.ts";
import { GestureTracker } from "../../src/lib/camera/gestures.ts";
import { cameraTabFor } from "../../src/lib/camera/pageTabs.ts";
import { matchCommand } from "../../src/lib/voice/commands.ts";
import { installCameraVoice } from "../../src/lib/voice/cameraCommands.ts";
import { holdMs } from "../../src/lib/camera/settings.ts";
import { CustomHold } from "../../src/lib/camera/track/custom.ts";

const PHASES = ["idle", "confirm", "ask", "slot", "command", "working", "speaking"];
const CTXS = PHASES.flatMap((phase) => [false, true].flatMap((speaking) => [false, true].flatMap((tour) => [false, true].map((details) => ({ phase, speaking, tour, details })))));
const CUSTOMS = ["sign:custom:spock", "sign:custom:loop"];
const ALL_MOVES = [...SIGN_IDS, ...CUSTOMS];
/** The old moveCommand for an id ("count:3" was the "count" event with level 3), as an action. */
function oldMove(mode, map, id, asking) {
  const count = id.startsWith("count:") ? Number(id.slice(6)) : undefined;
  const r = moveCommand(mode, map, count ? "count" : id, { asking, count });
  return r === null ? null : `say:${r}`;
}

test("defaults: every gesture does exactly what it did before", () => {
  const cfg = decodeGestures({}, SIGN_IDS);
  for (const g of HAND_IDS) for (const c of CTXS) assert.equal(handAction(cfg, g, c), gestureMeaning(g, c), `${g} ${JSON.stringify(c)}`);
  for (const id of ALL_MOVES) for (const asking of [false, true]) assert.equal(moveAction(cfg, id, { asking }), oldMove("few", {}, id, asking), `${id} asking=${asking}`);
  assert.equal(moveAction(cfg, "sign:peace", { asking: false }), null, "the peace-sign screenshot stays off");
  assert.equal(itemOf(cfg, "stop").on, true);
  assert.equal(itemOf(cfg, "sign:custom:spock").on, false, "“A few” ran no taught gestures");
  assert.equal(countId(3), "count:3");
  assert.equal(countId(0), null);
  assert.equal(countId(7), null);
});

test("migration: Off / A few / Many and the custom map keep their behavior", () => {
  const map = { "sign:ok": "open music", "draw:check": "save it", "draw:x": "close it", "draw:circle": "louder", "sign:peace": "take a screenshot", "head:lookUp": "scroll up", "sign:custom:spock": "open notes" };
  for (const mode of ["off", "few", "many"]) {
    const raw = { "camera.signCmds": mode, "camera.signMap": JSON.stringify(map) };
    const cfg = decodeGestures(raw, SIGN_IDS);
    for (const id of ALL_MOVES)
      for (const asking of [false, true]) {
        // A taught gesture's own command equals its mapped one (teaching wrote both).
        const customCmd = id === "sign:custom:spock" ? "open notes" : id === "sign:custom:loop" ? "go loop" : undefined;
        assert.equal(moveAction(cfg, id, { asking, customCmd }), oldMove(mode, map, id, asking), `${mode} ${id} asking=${asking}`);
      }
    // The 8 hand gestures never depended on the old setting.
    for (const g of HAND_IDS) assert.equal(handAction(cfg, g, CTXS[0]), gestureMeaning(g, CTXS[0]));
  }
  const off = migrateSigns("off", "{}", SIGN_IDS);
  assert.equal(itemOf(off, "sign:ok").on, false);
  assert.equal(itemOf(off, "count:2").on, false);
  assert.equal(itemOf(off, CUSTOM_ALL).on, false);
  assert.deepEqual(decodeGestures({ "camera.signCmds": "many", "camera.signMap": "not json" }, SIGN_IDS), decodeGestures({}, SIGN_IDS));
  // Once saved, the new setting wins over the old one.
  const saved = encodeGestures(setOn(decodeGestures({}, SIGN_IDS), "stop", false));
  const back = decodeGestures({ "camera.gestures": saved, "camera.signCmds": "off" }, SIGN_IDS);
  assert.equal(itemOf(back, "stop").on, false);
  assert.equal(itemOf(back, "sign:ok").on, true, "the old Off no longer applies");
  assert.deepEqual(decodeGestures({ "camera.gestures": "{broken" }, SIGN_IDS), decodeGestures({}, SIGN_IDS), "a broken value falls back");
  const junk = decodeGestures({ "camera.gestures": JSON.stringify({ items: { stop: { on: "no", action: "launch rockets", sens: "max" }, wave: { action: "say:hi there" } } }) }, SIGN_IDS);
  assert.deepEqual(itemOf(junk, "stop"), itemOf(decodeGestures({}, SIGN_IDS), "stop"), "bad values are dropped");
  assert.equal(itemOf(junk, "wave").action, "say:hi there");
});

test("off means nothing runs, and an off gesture never blocks another", () => {
  let cfg = decodeGestures({}, SIGN_IDS);
  cfg = setOn(cfg, "stop", false);
  cfg = setOn(cfg, "count:3", false);
  for (const c of CTXS) assert.equal(handAction(cfg, "stop", c), null);
  assert.equal(moveAction(cfg, "count:3", { asking: true }), null);
  assert.equal(moveAction(cfg, "count:2", { asking: true }), "say:2");
  let ran = 0;
  assert.equal(route("stop", handAction(cfg, "stop", CTXS[0]), () => ran++), false);
  assert.equal(ran, 0);
  assert.equal(doesText(cfg, "stop"), "");
  // The tracker: a held open palm with "Open palm" off fires nothing, and a swipe still works right after.
  const t = new GestureTracker(0.3);
  t.allow = (g) => itemOf(cfg, g).on;
  let pose = "palm";
  t.poseFn = () => pose;
  const at = (x) => Array.from({ length: 21 }, () => ({ x, y: 0.5 }));
  const out = [];
  for (let ms = 0; ms < 1500; ms += 50) out.push(t.update(at(0.5), ms));
  assert.deepEqual(out.filter(Boolean), [], "palm off: no stop");
  t.update(null, 1500);
  const sw = [];
  for (let ms = 1550; ms < 2000; ms += 50) sw.push(t.update(at(0.75 - (ms - 1550) / 1000), ms));
  assert.deepEqual(sw.filter(Boolean), ["swipeRight"]);
});

test("a changed action runs (built-in actions and any voice command)", () => {
  let cfg = decodeGestures({}, SIGN_IDS);
  cfg = setAction(cfg, "stop", "nextSong");
  cfg = setAction(cfg, "sign:peace", sayAction("take a screenshot"));
  cfg = setAction(cfg, "count:4", "pauseMedia");
  for (const c of CTXS) assert.equal(handAction(cfg, "stop", c), "nextSong");
  assert.equal(moveAction(cfg, "sign:peace", { asking: false }), "say:take a screenshot");
  assert.equal(moveAction(cfg, "count:4", { asking: false }), "pauseMedia", "fingers can do something outside questions");
  assert.equal(setAction(cfg, "wave", "launch rockets"), cfg, "unknown actions are refused");
  assert.equal(itemOf(setAction(cfg, "wave", sayAction("  ")), "wave").action, "", "an empty command is the default");
  let got = "";
  assert.equal(route("stop", "nextSong", (a) => (got = a)), true);
  assert.equal(got, "nextSong");
  assert.equal(setAction(cfg, "sign:peace", "none") && moveAction(setAction(cfg, "sign:peace", "none"), "sign:peace", { asking: false }), null);
  assert.equal(doesText(cfg, "stop"), "next song");
  assert.equal(doesText(cfg, "sign:peace"), "says “take a screenshot”");
  // A taught gesture runs its own command once on; teaching it again resets a changed action.
  let c2 = taught(decodeGestures({}, SIGN_IDS), "spock");
  assert.equal(moveAction(c2, "sign:custom:spock", { asking: false, customCmd: "open notes" }), "say:open notes");
  c2 = setAction(c2, "sign:custom:spock", "wake");
  assert.equal(moveAction(c2, "sign:custom:spock", { asking: false, customCmd: "open notes" }), "wake");
  assert.equal(itemOf(taught(c2, "spock"), "sign:custom:spock").action, "");
});

test("delete and Restore defaults", () => {
  let cfg = decodeGestures({}, SIGN_IDS);
  cfg = hide(cfg, "wave");
  cfg = hide(cfg, "sign:rockOn");
  cfg = setSens(setAction(cfg, "stop", "none"), "stop", "easy");
  cfg = taught(cfg, "spock");
  cfg = setAction(cfg, "sign:custom:spock", "wake");
  assert.equal(hiddenCount(cfg), 2);
  assert.equal(handAction(cfg, "wave", CTXS[0]), null, "a deleted gesture runs nothing");
  assert.equal(hide(cfg, "sign:custom:spock"), cfg, "taught gestures are removed for good, not hidden");
  const back = restoreDefaults(cfg);
  assert.equal(hiddenCount(back), 0);
  assert.deepEqual(itemOf(back, "stop"), itemOf(decodeGestures({}, SIGN_IDS), "stop"), "built-ins come back as they came");
  assert.equal(itemOf(back, "sign:custom:spock").action, "wake", "taught gestures keep their settings");
  const gone = removeItem(back, "sign:custom:spock");
  assert.equal(itemOf(gone, "sign:custom:spock").on, false, "a removed taught gesture has no settings left");
  // The round trip keeps only what differs.
  assert.deepEqual(JSON.parse(encodeGestures(decodeGestures({}, []))), { items: { [CUSTOM_ALL]: { on: false } } }, "only taught gestures differ by default");
  assert.deepEqual(decodeGestures({ "camera.gestures": encodeGestures(cfg) }, SIGN_IDS), decodeGestures({ "camera.gestures": encodeGestures(cfg) }, []));
});

test("the search box filters by name or by what it does", () => {
  const cfg = decodeGestures({}, SIGN_IDS);
  const defs = catalog([{ id: "spock", name: "Spock salute" }]);
  assert.equal(defs.length, 8 + MAPPABLE.length + 5 + 1);
  const does = (d) => doesText(cfg, d.id);
  const ids = (q) => filterGestures(defs, q, does).map((d) => d.id);
  assert.deepEqual(ids("swipe"), ["swipeLeft", "swipeRight"]);
  assert.deepEqual(ids("pause"), ["stop"]);
  assert.deepEqual(ids("next song"), ["swipeRight", "pointRight"]);
  assert.deepEqual(ids("spock"), ["sign:custom:spock"]);
  assert.deepEqual(ids("option"), COUNT_IDS, "what it does matches too");
  assert.deepEqual(ids("taught"), ["sign:custom:spock"], "the kind matches too");
  assert.equal(ids("").length, defs.length);
  assert.deepEqual(ids("zzz"), []);
  const changed = setAction(cfg, "sign:peace", "pauseMedia");
  assert.deepEqual(filterGestures(defs, "pause", (d) => doesText(changed, d.id)).map((d) => d.id), ["stop", "sign:peace"], "a changed action is found by what it does now");
});

test("What your hands do: plain words, same actions on one line", () => {
  const cfg = decodeGestures({}, SIGN_IDS);
  const lines = summary(cfg, catalog());
  assert.ok(lines.includes("Open palm: pause or play music; stops Omnex talking"), lines.join("\n"));
  assert.ok(lines.includes("Swipe right: next song (next step in a tour)"));
  assert.ok(lines.includes("Point right: next song (next step in a tour); with Argus out and no music, moves Argus one monitor right"));
  assert.ok(lines.includes("Wave: wake Omnex so it listens"));
  assert.ok(!lines.some((l) => l.startsWith("Peace")), "gestures that do nothing aren't listed");
  const off = summary(setOn(cfg, "stop", false), catalog());
  assert.ok(!off.some((l) => l.startsWith("Open palm")));
  assert.equal(defaultText("count:2"), "picks option 2 when Omnex asks; with Argus out, moves Argus to monitor 2");
  assert.equal(defaultText("count:5"), "picks option 5 when Omnex asks");
});

test("Try-it shows what would run and runs nothing", () => {
  const cfg = setOn(decodeGestures({}, SIGN_IDS), "wave", false);
  const seen = [];
  const un = onTry((s) => seen.push(s));
  let ran = 0;
  setTryIt(true);
  assert.equal(tryOn(), true);
  assert.equal(route("stop", handAction(cfg, "stop", CTXS[0]), () => ran++, 5), false);
  assert.equal(route("wave", handAction(cfg, "wave", CTXS[0]), () => ran++, 6), false);
  assert.equal(route("count:2", moveAction(cfg, "count:2", { asking: true }), () => ran++, 7), false);
  assert.equal(ran, 0, "nothing ran");
  assert.deepEqual(seen, [
    { id: "stop", action: "pauseMedia", at: 5 },
    { id: "wave", action: null, at: 6 },
    { id: "count:2", action: "say:2", at: 7 },
  ]);
  setTryIt(false);
  un();
  assert.equal(route("stop", "pauseMedia", () => ran++), true);
  assert.equal(ran, 1);
  assert.equal(seen.length, 3, "listeners hear nothing once Try-it is off");
});

test("context rules stay while the action is the default", () => {
  let cfg = decodeGestures({}, SIGN_IDS);
  const asking = { phase: "confirm", speaking: false, tour: false, details: false };
  const tour = { phase: "idle", speaking: false, tour: true, details: false };
  const talking = { phase: "idle", speaking: true, tour: false, details: false };
  assert.equal(handAction(cfg, "swipeRight", tour), "tourNext");
  assert.equal(handAction(cfg, "swipeLeft", tour), "tourBack");
  assert.equal(handAction(cfg, "thumbsUp", asking), "yes");
  assert.equal(handAction(cfg, "thumbsDown", asking), "no");
  assert.equal(handAction(cfg, "stop", talking), "stopTalking");
  assert.equal(moveAction(cfg, "sign:ok", { asking: true }), "say:yes");
  assert.equal(moveAction(cfg, "count:3", { asking: true }), "say:3");
  cfg = setAction(cfg, "swipeRight", "nextSong");
  cfg = setAction(cfg, "thumbsUp", "like");
  cfg = setAction(cfg, "sign:ok", sayAction("open music"));
  cfg = setAction(cfg, "count:3", "stopTalking");
  assert.equal(handAction(cfg, "swipeRight", tour), "nextSong", "a changed swipe no longer moves the tour");
  assert.equal(handAction(cfg, "thumbsUp", asking), "like");
  assert.equal(moveAction(cfg, "sign:ok", { asking: true }), "say:open music");
  assert.equal(moveAction(cfg, "count:3", { asking: true }), "stopTalking");
  // The migration keeps OK's question meaning with a mapped command (as before); a new action drops it.
  const mig = decodeGestures({ "camera.signCmds": "many", "camera.signMap": '{"sign:ok":"open music"}' }, SIGN_IDS);
  assert.equal(moveAction(mig, "sign:ok", { asking: true }), "say:yes");
  assert.equal(moveAction(setAction(mig, "sign:ok", sayAction("open music")), "sign:ok", { asking: true }), "say:open music");
});

test("sensitivity: Careful / Normal / Easy per gesture, default = the global one", () => {
  let cfg = decodeGestures({}, SIGN_IDS);
  assert.equal(gestureSens(cfg, "stop", 0.3), 0.3, "the default follows Gesture sensitivity");
  assert.equal(sensLevel(0.3), "careful");
  assert.equal(sensLevel(0.55), "normal");
  assert.equal(sensLevel(0.9), "easy");
  for (const [lv, n] of Object.entries(SENS_NUM)) assert.equal(sensLevel(n), lv, "each level reads as itself");
  cfg = setSens(cfg, "stop", "easy");
  cfg = setSens(cfg, "swipeLeft", "careful");
  assert.equal(gestureSens(cfg, "stop", 0.3), SENS_NUM.easy);
  assert.ok(holdMs(gestureSens(cfg, "stop", 0.3)) < holdMs(0.3), "Easy holds for less time");
  assert.equal(gestureSens(cfg, "wave", 0.3), 0.3);
  assert.equal(itemOf(setSens(cfg, "stop", ""), "stop").sens, "", "back to the default");
  // Signs and finger counts: a confidence check (none by default, as before). Taught gestures: the hold time.
  assert.equal(signGate(cfg, "sign:ok"), 0);
  assert.ok(signGate(setSens(cfg, "sign:ok", "careful"), "sign:ok") > signGate(setSens(cfg, "sign:ok", "normal"), "sign:ok"));
  assert.equal(signGate(setSens(cfg, "sign:ok", "easy"), "sign:ok"), 0);
  assert.equal(customHoldMs(cfg, "sign:custom:spock"), 600, "the old hold by default");
  assert.ok(customHoldMs(setSens(cfg, "sign:custom:spock", "careful"), "sign:custom:spock") > 600);
  // The tracker uses each gesture's own number: an Easy open palm fires on a short hold, a Careful one doesn't.
  const at = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5 }));
  const runFor = (level) => {
    const c = setSens(decodeGestures({}, SIGN_IDS), "stop", level);
    const t = new GestureTracker(0.3);
    t.poseFn = () => "palm";
    t.sensOf = (g) => gestureSens(c, g, 0.3);
    const out = [];
    for (let ms = 0; ms < 400; ms += 50) out.push(t.update(at, ms));
    return out.filter(Boolean);
  };
  assert.deepEqual(runFor("easy"), ["stop"]);
  assert.deepEqual(runFor("careful"), []);
  const h = new CustomHold(600);
  h.holdFor = () => 300;
  assert.equal(h.update("spock", 0), null);
  assert.equal(h.update("spock", 320), "spock");
});

test("Camera page tabs: old names open their new place; voice asks what gestures do", () => {
  assert.deepEqual(cameraTabFor("ask"), { tab: "live" });
  assert.deepEqual(cameraTabFor("moves"), { tab: "face" });
  assert.deepEqual(cameraTabFor("scan"), { tab: "media", media: "scan" });
  assert.deepEqual(cameraTabFor("record"), { tab: "media", media: "record" });
  assert.deepEqual(cameraTabFor("call"), { tab: "media", media: "call" });
  assert.deepEqual(cameraTabFor("settings"), { tab: "settings" });
  assert.deepEqual(cameraTabFor("settings:privacy"), { tab: "settings", settings: "privacy" });
  assert.deepEqual(cameraTabFor("gestures"), { tab: "gestures" });
  assert.equal(cameraTabFor("nope"), null);
  installCameraVoice();
  for (const t of ["what do my gestures do", "crt bot what do my hand gestures do", "show me my gestures", "what gestures can i use"]) {
    const m = matchCommand(t);
    const st = m?.steps?.[0] ?? m;
    assert.equal(st?.action === "camera" ? st.args.op : null, "gestures", t);
  }
});
