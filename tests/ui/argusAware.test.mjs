// Argus live awareness, gentle screen watching, show and act, and the private day log's questions (owner's answers 5,
// 8, 13 and 14, 2026-12-27; spec docs/superpowers/specs/2026-12-27-jarvis-next.md). Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { AWARE_DEFAULTS, awareKey, DAYLOG_KEY, daylogOn, decodeAware, topicList } from "../../src/lib/argus/aware/settings.ts";
import { addr, calendarDue, calendarItem, decide, isDeadline, leadsFor, mailScore, newsItem, newsRoom, pcItem, Seen, severeUrl, severeWeather, topicHits, triage, triageItem, triageRows, weatherItem } from "../../src/lib/argus/aware/rules.ts";
import { appLabel, fromBuild, fromCrash, fromText, fromTitle, lookQuestion, newLines, SCREEN_GAP_MS, screenLine, screenPriority, screenRoom } from "../../src/lib/argus/aware/screen.ts";
import { addToReading, matchGame, parseShowAct, searchUrl, suggest } from "../../src/lib/argus/aware/showAct.ts";
import { dayAnswer, dayFromWords, dayKey, lastAnswer, parseDayAsk, rangeAnswer, rangeFromWords, span, whenWords } from "../../src/lib/argus/aware/dayLog.ts";
import { awareLive, lookWaiting, offerWaiting } from "../../src/lib/argus/aware/state.ts";

const NOW = new Date(2026, 11, 27, 15, 0, 0).getTime(); // Sunday 3 pm
const MIN = 60_000;
const ctx = (o = {}) => ({ proactivity: "matters", now: NOW, quiet: false, fullscreen: false, away: false, ...o });
const u = (priority, source = "aware-calendar") => ({ source, priority, kind: "alert" });
const ev = (id, title, inMin, o = {}) => ({ id, title, start: NOW + inMin * MIN, end: NOW + (inMin + 60) * MIN, allDay: false, where: "", ...o });

// ---------------------------------------------------------------- settings

test("each awareness item has its own switch; the day log pauses on this PC", () => {
  assert.deepEqual(decodeAware({}), AWARE_DEFAULTS);
  const s = decodeAware({ [awareKey("mail")]: "0", [awareKey("devices")]: "false", [awareKey("topics")]: "SpaceX, rust" });
  assert.equal(s.mail, false);
  assert.equal(s.devices, false);
  assert.equal(s.calendar, true);
  assert.equal(s.topics, "SpaceX, rust");
  assert.equal(daylogOn({}), true, "on by default (the owner's pick)");
  assert.equal(daylogOn({ [DAYLOG_KEY]: "0" }), false);
  assert.ok(DAYLOG_KEY.startsWith("device."), "this PC's own key: never synced");
  assert.deepEqual(topicList(" SpaceX,nintendo ;  Rust\n x, spacex"), ["spacex", "nintendo", "rust"]);
});

// ---------------------------------------------------------------- delivery: proactivity, quiet hours, away, games

test("cards always show; the voice follows proactivity and quiet hours", () => {
  assert.deepEqual(decide(u("normal"), ctx()), { card: true, speak: true, hold: false });
  assert.deepEqual(decide(u("normal"), ctx({ quiet: true })), { card: true, speak: false, hold: false }, "quiet hours: card only");
  assert.deepEqual(decide(u("high"), ctx({ proactivity: "asked" })), { card: true, speak: false, hold: false }, "only when asked: silent card");
  assert.deepEqual(decide(u("low"), ctx()), { card: true, speak: false, hold: false }, "small news never speaks under 'matters'");
  assert.deepEqual(decide(u("low"), ctx({ proactivity: "very" })), { card: true, speak: true, hold: false });
  assert.deepEqual(decide(u("normal"), ctx({ away: true })), { card: false, speak: false, hold: true }, "kept for when you're back");
  assert.deepEqual(decide(u("normal"), ctx({ fullscreen: true })), { card: false, speak: false, hold: false }, "never over a game");
  assert.deepEqual(decide(u("high"), ctx({ fullscreen: true })), { card: true, speak: false, hold: false });
  assert.equal(decide(u("critical"), ctx({ quiet: true })).speak, false, "quiet hours win even for critical lines");
  assert.deepEqual(decide(u("normal"), ctx(), { "aware-calendar": NOW - 5 * MIN }), { card: true, speak: false, hold: false }, "spaced out: card only");
});

