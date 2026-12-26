// Camera: more than one person, pure logic (no camera): the setting, main-user selection (closest and centered,
// steady), whose hands count, the guest-mode trigger, the face-recognition math (match, honest setup scores,
// telling people apart) and guest manners for CRT Bot's talking. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { decodePeople, DEFAULT_PEOPLE, needsFaces } from "../../src/lib/camera/people/peopleCfg.ts";
import { bestFace, countPeople, GuestWatch, mainHands, mainScore, MainUser, ownerOf } from "../../src/lib/camera/people/mainUser.ts";
import { compact, cosine, cropOf, match, personId, personScore, quality, separation, unit, verdict } from "../../src/lib/camera/people/faceMath.ts";
import { chatterAloud, commentsAt, guestTalk, setGuestTalk } from "../../src/lib/companion/talk.ts";
import { synthHand, seeded } from "../../src/lib/camera/track/synthHand.ts";

const face = (cx, cy, w, score = 0.9) => ({ x: cx - w / 2, y: cy - w / 2, w, h: w, score });
const hand = (cx, cy, scale = 0.15) => synthHand({ curl: [0, 0, 0, 0], thumb: "out", cx, cy, scale }).image;

test("setting: main user lock by default, four choices", () => {
  assert.deepEqual(decodePeople({}), DEFAULT_PEOPLE);
  assert.equal(DEFAULT_PEOPLE.mode, "lock");
  assert.equal(decodePeople({ "camera.people.mode": "guest", "camera.people.guestBot": "quiet", "camera.people.greetName": "0" }).mode, "guest");
  assert.equal(decodePeople({ "camera.people.mode": "nobody" }).mode, "lock");
  assert.equal(decodePeople({ "camera.people.greetName": "0" }).greetName, false);
  assert.equal(needsFaces("anyone"), false);
  assert.equal(needsFaces("lock"), true);
});

test("main user: the closest and most centered face; tiny or unsure faces aren't people", () => {
  const close = face(0.5, 0.5, 0.25);
  const side = face(0.9, 0.5, 0.25);
  const far = face(0.5, 0.5, 0.1);
  assert.ok(mainScore(close) > mainScore(side), "centered beats the edge at the same size");
  assert.ok(mainScore(close) > mainScore(far), "closer beats farther");
  assert.equal(bestFace([far, side, close]), 2);
  assert.equal(countPeople([close, face(0.2, 0.2, 0.03), face(0.7, 0.4, 0.2, 0.3)]), 1, "a tiny face and an unsure one don't count");
  assert.equal(bestFace([]), -1);
});

test("main user stays steady: a rival takes over only when clearly better for a second", () => {
  const m = new MainUser();
  const me = face(0.45, 0.5, 0.22);
  assert.equal(m.update([me], 0), me);
  // Someone a bit bigger walks behind: not enough to switch.
  const rival = face(0.7, 0.45, 0.24);
  assert.equal(m.update([face(0.46, 0.5, 0.22), rival], 100).w, 0.22);
  // Clearly bigger and centered (someone leaning right in): switches only after a second.
  assert.equal(m.update([face(0.46, 0.5, 0.22), face(0.6, 0.48, 0.45)], 200).w, 0.22);
  assert.equal(m.update([face(0.46, 0.5, 0.22), face(0.6, 0.48, 0.45)], 700).w, 0.22);
  assert.equal(m.update([face(0.46, 0.5, 0.22), face(0.6, 0.48, 0.45)], 1300).w, 0.45);
  // Gone for a moment: kept; gone long: dropped.
  assert.ok(m.update([], 1500));
  assert.equal(m.update([], 4000), null);
});

test("whose hands count: hands near the main face; without faces, the biggest centered hand", () => {
  const me = face(0.35, 0.4, 0.2);
  const guest = face(0.8, 0.4, 0.15);
  const mine = hand(0.3, 0.75);
  const theirs = hand(0.82, 0.75);
  assert.equal(ownerOf(mine, [me, guest]), 0);
  assert.equal(ownerOf(theirs, [me, guest]), 1);
  assert.deepEqual(mainHands([theirs, mine], me, [me, guest]), [mine]);
  assert.deepEqual(mainHands([theirs, mine], me, [me]).length, 2, "one person in view: every hand is theirs");
  // No faces found: the big centered hand counts; a small far one doesn't.
  const big = hand(0.5, 0.55, 0.2);
  const small = hand(0.9, 0.3, 0.07);
  assert.deepEqual(mainHands([small, big], null, []), [big]);
  assert.deepEqual(mainHands([], me, [me]), []);
});

