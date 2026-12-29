// Pill Tabs (owner's pick, 2026-12-27): every page lives in one of the 9 hubs of Clean Slate A; page ids stay the
// same so links, Ctrl+number, notifications, Ctrl+K and voice keep working; Simple hides Advanced-only pages; Clean
// Slate is the default look and the classic looks stay behind Advanced → Appearance. Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { BAR_HUBS, PILL_HUBS, isCurrent, pillHub, pillHubOf, pillNav, pillPages, pillPalette, pillTabs } from "../../src/lib/pillHubs.ts";
import { isLookTheme, isPillTheme, rootAttrs } from "../../src/lib/themes.ts";
import { TOUR } from "../../src/lib/tour.ts";
import { close, load, React, render } from "../screens/harness.mjs";

const h = React.createElement;
after(close);

/** Every page App.tsx can draw (`page === "x"`), read from the source so a page added later is checked too. */
function appPages() {
  const src = fs.readFileSync(new URL("../../src/App.tsx", import.meta.url), "utf8");
  const ids = new Set([...src.matchAll(/page === "([a-z]+)"/g)].map((m) => m[1]));
  ids.delete("messages"); // an old link: App.tsx sends it to the Inbox
  return [...ids];
}

test("nine hubs in the example's order; Settings is the gear, the other eight are pills", () => {
  assert.deepEqual(PILL_HUBS.map((x) => x.label), ["Home", "Chat", "Argus", "Camera", "Code", "Library", "AI", "System", "Settings"]);
  assert.deepEqual(BAR_HUBS.map((x) => x.key), ["home", "chat", "argus", "camera", "code", "library", "ai", "system"]);
  for (const hub of PILL_HUBS) {
    assert.ok(hub.desc.length > 10, `${hub.label} says what lives there`);
    assert.ok(!hub.pages[0].advanced, `${hub.label} opens a page Simple mode shows`);
    assert.match(hub.gear, /^(settings|camera):[a-z]+$/, `${hub.label} gear`);
  }
});

test("every page App.tsx draws is in exactly one hub", () => {
  const seen = new Map();
  for (const hub of PILL_HUBS) for (const p of hub.pages) {
    if (p.sub && p.sub !== hub.pages[0].sub) continue; // Camera sections share the camera page
    assert.ok(!seen.has(p.id), `${p.id} is in ${seen.get(p.id)} and ${hub.label}`);
    seen.set(p.id, hub.label);
  }
  for (const id of appPages()) assert.ok(seen.has(id), `${id} is in no hub`);
});

test("the round-1 hub map: what moves where", () => {
  const where = (id) => pillHubOf(id)?.key;
  for (const id of ["overview", "inbox", "report", "whatsnew", "messages"]) assert.equal(where(id), "home", id);
  assert.equal(where("roadmap"), undefined, "the Roadmap page is gone (2026-12-28)");
  for (const id of ["chat", "multi", "images", "history", "chatgpt", "slack"]) assert.equal(where(id), "chat", id);
  for (const id of ["companion", "voicecontrol", "voice"]) assert.equal(where(id), "argus", id);
  assert.equal(where("camera"), "camera");
  for (const id of ["code", "browser", "automation", "workflows", "schedules", "github", "studio"]) assert.equal(where(id), "code", id);
  for (const id of ["projects", "notes", "documents", "pdf", "library"]) assert.equal(where(id), "library", id);
  for (const id of ["models", "aimodels", "connections", "usage", "analytics", "improve", "skills", "aistatus", "selfbuild"]) assert.equal(where(id), "ai", id);
  for (const id of ["server", "installs", "downloads", "storage", "pcsetup", "developer"]) assert.equal(where(id), "system", id);
  for (const id of ["settings", "accounts", "profile"]) assert.equal(where(id), "settings", id);
});

test("Simple mode hides Advanced-only pages; developer tools also need developer mode", () => {
  const code = pillHub("code");
  assert.deepEqual(pillPages(code, false, false).map((p) => p.id), ["code", "browser", "automation", "workflows"]);
  assert.deepEqual(pillPages(code, true, false).map((p) => p.id), ["code", "browser", "automation", "workflows", "schedules", "github", "studio"]);
  const sys = pillHub("system");
  assert.ok(!pillPages(sys, true, false).some((p) => p.id === "developer"));
  assert.ok(pillPages(sys, true, true).some((p) => p.id === "developer"));
  // An Advanced-only page that is open right now still shows, so you see where you are.
  assert.ok(pillPages(code, false, false, "schedules").some((p) => p.id === "schedules"));
});