test("Seen remembers, forgets old entries and survives JSON", () => {
  const s = new Seen();
  s.add("a", NOW);
  assert.ok(s.has("a", NOW + 1000));
  assert.ok(!s.has("a", NOW + 31 * MIN, 30 * MIN), "a time limit lets it come back");
  s.add("old", NOW - 40 * 86_400_000);
  s.prune(NOW);
  assert.ok(!s.has("old", NOW));
  const back = new Seen(JSON.parse(JSON.stringify(s)));
  assert.ok(back.has("a", NOW));
});

// ---------------------------------------------------------------- calendar and deadlines

test("calendar reminders at 30 and 10 minutes, once each", () => {
  const seen = new Seen();
  const e = ev("e1", "Dentist appointment", 25);
  assert.deepEqual(leadsFor(e, 10), [30, 10]);
  assert.deepEqual(leadsFor(e, 5), [30, 5], "the Mind card's own reminder time");
  assert.deepEqual(leadsFor(e, 0), [30, 10]);
  let due = calendarDue([e], 10, seen, NOW);
  assert.equal(due.length, 1);
  assert.equal(due[0].lead, 30);
  const it = calendarItem(due[0], "sir", "");
  assert.equal(it.text, "Sir, your dentist appointment is in 25 minutes.");
  assert.equal(it.priority, "normal");
  seen.add(due[0].key, NOW);
  assert.equal(calendarDue([e], 10, seen, NOW + MIN).length, 0, "never repeats");
  due = calendarDue([e], 10, seen, NOW + 16 * MIN);
  assert.equal(due[0].lead, 10);
  assert.equal(calendarItem(due[0], "name", "Aiden").text, "Aiden, your dentist appointment is in 9 minutes.");
  assert.equal(calendarItem(due[0], "sir", "").priority, "high");
  seen.add(due[0].key, NOW);
  assert.equal(calendarDue([e], 10, seen, NOW + 24 * MIN).length, 0);
});

test("starting now, deadlines, all-day events and past events", () => {
  const seen = new Seen();
  const soon = calendarDue([ev("s", "Standup", 0.5, { where: "Zoom" })], 10, seen, NOW);
  assert.equal(calendarItem(soon[0], "none", "").text, "Standup is starting now, at Zoom.");
  assert.ok(isDeadline("Taxes due") && isDeadline("Project deadline") && !isDeadline("Lunch"));
  const taxes = ev("t", "Taxes due", 20 * 60);
  assert.equal(calendarDue([taxes], 10, seen, NOW)[0].lead, 1440);
  assert.equal(calendarItem(calendarDue([taxes], 10, seen, NOW)[0], "sir", "").text, "Sir, Taxes due is in 20 hours.");
  assert.equal(calendarDue([taxes], 10, seen, NOW + 19 * 60 * MIN)[0].lead, 120);
  const allDay = { ...ev("d", "Report due", 9 * 60), allDay: true };
  const d = calendarDue([allDay], 10, seen, NOW);
  assert.equal(d[0].key, "cal:d|day");
  assert.equal(calendarItem(d[0], "sir", "").text, "Sir, Report due is tomorrow.");
  assert.equal(calendarDue([{ ...ev("b", "Birthday", 9 * 60), allDay: true }], 10, seen, NOW).length, 0, "ordinary all-day events stay quiet");
  assert.equal(calendarDue([ev("p", "Over", -5)], 10, seen, NOW).length, 0);
  assert.equal(calendarDue([ev("f", "Far", 120)], 10, seen, NOW).length, 0, "not yet");
});

// ---------------------------------------------------------------- email and messages

const mail = (uid, from, subject, body = "", o = {}) => ({ uid, seen: false, from, fromAddr: o.addr ?? `${from.split(" ")[0].toLowerCase()}@x.com`, subject, date: "", messageId: "", body, ...o });

