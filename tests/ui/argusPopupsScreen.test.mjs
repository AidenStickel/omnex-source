// Argus's popup cards on the real screen (owner, 2026-12-27): HudPanels draws every kind beside Argus (welcome, now
// playing, while you were away, system status, timer, answer, alert, what I'm doing) with working buttons: Stop goes
// back to the main window, rows and Open bring Omnex forward on their page, × dismisses, the mouse holds a card.
// Then the main window's card runtime (cardsRt.ts): timers, alerts (download, Guardian, camera), answers, weather
// and the group switches. Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settle, settleUntil } from "../screens/harness.mjs";

const h = React.createElement;
after(close);

const H = (s) => s.host;
const NOW = Date.now();

test("HUD cards: every kind draws, Stop / Open / rows / × work, the mouse holds a card", async () => {
  const { HudPanels } = await load("src/companion/HudPanels.tsx");
  const { HudStore, cleanPanel, HUD_ACTION_EVENT } = await load("src/lib/argus/talk/hud.ts");
  const c = await load("src/lib/argus/talk/cards.ts");
  const hud = new HudStore();
  const talk = { hud, side: () => "right", hidePanel: (id) => hud.hide(id), holdPanel: (id, on) => hud.hold(id, on, Date.now()), setWantH: () => {} };
  const rt = { hd: { talk }, cursor: null };
  const health = { at: 0, cpuLoad: 12, cpuC: 55, tempSource: "", gpu: { name: "RTX", load: 30, usedMb: 4096, totalMb: 16384, heatC: 60, hotspotC: null }, ramUsedMb: 20480, ramTotalMb: 65536, disks: [{ mount: "C:\\", freeGb: 300, totalGb: 1000 }], gpuProcs: [], ramProcs: [], cpuProcs: [], game: null, fullscreen: false, tempNote: null };
  const first = [
    c.welcomeCard("Welcome home, sir.", new Date(2026, 11, 27, 18, 5), "Denver: 41°F, clear", true),
    c.nowPlayingCard("Back In Black", 12, 33, 60, false),
    c.awayCard([{ text: "qwen4 finished downloading.", open: "downloads" }], true),
    c.systemCard(health, [], true),
    c.timerCard("timer-1", "5 minutes timer", NOW + 125_000, false),
  ];
  for (const p of first) hud.show(cleanPanel(p), NOW);
  const actions = [];
  const { listen } = await import("@tauri-apps/api/event");
  const s = await render(h(HudPanels, { rt, w: 1100, h: 700, stage: 520, size: 400 }), { app_show_main: () => null });
  await listen(HUD_ACTION_EVENT, (e) => actions.push(e.payload));
  const kinds = () => [...H(s).querySelectorAll(".hud-panel")].map((e) => e.getAttribute("data-kind"));
  assert.deepEqual(kinds().sort(), ["away", "nowPlaying", "system", "timer", "welcome"]);
  assert.match(s.text(), /Welcome home, sir\./);
  assert.match(s.text(), /Denver: 41°F, clear/);
  assert.match(s.text(), /Back In Black/);
  assert.match(s.text(), /0:12 \/ 0:33/);
  assert.match(s.text(), /All systems nominal\./);
  assert.match(s.text(), /4\.0 \/ 16 GB/);
  assert.match(s.text(), /2:0[45]/, "the countdown");
  assert.ok(H(s).querySelector('[role="timer"]'));

  // Stop → the main window (stops the welcome song); the card goes.
  await s.click("Stop");
  assert.deepEqual(actions, [{ id: "now-playing", action: "stop" }]);
  await settleUntil(() => !kinds().includes("nowPlaying"));
  assert.ok(!kinds().includes("nowPlaying"));
  // A row opens its page; Details opens the Companion page (the Guardian).
  await s.click("qwen4 finished downloading.");
  await s.click("Details");
  assert.deepEqual(s.sent("app_show_main").map((x) => x.args.page), ["downloads", "companion"]);
  // × dismisses.
  await s.click(H(s).querySelector('[aria-label="Dismiss While you were away"]'));
  await settleUntil(() => !kinds().includes("away"));
  assert.ok(!kinds().includes("away"));

  // The rest of the kinds (the welcome card has gone by then: five cards show at most).
  hud.hide("welcome");
  for (const p of [c.answerCard("How far is the moon?", "About 384,000 kilometers."), c.alertCard("disk", "Low disk space", "Drive G: has only 5 GB free.", "urgent", "storage")]) hud.show(cleanPanel(p), Date.now());
  hud.show(cleanPanel(c.activityCard({ phase: "working", plan: ["Open Spotify", "Set the volume"], status: "", ask: "Which playlist?", countdown: null, hands: false, handsPending: false, song: null, timers: [], downloads: [], queue: null, now: Date.now() }, 0)), Date.now());
  await settleUntil(() => kinds().includes("activity"));
  assert.ok(kinds().includes("answer") && kinds().includes("alert"));
  assert.match(s.text(), /About 384,000 kilometers\./);
  assert.match(s.text(), /Waiting on you/);
  assert.match(s.text(), /Your answer: Which playlist\?/);
  assert.ok(H(s).querySelector(".hud-lv-urgent"), "urgent alerts get the strong edge");
  await s.click("Open");
  assert.equal(s.sent("app_show_main").at(-1).args.page, "storage");

  // The mouse on a card: it doesn't fade; it stays a little after the mouse leaves.
  const ans = [...H(s).querySelectorAll(".hud-panel")].find((e) => e.getAttribute("data-kind") === "answer");
  await React.act(async () => ans.dispatchEvent(new window.MouseEvent("mouseover", { bubbles: true, relatedTarget: window.document.body })));
  await settle();
  const held = hud.list.find((p) => p.id === "answer");
  assert.equal(held.held, true);
  assert.equal(HudStore.alpha(held, held.until + 5000), 1);

  // A plain text panel still closes on a click.
  hud.show(cleanPanel({ id: "pc", title: "PC status", lines: ["CPU 12%"] }), Date.now());
  await settleUntil(() => kinds().includes("text"));
  await s.click(H(s).querySelector('[data-kind="text"]'));
  await settleUntil(() => !kinds().includes("text"));
  assert.ok(!kinds().includes("text"));
});

