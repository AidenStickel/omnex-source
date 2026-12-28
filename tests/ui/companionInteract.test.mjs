// Companion Part 1d, more interactivity (spec "More interactivity"): the radial menu, file-drop choices, screens,
// comments, the clap / laugh / whistle detectors (synthetic signals), photo file names, hover games, and desk play
// (peeking, climbing, napping, pushing, tag).
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { DROP_CHOICES, HoverTrack, PLAY_RING, POSE_MS, RADIAL, SHY_MS, dropPlan, fileName, photoName, radialLayout, radialPlan } from "../../src/lib/companion/interact.ts";
import { FOLLOW_MS, crossing, landingSpot, nearestScreen, screenAt, screenMove } from "../../src/lib/companion/screens.ts";
import { COMMENT_GAP_MS, commentFor, newComments } from "../../src/lib/companion/comments.ts";
import { SoundSense, clearPitch } from "../../src/lib/companion/micDetect.ts";
import { TAG_REACH, climbPlan, napSpot, peekSpot, pushPick, smallWin, tagStep, tagTarget } from "../../src/lib/companion/deskPlay.ts";

test("radial menu: Talk, Pet, Play, Feed, Hide, Sleep, Settings, and what each does", () => {
  assert.deepEqual(RADIAL.map((i) => i.label), ["Talk", "Mute mic", "Pet", "Play", "Games", "Gestures", "Feed", "Hide", "Sleep", "Settings"]);
  assert.deepEqual(radialPlan("games"), { ring: "games" });
  assert.deepEqual(radialPlan("cg:rps"), { cmd: "camgame", text: "rps" }, "camera games start in the main window");
  assert.deepEqual(radialPlan("talk"), { cmd: "listen" });
  assert.deepEqual(radialPlan("pet"), { tell: { op: "pet" } });
  assert.deepEqual(radialPlan("play"), { ring: "play" });
  assert.deepEqual(radialPlan("feed"), { tell: { op: "snack" } });
  assert.deepEqual(radialPlan("hide"), { tell: { op: "hide" } });
  assert.deepEqual(radialPlan("sleep"), { tell: { op: "sleep" } });
  assert.deepEqual(radialPlan("settings"), { page: "companion" });
  assert.deepEqual(radialPlan("tag"), { tell: { op: "cursorgame", arg: "tag" } });
  assert.deepEqual(radialPlan("toss"), { tell: { op: "toss", arg: "on" } });
  assert.deepEqual(radialPlan("photo"), { tell: { op: "photo" } });
  assert.deepEqual(radialPlan("back"), { ring: "main" });
  assert.deepEqual(radialPlan("nope"), {});
  for (const it of PLAY_RING) assert.ok(Object.keys(radialPlan(it.id)).length, it.id);
  const l = radialLayout(4, 60);
  assert.deepEqual(l[0], { x: 0, y: -60 }, "the first button is at the top");
  assert.deepEqual(l[1], { x: 60, y: 0 }, "clockwise");
  assert.equal(radialLayout(7, 70).length, 7);
});

test("file drop: every choice has a plan; the Library takes offline wikis, other files go to AI Chat", () => {
  assert.deepEqual(DROP_CHOICES.map((c) => c.id), ["summarize", "explain", "convert", "teach", "library"]);
  const p = "C:\\Users\\me\\Documents\\report.pdf";
  assert.equal(fileName(p), "report.pdf");
  assert.equal(fileName("/home/me/notes.txt"), "notes.txt");
  for (const c of ["summarize", "explain", "convert", "teach"]) {
    const d = dropPlan(c, p);
    assert.equal(d.kind, "chat");
    assert.ok(d.prompt.length > 10);
    assert.match(d.say, /report\.pdf/);
  }
  assert.ok(dropPlan("teach", p).deferred, "narrated lessons come later");
  assert.equal(dropPlan("summarize", p).deferred, undefined);
  assert.deepEqual(dropPlan("library", "D:\\wikis\\wikipedia_en_top.zim").kind, "library");
  const other = dropPlan("library", p);
  assert.equal(other.kind, "chat");
  assert.ok(other.deferred);
});

