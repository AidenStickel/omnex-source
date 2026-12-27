// Gestures hub (spec docs/superpowers/specs/2026-12-27-gestures-hub.md): multi-action gestures and the migration
// from one action, the context resolver and context-tied actions, profiles, reliability badges and undo detection,
// the guided drill's scores and tips, and the guide's groups. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeGestures, encodeGestures, itemOf, setAction, setActs, setOn, slotKey } from "../../src/lib/camera/gestureCfg.ts";
import { SIGN_IDS, doesText, summary, catalog } from "../../src/lib/camera/gestureList.ts";
import { handAction, handActions, moveActions, onRan, routeAll, setTryIt, onTry } from "../../src/lib/camera/gestureRun.ts";
import { listOf, offers, pickAct, pickSlots, removeAct, setWhen, toggleAct, untickWhere } from "../../src/lib/camera/hub/acts.ts";
import { resolveContext, ctxLine } from "../../src/lib/camera/hub/context.ts";
import { decodeProfiles, deleteProfile, encodeProfiles, findProfile, listProfiles, presetItems, profileCtx, resetProfile, saveAsProfile, switchProfile } from "../../src/lib/camera/hub/profiles.ts";
import { advice, isUndo, loadStats, notePractice, noteRan, saveStats, score } from "../../src/lib/camera/hub/reliability.ts";
import { drillScore, drillSeen, drillTimeout, eventId, mainTip, missTip, practiceConf, startDrill, TRY_MS } from "../../src/lib/camera/hub/drill.ts";
import { FACE_IDS, groupsOf, howTo, hubCatalog, inGroup, MOUSE_ROWS } from "../../src/lib/camera/hub/guide.ts";

const IDLE = { phase: "idle", speaking: false, tour: false, details: false };
const fresh = () => decodeGestures({}, SIGN_IDS);
const stored = (cfg) => JSON.parse(encodeGestures(cfg)).items;

test("migration: a single action becomes a one-action list and nobody's settings change", () => {
  const old = JSON.stringify({ items: { stop: { action: "nextSong" }, "sign:peace": { action: "say:open music", sens: "careful" }, wave: { on: false } } });
  const cfg = decodeGestures({ "camera.gestures": old }, SIGN_IDS);
  assert.deepEqual(itemOf(cfg, "stop").acts, [{ a: "nextSong", on: true }]);
  assert.equal(itemOf(cfg, "stop").action, "nextSong");
  assert.deepEqual(itemOf(cfg, "thumbsUp").acts, [], "an untouched gesture keeps just its default");
  assert.deepEqual(listOf(itemOf(cfg, "thumbsUp")), [{ a: "", on: true }]);
  // Saved again unchanged: still the old shape (older Omnex versions read it the same).
  assert.deepEqual(stored(cfg), JSON.parse(old).items);
  assert.equal(handAction(cfg, "stop", IDLE), "nextSong");
});

test("multi-action: tick several, untick, remove; the manager's single pick keeps the list", () => {
  let cfg = fresh();
  cfg = toggleAct(cfg, "thumbsUp", "yes", true);
  cfg = toggleAct(cfg, "thumbsUp", "lessonNext", true);
  assert.deepEqual(listOf(itemOf(cfg, "thumbsUp")).map((s) => [s.a, s.on]), [["", true], ["yes", true], ["lessonNext", true]]);
  assert.deepEqual(handActions(cfg, "thumbsUp", IDLE), ["like", "yes", "lessonNext"], "every ticked action runs");
  assert.equal(stored(cfg).thumbsUp.action, "", "the main action stays readable for older versions");
  cfg = toggleAct(cfg, "thumbsUp", "", false);
  assert.deepEqual(handActions(cfg, "thumbsUp", IDLE), ["yes", "lessonNext"]);
  assert.equal(itemOf(cfg, "thumbsUp").action, "yes");
  assert.match(doesText(cfg, "thumbsUp"), /^yes and next lesson step$/);
  cfg = removeAct(cfg, "thumbsUp", "lessonNext");
  assert.deepEqual(handActions(cfg, "thumbsUp", IDLE), ["yes"]);
  assert.deepEqual(stored(cfg).thumbsUp.acts.map((s) => s.a), ["", "yes"], "the unticked default stays in the list");
  // The manager's dropdown: one ticked any-time action; the others stay unticked.
  cfg = setAction(cfg, "thumbsUp", "dislike");
  assert.deepEqual(listOf(itemOf(cfg, "thumbsUp")).map((s) => [s.a, s.on]), [["dislike", true], ["", false], ["yes", false]]);
  assert.deepEqual(handActions(cfg, "thumbsUp", IDLE), ["dislike"]);
  // Unticking everything: nothing runs, and it is still listed.
  cfg = toggleAct(cfg, "thumbsUp", "dislike", false);
  assert.deepEqual(handActions(cfg, "thumbsUp", IDLE), []);
  assert.equal(doesText(cfg, "thumbsUp"), "");
  // Back to one plain action collapses to the old shape.
  cfg = setActs(cfg, "thumbsUp", [{ a: "like", on: true }]);
  assert.deepEqual(stored(cfg).thumbsUp, { action: "like" });
  // Off still means off.
  assert.deepEqual(handActions(setOn(cfg, "thumbsUp", false), "thumbsUp", IDLE), []);
  // Junk in a list is dropped.
  const junk = decodeGestures({ "camera.gestures": JSON.stringify({ items: { wave: { acts: [{ a: "launch" }, { a: "wake", when: ["mars", "music"] }, { a: "wake", when: ["music"] }, 5] } } }) }, SIGN_IDS);
  assert.deepEqual(itemOf(junk, "wave").acts, [{ a: "wake", on: true, when: ["music"] }]);
});

