// Argus's full HUD (owner's answer 9, 2026-12-27): which panels show (the time, rings, system and tasks always; now
// playing, the calendar, cards and weather only with something in them), where they go across the owner's four
// monitors (and with three, two or one), the show/hide rules (voice on/off/toggle, Esc and "closed" always hide), the
// motion setting, the words on the panels, the voice phrases and the Rust-side monitor math. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { clockParts, emptySnapshot, hudLayout, hudSay, motionOf, nextEvent, nextShown, phaseLine, songTime, visiblePanels, whenLine } from "../../src/lib/argus/hud/model.ts";
import { matchCommand } from "../../src/lib/voice/commands.ts";
import { installCompanion } from "../../src/lib/voice/companionCommands.ts";
import { installArgusControl } from "../../src/lib/voice/argusControlCommands.ts";
import { TALK_DEFAULTS, decodeTalk } from "../../src/lib/argus/talk/settings.ts";
import { talkLive } from "../../src/lib/argus/talk/talkCommands.ts";

installCompanion();
installArgusControl();

const FOUR = [{ left: -1920, top: 0, right: 0, bottom: 1080 }, { left: 0, top: 0, right: 1920, bottom: 1080 }, { left: 1920, top: 0, right: 3840, bottom: 1080 }, { left: 3840, top: 0, right: 5760, bottom: 1080 }];
const ALL = ["clock", "rings", "song", "system", "tasks", "calendar", "cards", "weather"];
const where = (placed) => Object.fromEntries(placed.map((p) => [p.panel, `${p.screen}:${p.col}`]));

test("which panels show: time, rings, system and tasks always; the rest only with something in them", () => {
  const s = emptySnapshot(0);
  assert.deepEqual(visiblePanels(s, 0), ["clock", "rings", "system", "tasks"]);
  const full = { ...s, song: { title: "Back In Black", artist: "AC/DC", pos: 10, len: 255, playing: true, app: "Spotify" }, next: { title: "Dentist", start: 1, end: 2, allDay: false, where: "" }, weather: "Denver · 41°F, clear" };
  assert.deepEqual(visiblePanels(full, 2), ["clock", "rings", "system", "tasks", "song", "calendar", "cards", "weather"]);
  assert.ok(!visiblePanels({ ...full, weather: null }, 0).includes("weather"), "no city, weather off or offline: no weather panel");
});

test("four monitors in a row: time and rings on the main one, system left, tasks right, cards and weather beyond", () => {
  assert.deepEqual(where(hudLayout(FOUR, 1, ALL)), { clock: "1:center", rings: "1:center", song: "1:center", system: "0:center", tasks: "2:center", calendar: "2:center", cards: "3:center", weather: "3:center" });
  // The main monitor on the far left: system takes the next one, the rest move along.
  const leftMain = [FOUR[1], FOUR[2], FOUR[3], { left: 5760, top: 0, right: 7680, bottom: 1080 }];
  assert.deepEqual(where(hudLayout(leftMain, 0, ALL)), { clock: "0:center", rings: "0:center", song: "0:center", system: "1:center", tasks: "2:center", calendar: "2:center", cards: "3:center", weather: "3:center" });
});

test("fewer monitors share: three, two, one (left and right columns beside the rings)", () => {
  assert.deepEqual(where(hudLayout(FOUR.slice(0, 3), 1, ALL)), { clock: "1:center", rings: "1:center", song: "1:center", system: "0:center", tasks: "2:center", calendar: "2:center", cards: "2:center", weather: "2:center" });
  assert.deepEqual(where(hudLayout(FOUR.slice(1, 3), 0, ALL)), { clock: "0:center", rings: "0:center", song: "0:center", system: "1:center", tasks: "0:right", calendar: "0:right", cards: "0:right", weather: "0:right" });
  assert.deepEqual(where(hudLayout([FOUR[1]], 0, ALL)), { clock: "0:center", rings: "0:center", song: "0:center", system: "0:left", tasks: "0:right", calendar: "0:right", cards: "0:right", weather: "0:right" });
  assert.deepEqual(hudLayout([], 0, ALL), []);
  assert.deepEqual(hudLayout(FOUR, 1, ["clock", "rings", "system", "tasks"]).map((p) => p.panel), ["clock", "rings", "system", "tasks"], "hidden panels take no place");
  assert.equal(hudLayout(FOUR, 9, ["clock"])[0].screen, 0, "a main index that isn't there falls back to the first");
});

