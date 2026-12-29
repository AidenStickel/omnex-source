// Pill Tabs: the header's hover menus (owner: "hover over each menu button … a drop down menu under the original
// button with the other pages"), the title row's pill tabs, the hub gear and Home. Hover opens after OPEN_MS, leaving
// closes after CLOSE_MS (moving into the menu keeps it open), a click opens a page, the keyboard and touch work, and
// Simple mode hides Advanced-only pages. Run: node --test tests/ui
import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render, settle } from "../screens/harness.mjs";

const h = React.createElement;
// The page's own CustomEvent (Node has one too), so the screens' events reach the fake page.
globalThis.CustomEvent = window.CustomEvent;
after(close);
beforeEach(() => localStorage.clear());

const { OPEN_MS, CLOSE_MS } = await load("src/components/pills/useHoverMenu.ts");

async function shell(props = {}, raw = {}) {
  const { SettingsProvider } = await load("src/lib/settings.tsx");
  const { PillShell } = await load("src/components/pills/PillShell.tsx");
  const opened = [];
  let advanced = props.advanced ?? false;
  const s = await render(
    h(SettingsProvider, null, h(PillShell, { page: "overview", onNavigate: (p) => opened.push(p), devMode: false, hasUnreadNews: false, version: "dev", offline: false, onToggleOffline() {}, advanced, onToggleAdvanced: () => (advanced = !advanced), ...props })),
    { settings_get_all: { "ui.pillTabsApplied": "1", ...raw }, notifications_unread: 0 },
  );
  const pill = (key) => s.host.querySelector(`.px-pill[data-hub="${key}"]`);
  const menu = (key) => s.host.querySelector(`#px-menu-${key}`);
  const fire = async (el, type, init = {}) => React.act(async () => el.dispatchEvent(new window.MouseEvent(type, { bubbles: true, cancelable: true, ...init })));
  const hover = (el) => fire(el, "mouseover", { relatedTarget: document.body });
  const unhover = (el) => fire(el, "mouseout", { relatedTarget: document.body });
  const key = async (el, k) => React.act(async () => el.dispatchEvent(new window.KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })));
  return { s, opened, pill, menu, hover, unhover, fire, key, get advanced() { return advanced; } };
}

test("screen: the header draws the logo, eight hub pills, search, Simple / Advanced and the Settings gear", async () => {
  const t = await shell();
  const pills = [...t.s.host.querySelectorAll(".px-bar .px-pill")].map((b) => b.textContent.trim());
  assert.deepEqual(pills, ["Home", "Chat", "Argus", "Camera", "Code", "Library", "AI", "System"]);
  assert.equal(t.pill("home").getAttribute("aria-current"), "true", "the open page's hub is marked");
  assert.ok(t.pill("settings"), "the gear is a hub pill too");
  assert.equal(t.pill("settings").getAttribute("aria-label"), "Settings");
  assert.ok(t.s.host.querySelector('[aria-label="Search or jump to (Ctrl+K)"]'));
  await t.s.click("Advanced");
  assert.equal(t.advanced, true, "Simple / Advanced switches the mode");
  await t.s.unmount();
});

test("screen: hover opens the menu after a short delay, under that pill, with every page of the hub", async () => {
  const t = await shell();
  await t.hover(t.pill("code"));
  assert.equal(t.menu("code"), null, "nothing opens while the mouse only passes over");
  await settle(OPEN_MS + 40);
  const m = t.menu("code");
  assert.ok(m, "the menu opened");
  assert.equal(m.getAttribute("role"), "menu");
  assert.equal(m.parentElement, t.pill("code").parentElement, "the menu sits under its own pill");
  assert.equal(t.pill("code").getAttribute("aria-expanded"), "true");
  assert.deepEqual([...m.querySelectorAll('[role="menuitem"]')].map((b) => b.textContent.trim()), ["Sessions", "Browser tasks", "Queue & autopilot", "Workflows"]);
  await t.s.unmount();
});

test("screen: leaving closes after the delay; moving into the menu keeps it open; another pill switches at once", async () => {
  const t = await shell();
  await t.hover(t.pill("library"));
  await settle(OPEN_MS + 40);
  await t.unhover(t.pill("library"));
  assert.ok(t.menu("library"), "still open right after leaving");
  await t.hover(t.menu("library").querySelector('[role="menuitem"]'));
  await settle(CLOSE_MS + 60);
  assert.ok(t.menu("library"), "moving into the menu kept it open");
  await t.hover(t.pill("ai"));
  assert.ok(t.menu("ai"), "pointing at another pill switches right away");
  assert.equal(t.menu("library"), null);
  await t.unhover(t.pill("ai"));
  await settle(CLOSE_MS + 60);
  assert.equal(t.menu("ai"), null, "closed after the delay");
  await t.s.unmount();
});

