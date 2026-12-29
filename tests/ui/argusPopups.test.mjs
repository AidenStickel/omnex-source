// Argus's popup cards (owner, 2026-12-27; spec docs/superpowers/specs/2026-12-27-argus-popups.md): the card model
// (kinds, cleaning, fade times by kind, hover hold, cards that stay while the song plays or a timer runs), the
// builders (welcome, now playing, while you were away, system status, timers, answers, alerts, "What I'm doing"),
// the voice steps that show cards, and the welcome routine's card order. Run: node --test tests/ui
import test from "node:test";
import assert from "node:assert/strict";
import { cleanRich, countdown, HOVER_GRACE_MS, KIND_TTL, TIMER_STALE_MS, URGENT_TTL } from "../../src/lib/argus/talk/cardModel.ts";
import { cleanPanel, HudStore, MAX_PANELS } from "../../src/lib/argus/talk/hud.ts";
import {
  activityCard, activityRows, alertCard, answerCard, awayCard, busyNow, cameraAlert, cardForStep, doingSay, downloadAlert, guardianAlert,
  nowPlayingCard, sampleCards, songTitle, spanWords, systemCard, timerCard, timerDoneCard, timerInfo, weatherCard, welcomeCard,
} from "../../src/lib/argus/talk/cards.ts";
import { runWelcome } from "../../src/lib/argus/talk/welcomePlan.ts";

test("card model: known kinds, rich parts cleaned, bad actions and pages dropped", () => {
  assert.equal(cleanRich({ kind: "nope" }).kind, "text");
  const r = cleanRich({
    kind: "away",
    rows: Array.from({ length: 9 }, (_, i) => ({ text: `row ${i}`, open: i === 0 ? "downloads" : i === 1 ? "../etc" : undefined })),
    buttons: [{ label: "Stop", action: "stop" }, { label: "Bad", action: "rm -rf" }, { label: "Open", action: "open:storage" }, { label: "Gone", action: "dismiss" }, { label: "X", action: "open:camera" }],
    meters: [{ label: "CPU", pct: 140, value: "140%" }, { label: "", pct: 1, value: "" }],
    progress: { pos: 50, len: 30 },
    endsAt: -5,
  });
  assert.equal(r.rows.length, 6);
  assert.equal(r.rows[0].open, "downloads");
  assert.equal(r.rows[1].open, undefined, "a page name that isn't a plain word is dropped");
  assert.deepEqual(r.buttons.map((b) => b.action), ["stop", "open:storage", "dismiss"]);
  assert.equal(r.meters.length, 1);
  assert.equal(r.meters[0].pct, 100);
  assert.deepEqual(r.progress, { pos: 30, len: 30 });
  assert.equal(r.endsAt, undefined);
});

test("card model: fade times by kind (10–30 s), now playing and timers stay, old panels unchanged", () => {
  assert.equal(cleanPanel({ id: "w", kind: "welcome", big: "Welcome home, sir." }).ttlMs, KIND_TTL.welcome);
  assert.equal(cleanPanel({ id: "n", kind: "nowPlaying", big: "Song" }).ttlMs, 0);
  assert.equal(cleanPanel({ id: "t", kind: "timer", big: "5 minutes timer", endsAt: 99 }).ttlMs, 0);
  assert.equal(cleanPanel({ id: "a", kind: "alert", body: "Drive C", level: "urgent" }).ttlMs, URGENT_TTL);
  for (const k of ["welcome", "away", "system", "answer", "alert", "activity"]) assert.ok(KIND_TTL[k] >= 10_000 && KIND_TTL[k] <= 30_000, k);
  const old = cleanPanel({ id: "pc", title: "PC status", lines: ["CPU 12%"], ttlMs: 20000 });
  assert.equal(old.kind, "text");
  assert.equal(old.ttlMs, 20000);
  assert.equal(cleanPanel({ id: "x", kind: "away" }), null, "a card with nothing to show is dropped");
  assert.ok(cleanPanel({ id: "x", kind: "away", status: "Nothing much happened." }));
});

