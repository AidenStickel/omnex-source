// Settings → Startup on the real card (fake Omnex parts): the open and close switches save to this computer's
// settings, a start command saves on leaving the box, the live list shows each row, and the two buttons ask Rust.
// Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settleUntil } from "../screens/harness.mjs";

const h = React.createElement;
after(close);

test("Startup card: switches, a start command, the live list, start now and stop", async () => {
  const store = { "device.shutdown.docker": "0" };
  const status = {
    running: false,
    rows: [
      { key: "speech", group: "voice", name: "Speech to text", state: "running", detail: "Already running." },
      { key: "ollama", group: "brain", name: "Ollama", state: "started", detail: "Started." },
      { key: "lights", group: "lights", name: "SignalRGB (low graphics memory)", state: "missing", detail: "SignalRGB isn't installed." },
    ],
  };
  const answers = {
    settings_get_all: () => ({ ...store }),
    settings_set: ({ key, value }) => void (store[key] = value),
    ready_status: status,
    ready_run: { ...status, running: true },
    ready_stop: 2,
  };
  const { default: StartupCard } = await load("src/components/startup/StartupCard.tsx");
  const s = await render(h(StartupCard), answers);
  await settleUntil(() => /Speech to text: Already running/.test(s.text()));
  assert.match(s.text(), /Voice ✓ Brain ✓ Lights ✗/);
  assert.match(s.text(), /SignalRGB isn't installed/);

  const box = (label) => [...s.host.querySelectorAll("label")].find((l) => l.textContent.startsWith(label)).querySelector("input");
  assert.equal(box("Load the quick and smart brains").checked, true, "on by default");
  assert.equal(box("Stop Docker (sync server)").checked, false, "the saved value");
  await React.act(async () => box("Load the quick and smart brains").click());
  await settleUntil(() => store["device.startup.preload"] === "0");
  await React.act(async () => box("Take Tailscale down").click());
  await settleUntil(() => store["device.shutdown.tailscale"] === "0");

  // A start command saves when you leave the box.
  const cmd = s.host.querySelector('input[placeholder*="start-ollama-fast"]');
  await React.act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(cmd, "  C:\\Ollama\\start.cmd ");
    cmd.dispatchEvent(new window.Event("input", { bubbles: true }));
    cmd.dispatchEvent(new window.FocusEvent("focusout", { bubbles: true }));
  });
  await settleUntil(() => store["device.startup.ollamaCmd"] === "C:\\Ollama\\start.cmd");

  await s.click("Start everything now");
  await settleUntil(() => s.sent("ready_run").length === 1);
  await settleUntil(() => /Starting…/.test(s.text()));
  await s.click("Stop what Omnex started");
  await settleUntil(() => /Stopped 2 programs Omnex started/.test(s.text()));
  await s.unmount();
});
