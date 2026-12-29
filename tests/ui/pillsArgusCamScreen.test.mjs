// Pill Tabs phase 2 (P2-B): the Argus and Camera hubs as Clean Slate A (docs/overhaul-looks/preview/r2-cs-a.js).
// Argus: the Live stage, the protocols as pills, "Calling it", "How … acts", HUD / Tune by mode, the buttons on the
// hub's title row. Camera: the section tabs and buttons on the title row, the three facts, "What can I do?" and
// Practice. Run: node --test tests/ui
import { test, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settle, settleUntil } from "../screens/harness.mjs";

const h = React.createElement;
after(close);
globalThis.Event = window.Event;
globalThis.CustomEvent = window.CustomEvent;

/** A stand-in for the hub's title row slot (PillHead draws it in the real app). */
function titleRow() {
  const el = document.createElement("div");
  el.id = "px-acts";
  el.className = "px-acts";
  document.body.appendChild(el);
  return el;
}
afterEach(() => {
  document.getElementById("px-acts")?.remove();
  delete document.documentElement.dataset.mode;
});

const answers = (store) => ({
  settings_get_all: () => ({ ...store }),
  settings_set: ({ key, value }) => void (store[key] = value),
  companion_show: null,
  memory_list: [],
  camera_models: [],
  camera_folder: { path: "" },
  camera_files: [],
});

test("protocol pills: a short line from each protocol's steps", async () => {
  const { protoLine } = await load("src/components/argus/ProtoPills.tsx");
  const { READY } = await load("src/lib/argus/control/protocols.ts");
  const line = (id) => protoLine(READY.find((p) => p.id === id).steps);
  assert.equal(line("gaming"), "GPU to games, Neon Shift lights");
  assert.equal(line("focus"), "Argus blue lights, Do Not Disturb");
  assert.equal(protoLine([{ kind: "say", value: "Hi" }]), "No steps yet");
});

test("Argus hub: Live stage, protocol pills, Calling it, How it acts, and the buttons on the title row", async () => {
  const slot = titleRow();
  const store = {};
  const { CompanionPage } = await load("src/pages/CompanionPage.tsx");
  const s = await render(h(CompanionPage), answers(store));
  await settleUntil(() => !!s.host.querySelector('[aria-label="Protocols"] button'), 6000);
  const card = (t) => s.host.querySelector(`section[aria-label="${t}"]`);
  assert.ok(card("Live stage"), "the Live stage panel");
  assert.match(card("Live stage").textContent, /Use Argus/, "switch to Argus from the stage");
  const pills = [...s.host.querySelectorAll('[aria-label="Protocols"] button')].map((b) => b.querySelector("b").textContent);
  assert.deepEqual(pills, ["Gaming", "Work", "Night", "Focus", "New by voice"]);
  assert.ok(card("Calling it") && /Wake word/.test(card("Calling it").textContent));
  assert.ok(card("How CRT Bot acts"), "How it acts, named for the character");
  assert.ok(card("Speech bubble"), "Simple mode: CRT Bot's third panel is the speech bubble");
  assert.equal(s.host.querySelectorAll('section[aria-label="Speech bubble"]').length, 1, "not repeated in the cards");
  assert.equal(s.host.querySelectorAll('section[aria-label="Calling it"]').length, 1, "Calling it isn't repeated");
  assert.ok(card("Right now"), "Right now moved into the cards");
  // The buttons went up to the title row; Simple shows on, Reset and Talk.
  const up = [...slot.querySelectorAll("button")].map((b) => b.textContent.trim());
  assert.ok(up.includes("↺ Reset") && up.some((t) => /Talk to CRT Bot/.test(t)), up.join(" | "));
  assert.ok(!up.includes("What's new"), "What's new is Advanced only");
  assert.ok(slot.querySelector('[aria-label="Companion on"]'));
  let heard = 0;
  const on = () => heard++;
  window.addEventListener("omnex:voice-listen", on);
  await React.act(async () => [...slot.querySelectorAll("button")].find((b) => /Talk to/.test(b.textContent)).click());
  window.removeEventListener("omnex:voice-listen", on);
  assert.equal(heard, 1, "Talk listens for one command");
  // New by voice opens Control's full settings, where protocols are made and edited.
  await s.click("New by voice");
  await settleUntil(() => !!s.host.querySelector('[role="dialog"][aria-label="Control: all settings"]'));
  await s.unmount();
});