test("screen: clicking a page opens it; clicking the pill opens the hub's first page", async () => {
  const t = await shell();
  await t.hover(t.pill("library"));
  await settle(OPEN_MS + 40);
  await t.s.click(t.menu("library").querySelector('[data-page="pdf"]'));
  assert.deepEqual(t.opened, ["pdf"]);
  assert.equal(t.menu("library"), null, "the menu closes after a pick");
  await t.s.click(t.pill("ai"));
  await t.s.click(t.pill("system"));
  assert.deepEqual(t.opened, ["pdf", "models", "server"]);
  await t.s.unmount();
});

test("screen: the current page is marked in its menu", async () => {
  const t = await shell({ page: "workflows" });
  assert.equal(t.pill("code").getAttribute("aria-current"), "true");
  await t.hover(t.pill("code"));
  await settle(OPEN_MS + 40);
  const cur = t.menu("code").querySelector('[aria-current="page"]');
  assert.equal(cur?.textContent.trim(), "Workflows");
  await t.s.unmount();
});

test("screen: Simple mode hides Advanced-only pages; Advanced shows them with an A", async () => {
  const simple = await shell({ advanced: false });
  await simple.hover(simple.pill("ai"));
  await settle(OPEN_MS + 40);
  const ids = [...simple.menu("ai").querySelectorAll("[data-page]")].map((b) => b.dataset.page);
  assert.ok(!ids.includes("skills") && !ids.includes("selfbuild") && ids.includes("improve"));
  await simple.s.unmount();
  const adv = await shell({ advanced: true });
  await adv.hover(adv.pill("ai"));
  await settle(OPEN_MS + 40);
  const skills = adv.menu("ai").querySelector('[data-page="skills"]');
  assert.ok(skills, "AI skills shows in Advanced mode");
  assert.equal(skills.querySelector(".px-adv")?.textContent, "A");
  await adv.s.unmount();
});

test("screen: keyboard: Enter or ArrowDown opens and focuses the first page, arrows move, Esc closes", async () => {
  const t = await shell();
  t.pill("chat").focus();
  await t.key(t.pill("chat"), "ArrowDown");
  await settle();
  const items = () => [...t.menu("chat").querySelectorAll('[role="menuitem"]')];
  assert.equal(document.activeElement, items()[0], "the first page has focus");
  await t.key(document.activeElement, "ArrowDown");
  assert.equal(document.activeElement, items()[1]);
  await t.key(document.activeElement, "ArrowUp");
  await t.key(document.activeElement, "ArrowUp");
  assert.equal(document.activeElement, items().at(-1), "up from the first wraps to the last");
  await t.key(document.activeElement, "Escape");
  assert.equal(t.menu("chat"), null, "Esc closes");
  assert.equal(document.activeElement, t.pill("chat"), "focus goes back to the pill");
  await t.key(t.pill("chat"), "Enter");
  await settle();
  assert.ok(t.menu("chat"), "Enter opens it too");
  await t.key(document.activeElement, "End");
  await t.s.click(document.activeElement);
  assert.deepEqual(t.opened, ["history"], "Enter on a page (click) opens it");
  await t.key(t.pill("chat"), "ArrowRight");
  assert.equal(document.activeElement, t.pill("argus"), "left and right move between pills");
  await t.s.unmount();
});

test("screen: touch: the first tap opens the menu, a second tap opens the first page", async () => {
  const t = await shell();
  const tap = async () => {
    await React.act(async () => t.pill("argus").dispatchEvent(new window.PointerEvent("pointerdown", { bubbles: true, pointerType: "touch" })));
    await t.s.click(t.pill("argus"));
  };
  await tap();
  assert.ok(t.menu("argus"), "first tap opens the menu");
  assert.deepEqual(t.opened, []);
  await tap();
  assert.deepEqual(t.opened, ["companion"]);
  await t.s.unmount();
});

test("screen: the Camera menu opens its sections with the camera-tab event", async () => {
  const t = await shell();
  const sent = [];
  const on = (e) => sent.push(e.detail);
  window.addEventListener("omnex:camera-tab", on);
  await t.hover(t.pill("camera"));
  await settle(OPEN_MS + 40);
  assert.deepEqual([...t.menu("camera").querySelectorAll('[role="menuitem"]')].map((b) => b.textContent.trim()), ["Live", "Gestures", "Face & body", "Games", "Scan & record"]);
  await t.s.click("Gestures");
  await settle(120);
  assert.deepEqual(t.opened, ["camera"]);
  assert.equal(sent[0], "gestures");
  window.removeEventListener("omnex:camera-tab", on);
  await t.s.unmount();
});

