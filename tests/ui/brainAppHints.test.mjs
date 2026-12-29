// Argus brain part 2, Task 9: app hints (installed apps from the Start menu, known shortcuts), only in the note.
// Run: node --test tests/ui/brainAppHints.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { installedHint, keysHint, tidyApps } from "../../src/lib/argus/brain/appHints.ts";

const APPS = tidyApps(["DaVinci Resolve.lnk", "Uninstall DaVinci Resolve", "OBS Studio", "Steam", "Visual Studio Code", "Blender 4.2", "Blender 4.2", "Readme"]);

test("installed apps are tidied once", () => {
  assert.deepEqual(APPS, ["Blender 4.2", "DaVinci Resolve", "OBS Studio", "Steam", "Visual Studio Code"]);
});

test("only the installed apps whose names were said come up", () => {
  assert.equal(installedHint("open davinci and start a project", APPS), "Installed apps that fit: DaVinci Resolve.");
  assert.equal(installedHint("fire up blender", APPS), "Installed apps that fit: Blender 4.2.");
  assert.equal(installedHint("what's the weather", APPS), "");
  assert.equal(installedHint("open the app", APPS), "", "common words don't count");
});

test("the app in front brings its well-known shortcuts", () => {
  assert.match(keysHint("chrome.exe"), /^Keys in Chrome: ctrl\+t new tab/);
  assert.match(keysHint("C:\\Windows\\explorer.exe"), /f2 rename/);
  assert.match(keysHint("Code"), /ctrl\+shift\+p/);
  assert.equal(keysHint("unknown.exe"), "");
});
