// Voice Studio: delivery (emotion tags, per-line sliders, direction notes, Automatic), takes and their
// auto-checks, and the batch queue with pause and resume. Fakes only. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_LINE, EMOTION_TAGS, applyDirection, autoDelivery, clampLine, insertTag, prepareText } from "../../src/lib/voice/studio/delivery.ts";
import { checkTake, expectedSeconds, nextTakeStep, parseGate, pickBest, DEFAULT_TAKES } from "../../src/lib/voice/studio/takes.ts";
import { cancelQueue, finishItem, newQueue, nextItem, pauseQueue, progress, progressBar, restoreQueue, resumeQueue, startQueue } from "../../src/lib/voice/studio/queue.ts";

test("the emotion tag picker inserts Orpheus tags with spaces around them", () => {
  assert.deepEqual(EMOTION_TAGS, ["<laugh>", "<chuckle>", "<sigh>", "<cough>", "<sniffle>", "<groan>", "<yawn>", "<gasp>"]);
  const r = insertTag("Well that was fun", "<laugh>", 4);
  assert.equal(r.text, "Well <laugh> that was fun");
  assert.equal(r.cursor, "Well <laugh> ".length);
  assert.equal(insertTag("", "<sigh>", 0).text, "<sigh>");
  assert.equal(insertTag("Hi", "<bogus>", 2).text, "Hi", "only known tags");
});

test("tags reach Orpheus only; other engines get clean text", () => {
  const t = "Ha! <laugh> That's *rolls eyes* rich. <whatever>";
  assert.equal(prepareText(t, "orpheus"), "Ha! <laugh> That's rich.");
  assert.equal(prepareText(t, "kokoro"), "Ha! That's rich.");
  assert.equal(prepareText(t, "chatterbox"), "Ha! That's rich.");
  assert.equal(prepareText(t, "elevenlabs"), "Ha! That's rich.");
});

test("per-line sliders stay in range", () => {
  const s = clampLine({ speed: 3, pitch: -20, energy: 2, pauseBefore: -1, pauseAfter: 9 });
  assert.deepEqual(s, { speed: 1.3, pitch: -6, energy: 1, pauseBefore: 0, pauseAfter: 2 });
  assert.deepEqual(clampLine({}), DEFAULT_LINE);
});

test("direction notes become tags, settings and things to check", () => {
  const a = applyDirection("Get out of my shop!", "angry, shouting", DEFAULT_LINE);
  assert.ok(a.settings.energy >= 0.85);
  assert.equal(a.expect.loudness, "loud");
  const w = applyDirection("They can hear us.", "whispering", DEFAULT_LINE);
  assert.equal(w.expect.loudness, "quiet");
  assert.ok(w.settings.energy <= 0.2);
  const l = applyDirection("You fell for it.", "laughing", DEFAULT_LINE);
  assert.ok(l.text.startsWith("<laugh>"), l.text);
  const t = applyDirection("Is it morning already?", "tired, slowly", DEFAULT_LINE);
  assert.ok(t.text.includes("<yawn>"));
  assert.equal(t.expect.pace, "slow");
  assert.ok(t.settings.speed < 1);
  const s = applyDirection("What was that?", "surprised", DEFAULT_LINE);
  assert.ok(s.text.startsWith("<gasp>"));
  // An unknown note changes nothing and says so.
  const u = applyDirection("Hello.", "purple", DEFAULT_LINE);
  assert.equal(u.text, "Hello.");
  assert.deepEqual(u.matched, []);
  // A tag already in the line isn't added twice.
  assert.equal(applyDirection("<laugh> Nice.", "laughing", DEFAULT_LINE).text, "<laugh> Nice.");
});

test("Automatic picks a natural delivery from the text itself", () => {
  const a = autoDelivery("Hahaha, you actually did it!");
  assert.ok(a.text.includes("<laugh>"), a.text);
  assert.ok(a.settings.energy > DEFAULT_LINE.energy);
  const b = autoDelivery("*sigh* Fine... I'll do it.");
  assert.ok(b.text.startsWith("<sigh>"), b.text);
  assert.ok(b.settings.speed < 1);
  const c = autoDelivery("STOP RIGHT THERE!");
  assert.equal(c.expect.loudness, "loud");
  const d = autoDelivery("The meeting is at noon.");
  assert.equal(d.text, "The meeting is at noon.");
  assert.deepEqual(d.reasons, []);
});

const good = { seconds: 2.4, meanDb: -18, peakDb: -2, silenceRatio: 0.15, clipped: 0 };
const line = { text: "Welcome to my humble shop, traveler.", settings: DEFAULT_LINE, expect: {} };

test("expected length follows word count, speed and pauses", () => {
  const e = expectedSeconds("one two three four five six seven eight nine ten", { ...DEFAULT_LINE, pauseAfter: 0 });
  assert.ok(e > 3 && e < 5, String(e));
  assert.ok(expectedSeconds("one two three four five six seven eight nine ten", { ...DEFAULT_LINE, speed: 1.3, pauseAfter: 0 }) < e);
  assert.ok(expectedSeconds("<laugh> hi", DEFAULT_LINE) >= expectedSeconds("hi", DEFAULT_LINE));
});