test("pill tabs: one per page; Camera keeps its own tabs so it shows none", () => {
  assert.deepEqual(pillTabs(pillHub("home"), false, false).map((t) => t.label), ["Today", "Inbox", "Weekly report", "What's New"]);
  assert.deepEqual(pillTabs(pillHub("camera"), true, false), []);
  assert.equal(pillPages(pillHub("camera"), false, false).length, 5, "the camera menu lists its sections");
  const cam = pillHub("camera");
  assert.ok(isCurrent(cam.pages[0], cam, "camera") && !isCurrent(cam.pages[1], cam, "camera"));
});

test("Ctrl+1..9 open the nine hubs; Ctrl+K names every page after its hub", () => {
  assert.deepEqual(pillNav().map((n) => n.id), ["overview", "chat", "companion", "camera", "code", "projects", "models", "server", "settings"]);
  const pal = pillPalette(false);
  const ids = pal.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length, "each page once");
  assert.equal(pal.find((p) => p.id === "report").label, "Home: Weekly report");
  assert.equal(pal.find((p) => p.id === "aimodels").label, "AI: Get models");
  assert.ok(ids.includes("camera") && ids.includes("studio"), "Simple mode only folds the menu");
  assert.ok(!ids.includes("developer") && pillPalette(true).some((p) => p.id === "developer"));
  const palette = fs.readFileSync(new URL("../../src/components/CommandPalette.tsx", import.meta.url), "utf8");
  assert.match(palette, /pillPalette\(settings\.devMode\)/);
  const app = fs.readFileSync(new URL("../../src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /pillsRef\.current \? pillNav\(\)/);
});

test("Clean Slate is a look theme that draws the pill shell; Linear and Notion keep theirs", () => {
  assert.ok(isLookTheme("slate") && isPillTheme("slate") && !isPillTheme("linear"));
  assert.deepEqual(rootAttrs("slate", "light", "m2"), { theme: "light", look: "slate", variant: "light", shell: "pills" });
  assert.deepEqual(rootAttrs("slate", "graphite", "m3"), { theme: "dark", look: "slate", variant: "dark", shell: "pills" });
  assert.deepEqual(rootAttrs("linear", "snow", "m3"), { theme: "light", look: "linear", variant: "snow", shell: "m3" });
});

test("the tour explains the hubs and the hover menus", () => {
  const step = TOUR.find((s) => s.id === "pills");
  assert.ok(step && step.target === ".px-bar");
  assert.match(step.body, /Point at a hub/);
  assert.match(step.body, /Ctrl\+1 to Ctrl\+9/);
});

test("the start-up files never load the classic menus", () => {
  const app = fs.readFileSync(new URL("../../src/App.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(app, /from "\.\/components\/shell\/Shell"/);
  assert.doesNotMatch(app, /import \{[^}]*\bSidebar\b[^}]*\} from "\.\/components\/Sidebar"/);
  assert.doesNotMatch(app, /import \{ OverviewPage \}/);
  assert.match(app, /import\("\.\/components\/shell\/Classic"\)/);
});

// ---------- screens ----------

test("screen: Clean Slate is the default look, once for everyone; a light look moves to its light variant", async () => {
  const { SettingsProvider, useSettings } = await load("src/lib/settings.tsx");
  const seen = [];
  const Probe = () => { const s = useSettings().settings; seen.push([s.theme, s.themeVariant]); return null; };
  const cases = [
    [{}, ["slate", "dark"]],
    [{ "ui.theme": "linear", "ui.themeVariant": "snow", "app.lastSeenVersion": "5.12.0" }, ["slate", "light"]],
    [{ "ui.theme": "carbon", "app.lastSeenVersion": "5.12.0" }, ["slate", "dark"]],
    [{ "ui.theme": "notion", "ui.themeVariant": "paper", "ui.pillTabsApplied": "1" }, ["notion", "paper"]],
  ];
  for (const [raw, want] of cases) {
    const r = await render(h(SettingsProvider, null, h(Probe)), { settings_get_all: raw, settings_set: null });
    assert.deepEqual(seen.at(-1), want, JSON.stringify(raw));
    await r.unmount();
  }
});

test("screen: Appearance shows Clean Slate first; the classic looks only in Advanced mode", async () => {
  const { SettingsProvider } = await load("src/lib/settings.tsx");
  const { ThemePicker } = await load("src/components/ThemePicker.tsx");
  const simple = await render(h(SettingsProvider, null, h(ThemePicker)), { settings_get_all: { "ui.pillTabsApplied": "1" } });
  assert.match(simple.text(), /Clean Slate · Dark/);
  assert.match(simple.text(), /Clean Slate · Light/);
  assert.doesNotMatch(simple.text(), /Classic looks/);
  await simple.unmount();
  const adv = await render(h(SettingsProvider, null, h(ThemePicker)), { settings_get_all: { "ui.pillTabsApplied": "1", "device.advancedMode": "1" } });
  assert.match(adv.text(), /Classic looks/);
  assert.match(adv.text(), /Linear Pro/);
  await adv.unmount();
});