test("HUD store: hover holds a card, updates stay in place, cards that stay are kept, stale countdowns go", () => {
  const h = new HudStore();
  const card = (id, ttlMs, extra = {}) => cleanPanel({ id, title: id, kind: "answer", body: id, ttlMs, ...extra });
  h.show(card("a", 5000), 0);
  assert.equal(h.hold("a", true, 1000), true);
  assert.equal(h.prune(9000), false, "held: not pruned past its time");
  assert.equal(HudStore.alpha(h.list[0], 9000), 1);
  h.hold("a", false, 9000);
  assert.ok(h.list[0].until >= 9000 + HOVER_GRACE_MS, "after the mouse leaves it stays a little");
  assert.equal(h.prune(9000 + HOVER_GRACE_MS + 1), true);

  h.show(cleanPanel({ id: "np", kind: "nowPlaying", big: "Song" }), 0);
  for (const id of ["b", "c", "d", "e", "f", "g", "h", "i", "j"]) h.show(card(id, 20000), 100);
  assert.equal(h.list.length, MAX_PANELS);
  assert.ok(h.list.some((p) => p.id === "np"), "now playing stays while the song plays");
  assert.equal(h.list.some((p) => p.id === "b"), false, "the oldest fading card went");
  const at = h.list.findIndex((p) => p.id === "d");
  h.show(card("d", 20000, { body: "updated" }), 200);
  assert.equal(h.list.findIndex((p) => p.id === "d"), at, "an update stays where it is");
  assert.equal(h.list[at].body, "updated");

  const t = new HudStore();
  t.show(cleanPanel(timerCard("timer-1", "5 minutes timer", 1000, false)), 0);
  assert.equal(t.prune(1000 + TIMER_STALE_MS - 1), false, "a countdown stays until the done card replaces it");
  assert.equal(t.prune(1000 + TIMER_STALE_MS + 1), true, "…or goes long after its end if none came");
});

test("welcome cards: the line, time, date, weather only when known; song title cleaned; now playing has Stop", () => {
  const w = welcomeCard("Welcome home, sir.", new Date(2026, 11, 27, 18, 5), "Denver: 41°F, partly cloudy", true);
  assert.equal(w.big, "Welcome home, sir.");
  assert.match(w.sub, /6:05.*December 27/);
  assert.deepEqual(w.lines, ["Denver: 41°F, partly cloudy"]);
  assert.equal(w.ttlMs, 0, "stays while the routine runs");
  assert.deepEqual(welcomeCard("Welcome home.", new Date(), null).lines, []);
  assert.equal(welcomeCard("Welcome home.", new Date(), null).ttlMs, KIND_TTL.welcome);

  assert.equal(songTitle("C:\\Music\\01 - AC_DC - Back In Black (Official Video) [HD].mp3"), "AC DC – Back In Black");
  assert.equal(songTitle("/home/x/Iron Man Theme 320kbps.flac"), "Iron Man Theme");
  assert.equal(songTitle("song.mp3"), "song");
  assert.equal(songTitle(""), "Welcome song");

  const np = nowPlayingCard("Back In Black", 12.4, 33, 15, true);
  assert.equal(np.ttlMs, 0);
  assert.deepEqual(np.progress, { pos: 12.4, len: 33 });
  assert.equal(np.meters[0].pct, 15);
  assert.match(np.meters[0].value, /lowered/);
  assert.deepEqual(np.buttons, [{ label: "Stop", action: "stop" }]);
});