test("screen: the title row shows the hub, its pill tabs and its gear", async () => {
  const { PillHead } = await load("src/components/pills/PillShell.tsx");
  const opened = [];
  const s = await render(h(PillHead, { page: "notes", advanced: false, devMode: false, onNavigate: (p) => opened.push(p) }), {});
  assert.equal(s.host.querySelector(".px-title h1").textContent, "Library");
  const tabs = [...s.host.querySelectorAll('[role="tab"]')];
  assert.deepEqual(tabs.map((t) => t.textContent), ["Projects", "Notes", "Documents", "PDF reader", "Offline Library"]);
  assert.equal(s.host.querySelector('[aria-selected="true"]').textContent, "Notes");
  await s.click("Documents");
  await s.click(s.host.querySelector('[aria-label="Library settings"]'));
  assert.deepEqual(opened, ["documents", "settings"]);
  assert.equal(JSON.parse(localStorage.getItem("omnex.settingsOpen"))[0], "data", "the gear opens the hub's Settings category");
  await s.unmount();
  const home = await render(h(PillHead, { page: "overview", advanced: false, devMode: false, onNavigate() {} }), {});
  assert.equal(home.host.innerHTML, "", "Home draws its own");
  await home.unmount();
});

test("screen: Home shows the greeting, one ask box, four suggestions and the three soft cards", async () => {
  const { SettingsProvider } = await load("src/lib/settings.tsx");
  const { PillHome } = await load("src/components/pills/PillHome.tsx");
  const opened = [];
  const sent = [];
  const s = await render(h(SettingsProvider, null, h(PillHome, { onNavigate: (p) => opened.push(p), advanced: false, devMode: false })), {
    settings_get_all: { "ui.pillTabsApplied": "1" },
    auth_profile: { name: "Sam Lee" },
    conversation_list: [{ id: "c1", title: "Trip plan", updatedAt: 5, archived: false }],
    task_list: [{ id: "t", state: "needs_approval" }],
    scheduled_prompts: [],
    notifications_list: [{ id: "n1", kind: "agent_waiting", title: "Agent needs you", body: "", createdAt: Date.now(), read: false }],
    hw_now: { cpu: 12, memUsed: 21 * 1024 ** 3, memTotal: 64 * 1024 ** 3, cpuTempC: null, gpus: [{ name: "GPU", load: 40, usedMb: 6400, totalMb: 8192, heatC: 58 }] },
    // 2026-12-28: the ask box answers on Home with Smart pick (a local model picked per message).
    provider_status_list: [{ id: "ollama", label: "Ollama", kind: "local", available: true, blockedByOffline: false }],
    provider_models: [{ id: "qwen3:4b", label: "qwen3:4b", cloud: false }, { id: "qwen4:35b-a3b", label: "qwen4:35b-a3b", cloud: false }],
    conversation_create: (a) => ({ id: "c9", title: "New chat", providerId: a.providerId, model: a.model }),
    chat_preflight: { blocked: null, needsConsent: false, warnings: [] },
    chat_send: (a) => {
      sent.push(`${a.providerId}::${a.model}: ${a.content}`);
      a.onEvent.onmessage({ event: "delta", data: { text: "Monday: **plan**." } });
      a.onEvent.onmessage({ event: "finished", data: { status: "complete", error: null, usage: null } });
      return { streamId: "s", before: [], assistantMessage: { id: "m" } };
    },
  });
  await settle(20);
  const text = s.text();
  assert.match(s.host.querySelector(".px-greet").textContent, /Sam/);
  assert.equal(s.host.querySelectorAll(".px-sg").length, 4);
  assert.match(text, /Continue “Trip plan”/);
  assert.match(text, /1 task needs you/);
  for (const w of ["Tonight", "Waiting for you", "This PC", "Agent needs you", "VRAM", "6.3 / 8 GB"]) assert.match(text, new RegExp(w));
  assert.deepEqual([...s.host.querySelectorAll('[role="tab"]')].map((b) => b.textContent), ["Today", "Inbox1", "Weekly report", "What's New"], "the Inbox tab counts what waits");
  const box = s.host.querySelector(".px-ask textarea");
  await React.act(async () => {
    const set = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set;
    set.call(box, "Plan my week");
    box.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  assert.equal(s.host.querySelector(".hc-chip").textContent, "Smart pick", "the model chip starts on Smart pick");
  await s.click(s.host.querySelector(".px-send"));
  await settle(600);
  assert.deepEqual(opened, [], "asking stays on Home");
  assert.deepEqual(sent, ["ollama::qwen4:35b-a3b: Plan my week"], "a planning question goes to the smart local model");
  assert.match(s.host.querySelector(".hc-ans").textContent, /Monday: plan/, "the answer shows under the box");
  await s.click("Continue in Chat →");
  assert.deepEqual(opened, ["chat"], "Continue in Chat opens the same chat");
  await s.unmount();
});

test("screen: a page's HubActions land on the title row; without one they stay in the page", async () => {
  const { PillHead, HubActions } = await load("src/components/pills/PillShell.tsx");
  const withHead = await render(h("div", null, h(PillHead, { page: "server", advanced: false, devMode: false, onNavigate() {} }), h(HubActions, null, h("button", null, "Check now"))), {});
  await settle();
  assert.equal(withHead.host.querySelector("#px-acts button")?.textContent, "Check now");
  await withHead.unmount();
  const alone = await render(h("div", { className: "pg" }, h(HubActions, null, h("button", null, "Check now"))), {});
  await settle();
  assert.equal(alone.host.querySelector(".pg button")?.textContent, "Check now");
  await alone.unmount();
});
