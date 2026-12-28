// N199 Seven places: the new menu groups every page into 7 places (Home, Chat, Build, Know, Browse, My AI,
// Settings) behind a setting. Page ids stay the same, so old links, Ctrl+number, notifications and voice commands
// keep working. These tests check that every old page opens from the new menu in 2 clicks, that Ctrl+K reaches
// every page, and that the classic menu stays the default for this release. Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { PLACES, placeOf, placeMenuEntries, placeTabs } from "../../src/lib/places.ts";
import { HUBS, NEWS_HUB, hubOf, palettePages, visibleHubs } from "../../src/lib/hubs.ts";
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

test("seven places, in the order of the blueprint's map", () => {
  assert.deepEqual(PLACES.map((p) => p.label), ["Home", "Chat", "Build", "Know", "Browse", "My AI", "Settings"]);
  for (const p of PLACES) {
    assert.equal(p.id, p.tabs[0].id, `${p.label} opens its first page`);
    assert.ok(p.desc.length > 10, `${p.label} says what lives there`);
  }
});

test("every page is in exactly one place (Developer tools and ChatGPT keep their own way in)", () => {
  const seen = new Map();
  for (const p of PLACES) for (const t of p.tabs) {
    assert.ok(!seen.has(t.id), `${t.id} is in ${seen.get(t.id)} and ${p.label}`);
    seen.set(t.id, p.label);
  }
  // Developer tools: the menu's bottom row in developer mode, as before. ChatGPT: a Ctrl+K command, as before.
  const own = ["developer", "chatgpt"];
  for (const id of appPages()) if (!own.includes(id)) assert.ok(seen.has(id), `${id} is in no place`);
  assert.equal(seen.size, 43, "43 pages become 7 places (41 + Camera + New PC setup, 2026-12-26; Roadmap removed, Autonomy added 2026-12-28)");
});

test("every page of the classic menu is in the new menu", () => {
  const classic = new Set();
  for (const hub of [...HUBS, NEWS_HUB]) for (const t of hub.tabs ?? [{ id: hub.id }]) classic.add(t.id);
  for (const id of ["multi", "images", "github"]) classic.add(id); // Chat modes and the GitHub tab of Accounts
  for (const id of classic) assert.ok(placeOf(id), `${id} lost its place`);
});

test("the blueprint's map: what moves where", () => {
  const where = (id) => placeOf(id)?.label;
  assert.equal(where("report"), "Home");
  assert.equal(where("inbox"), "Home");
  for (const id of ["chat", "multi", "images", "voicecontrol", "companion", "voice", "history"]) assert.equal(where(id), "Chat", id);
  for (const id of ["code", "studio", "github", "automation", "workflows", "schedules"]) assert.equal(where(id), "Build", id);
  for (const id of ["projects", "notes", "documents", "pdf", "library"]) assert.equal(where(id), "Know", id);
  for (const id of ["browser", "slack"]) assert.equal(where(id), "Browse", id);
  for (const id of ["connections", "models", "aimodels", "skills", "improve", "selfbuild", "usage", "analytics", "aistatus", "accounts"]) assert.equal(where(id), "My AI", id);
  for (const id of ["settings", "server", "storage", "installs", "profile", "whatsnew"]) assert.equal(where(id), "Settings", id);
  assert.equal(placeOf("roadmap"), undefined, "the Roadmap page is gone (2026-12-28)");
  assert.equal(placeOf("developer"), undefined);
});

test("hubOf finds the place of a page with seven places on, and the classic hub with it off", () => {
  assert.equal(hubOf("report", true)?.label, "Home");
  assert.equal(hubOf("github", true)?.label, "Build");
  assert.equal(hubOf("images", true)?.label, "Chat");
  // Classic answers are unchanged.
  assert.equal(hubOf("report")?.id, "usage");
  assert.equal(hubOf("github")?.id, "accounts");
  assert.equal(hubOf("images")?.id, "chat");
  assert.equal(visibleHubs(false, true).length, 7);
  assert.deepEqual(visibleHubs(true), HUBS);
});

test("Simple mode hides the Developer tab in the menu; Advanced mode shows it", () => {
  const build = PLACES.find((p) => p.label === "Build");
  assert.ok(!placeTabs(build, false).some((t) => t.id === "studio"));
  assert.ok(placeTabs(build, true).some((t) => t.id === "studio"));
});

test("Ctrl+K reaches every page with seven places on, in either mode", () => {
  for (const advanced of [false, true]) {
    const pages = palettePages(advanced, true, true);
    const ids = pages.map((p) => p.id);
    assert.equal(new Set(ids).size, ids.length, "each page once");
    for (const p of PLACES) for (const t of p.tabs) assert.ok(ids.includes(t.id), `${t.id} (advanced=${advanced})`);
    assert.ok(ids.includes("developer"), "Developer tools in developer mode");
    assert.equal(pages.find((p) => p.id === "report")?.label, "Home: Weekly report", "the place name helps a search");
  }
  assert.ok(!palettePages(true, false, true).some((p) => p.id === "developer"), "Developer tools need developer mode");
  // ChatGPT stays a palette command, and the palette has commands to switch the menu and open the tour.
  const palette = fs.readFileSync(new URL("../../src/components/CommandPalette.tsx", import.meta.url), "utf8");
  assert.match(palette, /go\("chatgpt"\)/);
  assert.match(palette, /navPlaces/);
  assert.match(palette, /OPEN_TOUR/);
  // The classic palette is unchanged (voice commands read its labels).
  assert.equal(palettePages(true, true).find((p) => p.id === "models")?.label, "AI & Setup: Local models");
});

