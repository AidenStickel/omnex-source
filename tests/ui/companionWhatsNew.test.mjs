// The companion's What's New tour (Part 1b): items from the newest changelog entry, each with the page and the
// element to point at when a tour step fits, any release by version, and the moves (next, back, skip, later,
// tell me more, repeat). Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { CHANGELOG } from "../../src/lib/changelog.ts";
import { WHATS_NEW_TOUR } from "../../src/lib/tour.ts";
import { COMPANION_TOUR } from "../../src/lib/companion/tourSteps.ts";
import { moveTour, releaseFor, stepFor, tourItems } from "../../src/lib/companion/whatsNew.ts";

const STEPS = [...COMPANION_TOUR, ...WHATS_NEW_TOUR];

test("the newest release is the Companion, and its items point at real places", () => {
  const note = CHANGELOG[0];
  assert.equal(note.title, "Companion");
  const items = tourItems(note, STEPS);
  assert.equal(items.length, note.highlights.length + 1);
  assert.match(items[0].say, /Companion\. There are 7 new things\. Say next/);
  const pointed = items.slice(1).filter((i) => i.target);
  assert.ok(pointed.length >= 5, `only ${pointed.length} items have a target`);
  for (const i of items.slice(1)) {
    assert.ok(i.say.length > 10 && i.say.length < 200, i.say);
    assert.ok(i.more.length > 0);
    if (i.target) assert.equal(i.page, "companion");
  }
  assert.equal(items[1].target, '[aria-label="Companion on"]');
});

test("a step fits only with two shared words; pages without a target still open", () => {
  assert.equal(stepFor("Timers, modes and routines: a sign", STEPS)?.id, "wn-cmp-modes");
  assert.equal(stepFor("Something unrelated entirely", STEPS), null);
  assert.equal(stepFor("Restore a backup from inside Omnex", WHATS_NEW_TOUR)?.id, "wn-512-backups");
});

test("older releases by version", () => {
  assert.equal(releaseFor("5.11", CHANGELOG)?.version, "5.11.0");
  assert.equal(releaseFor("5.11.1", CHANGELOG)?.version, "5.11.1");
  assert.equal(releaseFor("5.12.0", CHANGELOG)?.version, "5.12.0");
  assert.equal(releaseFor("5 12", CHANGELOG)?.version, "5.12.0");
  assert.equal(releaseFor("9.9", CHANGELOG), null);
  assert.equal(releaseFor("5", CHANGELOG), null);
});

test("moves: next, back at the start, skip, more, repeat, later and the end", () => {
  const items = tourItems(CHANGELOG[0], STEPS);
  let r = moveTour(0, items, "next");
  assert.deepEqual([r.i, r.done, r.point], [1, false, true]);
  assert.equal(r.say, items[1].say);
  r = moveTour(1, items, "more");
  assert.deepEqual([r.i, r.say, r.point], [1, items[1].more, false]);
  r = moveTour(1, items, "repeat");
  assert.equal(r.say, items[1].say);
  r = moveTour(0, items, "back");
  assert.match(r.say, /first one/);
  assert.equal(moveTour(3, items, "back").i, 2);
  assert.equal(moveTour(2, items, "skip").i, 3);
  r = moveTour(4, items, "later");
  assert.deepEqual([r.i, r.done], [4, true]);
  assert.match(r.say, /pick up from here/);
  r = moveTour(items.length - 1, items, "next");
  assert.ok(r.done);
  assert.match(r.say, /everything new/);
});