test("show and hide: on, off, toggle by voice; Esc and 'closed' always hide", () => {
  assert.equal(nextShown(false, "on"), true);
  assert.equal(nextShown(true, "on"), true);
  assert.equal(nextShown(true, "off"), false);
  assert.equal(nextShown(false, "toggle"), true);
  assert.equal(nextShown(true, "toggle"), false);
  assert.equal(nextShown(true, "esc"), false);
  assert.equal(nextShown(true, "closed"), false);
  assert.equal(hudSay("on", false, true, ", sir"), "HUD online, sir.");
  assert.equal(hudSay("on", true, true, ", sir"), "The HUD is already up, sir.");
  assert.equal(hudSay("off", true, true, ""), "HUD offline.");
  assert.equal(hudSay("off", false, true, ""), "", "nothing to hide: nothing said");
  assert.match(hudSay("on", false, false, ""), /full HUD is off/);
});

test("motion: subtle by default, the setting's pick, reduced motion means still", () => {
  assert.equal(TALK_DEFAULTS.hudMotion, "subtle");
  assert.equal(TALK_DEFAULTS.hud, true);
  assert.equal(decodeTalk({ "argus.hudMotion": "full" }).hudMotion, "full");
  assert.equal(decodeTalk({ "argus.hudMotion": "wild" }).hudMotion, "subtle");
  assert.equal(motionOf("full", false), "full");
  assert.equal(motionOf("full", true), "off");
  assert.equal(motionOf("subtle", true), "off");
});

test("words: the clock, what he's doing, the next event and when, song time", () => {
  const c = clockParts(new Date(2026, 11, 27, 22, 42).getTime());
  assert.equal(c.time, "10:42 PM");
  assert.equal(c.date, "Sunday, December 27");
  assert.equal(phaseLine("listening", []), "Listening");
  assert.equal(phaseLine("working", []), "Working on it");
  assert.equal(phaseLine("wake", []), "Standing by");
  assert.equal(phaseLine("wake", [{ text: "Your OK", tag: "waiting" }]), "Waiting on you");
  const now = 1_000_000_000_000;
  const ev = (title, start, end = start + 3_600_000, allDay = false) => ({ title, start, end, allDay, where: "" });
  assert.equal(nextEvent([ev("Later", now + 7_200_000), ev("Soon", now + 600_000), ev("Done", now - 7_200_000)], now).title, "Soon");
  assert.equal(nextEvent([ev("Next week", now + 7 * 86_400_000)], now), null, "only the next day");
  assert.equal(whenLine(ev("x", now + 25 * 60_000), now), "In 25 min");
  assert.equal(whenLine(ev("x", now + 125 * 60_000), now), "In 2 h 5 min");
  assert.equal(whenLine(ev("x", now - 60_000), now), "Now");
  assert.equal(whenLine(ev("x", now, now + 1, true), now), "All day");
  assert.equal(songTime(185, 252), "3:05 / 4:12");
});

test("voice: 'HUD on', 'suit up', 'HUD off', 'hide the HUD' (wins over clearing the panels), toggle", () => {
  const hud = (t) => {
    const s = matchCommand(t);
    return s?.action === "argus_hud" ? s.args.op : null;
  };
  talkLive.argus = true;
  for (const t of ["hud on", "argus hud on", "hey argus show me the hud", "bring up the hud", "suit up", "full hud", "heads up display on"]) assert.equal(hud(t), "on", t);
  for (const t of ["hud off", "argus hud off", "hide the hud", "close the hud", "dismiss the hud", "hud away"]) assert.equal(hud(t), "off", t);
  // What the recognizer hears instead of "HUD" (owner, 2026-12-28).
  for (const t of ["hard on", "hot on", "hut on", "head on", "hood on", "had on", "argus hot on", "turn the hard on"]) assert.equal(hud(t), "on", t);
  for (const t of ["hard off", "hot off", "head off", "argus hut off"]) assert.equal(hud(t), "off", t);
  assert.equal(hud("toggle the hud"), "toggle");
  assert.equal(hud("clear the panels"), null, "clearing the panels stays the panels'");
  talkLive.argus = false;
  assert.equal(hud("hud on"), "on", "works whichever companion is out");
});
