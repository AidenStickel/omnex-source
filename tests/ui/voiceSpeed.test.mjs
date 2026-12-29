// Fast Brain step 1, Task 1: the speed meter (time to first word: median, 90%, by where the answer came from) and
// what the run log keeps. Run: node --test tests/ui/voiceSpeed.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { firstWordMs, percentile, speedLine, speedSummary } from "../../src/lib/voice/v3/speedMeter.ts";
import { Timings, takeSpeechEnd } from "../../src/lib/voice/timing.ts";

test("first word: speech end to the first sound, null when there was none or it came much later", () => {
  assert.equal(firstWordMs({ speechEndAt: 1000, firstAudioAt: 1820 }), 820);
  assert.equal(firstWordMs({ speechEndAt: 1000, firstAudioAt: null }), null);
  assert.equal(firstWordMs({ speechEndAt: 1000, firstAudioAt: 900 }), null);
  assert.equal(firstWordMs({ speechEndAt: 1000, firstAudioAt: 60_000 }), null);
});

test("median and 90%: [400, 800, 1200, 2000, none]", () => {
  const runs = [400, 800, 1200, 2000, null].map((v, i) => ({ firstWordMs: v, via: i < 2 ? "built-in" : i === 2 ? "built-in, several" : "asked" }));
  const s = speedSummary(runs);
  assert.equal(s.n, 4);
  assert.equal(s.p50, 1000);
  assert.ok(s.p90 >= 1650 && s.p90 <= 1800, String(s.p90));
  assert.deepEqual(Object.keys(s.byVia).sort(), ["asked", "built-in"]);
  assert.equal(s.byVia["built-in"].n, 3);
  assert.equal(s.byVia.asked.p50, 2000);
  assert.equal(speedSummary([{ firstWordMs: 500 }]).byVia.answer.n, 1, "no source = an answer");
});

test("percentile and the spoken line", () => {
  assert.equal(percentile([], 0.5), null);
  assert.equal(percentile([700], 0.9), 700);
  assert.match(speedLine(speedSummary([])), /haven't timed/);
  assert.equal(speedLine({ p50: 800, p90: 1400, n: 12, byVia: {} }), "My first word comes 0.8 seconds after you stop talking, and within 1.4 seconds nine times out of ten, over 12 replies.");
});

test("the end of speech is noted once for the reply's first sound", () => {
  let now = 5000;
  const t = new Timings(() => now);
  t.mark("speechEnd");
  now = 5600;
  t.mark("heard");
  assert.equal(takeSpeechEnd(), 5000);
  assert.equal(takeSpeechEnd(), 0, "taken once");
});