test("email is ranked with plain rules; bulk mail never counts", () => {
  assert.ok(mailScore(mail(1, "Bank", "URGENT: account locked")) >= 5);
  assert.ok(mailScore(mail(2, "Sam Lee", "Meeting tomorrow?")) >= 2);
  assert.ok(mailScore(mail(3, "Shop", "Big sale: 50% off", "unsubscribe here", { addr: "deals@shop.com" })) < 0);
  assert.ok(mailScore(mail(4, "News", "Weekly digest", "", { addr: "newsletter@site.com" })) < 2);
  assert.ok(mailScore(mail(5, "Mom", "Re: dinner")) < 2, "a plain reply isn't important by itself");
});

test("triage: important email and new messages, each told once", () => {
  const seen = new Seen();
  const mails = [mail(1, "Sam Lee", "Friday plans: can you confirm?"), mail(2, "Bank", "Your invoice is overdue"), mail(3, "Shop", "Flash sale", "unsubscribe", { addr: "promo@shop.com" }), { ...mail(4, "Old", "Meeting today"), seen: true }];
  const msgs = [{ id: 9, app: "discord", at: NOW - MIN, who: "Alex", text: "you on tonight?" }];
  const t = triage(mails, msgs, seen, NOW);
  assert.deepEqual(t.mails.map((x) => x.m.uid), [2, 1], "urgent first; the sale and the read one left out");
  const it = triageItem(t, "sir", "");
  assert.equal(it.text, "Sir, two important emails; one from Bank about Your invoice is overdue and a Discord message from Alex.");
  assert.equal(it.priority, "high");
  assert.equal(triageRows(t)[0], "Bank: Your invoice is overdue");
  for (const k of t.keys) seen.add(k, NOW);
  const again = triage(mails, msgs, seen, NOW + MIN);
  assert.equal(triageItem(again, "sir", ""), null, "nothing new");
  assert.ok(t.keys.includes("mail:3"), "the unimportant one is marked too, so it never comes back");
});

// ---------------------------------------------------------------- PC and network

test("internet, new devices and drive health: report only", () => {
  assert.equal(pcItem({ kind: "net", up: false, downSecs: 0 }, "sir", "", NOW).text, "Sir, the internet just dropped.");
  const back = pcItem({ kind: "net", up: true, downSecs: 240 }, "none", "", NOW);
  assert.equal(back.text, "The internet is back, after 4 minutes.");
  assert.equal(back.priority, "high");
  assert.equal(pcItem({ kind: "net", up: true, downSecs: 20 }, "sir", "", NOW).priority, "normal");
  const dev = pcItem({ kind: "device", ip: "192.168.1.40", mac: "aa-bb", more: 0 }, "sir", "", NOW);
  assert.equal(dev.text, "Sir, a new device joined your network at 192.168.1.40.");
  assert.equal(dev.key, "dev:aa-bb");
  const bad = pcItem({ kind: "disk", name: "WD Blue", health: "Warning", status: "Predictive Failure" }, "sir", "", NOW);
  assert.equal(bad.level, "urgent");
  assert.match(bad.text, /may fail soon\. Back up what matters\./);
  assert.equal(bad.open, "storage");
  const warn = pcItem({ kind: "disk", name: "NVMe", health: "Warning", status: "OK" }, "sir", "", NOW);
  assert.match(warn.text, /needs attention \(warning\)/);
});

// ---------------------------------------------------------------- weather and news

test("severe weather from the hourly forecast", () => {
  assert.match(severeUrl(45.5, -122.6, true), /^https:\/\/api\.open-meteo\.com\/v1\/forecast\?latitude=45\.500&longitude=-122\.600&hourly=weather_code,wind_gusts_10m&forecast_hours=6.*mph$/);
  const at = (h) => `2026-12-27T${String(h).padStart(2, "0")}:00`;
  const storm = JSON.stringify({ hourly: { time: [at(15), at(16), at(17)], weather_code: [3, 61, 95], wind_gusts_10m: [10, 12, 20] } });
  const s = severeWeather(storm, true);
  assert.equal(s.what, "thunderstorms");
  assert.equal(new Date(s.at).getHours(), 17);
  const it = weatherItem(s, "Portland", "sir", "", NOW);
  assert.equal(it.text, "Sir, thunderstorms expected in Portland around 5 PM.");
  assert.equal(it.key, "wx:2026-12-27:thunderstorms");
  const wind = severeWeather(JSON.stringify({ hourly: { time: [at(15)], weather_code: [3], wind_gusts_10m: [52] } }), true);
  assert.equal(wind.what, "wind gusts near 52 mph");
  assert.equal(severeWeather(JSON.stringify({ hourly: { time: [at(15)], weather_code: [3], wind_gusts_10m: [52] } }), false), null, "52 km/h is no alert");
  assert.equal(severeWeather("nope", true), null);
});

