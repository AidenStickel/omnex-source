// Redesign 2026-12: Linear Pro and Notion Workspace (lib/themes.ts) and the one app shell (components/shell):
// the variants map to the right root attributes, every page is in the menu, and the M2 sidebar's edge is a
// keyboard-resizable separator that snaps to the icon rail. Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { isLookTheme, rootAttrs, themeLabel, variantOf } from "../../src/lib/themes.ts";
import { close, load, React, render, settle } from "../screens/harness.mjs";

const h = React.createElement;
after(close);

test("look themes pick their variant and set dark or light for the older rules", () => {
  assert.equal(variantOf("linear", "nope").id, "graphite");
  assert.equal(variantOf("notion", "sepia").id, "sepia");
  assert.equal(variantOf("carbon", "snow"), null);
  assert.deepEqual(rootAttrs("linear", "snow", "m3"), { theme: "light", look: "linear", variant: "snow", shell: "m3" });
  assert.deepEqual(rootAttrs("notion", "soft", "x"), { theme: "dark", look: "notion", variant: "soft", shell: "m2" });
  assert.deepEqual(rootAttrs("carbon", "snow", "m2"), { theme: "carbon" });
  assert.equal(themeLabel("notion", "paper"), "Notion Workspace · Paper");
  assert.ok(isLookTheme("linear") && !isLookTheme("light"));
});

test("the sidebar width stays between its limits", async () => {
  const { clampWidth, SIDE_MIN, SIDE_MAX } = await load("src/components/shell/useSideWidth.ts");
  assert.equal(clampWidth(10), SIDE_MIN);
  assert.equal(clampWidth(9999), SIDE_MAX);
  assert.equal(clampWidth(300.4), 300);
});

test("every place's pages are in the shell menu; Developer joins Settings in developer mode", async () => {
  const { shellPlaces, shellPlaceOf, placeHint } = await load("src/components/shell/shellData.ts");
  const pages = shellPlaces(true, true).flatMap((p) => p.tabs.map((t) => t.id));
  for (const id of ["overview", "chat", "companion", "camera", "code", "studio", "notes", "browser", "connections", "settings", "developer"]) assert.ok(pages.includes(id), id);
  assert.ok(!shellPlaces(false, false).flatMap((p) => p.tabs.map((t) => t.id)).includes("studio"));
  assert.equal(shellPlaceOf("developer").key, "settings");
  assert.match(placeHint(shellPlaces(false, false)[1]), /^AI Chat, Multi-AI \+\d+$/);
});

test("M2 sidebar: places, the open place's pages, and a resizable edge that snaps to icons", async () => {
  localStorage.clear();
  const { SettingsProvider } = await load("src/lib/settings.tsx");
  const { ShellSide } = await load("src/components/shell/ShellSide.tsx");
  let rail = false;
  const pages = [];
  const props = { page: "companion", onNavigate: (p) => pages.push(p), devMode: false, hasUnreadNews: false, version: "dev", offline: false, onToggleOffline() {}, advanced: false, onToggleAdvanced() {}, rail, setRail: (on) => (rail = on) };
  const s = await render(h(SettingsProvider, null, h(ShellSide, props)), { settings_all: {}, notifications_unread: 0 });
  await settle();
  const t = s.text();
  for (const w of ["Pinned", "Places", "Home", "Chat", "Build", "Know", "Browse", "My AI", "Settings", "Camera", "Voice Studio"]) assert.match(t, new RegExp(w));
  const edge = s.host.querySelector('[role="separator"]');
  assert.equal(edge.getAttribute("aria-valuenow"), "244");
  await React.act(async () => edge.dispatchEvent(new window.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })));
  assert.equal(edge.getAttribute("aria-valuenow"), "260");
  await React.act(async () => edge.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Home", bubbles: true })));
  assert.equal(edge.getAttribute("aria-valuenow"), "184");
  await React.act(async () => edge.dispatchEvent(new window.KeyboardEvent("keydown", { key: "ArrowLeft", shiftKey: true, bubbles: true })));
  assert.equal(rail, true, "narrower than the snap point becomes the icon rail");
  await s.click("Build");
  assert.deepEqual(pages, ["code"]);
  await s.unmount();
});
