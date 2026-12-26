// Companion desktop life and screen awareness (owner's answers 4 and 6, 2026-12-26): which windows he climbs,
// riding a dragged window, where a fall lands and that it never bounces, monitor layout and work areas, follow-me
// rules, app-kind classification (with your own list and the never list), reaction rate limits, the help-on-ask
// privacy rules (no screenshot unless "Reactions + help on ask"), and the voice phrases. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { climbable, coveredAt, fallStep, fallTarget, hardLanding, perchSpot, rideStep, stepOffX, topEdges } from "../../src/lib/companion/perchMath.ts";
import { crossHow, followScreen, hopY, screenMove, touching, visitPick } from "../../src/lib/companion/screens.ts";
import { appKind, exeName, formatAppMap, parseAppMap, parseNever } from "../../src/lib/companion/appKinds.ts";
import { appReaction, newAware, reactGapMs, videoNap } from "../../src/lib/companion/appReact.ts";
import { helpAllowed, helpQuestion, planDesktop, screenFlags, screenWins } from "../../src/lib/companion/screenHelp.ts";
import { COMPANION_DEFAULTS, decodeCompanion } from "../../src/lib/companion/settings.ts";
import { setTuneValues, tune } from "../../src/lib/companion/tune.ts";
import { matchCommand } from "../../src/lib/voice/commands.ts";
import { installCompanion } from "../../src/lib/voice/companionCommands.ts";
import { installCameraVoice } from "../../src/lib/voice/cameraCommands.ts";

const area = { left: 0, top: 0, right: 1920, bottom: 1040 };
const W = (id, x, y, w, h, focused = false) => ({ id, x, y, w, h, focused });

// ---------- settings ----------

test("settings: the owner's defaults, and old or bad values fall back", () => {
  assert.equal(COMPANION_DEFAULTS.climbOn, "active", "climbs the window you use");
  assert.equal(COMPANION_DEFAULTS.screens, "follow", "follow me");
  assert.equal(COMPANION_DEFAULTS.screenAware, "help", "reactions + help on ask");
  assert.equal(COMPANION_DEFAULTS.screenScope, "window");
  const s = decodeCompanion({ "companion.screens": "jump", "companion.climbOn": "always", "companion.screenAware": "spy", "companion.appMap": "obs64 = video" });
  assert.equal(s.screens, "follow", "the removed jump mode loads as follow me");
  assert.equal(s.climbOn, "active");
  assert.equal(s.screenAware, "help");
  assert.equal(s.appMap, "obs64 = video");
  assert.equal(decodeCompanion({ "companion.screens": "all", "companion.climbOn": "any", "companion.screenAware": "off" }).screens, "all");
});

// ---------- windows: which, riding, falling ----------

test("climb on windows: off climbs nothing, active only the window you use, any every window", () => {
  const wins = [W(1, 100, 200, 800, 600, true), W(2, 1000, 300, 600, 500)];
  assert.deepEqual(climbable(wins, "off"), []);
  assert.deepEqual(climbable(wins, "active").map((w) => w.id), [1]);
  assert.deepEqual(climbable(wins, "any").map((w) => w.id), [1, 2]);
});

test("window tops: a window in front cuts the one behind, like the Rust edges", () => {
  const front = W(1, 400, 100, 200, 300);
  const back = W(2, 100, 200, 800, 600);
  const e = topEdges([front, back]);
  assert.deepEqual(e.filter((x) => x.id === 2).map((x) => [x.x0, x.x1]), [[100, 400], [600, 900]]);
  assert.deepEqual(e.find((x) => x.id === 1), { x0: 400, x1: 600, y: 100, id: 1 });
  assert.equal(coveredAt([front, back], 2, 500, 202), true, "his feet on the back window are under the front one");
  assert.equal(coveredAt([front, back], 2, 200, 202), false);
  assert.equal(coveredAt([front, back], 1, 500, 102), false, "nothing is in front of the front window");
});