test("news on followed topics: whole words, once, a few an hour", () => {
  const seen = new Seen();
  const titles = ["SpaceX launches Starship again", "Rustic cabins are back", "New Rust release brings speed", "SpaceX launches Starship again"];
  const hits = topicHits(titles, ["spacex", "rust"], seen, NOW);
  assert.deepEqual(hits.map((h) => h.topic), ["spacex", "rust"], "'Rustic' isn't 'rust'; duplicates once");
  assert.equal(newsItem(hits[0], "sir", "").text, "Sir, news on spacex: SpaceX launches Starship again.");
  assert.equal(newsRoom(seen, NOW), 3);
  for (const h of hits) seen.add(h.key, NOW);
  assert.equal(newsRoom(seen, NOW), 1);
  assert.equal(topicHits(titles, ["spacex"], seen, NOW).length, 0);
});

// ---------------------------------------------------------------- screen watching

test("titles: not responding, error dialogs, finished; never web pages", () => {
  const h = fromTitle("notepad", "Untitled - Notepad (Not Responding)");
  assert.equal(h.kind, "hang");
  assert.equal(h.what, "Notepad");
  assert.equal(screenLine(h, ", sir"), "Notepad isn't responding, sir. Want me to look?");
  assert.equal(fromTitle("chrome", "Error 404 - Not found - Google Chrome"), null);
  assert.equal(fromTitle("myapp", "Application Error").kind, "error");
  assert.equal(fromTitle("ue", "Unreal Engine Crash Reporter").kind, "error");
  assert.equal(fromTitle("handbrake", "Encode complete").kind, "finished");
  assert.equal(fromTitle("code", "errors.ts - Omnex - Visual Studio Code"), null, "a file named 'errors' is no error");
  assert.equal(fromTitle("x", ""), null);
});

test("terminal text: only new lines, failures beat finishes", () => {
  assert.deepEqual(newLines(undefined, "error: old\n$"), [], "the first read is the baseline");
  assert.deepEqual(newLines("a\nb", "a\nb\nc\nd"), ["c", "d"]);
  assert.deepEqual(newLines("x\ny\nz", "y\nz\nnew"), ["new"], "scrolled");
  assert.deepEqual(newLines("gone", "fresh\nlines"), ["fresh", "lines"], "nothing overlaps: all new");
  const cargo = ["   Compiling omnex v5.12.0", "error[E0308]: mismatched types", "error: could not compile `omnex` (lib) due to 1 previous error"];
  const f = fromText("windowsterminal", cargo);
  assert.equal(f.kind, "failed");
  assert.equal(f.what, "the build");
  assert.equal(screenLine(f, ", sir"), "That build just failed, sir. Want me to look?");
  assert.equal(fromText("code", ["src/a.ts(3,1): error TS2322: Type 'x'"]).what, "the TypeScript build");
  const ok = fromText("pwsh", ["test result: ok. 412 passed; 0 failed; 0 ignored"]);
  assert.equal(ok.kind, "finished", "'0 failed' is a pass");
  assert.equal(screenLine(ok, ", sir"), "The tests finished, sir.");
  assert.equal(fromText("pwsh", ["test result: FAILED. 3 passed; 1 failed"]).what, "the tests");
  assert.equal(fromText("pwsh", ["    Finished `release` profile [optimized] target(s) in 3m 12s"]).kind, "finished");
  assert.equal(fromText("pwsh", ["✓ built in 7.41s"]).kind, "finished");
  assert.equal(fromText("pwsh", ["Traceback (most recent call last):"]).what, "the Python script");
  assert.equal(fromText("pwsh", ["all good", "nothing to see"]), null);
  assert.equal(fromText("pwsh", ["    Finished `dev` profile", "npm error code 1"]).kind, "failed", "a failure wins");
});