test("context resolver: lock, camera game, profile, slideshow, lesson, music, desktop", () => {
  assert.equal(resolveContext({}), "desktop");
  assert.equal(resolveContext({ music: true }), "music");
  assert.equal(resolveContext({ music: true, lesson: true }), "lesson");
  assert.equal(resolveContext({ music: true, lesson: true, present: true }), "present");
  assert.equal(resolveContext({ music: true, hint: "present" }), "present");
  assert.equal(resolveContext({ lesson: true, hint: "game" }), "game");
  assert.equal(resolveContext({ hint: "lesson", game: true }), "game");
  assert.equal(resolveContext({ game: true, force: "music" }), "music");
  assert.equal(ctxLine("music", ""), "Now: Music playing (automatic)");
  assert.equal(ctxLine("present", "present"), "Now: Presenting (locked)");
});

test("context: defaults switch by themselves, and per-context overrides win", () => {
  let cfg = fresh();
  assert.equal(handAction(cfg, "swipeRight", { ...IDLE, gctx: "music" }), "nextSong");
  assert.equal(handAction(cfg, "swipeRight", { ...IDLE, gctx: "present" }), "slideNext");
  assert.equal(handAction(cfg, "swipeLeft", { ...IDLE, gctx: "present" }), "slidePrev");
  assert.equal(handAction(cfg, "swipeRight", { ...IDLE, gctx: "lesson" }), "lessonNext");
  assert.equal(handAction(cfg, "swipeRight", { ...IDLE, gctx: "lesson", tour: true }), "tourNext", "a tour still wins");
  assert.deepEqual(moveActions(cfg, "draw:arrow", { asking: false, gctx: "present" }), ["slideNext"]);
  // Override: thumbs up pauses the music only while music plays; any time it still likes.
  cfg = pickAct(cfg, "thumbsUp", "pauseMedia", "music");
  assert.deepEqual(handActions(cfg, "thumbsUp", { ...IDLE, gctx: "music" }), ["pauseMedia"]);
  assert.deepEqual(handActions(cfg, "thumbsUp", { ...IDLE, gctx: "desktop" }), ["like"]);
  assert.match(doesText(cfg, "thumbsUp"), /while music plays: pause or play music/);
  // Nothing in games.
  cfg = pickAct(cfg, "thumbsUp", "none", "game");
  assert.deepEqual(handActions(cfg, "thumbsUp", { ...IDLE, gctx: "game" }), []);
  // Move an action to another context.
  const k = slotKey(listOf(itemOf(cfg, "thumbsUp")).find((s) => s.a === "pauseMedia"));
  cfg = setWhen(cfg, "thumbsUp", k, ["present"]);
  assert.deepEqual(handActions(cfg, "thumbsUp", { ...IDLE, gctx: "present" }), ["pauseMedia"]);
  assert.deepEqual(handActions(cfg, "thumbsUp", { ...IDLE, gctx: "music" }), ["like"]);
  // A question still gets its answer while the main action is the default.
  assert.equal(handAction(cfg, "thumbsUp", { ...IDLE, phase: "confirm", gctx: "present" }), "pauseMedia", "a context override wins in its context");
  assert.equal(handAction(cfg, "thumbsUp", { ...IDLE, phase: "confirm", gctx: "desktop" }), "yes");
  assert.deepEqual(moveActions(cfg, "count:2", { asking: true, gctx: "music" }), ["say:2"]);
  // pickSlots straight.
  assert.deepEqual(pickSlots(itemOf(cfg, "thumbsUp"), "game"), ["none"]);
});