test("riding: his foot keeps its place on the title bar exactly as the window is dragged (no lag, no jitter)", () => {
  const ride = { id: 7, offX: 150 };
  const wins = [W(7, 300, 400, 700, 500, true)];
  let last = null;
  for (let k = 0; k < 60; k++) {
    // A drag: the window moves a different amount every frame.
    const rect = { x: 300 + k * 13 - (k % 3) * 4, y: 400 - k * 2, w: 700, h: 500 };
    const out = rideStep(ride, rect, wins, area, 40, 90);
    assert.deepEqual(out, { x: rect.x + 150, y: rect.y }, `frame ${k}`);
    if (last) assert.equal(out.x - last.x, rect.x - (300 + (k - 1) * 13 - ((k - 1) % 3) * 4), "moves exactly with the window");
    last = out;
  }
  // The window shrinks under him: he stays on it.
  assert.deepEqual(rideStep(ride, { x: 300, y: 400, w: 160, h: 300 }, wins, area, 40, 90), { x: 420, y: 400 });
});

test("riding: closed, minimized, too narrow, off the top of the screen or covered means he falls", () => {
  const ride = { id: 7, offX: 150 };
  const wins = [W(7, 300, 400, 700, 500, true)];
  assert.deepEqual(rideStep(ride, null, wins, area, 40, 90), { fall: "gone" }, "closed or minimized");
  assert.deepEqual(rideStep(ride, { x: 300, y: 400, w: 70, h: 500 }, wins, area, 40, 90), { fall: "narrow" });
  assert.deepEqual(rideStep(ride, { x: 0, y: 0, w: 1920, h: 1040 }, wins, area, 40, 90), { fall: "offscreen" }, "maximized: no room above the title bar");
  const cover = [W(9, 200, 300, 600, 400), ...wins];
  assert.deepEqual(rideStep(ride, { x: 300, y: 400, w: 700, h: 500 }, cover, area, 40, 90), { fall: "covered" });
});

test("falling: lands on the highest allowed window top below him, else the taskbar; never the window he left", () => {
  const wins = [W(1, 100, 300, 600, 400, true), W(2, 50, 600, 900, 300)];
  assert.deepEqual(fallTarget(400, 100, wins, "any", 1040, 40), { y: 300, id: 1 });
  assert.deepEqual(fallTarget(400, 100, wins, "any", 1040, 40, 1), { y: 600, id: 2 }, "skips the closed window");
  assert.deepEqual(fallTarget(400, 100, wins, "active", 1040, 40, 1), { y: 1040, id: null }, "active only: the taskbar");
  assert.deepEqual(fallTarget(400, 100, wins, "off", 1040, 40), { y: 1040, id: null });
  assert.deepEqual(fallTarget(1500, 100, wins, "any", 1040, 40), { y: 1040, id: null }, "nothing under him");
  assert.deepEqual(fallTarget(800, 320, wins, "any", 1040, 40), { y: 600, id: 2 }, "only surfaces below him");
  assert.deepEqual(fallTarget(400, 320, wins, "any", 1040, 40), { y: 1040, id: null }, "a window top hidden behind another doesn't count");
});

test("falling is soft: it speeds up to a top speed, then stops dead on the surface (no bounce)", () => {
  setTuneValues({});
  const f = { y: 200, vy: 0, fromY: 200 };
  let steps = 0;
  let maxV = 0;
  const ys = [];
  while (!fallStep(f, 1 / 60, 1040) && steps < 1000) {
    steps++;
    maxV = Math.max(maxV, f.vy);
    ys.push(f.y);
  }
  assert.equal(f.y, 1040);
  assert.equal(f.vy, 0, "stopped");
  assert.ok(maxV <= tune("desk.fallMaxSpeed") + 1e-9, "capped");
  for (let i = 1; i < ys.length; i++) assert.ok(ys[i] >= ys[i - 1], "only ever goes down");
  for (let i = 0; i < 30; i++) assert.equal(fallStep(f, 1 / 60, 1040), true, "stays landed");
  assert.equal(f.y, 1040);
  assert.equal(hardLanding(200, 1040), true);
  assert.equal(hardLanding(1000, 1040), false, "a short drop just lands");
});

test("climbing down steps off the nearer side, or the other one at the screen's edge; popping up needs headroom", () => {
  assert.equal(stepOffX({ x: 300, y: 400, w: 700, h: 500 }, 350, 40, area), 258);
  assert.equal(stepOffX({ x: 300, y: 400, w: 700, h: 500 }, 950, 40, area), 1042);
  assert.equal(stepOffX({ x: 10, y: 400, w: 700, h: 500 }, 60, 40, area), 752, "no room on the left");
  const sp = perchSpot([W(1, 500, 300, 700, 200, true)], "active", area, 40, 90, () => 0);
  assert.deepEqual(sp, { id: 1, x: 546, y: 300 });
  assert.equal(perchSpot([W(1, 0, 20, 900, 600, true)], "active", area, 40, 90, () => 0), null, "title bar too close to the top");
  assert.equal(perchSpot([W(1, 500, 300, 700, 200, false)], "active", area, 40, 90, () => 0), null, "not the window you use");
});