test("while you were away and system status cards", () => {
  const a = awayCard([{ text: "Model finished downloading.", open: "downloads" }, { text: "A reminder rang: stretch.", open: "voicecontrol" }]);
  assert.deepEqual(a.rows.map((r) => r.open), ["downloads", "voicecontrol"]);
  assert.equal(awayCard([]).status, "Nothing much happened.");

  const h = { at: 0, cpuLoad: 12.4, cpuC: 55, tempSource: "", gpu: { name: "RTX", load: 30, usedMb: 4096, totalMb: 16384, heatC: 60, hotspotC: null }, ramUsedMb: 20480, ramTotalMb: 65536, disks: [{ mount: "C:\\", freeGb: 300, totalGb: 1000 }, { mount: "G:\\", freeGb: 5, totalGb: 2000 }], gpuProcs: [], ramProcs: [], cpuProcs: [], game: null, fullscreen: false, tempNote: null };
  const ok = systemCard(h, []);
  assert.deepEqual(ok.meters.map((m) => m.label), ["CPU", "GPU", "VRAM", "RAM", "Drive G", "Drive C"]);
  assert.equal(ok.meters[0].value, "12% · 55°C");
  assert.equal(ok.meters[2].value, "4.0 / 16 GB");
  assert.equal(ok.status, "All systems nominal.");
  const bad = systemCard(h, [{ key: "disk:G:\\", level: "warn", text: "Drive G: has only 5.0 GB free." }]);
  assert.equal(bad.status, "Drive G: has only 5.0 GB free.");
  assert.equal(bad.level, "warn");
  assert.equal(bad.meters.find((m) => m.label === "Drive G").warn, true);
  assert.equal(systemCard(null, []).status, "No readings yet.");
  assert.deepEqual(ok.buttons, [{ label: "Details", action: "open:companion" }]);
});

test("timers and reminders: countdown card, done card, labels, countdown text", () => {
  assert.deepEqual(timerInfo(300, "timer"), { reminder: false, label: "5 minutes timer" });
  assert.deepEqual(timerInfo(90, "check the build"), { reminder: true, label: "check the build" });
  assert.equal(spanWords(5400), "1 hour 30 minutes");
  assert.equal(spanWords(45), "45 seconds");
  const c = timerCard("timer-1", "5 minutes timer", 1_000_000, false);
  assert.equal(c.kind, "timer");
  assert.equal(c.ttlMs, 0);
  assert.equal(c.endsAt, 1_000_000);
  const d = timerDoneCard("timer-1", "5 minutes timer", false);
  assert.equal(d.id, "timer-1", "the done card replaces the countdown");
  assert.equal(d.endsAt, undefined);
  assert.equal(d.status, "Time's up.");
  assert.equal(countdown(65_000), "1:05");
  assert.equal(countdown(1), "0:01");
  assert.equal(countdown(3_725_000), "1:02:05");
  assert.equal(countdown(-5), "0:00");
});

test("answers, weather and alerts", () => {
  const a = answerCard("How far is the moon?", "About 384,000 kilometers.");
  assert.equal(a.kind, "answer");
  assert.equal(a.sub, "How far is the moon?");
  assert.equal(weatherCard("It's 41 degrees.").title, "Weather");
  const dl = downloadAlert({ name: "qwen4", ok: true });
  assert.equal(dl.title, "Download finished");
  assert.deepEqual(dl.buttons, [{ label: "Open", action: "open:downloads" }]);
  assert.equal(downloadAlert({ name: "x", ok: false, error: "disk full" }).body, "x: disk full");
  const disk = guardianAlert({ key: "disk:C:\\", level: "urgent", text: "Drive C: has only 1.0 GB free." });
  assert.equal(disk.title, "Low disk space");
  assert.equal(disk.ttlMs, URGENT_TTL);
  assert.deepEqual(disk.buttons, [{ label: "Open", action: "open:storage" }]);
  assert.equal(guardianAlert({ key: "gpuHeat", level: "warn", text: "Hot." }).title, "PC Guardian");
  assert.equal(cameraAlert(true).title, "Camera on");
  assert.equal(cameraAlert(false).title, "Camera off");
  assert.ok(cleanPanel(alertCard("k", "T", "text")), "alerts pass the cleaner");
  for (const p of sampleCards(0)) assert.ok(cleanPanel(p), p.id);
});

test("voice steps that show cards: camera on/off, weather, answers; failures show nothing", () => {
  assert.equal(cardForStep("camera", { op: "power", arg: "on" }, "Camera on.").card.title, "Camera on");
  assert.equal(cardForStep("camera", { op: "power", arg: "off" }, "Camera off.").group, "alerts");
  assert.equal(cardForStep("argus_mind", { op: "weather" }, "In Denver it's 41 degrees.").card.title, "Weather");
  assert.equal(cardForStep("companion", { op: "weather" }, "Sunny.").group, "answers");
  assert.equal(cardForStep("argus_mind", { op: "ask", arg: "who wrote dune" }, "Frank Herbert.").card.sub, "who wrote dune");
  assert.equal(cardForStep("argus_mind", { op: "weather" }, "I couldn't reach the weather."), null);
  assert.equal(cardForStep("open_app", {}, "Opening Spotify."), null);
});