test("untick by group, offers, and Try-it reports every action", () => {
  let cfg = toggleAct(fresh(), "swipeRight", "nextWindow", true);
  cfg = untickWhere(cfg, "swipeRight", (s) => s.a === "nextWindow");
  assert.deepEqual(handActions(cfg, "swipeRight", IDLE), ["nextSong"]);
  assert.equal(untickWhere(cfg, "swipeRight", (s) => s.a === "nextWindow"), cfg, "nothing to untick: unchanged");
  assert.ok(offers("thumbsUp", itemOf(fresh(), "thumbsUp")).includes("yes"));
  assert.ok(!offers("thumbsUp", itemOf(fresh(), "thumbsUp")).includes(""), "the default is already in the list");
  const seen = [];
  const un = onTry((s) => seen.push(s));
  setTryIt(true);
  assert.equal(routeAll("thumbsUp", ["like", "yes"], () => assert.fail("nothing runs"), 3), false);
  setTryIt(false);
  un();
  assert.deepEqual(seen, [{ id: "thumbsUp", action: "like", at: 3, actions: ["like", "yes"] }]);
  const ran = [];
  const heard = [];
  const off = onRan((id, a) => heard.push(`${id}:${a}`));
  assert.equal(routeAll("thumbsUp", ["like", "yes"], (a) => ran.push(a), 4), true);
  off();
  assert.deepEqual(ran, ["like", "yes"]);
  assert.deepEqual(heard, ["thumbsUp:like", "thumbsUp:yes"]);
});

test("profiles: switch keeps changes, presets, save as, delete, reset, voice names", () => {
  let st = decodeProfiles({});
  assert.equal(st.active, "normal");
  let cfg = setAction(fresh(), "wave", "mouseMode");
  let r = switchProfile(st, cfg, "gaming");
  assert.equal(r.st.active, "gaming");
  assert.equal(itemOf(r.cfg, "thumbsUp").on, false, "Gaming starts quiet");
  assert.equal(itemOf(r.cfg, "wave").on, true);
  assert.equal(profileCtx(r.st), "game");
  st = r.st;
  r = switchProfile(st, setOn(r.cfg, "stop", false), "normal");
  assert.equal(itemOf(r.cfg, "wave").action, "mouseMode", "My gestures came back as I left them");
  assert.equal(itemOf(r.st.sets.gaming.items.stop ? decodeGestures({ "camera.gestures": JSON.stringify({ items: r.st.sets.gaming.items }) }, []) : r.cfg, "stop").on, false, "the Gaming change was kept");
  st = r.st;
  cfg = r.cfg;
  assert.equal(switchProfile(st, cfg, "nope"), null);
  // Presets.
  assert.equal(presetItems("presenting").swipeRight.action, "slideNext");
  assert.equal(presetItems("music").stop.action, "pauseMedia");
  // Save as.
  const s2 = saveAsProfile(st, setAction(cfg, "stop", "mute"), "Movie night");
  assert.equal(s2.st.active, s2.id);
  assert.ok(listProfiles(s2.st).some((p) => p.name === "Movie night" && p.active && !p.builtIn));
  assert.equal(findProfile(s2.st, "movie night"), s2.id);
  // Round trip.
  assert.deepEqual(decodeProfiles({ "camera.gestureProfiles": encodeProfiles(s2.st) }), s2.st);
  // Delete (active): My gestures comes back.
  const d = deleteProfile(s2.st, fresh(), s2.id);
  assert.equal(d.st.active, "normal");
  assert.equal(d.st.sets[s2.id], undefined);
  assert.equal(itemOf(d.cfg, "wave").action, "mouseMode");
  assert.equal(deleteProfile(s2.st, fresh(), "music").cfg, null, "built-ins can't be deleted");
  // Reset a built-in to its preset.
  const rs = resetProfile({ ...st, active: "gaming" }, "gaming");
  assert.equal(rs.st.sets.gaming, undefined);
  assert.equal(itemOf(rs.cfg, "thumbsUp").on, false);
  // Names by voice.
  for (const [w, id] of [["gaming", "gaming"], ["games", "gaming"], ["my presentation", "presenting"], ["slides", "presenting"], ["music", "music"], ["lessons", "lessons"], ["normal", "normal"], ["default", "normal"]]) assert.equal(findProfile(st, w), id, w);
  assert.equal(findProfile(st, "banana"), null);
  // Broken stored value falls back.
  assert.deepEqual(decodeProfiles({ "camera.gestureProfiles": "{bad" }), { active: "normal", sets: {}, force: "" });
});