// ---------- screens ----------

const L = { left: 0, top: 0, right: 1920, bottom: 1040, full: [0, 0, 1920, 1080] };
const R = { left: 1920, top: 0, right: 3840, bottom: 1080, full: [1920, 0, 3840, 1080] };
const R2 = { left: 1920, top: 0, right: 3840, bottom: 1040, full: [1920, 0, 3840, 1080] };
const TALL = { left: -1080, top: -400, right: 0, bottom: 1520, full: [-1080, -400, 0, 1520] };
const FAR = { left: 4000, top: 0, right: 5920, bottom: 1080, full: [4000, 0, 5920, 1080] };
const ABOVE = { left: 0, top: -1080, right: 1920, bottom: 0, full: [0, -1080, 1920, 0] };

test("monitor layout: touching uses whole rectangles; floors use work areas", () => {
  assert.equal(touching(L, R), true);
  assert.equal(touching(L, FAR), false, "a gap");
  assert.equal(touching(L, ABOVE), false, "above, not beside");
  // The work areas don't touch (a taskbar on the left screen's right side), but the screens do.
  const leftBar = { left: 0, top: 0, right: 1860, bottom: 1080, full: [0, 0, 1920, 1080] };
  assert.equal(touching(leftBar, R), true);
  assert.equal(crossHow(L, R2), "walk", "level floors: walks across");
  assert.equal(crossHow(L, R), "hop", "the taskbar's 40 px: a hop");
  assert.equal(crossHow(L, TALL), "jump", "480 px lower: pops over");
  assert.equal(crossHow(L, FAR), "jump", "a gap: pops over");
  assert.equal(crossHow(L, ABOVE), "jump");
});

test("the hop between screens is one arc that starts and ends on each floor", () => {
  setTuneValues({});
  assert.equal(hopY(1040, 1080, 0), 1040);
  assert.equal(hopY(1040, 1080, 1), 1080);
  assert.ok(hopY(1040, 1080, 0.5) < 1040, "goes up in the middle");
  assert.equal(hopY(1040, 1080, 2), 1080, "clamped");
});

test("follow me: the mouse's screen, or the window you use once the mouse rests, after a short wait", () => {
  setTuneValues({});
  const rest = tune("desk.followIdleMs");
  assert.equal(followScreen(1, 0, 0), 1, "moving the mouse: its screen");
  assert.equal(followScreen(1, rest, 0), 0, "the mouse rests: the window you use");
  assert.equal(followScreen(1, rest, -1), 1, "no window known: the mouse");
  assert.equal(followScreen(-1, 0, 2), 2);
  const S = [L, R, FAR];
  const wait = tune("desk.followMs");
  assert.equal(screenMove("follow", S, 0, 1, wait - 1, -1), null, "waits a moment");
  assert.deepEqual(screenMove("follow", S, 0, 1, wait, -1), { to: 1, how: "walk" }, "next door: walks");
  assert.deepEqual(screenMove("follow", S, 0, 2, wait, -1), { to: 2, how: "jump" }, "a gap: pops over");
  assert.equal(screenMove("follow", S, 1, 1, 99999, -1), null, "already there");
  assert.equal(screenMove("stay", S, 0, 1, 99999, -1), null, "this screen only");
  assert.deepEqual(screenMove("stay", S, 1, 0, 0, 0), { to: 0, how: "jump" }, "the picked screen");
  assert.equal(screenMove("all", S, 0, 1, 99999, -1), null, "all screens visits on its own timer");
});

test("all screens: visits another screen, mostly one next door", () => {
  const S = [L, R, FAR];
  assert.equal(visitPick(S, 0, () => 0), 1, "the touching one");
  assert.notEqual(visitPick(S, 1, () => 0.99), 1, "never the one it's on");
  assert.equal(visitPick([L], 0, () => 0), -1);
});

// ---------- app kinds ----------

