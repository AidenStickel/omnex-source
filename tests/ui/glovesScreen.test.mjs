// Settings → Gloves on the real card (fake Rust): the found list, Pair / Unpair, the switches (Rust ones go to
// gloves_set, the window ones to this PC's settings), live finger bars from omnex://glove, the buzz test, the
// simulated glove's last buzz, calibration end to end (saved and read back by the runtime) and "calibrate my
// gloves" starting it. Also the runtime's handState() and buzz() as hands on screen will call them.
// Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settleUntil } from "../screens/harness.mjs";

const h = React.createElement;
after(close);

const glove = (over = {}) => ({ id: "glove-R1", hand: "R", name: "", fw: "1.0.0", paired: false, sim: false, battery: 76, rate: 98, ageMs: 12, addr: "192.168.1.40", rssi: -55, ...over });
const status = (gloves, over = {}) => ({ on: true, wifi: false, sim: false, listening: true, bind: "127.0.0.1:9876", port: 9876, error: null, rejected: 0, gloves, simBuzz: null, ...over });

test("Gloves card: find, pair, switches, live bars, buzz test and unpair", async () => {
  const store = {};
  let st = status([glove()]);
  const answers = {
    settings_get_all: () => ({ ...store }),
    settings_set: ({ key, value }) => void (store[key] = value),
    gloves_status: () => st,
    gloves_set: (a) => (st = status(st.gloves, { ...a, wifi: a.wifi ?? st.wifi, sim: a.sim ?? st.sim })),
    gloves_pair: ({ id }) => (st = status([glove({ id, paired: true, name: "Right glove" })])),
    gloves_unpair: ({ id }) => (st = status([glove({ id })])),
    gloves_buzz: () => 1,
  };
  const { default: GlovesCard } = await load("src/components/gloves/GlovesCard.tsx");
  const { emit } = await import("@tauri-apps/api/event");
  const s = await render(h(GlovesCard), answers);
  await settleUntil(() => /glove-R1/.test(s.text()));
  assert.match(s.text(), /Found, not paired/);
  assert.match(s.text(), /Battery 76% · 98 packets\/s · strong Wi-Fi/);
  assert.match(s.text(), /Listening on this PC only \(port 9876\)/);
  assert.throws(() => s.button("Test buzz"), "no buzz for an unpaired glove");

  await s.click("Pair");
  await settleUntil(() => /Paired glove-R1/.test(s.text()));
  assert.deepEqual(s.sent("gloves_pair")[0].args, { id: "glove-R1", name: "Right glove" });
  assert.match(s.text(), /Right glove · Paired/);

  // Gloves over Wi-Fi goes to Rust (it rebinds); the window's own switches save to this PC.
  const box = (label) => [...s.host.querySelectorAll("label")].find((l) => l.textContent.startsWith(label)).querySelector("input");
  await React.act(async () => box("Gloves over Wi-Fi").click());
  await settleUntil(() => s.sent("gloves_set").length === 1);
  assert.deepEqual(s.sent("gloves_set")[0].args, { wifi: true });
  await settleUntil(() => /Listening on your network/.test(s.text()));
  assert.equal(box("Buzz on grab, click and drop").checked, true, "on by default");
  await React.act(async () => box("Buzz on grab, click and drop").click());
  await settleUntil(() => store["device.gloves.haptics"] === "0");
  await React.act(async () => box("Swap left and right").click());
  await settleUntil(() => store["device.gloves.swap"] === "1");

  // Live finger bars and the state in words.
  await React.act(async () => emit("omnex://glove", { frames: [{ id: "glove-R1", hand: "R", seq: 1, t: 1, fingers: [0.9, 0.9, 0.9, 0.9, 0.9], buttons: 0, touch: 0, rate: 98, ageMs: 1 }] }));
  await settleUntil(() => /Fist/.test(s.text()));
  assert.ok(s.host.querySelector('[aria-label="Right glove fingers"]'));

  await s.click("Test buzz");
  await settleUntil(() => /Buzz sent to Right glove/.test(s.text()));
  assert.equal(s.sent("gloves_buzz")[0].args.target, "glove-R1");

  await s.click("Unpair");
  await settleUntil(() => /Unpaired/.test(s.text()));
  assert.match(s.text(), /Found, not paired/);
  await s.unmount();
});

