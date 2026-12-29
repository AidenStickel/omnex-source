// N206 Home AI on every device: the Connections card's queue line and limits. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanLimits, deviceLabel, queueSummary } from "../../src/lib/homeQueue.ts";

const limits = { slots: 1, perDeviceOpen: 2, perDeviceHour: 60 };

test("the queue line names who is answered and who waits", () => {
  assert.equal(queueSummary({ limits, running: [], waiting: [], answerSeconds: 30 }), "Nobody is waiting. Devices ask through the live link or the sync server.");
  assert.equal(
    queueSummary({ limits, running: ["phone-1b2c3d4e-0000"], waiting: ["laptop", "a device"], answerSeconds: 42 }),
    "Answering Phone 1b2c · 2 waiting (laptop, a device) · answers take about 42 s",
  );
  assert.equal(deviceLabel("x".repeat(30)), `${"x".repeat(24)}…`);
});

test("limits stay in the ranges the PC accepts; blanks get the defaults", () => {
  assert.deepEqual(cleanLimits({ slots: "2", perDeviceOpen: "3", perDeviceHour: "120" }), { slots: 2, perDeviceOpen: 3, perDeviceHour: 120 });
  assert.deepEqual(cleanLimits({ slots: "9", perDeviceOpen: "0", perDeviceHour: "99999" }), { slots: 4, perDeviceOpen: 1, perDeviceHour: 1000 });
  assert.deepEqual(cleanLimits({ slots: "", perDeviceOpen: "abc", perDeviceHour: " " }), { slots: 1, perDeviceOpen: 2, perDeviceHour: 60 });
});
