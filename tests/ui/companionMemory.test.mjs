// Memory of you (owner's 7th answer): routine statistics, greeting timing, the usual music offer, focus quiet,
// moment ranking and rarity limits, forget and delete, the stored data and the sync merge. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  activeByHour, bandOf, dayKey, emptyRoutine, focusHours, gameDays, greetPlan, inFocusTime, musicLabel, noteActive, noteBack, noteFocus, noteGame, noteSong,
  pastDays, prune, startRemark, usualBreaks, usualLine, usualMusic, usualStart,
} from "../../src/lib/companion/memory/routine.ts";
import {
  addMoment, dayStreak, forgetMoment, gameMoments, limits, mentionLine, momentScore, moodMoment, noteMention, pickMention, rememberLine, shownText, toYou, whenWord, MAX_MOMENTS,
} from "../../src/lib/companion/memory/moments.ts";
import { emptyMem, exportMem, mergeMem, parseMem, serializeMem } from "../../src/lib/companion/memory/store.ts";
import { COMPANION_DEFAULTS, decodeCompanion } from "../../src/lib/companion/settings.ts";

const H = 3600000;
const DAY = 24 * H;
/** A local date: day offset from Monday 2026-12-07 at hh:mm. */
const at = (day, hh, mm = 0) => new Date(2026, 11, 7 + day, hh, mm);

/** Two weeks of a 9 AM start, a 12:30 break, lo-fi in the morning, games on Saturdays, focus 10-11 on weekdays. */
function twoWeeks() {
  const r = emptyRoutine();
  for (let d = 0; d < 14; d++) {
    const wd = at(d, 9).getDay();
    noteActive(r, at(d, 9, d % 3 === 0 ? 5 : 0));
    noteActive(r, at(d, 11));
    noteBack(r, at(d, 13, 0), at(d, 12, 30));
    noteSong(r, at(d, 9, 10), "Lofi Girl - beats to relax");
    noteSong(r, at(d, 9, 40), "lofi hip hop radio");
    if (wd === 6) noteGame(r, at(d, 15));
    if (wd >= 1 && wd <= 5) noteFocus(r, at(d, 10), 45);
  }
  return r;
}

test("settings: memory is on and local, mentions rare, lessons on; every new setting decodes", () => {
  const s = decodeCompanion({});
  assert.equal(s.memLearn, true);
  assert.equal(s.memMoments, true);
  assert.equal(s.memMention, 1, "rarely by default");
  assert.equal(s.memSync, false, "never synced unless turned on");
  assert.equal(s.lessonAnswers, "all");
  assert.equal(decodeCompanion({ "companion.memMention": "9" }).memMention, 2, "clamped");
  assert.equal(decodeCompanion({ "companion.lessonAnswers": "thumbs" }).lessonAnswers, "all", "unknown choice falls back");
  assert.equal(decodeCompanion({ "companion.memSync": "1" }).memSync, true);
  assert.ok("lessonReview" in COMPANION_DEFAULTS && "memFocusQuiet" in COMPANION_DEFAULTS);
});

test("routine: day logs, the first sit-down, breaks between 5 minutes and 3 hours, songs, pruning", () => {
  const r = emptyRoutine();
  assert.equal(noteActive(r, at(0, 8, 30)), true, "first sit-down of the day");
  assert.equal(noteActive(r, at(0, 8, 31)), false);
  assert.equal(noteBack(r, at(0, 8, 33), at(0, 8, 31)).breakMin, null, "2 minutes away is a glance");
  assert.equal(noteBack(r, at(0, 10, 15), at(0, 10, 0)).breakMin, 600, "15 minutes away: a break at 10:00");
  assert.equal(noteBack(r, at(0, 18, 0), at(0, 10, 30)).breakMin, null, "over 3 hours is a new session");
  noteSong(r, at(0, 9), "A - B");
  noteSong(r, at(0, 9), "A - B");
  const d = r.days[dayKey(at(0, 9))];
  assert.equal(d.start, 8 * 60 + 30);
  assert.deepEqual(d.breaks, [600]);
  assert.equal(d.songs.length, 1, "the same song twice in a row counts once");
  for (let i = 0; i < 45; i++) noteSong(r, at(0, 10), `song ${i}`);
  assert.equal(d.songs.length, 40, "at most 40 songs a day");
  noteActive(r, at(70, 9));
  prune(r, at(70, 9));
  assert.equal(Object.keys(r.days).length, 1, "days older than 8 weeks go");
});