test("build tools ending and Windows' crash records", () => {
  const fail = fromBuild({ tool: "cargo", code: 101, secs: 95, cmd: "cargo build --release" }, NOW);
  assert.equal(fail.kind, "failed");
  assert.equal(fail.line, "cargo build --release exited with code 101");
  assert.equal(fromBuild({ tool: "cargo", code: 0, secs: 12, cmd: "cargo build" }, NOW), null, "a quick success isn't news");
  const long = fromBuild({ tool: "cargo", code: 0, secs: 200, cmd: "cargo test" }, NOW);
  assert.equal(long.what, "the tests");
  assert.equal(screenPriority(long), "normal", "a long build finishing matters");
  assert.equal(screenPriority(fromBuild({ tool: "npm", code: 0, secs: 40, cmd: "npm run build" }, NOW)), "low");
  const c = fromCrash({ app: "Stalker2-Win64-Shipping.exe", event: "crash" }, NOW);
  assert.equal(c.what, "Stalker2");
  assert.equal(screenLine(c, ", sir"), "Stalker2 just crashed, sir. Want me to look into it?");
  assert.equal(fromCrash({ app: "notepad.exe", event: "hang" }, NOW).kind, "hang");
  assert.equal(appLabel("Code.exe"), "Visual Studio Code");
  assert.match(lookQuestion(fail), /cargo build --release exited with code 101/);
});

test("screen lines are spaced out; crashes always get through", () => {
  const f = fromBuild({ tool: "cargo", code: 1, secs: 60, cmd: "cargo build" }, NOW);
  assert.equal(screenRoom(f, NOW - MIN, NOW), false);
  assert.equal(screenRoom(f, NOW - SCREEN_GAP_MS, NOW), true);
  assert.equal(screenRoom(fromCrash({ app: "a.exe", event: "crash" }, NOW), NOW, NOW), true);
});

test("'take a look' and 'start it' wait only a while after Argus offered", () => {
  awareLive.signal = fromBuild({ tool: "cargo", code: 1, secs: 60, cmd: "cargo build" }, NOW);
  awareLive.signalAt = NOW;
  assert.ok(lookWaiting(NOW + MIN));
  assert.ok(!lookWaiting(NOW + 11 * MIN));
  awareLive.offer = { say: "", act: "game", gameId: "steam:1", name: "X", kind: "game" };
  awareLive.offerAt = NOW;
  assert.ok(offerWaiting(NOW + MIN));
  awareLive.offer = { say: "", name: "X", kind: "other" };
  assert.ok(!offerWaiting(NOW + MIN), "nothing to do: nothing waits");
  awareLive.signal = null;
  awareLive.offer = null;
});

// ---------------------------------------------------------------- show and act

const GAMES = [{ id: "steam:1245620", name: "ELDEN RING" }, { id: "steam:1643320", name: "S.T.A.L.K.E.R. 2: Heart of Chornobyl" }, { id: "steam:1091500", name: "Cyberpunk 2077" }];

test("the vision model's two lines are read with plain code", () => {
  assert.deepEqual(parseShowAct("KIND: game\nNAME: Elden Ring\nIt's a PS5 game case."), { kind: "game", name: "Elden Ring", text: "It's a PS5 game case." });
  assert.deepEqual(parseShowAct("**KIND:** Books\n**NAME:** \"Dune\"\nA paperback novel."), { kind: "book", name: "Dune", text: "A paperback novel." });
  assert.equal(parseShowAct("KIND: other\nNAME: none\nA coffee mug.").name, "");
  assert.equal(parseShowAct("KIND: gizmo\nNAME: X").kind, "other");
  assert.equal(parseShowAct("This is a video game case for the Switch.").kind, "game", "no format: guessed from the words");
  assert.equal(parseShowAct("A hardcover book about birds.").kind, "book");
});