test("auto-check passes a normal take and names each problem in a bad one", () => {
  assert.equal(checkTake(good, line).ok, true);
  const cut = checkTake({ ...good, seconds: 0.5 }, line);
  assert.equal(cut.ok, false);
  assert.ok(cut.reasons.some((r) => /short|cut/i.test(r)));
  assert.ok(checkTake({ ...good, seconds: 9 }, line).reasons.some((r) => /long|slow/i.test(r)));
  assert.ok(checkTake({ ...good, meanDb: -40 }, line).reasons.some((r) => /quiet|whisper/i.test(r)));
  assert.ok(checkTake({ ...good, silenceRatio: 0.7 }, line).reasons.some((r) => /silence/i.test(r)));
  assert.ok(checkTake({ ...good, clipped: 0.01, peakDb: 0 }, line).reasons.some((r) => /distort|clip/i.test(r)));
  assert.ok(checkTake({ ...good, gateOk: false }, line).reasons.some((r) => /voice check/i.test(r)));
  assert.ok(checkTake(good, line).score > checkTake({ ...good, silenceRatio: 0.45 }, line).score);
});

test("takes are judged against the direction: whispering must be quiet, shouting loud", () => {
  const whisper = { ...line, expect: { loudness: "quiet" } };
  assert.equal(checkTake({ ...good, meanDb: -32 }, whisper).ok, true, "quiet is fine when asked for");
  assert.ok(checkTake({ ...good, meanDb: -14 }, whisper).reasons.some((r) => /quiet enough/i.test(r)));
  const shout = { ...line, expect: { loudness: "loud" } };
  assert.ok(checkTake({ ...good, meanDb: -26 }, shout).reasons.some((r) => /loud enough/i.test(r)));
  const slow = { ...line, expect: { pace: "slow" } };
  assert.ok(checkTake({ ...good, seconds: 1.4 }, slow).reasons.some((r) => /slow enough/i.test(r)));
});

test("the Orpheus voice check headers are read safely", () => {
  assert.deepEqual(parseGate('[{"attempt":1,"ok":false},{"attempt":2,"ok":true}]', "2"), { ok: true, attempts: 2 });
  assert.deepEqual(parseGate('[{"attempt":1,"ok":false}]', "1"), { ok: false, attempts: 1 });
  assert.deepEqual(parseGate("not json", null), { ok: null, attempts: 1 });
  assert.deepEqual(parseGate("[]", "3"), { ok: null, attempts: 3 });
});

test("several takes, I pick: makes 3 by default; one best take: retries until a take passes", () => {
  assert.equal(DEFAULT_TAKES.count, 3);
  const pass = { ok: true, score: 90 }, fail = { ok: false, score: 40 };
  assert.equal(nextTakeStep("pick", [], DEFAULT_TAKES), "generate");
  assert.equal(nextTakeStep("pick", [pass, fail], DEFAULT_TAKES), "generate");
  assert.equal(nextTakeStep("pick", [pass, fail, fail], DEFAULT_TAKES), "done");
  assert.equal(nextTakeStep("best", [fail], DEFAULT_TAKES), "generate");
  assert.equal(nextTakeStep("best", [fail, pass], DEFAULT_TAKES), "done");
  assert.equal(nextTakeStep("best", [fail, fail, fail, fail], DEFAULT_TAKES), "done", "stops after the try limit");
});

test("the best take is the highest-scoring one that passed, else the highest score", () => {
  const takes = [{ id: "a", check: { ok: false, score: 95 } }, { id: "b", check: { ok: true, score: 70 } }, { id: "c", check: { ok: true, score: 80 } }];
  assert.equal(pickBest(takes)?.id, "c");
  assert.equal(pickBest([{ id: "x", check: { ok: false, score: 10 } }, { id: "y", check: { ok: false, score: 30 } }])?.id, "y");
  assert.equal(pickBest([]), null);
});

test("batch queue: runs in order, pauses after the current line, resumes, and shows progress and time left", () => {
  let q = newQueue(["l1", "l2", "l3", "l4"]);
  assert.equal(q.state, "idle");
  assert.equal(nextItem(q)[1], null, "nothing runs before Start");
  q = startQueue(q);
  let item;
  [q, item] = nextItem(q);
  assert.equal(item, "l1");
  q = pauseQueue(q);
  assert.equal(q.state, "pausing", "the line being made finishes first");
  assert.equal(nextItem(q)[1], null);
  q = finishItem(q, "l1", true, 10);
  assert.equal(q.state, "paused");
  q = resumeQueue(q);
  [q, item] = nextItem(q);
  assert.equal(item, "l2");
  q = finishItem(q, "l2", false, 20);
  const p = progress(q);
  assert.equal(p.done, 1);
  assert.equal(p.failed, 1);
  assert.equal(p.total, 4);
  assert.equal(p.pct, 50);
  assert.equal(p.etaSeconds, 30, "two left at the 15 s average");
  assert.match(progressBar(q, 10), /^\[#####-----\] 50% · 2 of 4 · about 30 s left$/);
  [q, item] = nextItem(q);
  q = finishItem(q, item, true, 15);
  [q, item] = nextItem(q);
  q = finishItem(q, item, true, 15);
  assert.equal(q.state, "done");
  assert.equal(nextItem(q)[1], null);
});

test("batch queue: cancel skips the rest; a queue saved mid-run comes back paused", () => {
  let q = startQueue(newQueue(["a", "b", "c"]));
  [q] = nextItem(q);
  const saved = JSON.parse(JSON.stringify(q));
  const back = restoreQueue(saved);
  assert.equal(back.state, "paused");
  assert.equal(back.items.find((i) => i.lineId === "a").status, "waiting", "the interrupted line runs again");
  q = cancelQueue(q);
  assert.equal(q.state, "stopped");
  assert.deepEqual(q.items.map((i) => i.status), ["running", "skipped", "skipped"]);
  q = finishItem(q, "a", true, 5);
  assert.equal(q.state, "stopped");
  // Retrying failed lines puts them back in line.
  assert.equal(newQueue([]).state, "done");
});