const S3 = [
  { left: 0, top: 0, right: 1920, bottom: 1040 },
  { left: 1920, top: 0, right: 3840, bottom: 1040 },
  { left: -1280, top: 200, right: 0, bottom: 1184 },
];

test("screens: which screen, and where to go in each mode", () => {
  assert.equal(screenAt(S3, 100, 500), 0);
  assert.equal(screenAt(S3, 2000, 10), 1);
  assert.equal(screenAt(S3, -100, 900), 2);
  assert.equal(screenAt(S3, 100, 5000), -1);
  assert.equal(nearestScreen(S3, 500, 1300), 0);
  // follow: walks over after the mouse stays on another screen a while
  assert.equal(screenMove("follow", S3, 0, 1, FOLLOW_MS - 1, -1), null);
  assert.deepEqual(screenMove("follow", S3, 0, 1, FOLLOW_MS, -1), { to: 1, how: "walk" });
  // a screen beside it with a lower floor: still walks over (and hops down the step)
  assert.deepEqual(screenMove("follow", S3, 0, 2, FOLLOW_MS, -1), { to: 2, how: "walk" });
  // all screens: never follows the mouse (it visits other screens on its own)
  assert.equal(screenMove("all", S3, 0, 1, 99999, -1), null);
  // stay: keeps to the picked screen whatever the mouse does
  assert.equal(screenMove("stay", S3, 0, 1, 99999, -1), null, "stay where it is");
  assert.deepEqual(screenMove("stay", S3, 1, 1, 0, 0), { to: 0, how: "jump" });
  assert.equal(screenMove("stay", S3, 0, 1, 99999, 0), null);
  assert.equal(screenMove("follow", [S3[0]], 0, 0, 99999, -1), null, "one screen: nothing to do");
  const c = crossing(S3[0], S3[1], 30);
  assert.ok(c.exitX > 1920 && c.enterX < 1920 && c.walkTo > 1920);
  const back = crossing(S3[0], S3[2], 30);
  assert.ok(back.exitX < 0 && back.enterX > 0 && back.enterY === 1184);
  assert.deepEqual(landingSpot(S3[1], 3830, 30), { x: 3810, y: 1040 });
});

const ctx = (o) => ({ now: 10_000_000, hour: 14, app: "other", appFor: 0, idleSecs: 2, backAfterSecs: 0, media: "none", title: "", ...o });

test("comments: off, local rules, frequency gaps, no repeats, quiet in games", () => {
  assert.equal(commentFor(0, ctx({ app: "coding", appFor: 3_600_000 }), newComments()), "", "off");
  const st = newComments();
  assert.equal(commentFor(2, ctx({ app: "coding", appFor: 3_600_000 }), st), "Long coding session! Time to stretch?");
  assert.equal(commentFor(2, ctx({ now: 10_000_000 + 60_000, hour: 23 }), st), "", "too soon after the last one");
  assert.equal(commentFor(2, ctx({ now: 10_000_000 + COMMENT_GAP_MS[2] + 1, hour: 23 }), st), "It's getting late. Don't forget to sleep!");
  assert.equal(commentFor(3, ctx({ now: 10_000_000 + 2 * COMMENT_GAP_MS[2] + 2, hour: 23 }), st), "", "the same rule doesn't repeat for hours");
  assert.equal(commentFor(3, ctx({ title: "Build succeeded - Visual Studio" }), newComments()), "Build passed! Nice work!");
  assert.equal(commentFor(3, ctx({ title: "cargo: build failed" }), newComments()), "Build failed? You've got this.");
  assert.equal(commentFor(3, ctx({ backAfterSecs: 900 }), newComments()), "Welcome back!");
  assert.equal(commentFor(3, ctx({ app: "game", media: "playing" }), newComments()), "", "quiet in games");
  assert.equal(commentFor(3, ctx(), newComments()), "", "nothing to say");
});