test("card runtime: timers count down then ring, alerts, answers, weather, group switches", async () => {
  const rt = await load("src/lib/argus/talk/cardsRt.ts");
  const { talk } = await load("src/lib/argus/talk/state.ts");
  const { HUD_EVENT } = await load("src/lib/argus/talk/hud.ts");
  const { DOWNLOAD_DONE_EVENT } = await load("src/lib/downloads.ts");
  const shown = [];
  await render(h("div"), { downloads_list: { active: [], history: [] }, automation_status: { counts: {} } });
  const { listen, emit } = await import("@tauri-apps/api/event");
  await listen(HUD_EVENT, (e) => shown.push(e.payload));
  const last = () => shown.at(-1)?.panel;
  Object.assign(talk, { argus: true });
  Object.assign(talk.s, { panels: true, cardsWelcome: true, cardsTimers: true, cardsAnswers: true, cardsAlerts: true, cardsActivity: true });

  rt.timerStarted(0.3, "timer");
  await settleUntil(() => !!last());
  assert.equal(last().kind, "timer");
  assert.equal(last().ttlMs, 0);
  assert.ok(last().endsAt > Date.now());
  await settleUntil(() => last()?.status === "Time's up.", 3000);
  assert.equal(last().status, "Time's up.", "the done card replaces the countdown");
  assert.equal(last().id, shown[0].panel.id);

  rt.timerStarted(60, "stretch");
  await settleUntil(() => last()?.big === "stretch");
  rt.onStep({ action: "timers_cancel", args: {} }, { say: "Cancelled 1 timer." });
  await settleUntil(() => !!shown.at(-1)?.hide);
  assert.equal(shown.at(-1).hide, last()?.id ?? shown.at(-2).panel.id);

  rt.onStep({ action: "camera", args: { op: "power", arg: "on" } }, { say: "Camera on." });
  await settleUntil(() => last()?.title === "Camera on");
  assert.equal(last().kind, "alert");
  rt.onStep({ action: "argus_mind", args: { op: "weather" } }, { say: "In Denver it's 41 degrees and clear." });
  await settleUntil(() => last()?.title === "Weather");
  rt.answerShown("Who wrote Dune?", "Frank Herbert.");
  await settleUntil(() => last()?.kind === "answer" && last()?.body === "Frank Herbert.");
  rt.guardianShown({ key: "disk:C:\\", level: "warn", text: "Drive C: has only 9.0 GB free." });
  await settleUntil(() => last()?.title === "Low disk space");
  const n = shown.length;
  rt.guardianShown({ key: "hog:x", level: "info", text: "x holds 2 GB." });
  await settle(20);
  assert.equal(shown.length, n, "info lines don't pop up");

  rt.startCards();
  await React.act(async () => emit(DOWNLOAD_DONE_EVENT, { id: "1", name: "qwen4", ok: true }));
  await settleUntil(() => last()?.title === "Download finished");
  assert.equal(last().body, "qwen4 is done.");

  // A group switched off: no card.
  talk.s.cardsAlerts = false;
  const m = shown.length;
  rt.onStep({ action: "camera", args: { op: "power", arg: "off" } }, { say: "Camera off." });
  await settle(20);
  assert.equal(shown.length, m);
  // HUD panels off: nothing at all, not even the plain panels.
  talk.s.panels = false;
  rt.answerShown("q", "a");
  rt.onStep({ action: "pc_status", args: {} }, { say: "The processor is at 12 percent." });
  await settle(20);
  assert.equal(shown.length, m);
  talk.s.panels = true;
  talk.s.cardsAlerts = true;
  rt.stopCards();
  talk.argus = false;
});