test("guest mode: two people for 2 s turns it on; under two for 8 s turns it off", () => {
  const g = new GuestWatch(2000, 8000);
  assert.equal(g.update(1, 0), null);
  assert.equal(g.update(2, 100), null);
  assert.equal(g.update(1, 900), null, "a glance doesn't count");
  assert.equal(g.update(2, 1000), null);
  assert.equal(g.update(2, 3100), "arrive");
  assert.equal(g.guest, true);
  assert.equal(g.update(1, 4000), null);
  assert.equal(g.update(2, 6000), null, "back in view resets the leaving clock");
  assert.equal(g.update(1, 7000), null);
  assert.equal(g.update(1, 15100), "leave");
  assert.equal(g.guest, false);
});

/** Synthetic embeddings: a person is a direction plus noise. */
function person(seed, n, noise = 0.4, dim = 64) {
  const rnd = seeded(seed);
  const base = Array.from({ length: dim }, () => rnd() - 0.5);
  return Array.from({ length: n }, () => unit(base.map((v) => v + (rnd() - 0.5) * noise)));
}

test("face math: same person scores high, others low; the bar comes from the setup pictures", () => {
  assert.ok(Math.abs(cosine([1, 0], [1, 0]) - 1) < 1e-9);
  assert.equal(cosine([1, 0], [0, 1]), 0);
  assert.equal(cosine([], [1]), 0);
  const me = person(1, 15);
  const sam = person(2, 15);
  const q = quality(me);
  assert.ok(q.same > 0.8 && q.same < 0.97, `same ${q.same}`);
  assert.ok(q.threshold <= q.low && q.threshold >= 0.5);
  assert.ok(q.selfPass >= 0.8);
  assert.equal(quality([me[0]]), null, "one picture can't be measured");
  assert.match(verdict(q), /Good|Fair/);
  assert.match(verdict(null), /more pictures/);
  const people = [
    { id: "me", name: "Me", embeds: me.slice(0, 12), threshold: q.threshold, at: 0 },
    { id: "sam", name: "Sam", embeds: sam.slice(0, 12), threshold: quality(sam).threshold, at: 0 },
  ];
  assert.equal(match(me[13], people).best?.id, "me");
  assert.equal(match(sam[14], people).best?.id, "sam");
  const stranger = person(3, 1)[0];
  assert.equal(match(stranger, people).best, null, "a stranger isn't anyone");
  assert.ok(personScore(me[13], people[0].embeds) > personScore(me[13], people[1].embeds));
  const sep = separation(people);
  assert.ok(sep.apart > 0.95 && sep.cross < 0.5, JSON.stringify(sep));
  assert.equal(separation(people.slice(0, 1)), null, "can't measure telling apart with one person");
  // Strict raises the bar.
  const borderline = unit(me[0].map((v, i) => v + (i % 2 ? 0.08 : -0.08)));
  const easy = match(borderline, people, -0.2).best;
  const strict = match(borderline, people, 0.2).best;
  assert.ok(easy && !strict);
});

test("face helpers: crop, compact storage, ids", () => {
  const c = cropOf({ x: 0.4, y: 0.3, w: 0.2, h: 0.2 });
  assert.ok(c.left < 0.4 && c.right > 0.6 && c.top < 0.3 && c.bottom > 0.5);
  assert.deepEqual(cropOf({ x: 0.95, y: -0.02, w: 0.1, h: 0.1 }).right, 1, "kept inside the picture");
  assert.equal(cropOf({ x: 0.5, y: 0.5, w: 0.01, h: 0.01 }), null, "too small");
  assert.deepEqual(compact([0.123456, -0.98766]), [0.1235, -0.9877]);
  assert.equal(personId("Sam Smith!", []), "sam-smith");
  assert.equal(personId("Sam", ["sam", "sam-2"]), "sam-3");
  assert.equal(personId("!!!", []), "person");
});

test("guest manners: polite keeps his own lines in the bubble and comments rarely; quiet stops them", () => {
  setGuestTalk("");
  assert.equal(chatterAloud(2), true);
  assert.equal(commentsAt(3, 2), 3);
  setGuestTalk("polite");
  assert.equal(guestTalk(), "polite");
  assert.equal(chatterAloud(2), false);
  assert.equal(commentsAt(3, 3), 1);
  assert.equal(commentsAt(0, 3), 0);
  setGuestTalk("quiet");
  assert.equal(commentsAt(2, 2), 0);
  setGuestTalk("bogus");
  assert.equal(guestTalk(), "");
  assert.equal(chatterAloud(2), true);
});