// ---------- synthetic microphone signals (48 kHz) ----------
const R = 48000;
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
function sig(ms, f) {
  const n = Math.round((R * ms) / 1000);
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = f(i / R) + rnd() * 0.001;
  return x;
}
function events(x) {
  const s = new SoundSense();
  const out = [];
  for (let i = 0; i < x.length; i += 2048) {
    const e = s.feed(x.subarray(i, Math.min(x.length, i + 2048)), R);
    if (e) out.push(e);
  }
  return out;
}
const clapAt = (t0) => (t) => (t >= t0 && t < t0 + 0.012 ? rnd() * 0.7 * Math.exp(-(t - t0) / 0.003) : 0);
const voiced = (t) => [1, 2, 3, 4, 5].reduce((s, k) => s + Math.sin(2 * Math.PI * 220 * k * t) / k, 0) * 0.15;

test("clap detector: two sharp claps → one event; one clap, noise or a voice → nothing", () => {
  assert.deepEqual(events(sig(1500, (t) => clapAt(0.4)(t) + clapAt(0.75)(t))), ["clap"]);
  assert.deepEqual(events(sig(1500, clapAt(0.4))), [], "a single clap");
  assert.deepEqual(events(sig(2000, (t) => clapAt(0.2)(t) + clapAt(1.4)(t))), [], "too far apart");
  assert.deepEqual(events(sig(1500, () => rnd() * 0.1)), [], "steady noise");
});

test("whistle detector: a held clear tone → whistle; a short beep or a low voice → nothing", () => {
  assert.deepEqual(events(sig(1000, (t) => (t > 0.2 && t < 0.8 ? 0.2 * Math.sin(2 * Math.PI * 1800 * t) : 0))), ["whistle"]);
  assert.deepEqual(events(sig(1000, (t) => (t > 0.2 && t < 0.3 ? 0.2 * Math.sin(2 * Math.PI * 1800 * t) : 0))), [], "too short");
  assert.deepEqual(events(sig(1500, voiced)), [], "a steady low voice");
  const p = clearPitch(sig(30, (t) => Math.sin(2 * Math.PI * 1000 * t)), R);
  assert.ok(p && Math.abs(p.hz - 1000) < 30 && p.clarity > 0.95, JSON.stringify(p));
});

test("laugh detector: steady voiced ha-ha-ha bursts → laugh", () => {
  const laugh = (t) => {
    const k = Math.floor((t - 0.2) / 0.23);
    const ph = t - 0.2 - k * 0.23;
    return t > 0.2 && k < 6 && ph < 0.11 ? voiced(t) * Math.sin((Math.PI * ph) / 0.11) : 0;
  };
  assert.deepEqual(events(sig(2200, laugh)), ["laugh"]);
  // Irregular bursts (like speech) don't count.
  const starts = [0.2, 0.33, 0.75, 0.85, 1.4];
  const talk = (t) => (starts.some((s) => t >= s && t < s + 0.08) ? voiced(t) : 0);
  assert.deepEqual(events(sig(2000, talk)), []);
});

test("photo mode: the file name has the character and the local time", () => {
  const d = new Date(2026, 11, 26, 15, 30, 7);
  assert.equal(photoName("CRT Bot", d, "png"), "CRT-Bot-2026-12-26-15-30-07.png");
  assert.equal(photoName("", d, "gif"), "Companion-2026-12-26-15-30-07.gif");
  assert.match(photoName("Pip!", d, "png"), /^Pip-2026/);
});

test("hover: ticklish on a fast wiggle, a pose when held still, shy when hovered long", () => {
  const h = new HoverTrack();
  assert.equal(h.feed(true, 100, 100, 0), null);
  let got = null;
  for (let i = 1; i <= 8 && !got; i++) got = h.feed(true, 100 + (i % 2 ? 12 : 0), 100, i * 60);
  assert.equal(got, "tickle");
  const s = new HoverTrack();
  s.feed(true, 50, 50, 0);
  assert.equal(s.feed(true, 50, 50, POSE_MS - 10), null);
  assert.equal(s.feed(true, 51, 50, POSE_MS + 10), "pose");
  assert.equal(s.feed(true, 51, 50, POSE_MS + 500), null, "once per hover");
  const y = new HoverTrack();
  y.feed(true, 0, 0, 0);
  let ev = null;
  for (let t = 200; t <= SHY_MS + 200 && ev !== "shy"; t += 200) ev = y.feed(true, (t / 200) % 3 ? 5 : 0, 0, t);
  assert.equal(ev, "shy");
  assert.equal(y.feed(false, 0, 0, SHY_MS + 400), null);
  assert.equal(y.feed(true, 0, 0, SHY_MS + 500), null, "leaving starts over");
});