test("app kinds: games, editors, video, browsers, music, chat apps and Omnex, with your own list first", () => {
  assert.equal(appKind("Code.exe", "main.rs", []), "coding");
  assert.equal(appKind("chrome.exe", "Funny cats - YouTube", []), "video");
  assert.equal(appKind("firefox", "Docs", []), "browsing");
  assert.equal(appKind("Discord.exe", "general", []), "chat");
  assert.equal(appKind("steam.exe", "", []), "game");
  assert.equal(appKind("omnex", "Omnex", []), "omnex");
  assert.equal(appKind("obs64.exe", "OBS", []), "other");
  const mine = parseAppMap("obs64 = video\nC:\\Games\\MyGame.exe = game\nslack = code editor\njunk line\nfoo = bar");
  assert.deepEqual(mine, [{ exe: "obs64", kind: "video" }, { exe: "mygame", kind: "game" }, { exe: "slack", kind: "coding" }]);
  assert.equal(appKind("OBS64.EXE", "", mine), "video");
  assert.equal(appKind("slack", "", mine), "coding", "your list beats the built-in one");
  assert.equal(formatAppMap(mine), "obs64 = video\nmygame = game\nslack = coding");
  assert.deepEqual(parseNever("Teams.exe, zoom\nteams\n"), ["teams", "zoom"]);
  assert.equal(exeName("C:/x/Y.EXE"), "y");
});

// ---------- reactions: rate limits, talk slider, never list, off ----------

const ctx = (o = {}) => ({ aware: "help", exe: "steam", kind: "game", never: [], talk: 2, hush: false, ...o });

test("reactions: once per arrival, only after the app stays a few seconds", () => {
  setTuneValues({});
  const st = newAware();
  const dwell = tune("aware.dwellSecs") * 1000;
  assert.equal(appReaction(st, 0, ctx()), null, "just arrived");
  assert.equal(appReaction(st, dwell - 1, ctx()), null);
  const r = appReaction(st, dwell, ctx());
  assert.equal(r.kind, "game");
  assert.equal(r.anim, "thumbsup", "a cheer");
  assert.ok(r.line.length > 0);
  assert.equal(appReaction(st, dwell + 60000, ctx()), null, "not again for the same arrival");
});

test("reactions: a global gap (talk slider halves or doubles it) and a long gap per kind", () => {
  setTuneValues({});
  const gap = tune("aware.gapSecs") * 1000;
  assert.equal(reactGapMs(2), gap);
  assert.equal(reactGapMs(3), gap / 2, "More talks more");
  assert.equal(reactGapMs(0), gap * 2, "Silent reacts less");
  const st = newAware();
  const d = tune("aware.dwellSecs") * 1000;
  let t = 0;
  const visit = (exe, kind, o = {}) => {
    appReaction(st, t, ctx({ exe: "explorer", kind: "other" })); // switch away first: a new arrival
    appReaction(st, t, ctx({ exe, kind, ...o }));
    t += d;
    const r = appReaction(st, t, ctx({ exe, kind, ...o }));
    t += 1;
    return r;
  };
  assert.ok(visit("steam", "game"));
  assert.equal(visit("code", "coding"), null, "too soon after the game cheer: dropped, not saved for later");
  t += gap;
  assert.ok(visit("code", "coding"), "after the gap");
  t += gap;
  assert.equal(visit("valorant", "game"), null, "the same kind again only after aware.kindSecs");
  t += tune("aware.kindSecs") * 1000;
  assert.ok(visit("valorant", "game"));
});

test("reactions: off, never-list apps, quiet moments and kinds without a reaction stay silent", () => {
  setTuneValues({});
  const d = tune("aware.dwellSecs") * 1000;
  const once = (o) => {
    const st = newAware();
    appReaction(st, 0, ctx(o));
    return appReaction(st, d, ctx(o));
  };
  assert.equal(once({ aware: "off" }), null, "Screen awareness off");
  assert.ok(once({ aware: "react" }), "app reactions only still reacts");
  assert.equal(once({ never: ["steam"] }), null, "never react to these apps");
  assert.equal(once({ hush: true }), null, "focus mode, asleep, quiet hours");
  assert.equal(once({ exe: "excel", kind: "office" }), null);
  assert.equal(once({ exe: "x", kind: "other" }), null);
  assert.equal(once({ exe: "vlc", kind: "video" }).anim, "sit", "sits to watch a video");
  assert.equal(once({ exe: "discord", kind: "chat" }).anim, "waving");
  assert.equal(once({ exe: "omnex", kind: "omnex" }).anim, "happy");
});