test("what I'm doing: tasks and what waits on the owner, shown by itself during multi-step work", () => {
  const base = { phase: "wake", plan: [], status: "", ask: null, countdown: null, hands: false, handsPending: false, song: null, timers: [], downloads: [], queue: null, now: 0 };
  assert.deepEqual(activityRows(base), []);
  assert.equal(activityCard(base, 15000).status, "Nothing right now. All quiet.");
  assert.equal(doingSay([], "sir", ""), "Nothing at the moment, sir. All quiet.");
  const busy = { ...base, phase: "working", plan: ["Open Spotify", "Set the volume to 40"], song: "Back In Black", timers: [{ label: "5 minutes timer", endsAt: 65_000 }], downloads: ["qwen4"], queue: { running: 1, queued: 2 } };
  const rows = activityRows(busy);
  assert.deepEqual(rows.map((r) => r.text), ["Open Spotify", "Set the volume to 40", "Playing Back In Black", "5 minutes timer: 1:05 left", "Downloading qwen4", "1 AI task running, 2 queued"]);
  assert.equal(rows.find((r) => r.text.startsWith("Downloading")).open, "downloads");
  assert.equal(busyNow(busy), true);
  assert.equal(busyNow({ ...base, phase: "working", plan: ["One step"] }), false, "one step isn't multi-step work");
  assert.equal(busyNow({ ...base, hands: true }), true);
  const wait = activityRows({ ...base, phase: "confirm", countdown: 8, handsPending: true });
  assert.deepEqual(wait.map((r) => r.tag), ["waiting", "waiting"]);
  assert.match(wait[0].text, /8 s/);
  assert.equal(doingSay(rows, "name", "Sam"), "Right now: open Spotify, set the volume to 40 and 4 other things.");
  assert.match(doingSay(wait, "none", ""), /^I'm waiting on you for 2 things\.$/);
});

/** The welcome routine with a fake clock (as in welcomeHome.test.mjs), recording its card steps in order. */
function routine(o = {}) {
  let t = 0;
  let playing = false;
  let cancel = false;
  const seq = [];
  const d = {
    say: async () => void (seq.push("say"), (t += 2000)),
    play: async () => (seq.push("play"), o.playErr ? o.playErr : ((playing = true), "")),
    playing: () => playing,
    setFade: () => {},
    stop: () => void (seq.push("stop"), (playing = false)),
    celebrate: () => void seq.push("celebrate"),
    lights: () => new Promise(() => {}),
    brief: async () => void (seq.push("brief"), (t += 4000)),
    sleep: async (ms) => {
      t += ms;
      if (o.cancelAt !== undefined && t >= o.cancelAt) cancel = true;
    },
    now: () => t,
    cancelled: () => cancel,
    card: (step) => seq.push(`card:${step}`),
  };
  return { d, seq };
}

test("welcome routine: welcome card with the line, now playing with the song, status and away right after, now playing goes when it stops", async () => {
  const r = routine();
  assert.equal(await runWelcome(r.d, "Welcome home, sir.", "C:\\song.mp3"), "done");
  assert.deepEqual(r.seq, ["card:welcome", "say", "play", "card:nowPlaying", "card:status", "celebrate", "stop", "card:songEnd", "brief"]);

  const none = routine();
  await runWelcome(none.d, "Welcome home, sir.", "");
  assert.deepEqual(none.seq, ["card:welcome", "say", "card:status", "celebrate", "brief"], "no song: no now playing card");

  const bad = routine({ playErr: "file missing" });
  await runWelcome(bad.d, "Welcome home, sir.", "C:\\gone.mp3");
  assert.ok(!bad.seq.includes("card:nowPlaying"), "a song that didn't start shows no now playing card");

  const stopped = routine({ cancelAt: 10_000 });
  assert.equal(await runWelcome(stopped.d, "Welcome home, sir.", "C:\\song.mp3"), "cancelled");
  assert.ok(!stopped.seq.includes("brief"));
  assert.ok(stopped.seq.includes("card:nowPlaying"));
});