const AREA = { left: 0, top: 0, right: 1920, bottom: 1040 };
const W = (o) => ({ id: 1, x: 400, y: 200, w: 800, h: 840, focused: false, ...o });

test("peeking: half behind a window side that reaches the floor, else from the screen's edge", () => {
  const p = peekSpot([W()], AREA, 20, () => 0, 0.5);
  assert.equal(p.x, 400 - 20 + 20, "half of its width shows left of the window");
  assert.equal(p.y, 1040);
  assert.deepEqual(p.mask, { x: 400, y: 200, w: 800, h: 840 });
  assert.equal(p.facing, -1);
  const r = peekSpot([W()], AREA, 20, () => 0.99, 0.5);
  assert.equal(r.x, 1200, "or right of it");
  const edge = peekSpot([W({ x: 0, w: 1920 })], AREA, 20, () => 0.1, 0.5);
  assert.equal(edge.x, 0, "maximized windows: from the screen's left edge");
  assert.ok(edge.mask.x + edge.mask.w <= 0);
  const hidden = peekSpot([W()], AREA, 20, () => 0, 0.75);
  assert.ok(hidden.x > p.x, "hiding shows less");
});

test("climbing, napping and pushing windows", () => {
  const edges = [{ x0: 400, x1: 1200, y: 200 }];
  const c = climbPlan([W()], edges, AREA, 20, 60, () => 0);
  assert.deepEqual({ side: c.side, x: c.x, fromY: c.fromY, toY: c.toY, sitX: c.sitX }, { side: -1, x: 382, fromY: 1040, toY: 200, sitX: 426 });
  assert.equal(climbPlan([W({ y: 10 })], [{ x0: 400, x1: 1200, y: 10 }], AREA, 20, 60, () => 0), null, "no room above it");
  assert.equal(climbPlan([W()], [], AREA, 20, 60, () => 0), null, "its top edge is covered");
  assert.equal(napSpot([W()], edges, 20), null, "no window in use");
  assert.deepEqual(napSpot([W({ focused: true })], edges, 20), { x: 1174, y: 200, edge: edges[0] });
  const small = { id: 7, x: 300, y: 500, w: 500, h: 400, focused: true };
  assert.ok(smallWin(small));
  assert.ok(!smallWin(W()), "a big window isn't pushed");
  assert.equal(pushPick([small], 400, 500, 1, true, () => 0), null, "never the window you're typing in");
  assert.deepEqual(pushPick([small], 400, 500, 1, false, () => 0), { id: 7, dx: 2 });
  assert.deepEqual(pushPick([{ ...small, focused: false }], 400, 500, -1, true, () => 0.99), { id: 7, dx: -5 });
  assert.equal(pushPick([small], 400, 700, 1, false, () => 0), null, "only the one under its feet");
});

test("tag: it chases, tags you, runs away until you touch it", () => {
  assert.deepEqual(tagStep("chase", TAG_REACH + 50, false, 0), { st: "chase", line: "" });
  assert.deepEqual(tagStep("chase", TAG_REACH - 1, false, 0), { st: "flee", line: "Tag! You're it!" });
  assert.deepEqual(tagStep("flee", 300, true, 1000), { st: "chase", line: "You got me! Now I'm it!" });
  assert.equal(tagStep("flee", 300, false, 13000).st, "chase", "too slow: it comes back for you");
  assert.equal(tagTarget("chase", 500, 900, AREA, 20), 900);
  assert.equal(tagTarget("flee", 500, 400, AREA, 20), 760, "away from the mouse");
  assert.equal(tagTarget("flee", 1890, 1800, AREA, 20), 1500, "cornered: dashes past the mouse");
});
