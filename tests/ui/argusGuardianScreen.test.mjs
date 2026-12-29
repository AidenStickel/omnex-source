// Argus Guardian card on the real screen (no Rust, no real programs): the PC line, a hog with Close (asks first),
// the switches saved as per-PC keys, and the full panel: allow-to-close, startup items with "Looks fine", the
// sign-in note when Omnex isn't administrator, and the log. Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settleUntil } from "../screens/harness.mjs";

const h = React.createElement;
after(close);
globalThis.Event = window.Event;

const GB = 1024;
const health = {
  at: 1, cpuLoad: 12, cpuC: null, tempSource: "", tempNote: "Windows doesn't give apps every temperature. Run LibreHardwareMonitor…",
  gpu: { name: "AMD Radeon RX 6600", load: 30, usedMb: 6 * GB, totalMb: 8 * GB, heatC: null, hotspotC: null },
  ramUsedMb: 20 * GB, ramTotalMb: 64 * GB, disks: [], gpuProcs: [{ pid: 4242, name: "SignalRgb.exe", mb: 3 * GB }, { pid: 7, name: "ollama.exe", mb: 4 * GB }],
  ramProcs: [], cpuProcs: [], game: null, fullscreen: false,
};

test("Guardian card: PC line, hogs (never the home AI), Close asks first, switches saved", async () => {
  const store = {};
  let asked = "";
  window.confirm = async (m) => ((asked = m), true);
  const { GuardianShort } = await load("src/components/argus/GuardianCard.tsx");
  const s = await render(h(GuardianShort), {
    settings_get_all: () => ({ ...store }),
    settings_set: ({ key, value }) => void (store[key] = value),
    guardian_health: health,
    guardian_close: ({ name }) => `Closed ${name.replace(/\.exe$/, "")}.`,
  });
  await settleUntil(() => /SignalRgb/.test(s.text()));
  assert.match(s.text(), /PC: CPU 12%; graphics card 30%, 6\.0 of 8 GB; RAM 20 of 64 GB\./);
  assert.match(s.text(), /SignalRgb3\.0 GB of graphics memory/);
  assert.doesNotMatch(s.text(), /ollama/i, "the home AI is never a hog");
  await s.click("Close");
  await settleUntil(() => s.sent("guardian_close").length > 0);
  assert.match(asked, /Close SignalRgb\? It holds 3\.0 GB/);
  assert.deepEqual(s.sent("guardian_close")[0].args, { pid: 4242, name: "SignalRgb.exe", confirmed: true });
  const box = [...s.host.querySelectorAll("label")].find((l) => l.textContent.trim() === "Security").querySelector("input");
  await React.act(async () => box.click());
  await settleUntil(() => store["device.guardian.security"] !== undefined);
  assert.equal(store["device.guardian.security"], "0");
  await s.unmount();
});

test("Guardian card: a No keeps the program open", async () => {
  window.confirm = async () => false;
  const { GuardianShort } = await load("src/components/argus/GuardianCard.tsx");
  const s = await render(h(GuardianShort), { settings_get_all: {}, settings_set: null, guardian_health: health, guardian_close: "x" });
  await settleUntil(() => /SignalRgb/.test(s.text()));
  await s.click("Close");
  assert.equal(s.sent("guardian_close").length, 0);
  await s.unmount();
});

test("Guardian full panel: allow list, startup items, sign-ins and the log", async () => {
  const store = {};
  window.confirm = async () => true;
  const item = { key: "run|foo|c:\\foo.exe", kind: "run", name: "Foo", command: "C:\\foo.exe", path: "C:\\foo.exe", sig: "unsigned", signer: "" };
  let pending = [item];
  const { GuardianFull } = await load("src/components/argus/GuardianFull.tsx");
  const s = await render(h(GuardianFull), {
    settings_get_all: () => ({ ...store }),
    settings_set: ({ key, value }) => void (store[key] = value),
    guardian_health: health,
    guardian_startup_check: () => ({ first: false, total: 250, fresh: [], pending, note: null }),
    guardian_startup_trust: ({ keys }) => ((pending = pending.filter((p) => !keys.includes(p.key))), keys.length),
    guardian_signins: { access: "denied", failed: [] },
    guardian_log: [{ id: "1", at: Date.now(), kind: "away", level: "urgent", text: "Someone used the PC at 3:12 PM while you were away.", briefed: false }],
    guardian_log_clear: null,
  });
  await settleUntil(() => /Someone used the PC/.test(s.text()));
  assert.match(s.text(), /LibreHardwareMonitor/, "says how to get temperatures");
  assert.match(s.text(), /No programs may be closed without asking/);
  await s.click("Always allow");
  assert.equal(store["device.guardian.allowClose"], '["signalrgb"]');
  await settleUntil(() => /May close without asking/.test(s.text()));
  await s.click("Check now");
  await settleUntil(() => /Looks fine/.test(s.text()));
  assert.match(s.text(), /startup program: Foo \(Run key\), not signed\./);
  assert.match(s.text(), /only be read when Omnex runs as administrator/);
  await s.click("Looks fine");
  await settleUntil(() => /No new startup items \(250 checked\)/.test(s.text()));
  assert.deepEqual(s.sent("guardian_startup_trust")[0].args, { keys: [item.key], all: false });
  await s.click("Clear log");
  await settleUntil(() => s.sent("guardian_log_clear").length > 0);
  await s.unmount();
});