test("Argus hub, Advanced: Tune everything on top, more buttons on the title row; Argus gets its own How it acts", async () => {
  document.documentElement.dataset.mode = "advanced";
  const slot = titleRow();
  const store = { "companion.character": "hologram" };
  const { CompanionPage } = await load("src/pages/CompanionPage.tsx");
  const s = await render(h(CompanionPage), answers(store));
  await settleUntil(() => !!s.host.querySelector('section[aria-label="How Argus acts"] [aria-label="Speaks up"]'), 6000);
  const top = s.host.querySelector(".agx");
  assert.ok(top.querySelector('section[aria-label="Tune everything"]'), "Tune everything in the side column");
  assert.match(top.textContent, /Use CRT Bot/);
  const acts = top.querySelector('section[aria-label="How Argus acts"]');
  assert.deepEqual([...acts.querySelectorAll('[aria-label="Personality"] button')].map((b) => b.textContent), ["Adapts to me", "British butler", "Professional"]);
  await s.click([...acts.querySelectorAll('[aria-label="Speaks up"] button')].find((b) => b.textContent === "Only when asked"));
  await settleUntil(() => store["argus.proactivity"] === "asked");
  const up = [...slot.querySelectorAll("button")].map((b) => b.textContent.trim());
  for (const t of ["What's new", "▶ Test it"]) assert.ok(up.includes(t), t);
  await s.unmount();
});

test("Camera hub: tabs and buttons on the title row, facts, What can I do? and Practice", async () => {
  const slot = titleRow();
  const store = {};
  const { CameraPage } = await load("src/pages/CameraPage.tsx");
  const s = await render(h(CameraPage), answers(store));
  await settleUntil(() => /What can I do\?/.test(s.text()), 8000);
  const tabs = slot.querySelector('.px-tabs[role="tablist"]');
  assert.ok(tabs, "the section tabs are pill tabs on the title row");
  assert.deepEqual([...tabs.querySelectorAll("button")].map((b) => b.textContent), ["Live", "Gestures", "Face & body", "Games", "Scan & record"], "Settings is the hub's gear");
  assert.ok(!s.host.querySelector(".cam-tabs:not(.cam-subtabs)"), "no second tab row in the page");
  const up = [...slot.querySelectorAll("button")].map((b) => b.getAttribute("aria-label") || b.textContent.trim());
  assert.ok(up.includes("✨ Teach a new gesture") && up.includes("Force camera off"), up.join(" | "));
  assert.ok(!up.includes("Calibrate camera"), "Calibrate is Advanced only");
  // Facts under the camera.
  const facts = s.host.querySelector('[aria-label="Camera facts"]').textContent;
  assert.match(facts, /Profile: My gestures/);
  assert.match(facts, /Hands-free mouse/);
  assert.match(facts, /Stays on this PC/);
  // What can I do? and Practice are two panels.
  assert.ok(s.host.querySelector('section[aria-label="What can I do?"]'));
  assert.ok(s.host.querySelector('section[aria-label="Practice"]'));
  assert.match(s.text(), /Practice needs the camera/);
  // The Settings gear opens Settings: its tab shows while open.
  await React.act(async () => window.dispatchEvent(new CustomEvent("omnex:camera-tab", { detail: "settings" })));
  await settle();
  assert.ok([...slot.querySelectorAll(".px-tabs button")].some((b) => b.textContent === "Settings" && b.classList.contains("on")));
  await React.act(async () => [...slot.querySelectorAll(".px-tabs button")].find((b) => b.textContent === "Gestures").click());
  await settleUntil(() => /What your hands do/.test(s.text()));
  await s.unmount();
  await settle(100);
});

test("Camera facts: says so when a feature may use the cloud", async () => {
  const store = { "camera.where.showAsk": "cloud" };
  const { CamFacts } = await load("src/components/camera/CamFacts.tsx");
  const { decodeCamera } = await load("src/lib/camera/settings.ts");
  const s = await render(h(CamFacts, { s: decodeCamera(store) }), answers(store));
  assert.match(s.text(), /Cloud allowed/);
  assert.match(s.text(), /1 feature may ask the cloud/);
  await s.unmount();
});
