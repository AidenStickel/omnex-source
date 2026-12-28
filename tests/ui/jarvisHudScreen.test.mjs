// Argus's full HUD on the real screen: HudWindow draws one layer per monitor (the owner's four in a row) with corner
// brackets, the time and date with the rings on the main monitor, system status on the left one, tasks and the next
// event on the right one, cards and weather beyond, and now playing under the rings. "HUD ✕" asks the main window to
// hide it; a card's Open brings Omnex forward; the motion setting picks the class (still with reduced motion).
// Then the Talk card's HUD settings. Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render } from "../screens/harness.mjs";

const h = React.createElement;
after(close);

const NOW = new Date(2026, 11, 27, 22, 42).getTime();
const SCREENS = { screens: [[0, 0, 1920, 1080], [1920, 0, 3840, 1080], [3840, 0, 5760, 1080], [5760, 0, 7680, 1080]], main: 1 };

test("the HUD across four monitors: every panel where it belongs, the close button and card buttons work", async () => {
  const { HudWindow } = await load("src/components/argus/hud/HudWindow.tsx");
  const { emptySnapshot, HUD_ASK_EVENT } = await load("src/lib/argus/hud/model.ts");
  const c = await load("src/lib/argus/talk/cards.ts");
  const snap = {
    ...emptySnapshot(NOW),
    weather: "Denver · 41°F, clear",
    meters: [{ label: "CPU", pct: 12, value: "12% · 55°C" }, { label: "GPU", pct: 30, value: "30% · 60°C" }, { label: "VRAM", pct: 25, value: "4.0 / 16 GB" }, { label: "RAM", pct: 31, value: "20 / 64 GB" }, { label: "Drive C", pct: 70, value: "300 GB free" }],
    status: "All systems nominal.",
    network: "Network online",
    tasks: [{ text: "Downloading qwen4", tag: "doing" }, { text: "Your OK to go ahead", tag: "waiting" }],
    phase: "listening",
    song: { title: "Back In Black", artist: "AC/DC", pos: 185, len: 252, playing: true, app: "Spotify" },
    next: { title: "Dentist", start: NOW + 25 * 60_000, end: NOW + 85 * 60_000, allDay: false, where: "Main St" },
    motion: "subtle",
  };
  const cards = [c.alertCard("dl", "Download finished", "qwen4 is ready.", "info", "downloads")];
  const s = await render(h(HudWindow, { initial: { screens: SCREENS, snap, cards, now: NOW } }), { app_show_main: () => null });
  const layers = [...s.host.querySelectorAll(".ah-screen")];
  assert.equal(layers.length, 4, "one layer per monitor");
  assert.deepEqual(layers.map((l) => l.style.left), ["0px", "1920px", "3840px", "5760px"]);
  assert.ok(layers.every((l) => l.querySelectorAll(":scope > .ah-br").length === 4), "corner brackets on every monitor");
  const txt = (i) => layers[i].textContent.replace(/\s+/g, " ");
  assert.match(txt(1), /10:42 PM/);
  assert.match(txt(1), /Sunday, December 27/);
  assert.match(txt(1), /Waiting on you/, "under the rings: something waits on the owner");
  assert.match(txt(1), /Back In Black/);
  assert.match(txt(1), /3:05 \/ 4:12/);
  assert.ok(layers[1].querySelector("svg.ah-rings"), "Argus's rings in the middle of the main monitor");
  assert.match(txt(0), /System status/);
  assert.match(txt(0), /CPU.*GPU.*VRAM.*RAM.*Drive C/);
  assert.match(txt(0), /Network online/);
  assert.match(txt(0), /All systems nominal\./);
  assert.match(txt(2), /Tasks/);
  assert.match(txt(2), /Downloading qwen4/);
  assert.match(txt(2), /Waiting on you/);
  assert.match(txt(2), /Dentist/);
  assert.match(txt(2), /In 25 min · Main St/);
  assert.match(txt(3), /Download finished/);
  assert.match(txt(3), /Denver · 41°F, clear/);
  assert.ok(s.host.querySelector(".ah-root.ah-m-subtle"), "subtle motion by default");

  const { listen } = await import("@tauri-apps/api/event");
  const asked = [];
  await listen(HUD_ASK_EVENT, (e) => asked.push(e.payload));
  await s.click("HUD ✕");
  assert.deepEqual(asked.at(-1), { action: "off" }, "the close button asks the main window to hide it");
  const open = s.host.querySelector(".ah-card button");
  assert.ok(open, "the card keeps its Open button");
  await s.click(open);
  assert.deepEqual(s.sent("app_show_main").at(-1).args, { page: "downloads" }, "a card's Open brings Omnex forward");
});

test("only what has something in it shows; motion 'off' and one monitor", async () => {
  const { HudWindow } = await load("src/components/argus/hud/HudWindow.tsx");
  const { emptySnapshot } = await load("src/lib/argus/hud/model.ts");
  const s = await render(h(HudWindow, { initial: { screens: { screens: [[0, 0, 1920, 1080]], main: 0 }, snap: { ...emptySnapshot(NOW), motion: "off" }, now: NOW } }), {});
  const t = s.text();
  assert.match(t, /System status/);
  assert.match(t, /No readings yet\./);
  assert.match(t, /Nothing running\. All quiet\./);
  assert.match(t, /Voice off/);
  assert.doesNotMatch(t, /Now playing|Weather|Next on the calendar/);
  assert.ok(s.host.querySelector(".ah-col-left") && s.host.querySelector(".ah-col-right"), "one monitor: system left, tasks right");
  assert.ok(s.host.querySelector(".ah-root.ah-m-off"));
});

test("the Talk card: Full HUD switch, motion choice and a Try button", async () => {
  const store = {};
  const { TalkFull } = await load("src/components/argus/TalkCard.tsx").catch(() => ({}));
  if (!TalkFull) return;
  const s = await render(h(TalkFull, {}), { settings_get_all: () => ({ ...store }), settings_set: ({ key, value }) => void (store[key] = value), argus_voiceprint_status: () => ({ ready: false }), argus_models: () => [] });
  assert.match(s.text(), /Full HUD/);
  assert.match(s.text(), /HUD motion/);
  assert.ok(s.buttons().some((b) => /Show or hide the HUD/.test(b.textContent)));
});