test("routine stats: usual start, breaks, music by time of day, game days, focus hours, the chart", () => {
  const r = twoWeeks();
  const now = at(14, 8);
  const u = usualStart(r, now);
  assert.ok(u && u.min >= 540 && u.min <= 545, `usual start about 9 AM: ${u?.min}`);
  assert.ok(u.n >= 2);
  assert.deepEqual(usualBreaks(r, now), [12], "lunch break at noon");
  assert.equal(usualMusic(r, at(14, 9)), "lo-fi", "lo-fi in the morning (from two titles)");
  assert.equal(usualMusic(r, at(14, 20)), null, "nothing known for the evening");
  assert.deepEqual(gameDays(r, now), [6], "Saturdays");
  assert.deepEqual(focusHours(r, at(14, 10)), [10], "10 AM on weekdays");
  assert.equal(inFocusTime(r, at(14, 10, 20)), true);
  assert.equal(inFocusTime(r, at(14, 15)), false);
  const chart = activeByHour(r, now);
  assert.equal(chart.length, 24);
  assert.ok(chart[9] > 0 && chart[3] === 0);
  assert.equal(pastDays(r, at(14, 8)).length, 14, "today never decides its own usual");
  assert.match(usualLine(r, at(14, 9), "start"), /around 9(:0\d)? AM/);
  assert.match(usualLine(r, at(14, 9), "music"), /In the morning you usually play lo-fi/);
  assert.match(usualLine(r, at(14, 9), "games"), /Saturdays/);
  assert.equal(usualLine(emptyRoutine(), at(14, 9), "all"), "", "nothing to say before 3 days");
});

test("music labels and time of day", () => {
  assert.equal(musicLabel("Daft Punk - One More Time"), "Daft Punk");
  assert.equal(musicLabel("chill lo-fi beats"), "lo-fi");
  assert.equal(musicLabel("Some Title"), "Some Title");
  assert.equal(bandOf(7), "morning");
  assert.equal(bandOf(13), "afternoon");
  assert.equal(bandOf(19), "evening");
  assert.equal(bandOf(2), "night");
});

test("greeting timing: early, late, on time; the music offer once per day and time of day; quiet at focus times", () => {
  const r = twoWeeks();
  assert.equal(startRemark(r, at(14, 7, 30)), "early");
  assert.equal(startRemark(r, at(14, 11, 0)), "late");
  assert.equal(startRemark(r, at(14, 9, 10)), null, "on time says nothing special");
  assert.equal(startRemark(emptyRoutine(), at(14, 5)), null, "no remark before there's a routine");
  const base = { first: true, playing: false, offeredBefore: [], greet: true, suggest: true, focusQuiet: true };
  const p = greetPlan(r, at(14, 7, 30), base);
  assert.equal(p.remark, "early");
  assert.match(p.line, /early/i);
  assert.equal(p.offer, "Want your usual lo-fi?");
  assert.equal(greetPlan(r, at(14, 7, 30), { ...base, offeredBefore: [p.offered] }).offer, "", "offered once per day and time of day");
  assert.equal(greetPlan(r, at(14, 7, 30), { ...base, playing: true }).offer, "", "not while music plays");
  assert.equal(greetPlan(r, at(14, 7, 30), { ...base, first: false }).line, "", "only the first sit-down gets a remark");
  assert.equal(greetPlan(r, at(14, 7, 30), { ...base, greet: false, suggest: false }).line + greetPlan(r, at(14, 7, 30), { ...base, greet: false, suggest: false }).offer, "", "both settings off");
  const focus = greetPlan(r, at(14, 10, 15), base);
  assert.equal(focus.line + focus.offer, "", "silent at a usual focus time");
  assert.notEqual(greetPlan(r, at(14, 10, 15), { ...base, focusQuiet: false }).offer, "", "unless that setting is off");
});