test("a long video and nobody at the keys: he dozes off", () => {
  setTuneValues({});
  const st = newAware();
  appReaction(st, 0, ctx({ exe: "vlc", kind: "video" }));
  const mins = tune("aware.videoSleepMins") * 60000;
  assert.equal(videoNap(st, mins - 1, 600, "help"), false);
  assert.equal(videoNap(st, mins, 600, "help"), true);
  assert.equal(videoNap(st, mins, 30, "help"), false, "you're still using the mouse");
  assert.equal(videoNap(st, mins, 600, "off"), false);
});

// ---------- help on ask: privacy ----------

test("privacy: a screenshot only with 'Reactions + help on ask'", () => {
  assert.equal(helpAllowed({ screenAware: "help" }), true);
  assert.equal(helpAllowed({ screenAware: "react" }), false, "app reactions only: never a screenshot");
  assert.equal(helpAllowed({ screenAware: "off" }), false, "off: never a screenshot");
  for (const k of ["what", "help", "error", "looking"]) assert.match(helpQuestion(k), /screenshot/);
  assert.match(helpQuestion("error"), /error/i);
});

test("a bare 'what's this?' asks the camera while it's on, else the screen", () => {
  screenFlags.help = true;
  screenFlags.cameraOn = false;
  assert.equal(screenWins(), true);
  screenFlags.cameraOn = true;
  assert.equal(screenWins(), false);
  screenFlags.help = false;
  screenFlags.cameraOn = false;
  assert.equal(screenWins(), false, "screen help off");
});

test("desktop settings by voice change the right setting", () => {
  const s = { ...COMPANION_DEFAULTS };
  assert.deepEqual(planDesktop("screens", "all", s).set, { screens: "all" });
  assert.deepEqual(planDesktop("screens", "stay", s).set, { screens: "stay", screenPick: -1 });
  assert.deepEqual(planDesktop("climbon", "off", s).set, { climbOn: "off" });
  assert.deepEqual(planDesktop("aware", "react", s).set, { screenAware: "react" });
  assert.deepEqual(planDesktop("aware", "nonsense", s), { say: "", set: {} });
});

// ---------- voice phrases ----------

test("voice: help on ask, screens, climbing and screen awareness phrases", () => {
  installCompanion({ "companion.on": "1" });
  installCameraVoice();
  const op = (t) => {
    const m = matchCommand(t);
    const st = m?.steps?.[0] ?? m;
    return st ? [st.action, st.args.op, st.args.arg ?? ""] : null;
  };
  screenFlags.cameraOn = false;
  const cases = {
    "explain this error": ["companion", "screenhelp", "error"],
    "hey crt bot what does this error mean": ["companion", "screenhelp", "error"],
    "help me here": ["companion", "screenhelp", "help"],
    "what am i looking at": ["companion", "screenhelp", "looking"],
    "what's on my screen": ["companion", "screenhelp", "looking"],
    "follow me between screens": ["companion", "screens", "follow"],
    "roam all my screens": ["companion", "screens", "all"],
    "stay on this screen": ["companion", "screens", "stay"],
    "climb on any window": ["companion", "climbon", "any"],
    "stop climbing on windows": ["companion", "climbon", "off"],
    "only climb on my window": ["companion", "climbon", "active"],
    "stop watching my screen": ["companion", "aware", "off"],
    "what am i holding": ["camera", "ask", "what"],
  };
  for (const [said, want] of Object.entries(cases)) assert.deepEqual(op(said), want, said);
  // A bare "what's this?": the screen while the camera is off, the camera while it's on.
  screenFlags.help = true;
  assert.deepEqual(op("what's this"), ["companion", "screenhelp", "what"]);
  screenFlags.cameraOn = true;
  assert.deepEqual(op("what's this"), ["camera", "ask", "what"]);
  screenFlags.cameraOn = false;
  screenFlags.help = false;
  assert.deepEqual(op("what is this"), ["camera", "ask", "what"], "screen help off: the camera");
  // The older commands still work.
  assert.deepEqual(op("follow me"), ["companion", "follow", ""]);
  assert.deepEqual(op("climb that window"), ["companion", "climb", ""]);
});