test("a game case opens that game; a book goes on the reading list; a part gets a search", () => {
  assert.equal(matchGame("Elden Ring", GAMES).id, "steam:1245620");
  assert.equal(matchGame("STALKER 2", GAMES).id, "steam:1643320");
  assert.equal(matchGame("Cyberpunk 2077 Ultimate Edition", GAMES).id, "steam:1091500");
  assert.equal(matchGame("Halo Infinite", GAMES), null);
  assert.equal(matchGame("x", GAMES), null);
  const g = suggest({ kind: "game", name: "Elden Ring", text: "" }, GAMES, ", sir");
  assert.deepEqual([g.say, g.act, g.gameId, g.label], ["That's ELDEN RING, sir. Want me to start it?", "game", "steam:1245620", "Play"]);
  const missing = suggest({ kind: "game", name: "Halo Infinite", text: "" }, GAMES, ", sir");
  assert.equal(missing.act, "search");
  assert.equal(missing.query, "Halo Infinite game");
  const book = suggest({ kind: "book", name: "Dune", text: "" }, GAMES, "");
  assert.deepEqual([book.say, book.act], ["That's Dune. Shall I add it to your reading list?", "reading"]);
  const part = suggest({ kind: "part", name: "Noctua NF-A12x25", text: "" }, GAMES, ", sir");
  assert.deepEqual([part.act, part.query], ["search", "Noctua NF-A12x25 part"]);
  const mug = suggest({ kind: "other", name: "", text: "A coffee mug." }, GAMES, ", sir");
  assert.equal(mug.say, "A coffee mug.");
  assert.equal(mug.act, undefined, "nothing to do: no button, nothing runs");
  assert.equal(searchUrl("Noctua NF-A12x25 part"), "https://duckduckgo.com/?q=Noctua%20NF-A12x25%20part");
});

test("the reading list note: each book once", () => {
  const a = addToReading("", "Dune", "2026-12-27");
  assert.ok(a.added);
  assert.match(a.body, /- Dune \(added 2026-12-27\)$/);
  const b = addToReading(a.body, "dune", "2026-12-28");
  assert.equal(b.added, false);
  const c = addToReading(a.body, "Up", "2026-12-28");
  assert.ok(c.added, "a short title isn't mistaken for the header");
  assert.equal(c.body.split("\n").length, 3);
});

// ---------------------------------------------------------------- the day log's questions

test("which day a question means", () => {
  assert.equal(dayKey(NOW), "2026-12-27");
  assert.deepEqual(dayFromWords("what did i work on tuesday", NOW), { day: "2026-12-22", label: "on Tuesday" });
  assert.deepEqual(dayFromWords("sunday", NOW), { day: "2026-12-27", label: "today" });
  assert.equal(dayFromWords("last sunday", NOW).day, "2026-12-20");
  assert.equal(dayFromWords("yesterday", NOW).day, "2026-12-26");
  assert.equal(dayFromWords("the day before yesterday", NOW).day, "2026-12-25");
  assert.equal(dayFromWords("3 days ago", NOW).day, "2026-12-24");
  assert.deepEqual(dayFromWords("on december 20th", NOW), { day: "2026-12-20", label: "on December 20" });
  assert.equal(dayFromWords("12/30", NOW).day, "2025-12-30", "a date still to come means last year's");
  assert.equal(dayFromWords("whenever", NOW), null);
  assert.deepEqual(rangeFromWords("this week", NOW), { from: "2026-12-21", to: "2026-12-27", label: "this week" }, "weeks start on Monday");
  assert.deepEqual(rangeFromWords("last week", NOW), { from: "2026-12-14", to: "2026-12-20", label: "last week" });
  assert.equal(rangeFromWords("this month", NOW).from, "2026-12-01");
});

test("which question it is", () => {
  assert.deepEqual(parseDayAsk("What did I work on Tuesday?", NOW), { kind: "day", from: "2026-12-22", to: "2026-12-22", label: "on Tuesday" });
  assert.deepEqual(parseDayAsk("what did i do today", NOW).label, "today");
  assert.equal(parseDayAsk("what have i worked on this week", NOW).kind, "range");
  assert.deepEqual(parseDayAsk("when did I last play Stalker?", NOW), { kind: "last", what: "stalker", as: "game" });
  assert.deepEqual(parseDayAsk("when was the last time i worked on omnex", NOW), { kind: "last", what: "omnex", as: "project" });
  assert.deepEqual(parseDayAsk("when did i last use photoshop", NOW), { kind: "last", what: "photoshop", as: undefined });
  const g = parseDayAsk("how long did I game this week", NOW);
  assert.deepEqual([g.kind, g.focus, g.from, g.to], ["range", "games", "2026-12-21", "2026-12-27"]);
  const one = parseDayAsk("how long did i play valorant this week", NOW);
  assert.deepEqual([one.focus, one.game, one.label], ["games", "valorant", "this week"]);
  assert.equal(parseDayAsk("how long did i play stalker", NOW).label, "today");
  assert.equal(parseDayAsk("how long did i work yesterday", NOW).focus, "work");
  assert.equal(parseDayAsk("how long was i on the pc last week", NOW).focus, "all");
  assert.equal(parseDayAsk("play some music", NOW), null);
});