test("Gloves card: the simulated gloves calibrate end to end, also when asked by voice", async () => {
  const store = {};
  const sim = (hand) => glove({ id: `sim-${hand}`, hand, sim: true, paired: true, addr: "127.0.0.1", rssi: -48, battery: 87 });
  const st = status([sim("L"), sim("R")], { sim: true, simBuzz: '{"v":1,"cmd":"pattern","name":"ok"}' });
  const answers = { settings_get_all: () => ({ ...store }), settings_set: ({ key, value }) => void (store[key] = value), gloves_status: st, gloves_buzz: 1 };
  // "Calibrate my right glove" before the card is open: the voice handler leaves a note for it.
  const { openGloves } = await load("src/lib/gloves/voice.ts");
  openGloves(true, "R");
  assert.match(localStorage.getItem("omnex.settingsOpen"), /gloves/);
  const { default: GlovesCard } = await load("src/components/gloves/GlovesCard.tsx");
  const { emit } = await import("@tauri-apps/api/event");
  const s = await render(h(GlovesCard, { calibrateSpeed: 0.1 }), answers);
  await settleUntil(() => /Calibrate Simulated right glove/.test(s.text()));
  assert.match(s.text(), /The simulated gloves last felt: .*"ok"/);
  // Feed frames like the simulated glove while the steps run (open, fist, pinches, spread).
  const shape = (txt) => (/fist/.test(txt) ? [0.8, 0.9, 0.9, 0.9, 0.9] : /index finger/.test(txt) ? [0.5, 0.55, 0.1, 0.1, 0.1] : /middle finger/.test(txt) ? [0.5, 0.1, 0.55, 0.1, 0.1] : /ring finger/.test(txt) ? [0.5, 0.1, 0.1, 0.55, 0.1] : /pinky/.test(txt) ? [0.5, 0.1, 0.1, 0.1, 0.55] : [0.05, 0.05, 0.05, 0.05, 0.05]);
  let seq = 0;
  const end = Date.now() + 8000;
  while (!/Save calibration/.test(s.text()) && Date.now() < end) {
    const fingers = shape(s.host.querySelector('[role="dialog"]')?.textContent ?? "");
    await React.act(async () => emit("omnex://glove", { frames: [{ id: "sim-R", hand: "R", seq: ++seq, t: seq, fingers, buttons: 0, touch: 0, rate: 60 }] }));
    await new Promise((r) => setTimeout(r, 8));
  }
  assert.match(s.text(), /All seven steps recorded/);
  await s.click("Save calibration");
  await settleUntil(() => !!store["device.gloves.calib.sim-R"]);
  const saved = JSON.parse(store["device.gloves.calib.sim-R"]);
  assert.ok(saved.max[1] - saved.min[1] > 0.7, "index range from open to fist");
  assert.ok(saved.pinch[1][1] > 0.4 && saved.pinch[1][1] < 0.75, `middle pinch recorded (${saved.pinch[1]})`);
  assert.ok(s.sent("gloves_buzz").some((c) => c.args.pattern === "ok"), "a buzz says it's done");
  await settleUntil(() => /Saved the calibration for Simulated right glove/.test(s.text()));
  await s.unmount();

  // The runtime reads it back and fuses: glove fingers while fresh, the camera after 150 ms.
  const rt = await load("src/lib/gloves/runtime.ts");
  await rt.reloadGloveSettings();
  assert.ok(rt.gloveCalib("sim-R").at > 0);
  rt.ingest([{ id: "sim-R", hand: "R", seq: 1, fingers: [0.8, 0.9, 0.9, 0.9, 0.9], buttons: 0, touch: 0, rate: 60 }], 1000);
  const r = rt.handState("R", [], 1050);
  assert.equal(r.source, "glove");
  assert.equal(r.fist, true);
  assert.equal(r.pos, null, "no camera hand");
  assert.equal(rt.fingersFor("Left", 1050).fist, true, "MediaPipe's Left is the right hand");
  assert.equal(rt.handState("R", [], 1200).source, "none", "stale and no camera");
  assert.equal(rt.gloveConnected("L", 1050), false);
});

test("runtime: buzz goes to the right hand, throttled, and respects the haptics switch", async () => {
  const rt = await load("src/lib/gloves/runtime.ts");
  const { mockIPC } = await import("@tauri-apps/api/mocks");
  const sent = [];
  mockIPC((cmd, args) => (cmd === "gloves_buzz" ? (sent.push(args), 1) : null));
  rt.setPrefs({ haptics: true });
  assert.equal(await rt.buzzHand("R", "grab", 10_000), 1);
  assert.equal(await rt.buzzHand("R", "grab", 10_020), 0, "throttled");
  assert.equal(await rt.buzzHand("L", "grab", 10_020), 1, "the other hand isn't");
  assert.deepEqual(sent[0], { target: "R", pattern: "grab" });
  rt.setPrefs({ haptics: false });
  assert.equal(await rt.buzzHand("R", "drop", 20_000), 0);
  rt.setPrefs({ haptics: true });
});