test("the Menu button lists every page of the place it belongs to", () => {
  const entries = placeMenuEntries(true, true);
  for (const p of PLACES) for (const t of p.tabs) assert.equal(entries.find((e) => e.id === t.id)?.group, p.label, t.id);
  assert.ok(entries.some((e) => e.id === "developer" && e.group === "Settings"));
  assert.ok(!placeMenuEntries(false, false).some((e) => e.id === "studio" || e.id === "developer"));
});

test("the tour shows the seven places and Ctrl+K", () => {
  const step = TOUR.find((s) => s.id === "places");
  assert.ok(step, "a tour step");
  assert.match(step.body, /Ctrl\+K/);
  assert.match(step.body, /Seven places/);
});

// ---------- screens ----------

async function placesNav(props) {
  const { SettingsProvider } = await load("src/lib/settings.tsx");
  const { PlacesNav } = await load("src/components/PlacesNav.tsx");
  const opened = [];
  const s = await render(
    h(SettingsProvider, null, h(PlacesNav, { page: "overview", advanced: true, onNavigate: (p) => opened.push(p), ...props })),
    { settings_get_all: {} },
  );
  return { s, opened };
}

test("screen: the new menu shows seven places and opens the current one", async () => {
  const { s } = await placesNav({ page: "report" });
  const places = [...s.host.querySelectorAll("button[aria-expanded]")].map((b) => b.getAttribute("aria-label"));
  assert.deepEqual(places, PLACES.map((p) => p.label));
  const home = s.host.querySelector('button[aria-label="Home"]');
  assert.equal(home.getAttribute("aria-expanded"), "true", "the place of the open page is open");
  assert.equal(s.host.querySelector('[aria-current="page"]')?.textContent.trim(), "Weekly report");
  assert.equal(s.host.querySelector('button[aria-label="Build"]').getAttribute("aria-expanded"), "false");
  assert.equal(s.host.querySelector('[aria-label="Workflows"]'), null, "closed places keep their pages folded");
  await s.unmount();
});

test("screen: every page opens from the new menu in 2 clicks or fewer", async () => {
  for (const place of PLACES) {
    for (const tab of place.tabs) {
      const { s, opened } = await placesNav({ page: "settings" });
      let clicks = 0;
      const placeBtn = s.host.querySelector(`button[aria-label="${place.label}"]`);
      if (placeBtn.getAttribute("aria-expanded") !== "true") { await s.click(placeBtn); clicks++; }
      const pageBtn = s.host.querySelector(`[role="group"][aria-label="${place.label} pages"] button[data-page="${tab.id}"]`);
      assert.ok(pageBtn, `${tab.id} shows under ${place.label}`);
      await s.click(pageBtn);
      clicks++;
      assert.deepEqual(opened, [tab.id], `${tab.id} opens`);
      assert.ok(clicks <= 2, `${tab.id} took ${clicks} clicks`);
      await s.unmount();
    }
  }
});

test("screen: Simple mode folds the Developer page away; the icon rail opens a place's first page", async () => {
  const simple = await placesNav({ page: "code", advanced: false });
  assert.equal(simple.s.host.querySelector('button[data-page="studio"]'), null);
  assert.ok(simple.s.host.querySelector('button[data-page="workflows"]'));
  await simple.s.unmount();
  const rail = await placesNav({ page: "overview", rail: true });
  await rail.s.click(rail.s.host.querySelector('button[aria-label="Know"]'));
  assert.deepEqual(rail.opened, ["projects"]);
  await rail.s.unmount();
});

test("screen: seven places is off by default this release and turns on with its setting", async () => {
  const { SettingsProvider, useSettings } = await load("src/lib/settings.tsx");
  const seen = [];
  const Probe = () => { seen.push(useSettings().settings.navPlaces); return null; };
  const off = await render(h(SettingsProvider, null, h(Probe)), { settings_get_all: {} });
  assert.equal(seen.at(-1), false);
  await off.unmount();
  const on = await render(h(SettingsProvider, null, h(Probe)), { settings_get_all: { "ui.navPlaces": "1" } });
  assert.equal(seen.at(-1), true);
  await on.unmount();
});

test("screen: the big Menu button (default menu 10) names the seven places and opens any page in one click", async () => {
  const { SettingsProvider } = await load("src/lib/settings.tsx");
  const { MenuBody } = await load("src/components/code/MainMenu.tsx");
  const opened = [];
  const s = await render(
    h(SettingsProvider, null, h(MenuBody, { design: 10, page: "chat", onGo: (p) => opened.push(p), onClose: () => {} })),
    { settings_get_all: { "ui.navPlaces": "1", "device.advancedMode": "1" }, notifications_unread: 0, code_call: { sessions: [] } },
  );
  const caps = [...s.host.querySelectorAll(".cx-cap")].map((c) => c.textContent);
  assert.deepEqual(caps, PLACES.map((p) => p.label));
  await s.click("Workflows");
  await s.click("Weekly report");
  assert.deepEqual(opened, ["workflows", "report"]);
  await s.unmount();
});

test("Ctrl+1 to Ctrl+7 open the seven places with the new menu on", async () => {
  const { allNav } = await load("src/components/Sidebar.tsx");
  const ids = allNav(false, true, undefined, true).map((n) => n.id);
  assert.deepEqual(ids.slice(0, 7), PLACES.map((p) => p.id));
  // Classic order is unchanged.
  assert.deepEqual(allNav(false, true).slice(0, 3).map((n) => n.id), HUBS.slice(0, 3).map((x) => x.id));
});