const SUM = {
  from: "2026-12-22", to: "2026-12-22", totalSecs: 5 * 3600 + 600,
  projects: [{ name: "Omnex", secs: 9000 }, { name: "Notes", secs: 1200 }],
  apps: [{ name: "Visual Studio Code", secs: 9600 }, { name: "Chrome", secs: 2400 }, { name: "Discord", secs: 300 }],
  games: [{ name: "S.T.A.L.K.E.R. 2", secs: 3900 }],
  days: [{ name: "2026-12-22", secs: 18600 }],
};

test("answers come from the sums, worded by plain code", () => {
  assert.equal(span(4200), "1 hour 10 minutes");
  assert.equal(span(7200), "2 hours");
  assert.equal(span(45 * 60), "45 minutes");
  assert.equal(span(20), "under a minute");
  assert.equal(dayAnswer(SUM, "on Tuesday", 6, ", sir"), "On Tuesday you were on the PC for 5 hours 10 minutes. You worked on Omnex (2 hours 30 minutes) and Notes (20 minutes). Mostly in Visual Studio Code and Chrome. You played S.T.A.L.K.E.R. 2 for 1 hour 5 minutes. We talked 6 times.");
  assert.equal(dayAnswer({ ...SUM, totalSecs: 0, projects: [], apps: [], games: [] }, "on Tuesday", 0, ", sir"), "I don't have anything in your day log for Tuesday, sir.");
  const week = { ...SUM, games: [{ name: "Stalker 2", secs: 4 * 3600 + 600 }, { name: "Valorant", secs: 7800 }] };
  assert.equal(rangeAnswer(week, { kind: "range", from: "", to: "", label: "this week", focus: "games" }, ", sir"), "You gamed 6 hours 20 minutes this week: Stalker 2, 4 hours 10 minutes and Valorant, 2 hours 10 minutes.");
  assert.equal(rangeAnswer(week, { kind: "range", from: "", to: "", label: "this week", focus: "games", game: "valorant" }, ""), "You played Valorant for 2 hours 10 minutes this week.");
  assert.equal(rangeAnswer({ ...SUM, games: [] }, { kind: "range", from: "", to: "", label: "today", focus: "games" }, ", sir"), "You didn't game today, sir.");
  assert.match(rangeAnswer(SUM, { kind: "range", from: "", to: "", label: "yesterday", focus: "work" }, ""), /^You worked on projects for 2 hours 50 minutes yesterday: Omnex, 2 hours 30 minutes and Notes, 20 minutes\.$/);
  const tue = new Date(2026, 11, 22, 21, 40).getTime();
  assert.equal(whenWords(tue, NOW), "on Tuesday at 9:40 PM");
  assert.equal(whenWords(NOW - 3600_000, NOW), "today at 2:00 PM");
  assert.equal(whenWords(new Date(2026, 10, 2, 9).getTime(), NOW), "on November 2");
  assert.equal(lastAnswer({ kind: "game", name: "S.T.A.L.K.E.R. 2", day: "2026-12-22", at: tue, secs: 3900 }, "stalker", NOW, ", sir"), "You last played S.T.A.L.K.E.R. 2 on Tuesday at 9:40 PM, for 1 hour 5 minutes that day.");
  assert.equal(lastAnswer(null, "minecraft", NOW, ", sir"), "I don't see minecraft in your day log, sir.");
  assert.equal(addr("name", "Aiden"), ", Aiden");
});

test("awareness card buttons: act:<id> is allowed, anything odd is dropped", async () => {
  const { cleanRich } = await import("../../src/lib/argus/talk/cardModel.ts");
  const r = cleanRich({ kind: "alert", buttons: [{ label: "Look", action: "act:look" }, { label: "Bad", action: "act:look; rm" }, { label: "Play", action: "act:do" }] });
  assert.deepEqual(r.buttons, [{ label: "Look", action: "act:look" }, { label: "Play", action: "act:do" }]);
});
