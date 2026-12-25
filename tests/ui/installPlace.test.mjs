// Install dialog helpers (where an app goes). Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { driveBase, driveOf, formatBytes, formatSize, installMode, spaceWarning, whereItWent } from "../../src/lib/installPlace.ts";

const drives = [
  { mount: "C:\\", name: "", free: 20e9, total: 500e9, removable: false },
  { mount: "N:\\", name: "Games", free: 900e9, total: 2000e9, removable: false },
];

test("Omnex installs winget apps itself, Docker and Tailscale through the Server installer, others on the maker's page", () => {
  assert.equal(installMode("godot", { omnexInstalls: true }), "omnex");
  assert.equal(installMode("docker", { omnexInstalls: true }), "server");
  assert.equal(installMode("flutter", { omnexInstalls: false }), "page");
  assert.equal(installMode("godot", null), "page");
});

test("drive buttons pick the usual folder on its drive, else <drive>\\Apps", () => {
  assert.equal(driveBase("C:\\", "C:\\Program Files"), "C:\\Program Files");
  assert.equal(driveBase("N:\\", "C:\\Program Files"), "N:\\Apps");
  assert.equal(driveBase("/Volumes/Games", "/Applications"), "/Volumes/Games/Apps");
});

test("finds the drive holding a folder", () => {
  assert.equal(driveOf("n:/My Apps/Godot", drives)?.mount, "N:\\");
  assert.equal(driveOf("Q:\\Apps", drives), undefined);
});

test("warns when the drive is too small", () => {
  assert.match(spaceWarning(100e6, 3000) ?? "", /Not enough space: it needs about 3 GB and that drive has 100 MB free/);
  assert.equal(spaceWarning(900e9, 3000), null);
  assert.equal(spaceWarning(null, 3000), null);
  assert.equal(spaceWarning(1, null), null);
});

test("sizes read plainly", () => {
  assert.equal(formatBytes(1.5e12), "1.5 TB");
  assert.equal(formatBytes(20e9), "20.0 GB");
  assert.equal(formatBytes(120e6), "120 MB");
  assert.equal(formatSize(150), "about 150 MB");
  assert.equal(formatSize(1500), "about 1.5 GB");
});

test("after installing, says whether it landed in the chosen folder", () => {
  assert.ok(whereItWent("N:\\Apps\\Godot", "n:/apps/godot/Godot.exe").ok);
  const off = whereItWent("N:\\Apps\\Audacity", "C:\\Program Files\\Audacity");
  assert.ok(!off.ok);
  assert.match(off.text, /picked its own folder: C:\\Program Files\\Audacity/);
  assert.ok(!whereItWent("N:\\Apps\\Rust", null).ok);
});