const mom = (over = {}) => ({ kind: "record", text: "you set a new reaction speed record (245 ms)", at: Date.parse("2026-12-20T15:00:00"), weight: 4, ...over });

test("moments: add, the same key replaces, the list keeps the best 300", () => {
  const now = Date.parse("2026-12-21T10:00:00");
  let list = addMoment([], mom({ key: "record:reaction" }), now);
  list = addMoment(list, mom({ key: "record:reaction", text: "you set a new reaction speed record (230 ms)", at: now - H }), now);
  assert.equal(list.length, 1);
  assert.match(list[0].text, /230/);
  for (let i = 0; i < MAX_MOMENTS + 10; i++) list = addMoment(list, mom({ key: `k${i}`, weight: i < 10 ? 5 : 1, at: now - i * 1000 }), now);
  assert.equal(list.length, MAX_MOMENTS);
  assert.ok(list.some((m) => m.key === "k0"), "big ones stay");
});

test("moment ranking and rarity: fresh ones wait, a few a day, a gap between, never the same within 3 days", () => {
  const now = Date.parse("2026-12-21T16:00:00");
  let list = [];
  list = addMoment(list, mom({ id: "rec", at: now - DAY }), now);
  list = addMoment(list, { id: "song", kind: "song", text: "you liked Daft Punk - One More Time", at: now - 3 * DAY, weight: 2 }, now);
  list = addMoment(list, { id: "new", kind: "record", text: "brand new", at: now - 10 * 60000, weight: 5 }, now);
  list = addMoment(list, { id: "mood", kind: "mood", text: "you smiled a lot", at: now - DAY, weight: 5 }, now);
  list = addMoment(list, { id: "old", kind: "record", text: "long ago", at: now - 60 * DAY, weight: 5 }, now);
  const o = { often: 1, talk: 2, moods: false };
  const day = "2026-12-21";
  const b0 = { day: "", count: 0, lastAt: 0 };
  assert.equal(pickMention(list, now, b0, day, o)?.id, "rec", "the big recent one; not the brand new, the old or the mood");
  assert.equal(pickMention(list, now, b0, day, { ...o, moods: true })?.id, "mood", "moods only with the mood log on");
  assert.equal(pickMention(list, now, b0, day, { ...o, often: 0 }), null, "never");
  const r1 = noteMention(list, "rec", b0, day, now);
  assert.equal(r1.budget.count, 1);
  assert.equal(pickMention(r1.list, now + 4 * H, r1.budget, day, o), null, "rarely: one a day");
  const s = { ...o, often: 2 };
  assert.equal(pickMention(r1.list, now + 30 * 60000, r1.budget, day, s), null, "sometimes: an hour between");
  assert.equal(pickMention(r1.list, now + 90 * 60000, r1.budget, day, s)?.id, "song", "then the next best, not the one just said");
  const next = pickMention(r1.list, now + DAY, { ...r1.budget }, "2026-12-22", o);
  assert.ok(next && next.id !== "rec", "a new day; the record waits 3 days");
  assert.deepEqual(limits({ often: 1, talk: 3 }), { perDay: 2, gapMs: 3 * H }, "talk More allows one more a day");
  assert.ok(momentScore(list[0], now) > momentScore({ ...list[0], mentions: 2 }, now), "each mention lowers the score");
});