test("reliability: real use, undo detection, practice, badges, advice, storage", () => {
  assert.equal(isUndo("nextSong", "previousSong", 1000), true);
  assert.equal(isUndo("like", "dislike", 3999), true);
  assert.equal(isUndo("pauseMedia", "pauseMedia", 2000), true, "a toggle pressed again");
  assert.equal(isUndo("nextSong", "previousSong", 6000), false, "too late to be an undo");
  assert.equal(isUndo("nextSong", "nextSong", 1000), false);
  let s = {};
  let last = null;
  ({ stats: s, last } = noteRan(s, last, "swipeRight", "nextSong", 0));
  ({ stats: s, last } = noteRan(s, last, "swipeLeft", "previousSong", 1500));
  assert.deepEqual([s.swipeRight.ok, s.swipeRight.undo], [0, 1], "swipe right was undone");
  assert.equal(s.swipeLeft, undefined, "the correction counts for nothing");
  assert.equal(last, null);
  for (let i = 0; i < 9; i++) ({ stats: s, last } = noteRan(s, null, "wave", "wake", 10000 + i * 10000));
  assert.equal(score(s.wave).badge, "reliable");
  assert.equal(score(undefined).badge, "new");
  for (let i = 0; i < 4; i++) s = notePractice(s, "sign:pinch", false, 1);
  s = notePractice(s, "sign:pinch", true, 2);
  assert.equal(score(s["sign:pinch"]).badge, "weak");
  assert.equal(advice("sign:pinch", "weak").calibrate, "hands");
  assert.equal(advice("count:3", "weak").calibrate, "counts");
  assert.equal(advice("draw:x", "new").calibrate, "draw");
  assert.equal(advice("swipeLeft", "weak").calibrate, "angles");
  assert.equal(advice("wave", "reliable").text, "");
  const mem = { v: null, getItem() { return this.v; }, setItem(_k, v) { this.v = v; } };
  saveStats(s, mem);
  assert.deepEqual(loadStats(mem), s);
  assert.deepEqual(loadStats({ getItem: () => "[1,2]" }), {});
});