test("moment words: when, lines, what you told him, game and mood moments, day streaks", () => {
  const now = Date.parse("2026-12-21T16:00:00");
  assert.equal(whenWord(now - H, now), "Earlier today");
  assert.equal(whenWord(now - DAY, now), "Yesterday");
  assert.match(whenWord(now - 3 * DAY, now), /^On \w+day$/);
  assert.equal(whenWord(now - 9 * DAY, now), "Last week");
  assert.equal(mentionLine(mom({ at: now - DAY }), now), "Yesterday, you set a new reaction speed record (245 ms). Rematch sometime?");
  assert.equal(toYou("I like green tea"), "you like green tea");
  assert.equal(toYou("my cat is called Biscuit"), "your cat is called Biscuit");
  assert.equal(toYou("I'm allergic to nuts."), "you're allergic to nuts");
  assert.equal(mentionLine({ kind: "told", text: "you like green tea", at: now - DAY, weight: 2, mentions: 0, lastMention: 0, id: "t" }, now), "You told me you like green tea. I remember.");
  assert.equal(shownText({ kind: "told", text: "you like green tea" }), "You told me you like green tea");
  const g = gameMoments({ game: "rps", name: "Rock paper scissors", result: "win", best: false, streak: 3, played: 1, won: 1, trophies: ["First win"] }, now);
  assert.deepEqual(g.map((m) => m.kind), ["first", "first", "streak", "first"]);
  assert.match(g[1].text, /beat me at rock paper scissors for the first time/);
  const rec = gameMoments({ game: "reaction", name: "Reaction speed", result: "done", best: true, score: 231, streak: 0, played: 9, won: 0, trophies: [] }, now);
  assert.equal(rec[0].text, "you set a new reaction speed record (231 ms)");
  assert.equal(moodMoment({ smile: 30, talking: 200, sad: 2 }, now)?.text, "you smiled a lot", "talking and nods don't count as moods");
  assert.equal(moodMoment({ smile: 3 }, now), null, "too few");
  assert.equal(dayStreak(["2026-12-19", "2026-12-20", "2026-12-21"], "2026-12-21"), 3);
  assert.equal(dayStreak(["2026-12-19", "2026-12-21"], "2026-12-21"), 1);
  assert.match(rememberLine([{ ...mom({ at: now - DAY }), id: "a", mentions: 0, lastMention: 0 }], now), /^Yesterday, you set/);
  assert.equal(rememberLine([], now), "");
});

test("forget and delete: one moment, then everything; the stored data survives bad input", () => {
  const now = Date.parse("2026-12-21T16:00:00");
  let list = addMoment([], mom({ id: "a" }), now);
  list = addMoment(list, mom({ id: "b", key: "x" }), now);
  assert.deepEqual(forgetMoment(list, "a").map((m) => m.id), ["b"]);
  const m = emptyMem();
  m.moments = list;
  noteActive(m.routine, new Date(now));
  const back = parseMem(serializeMem(m, now));
  assert.equal(back.moments.length, 2);
  assert.equal(Object.keys(back.routine.days).length, 1);
  assert.equal(back.savedAt, now);
  assert.deepEqual(parseMem("not json"), emptyMem());
  assert.deepEqual(parseMem(JSON.stringify({ moments: [{ nope: 1 }], routine: { days: { bad: {} } } })).moments, []);
  const file = JSON.parse(exportMem(back, { topics: {} }, now));
  assert.equal(file.moments.length, 2);
  assert.ok(file.about && file.routine && file.lessons);
});

test("sync merge: moments from both, the busier day wins, a wipe isn't undone by an older copy", () => {
  const now = Date.parse("2026-12-21T16:00:00");
  const a = emptyMem();
  const b = emptyMem();
  a.moments = addMoment([], mom({ id: "a1", at: now - DAY }), now);
  b.moments = addMoment([], mom({ id: "b1", at: now - 2 * DAY }), now);
  noteActive(a.routine, new Date(now), 1);
  noteActive(b.routine, new Date(now), 30);
  const m = mergeMem(a, b);
  assert.deepEqual(m.moments.map((x) => x.id).sort(), ["a1", "b1"]);
  assert.equal(Object.values(m.routine.days)[0].active[String(new Date(now).getHours())], 30);
  const wiped = mergeMem(emptyMem(), b, now - DAY);
  assert.equal(wiped.moments.length, 0, "moments from before the wipe stay gone");
});