test("drill: five tries, scores, tips, reliable after 4 of 5", () => {
  let d = startDrill("thumbsUp", 0);
  d = drillSeen(d, "thumbsUp", 0.9, 1200);
  d = drillSeen(d, "thumbsDown", 0.8, 2000, (id) => (id === "thumbsDown" ? "Thumbs down" : id));
  assert.match(d.tries[1].tip, /That looked like Thumbs down/);
  d = drillTimeout(d, 2000 + TRY_MS - 1, { seen: false });
  assert.equal(d.tries.length, 2, "not timed out yet");
  d = drillTimeout(d, 2000 + TRY_MS, { seen: false });
  assert.equal(d.tries[2].tip, "Keep your hand in view of the camera.");
  d = drillSeen(d, "thumbsUp", 0.5, 12000);
  assert.match(d.tries[3].tip, /steadier/);
  assert.equal(drillScore(d).line, "Try 5 of 5");
  d = drillSeen(d, "thumbsUp", 0.95, 13000);
  assert.equal(d.done, true);
  assert.equal(drillSeen(d, "thumbsUp", 1, 14000), d, "a finished drill ignores more");
  const sc = drillScore(d);
  assert.deepEqual([sc.passed, sc.total, sc.reliable], [3, 5, false]);
  assert.match(sc.line, /3 of 5: let's go again/);
  assert.ok(mainTip(d));
  let ok = startDrill("wave", 0);
  for (let i = 0; i < 5; i++) ok = drillSeen(ok, "wave", 0.9, i * 1000 + 500);
  assert.equal(drillScore(ok).reliable, true);
  // Tips from the scene.
  assert.match(missTip({ seen: true, light: "dim" }), /More light/);
  assert.match(missTip({ seen: true, light: "ok", distance: "far" }), /closer/);
  assert.match(missTip({ seen: true, distance: "close" }), /back/);
  assert.match(missTip({ seen: true, speed: 2.4 }), /Slower/);
  assert.match(missTip({ seen: false }, true), /face/);
  // Events and confidence.
  assert.equal(eventId("gesture", "wave"), "wave");
  assert.equal(eventId("count", "3"), "count:3");
  assert.equal(eventId("count", "0"), null);
  assert.equal(eventId("sign", "custom:abc"), "sign:custom:abc");
  assert.equal(eventId("head", "nod"), "expr:nod");
  assert.equal(eventId("head", "lookLeft"), "head:lookLeft");
  assert.equal(eventId("wink", "wink"), "expr:wink");
  assert.equal(eventId("blink", "x"), null);
  assert.equal(practiceConf("draw", 0.72, {}), 0.72);
  assert.equal(practiceConf("sign", undefined, { signConf: 0.66 }), 0.66);
  assert.ok(practiceConf("gesture", undefined, { signConf: 0 }) > 0);
});

test("guide: every control, how to do it, activity groups, face gestures and the mouse", () => {
  const defs = hubCatalog([{ id: "spock", name: "Spock" }]);
  assert.ok(defs.length > catalog([]).length, "face gestures are added");
  for (const id of FACE_IDS.filter((x) => ["expr:nod", "expr:smile", "expr:wink"].includes(x))) assert.ok(defs.some((d) => d.id === id), id);
  for (const d of defs) assert.ok(howTo(d.id), `how to do ${d.id}`);
  const cfg = fresh();
  const it = (id) => itemOf(cfg, id);
  assert.deepEqual(groupsOf("swipeRight", it("swipeRight")), ["music", "pc", "lessons", "games"]);
  assert.ok(groupsOf("thumbsUp", it("thumbsUp")).includes("companion"));
  assert.ok(groupsOf("count:3", it("count:3")).includes("lessons"));
  // A gesture shows in a group because of what it does now.
  const c2 = setAction(cfg, "sign:peace", "nextWindow");
  assert.deepEqual(groupsOf("sign:peace", itemOf(c2, "sign:peace")), ["pc", "games"]);
  const c3 = setAction(cfg, "sign:rockOn", "mouseMode");
  assert.ok(inGroup(defs, "mouse", (id) => itemOf(c3, id)).some((d) => d.id === "sign:rockOn"));
  assert.ok(inGroup(defs, "music", it).some((d) => d.id === "stop"));
  assert.equal(MOUSE_ROWS.length, 2);
  // The manager's summary still reads the same for the defaults.
  assert.ok(summary(cfg, catalog([])).some((l) => l.startsWith("Open palm: pause or play music")));
});

test("voice changes: make, also, turn off for windows / a context / an action, on and off", async () => {
  const { applyChange } = await import("../../src/lib/camera/hub/voiceApply.ts");
  const { defaultMeanings } = await import("../../src/lib/camera/hub/meanings.ts");
  let cfg = fresh();
  cfg = applyChange(cfg, { op: "set", ids: ["thumbsUp"], a: "pauseMedia" });
  assert.deepEqual(handActions(cfg, "thumbsUp", IDLE), ["pauseMedia"]);
  cfg = applyChange(cfg, { op: "add", ids: ["thumbsUp"], a: "yes" });
  assert.deepEqual(handActions(cfg, "thumbsUp", IDLE), ["pauseMedia", "yes"]);
  // "Turn off swipe for windows": swipe keeps skipping songs, but not slides while presenting.
  let sw = applyChange(fresh(), { op: "drop", ids: ["swipeLeft", "swipeRight"], group: "pc" });
  assert.deepEqual(handActions(sw, "swipeRight", IDLE), ["nextSong"]);
  assert.deepEqual(handActions(sw, "swipeRight", { ...IDLE, gctx: "present" }), []);
  // …and an added window action is unticked too.
  sw = applyChange(toggleAct(fresh(), "swipeRight", "nextWindow", true), { op: "drop", ids: ["swipeRight"], group: "pc" });
  assert.deepEqual(handActions(sw, "swipeRight", IDLE), ["nextSong"]);
  // Nothing of that kind: unchanged (voice says so).
  const w = fresh();
  assert.equal(applyChange(w, { op: "drop", ids: ["wave"], group: "pc" }), w);
  // A context and an action.
  const m = applyChange(fresh(), { op: "drop", ids: ["swipeRight"], when: "music" });
  assert.deepEqual(handActions(m, "swipeRight", { ...IDLE, gctx: "music" }), []);
  assert.deepEqual(handActions(m, "swipeRight", IDLE), ["nextSong"]);
  const a = applyChange(applyChange(fresh(), { op: "add", ids: ["thumbsUp"], a: "yes" }), { op: "drop", ids: ["thumbsUp"], a: "like" });
  assert.deepEqual(handActions(a, "thumbsUp", IDLE), ["yes"]);
  // On / off; setting an action turns an off gesture on.
  const off = applyChange(fresh(), { op: "off", ids: ["wave"] });
  assert.equal(itemOf(off, "wave").on, false);
  assert.equal(itemOf(applyChange(off, { op: "set", ids: ["wave"], a: "wake" }), "wave").on, true);
  assert.deepEqual(defaultMeanings("count:2"), ["say:2"]);
});
