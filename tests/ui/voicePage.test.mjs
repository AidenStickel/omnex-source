// Voice page, Launcher look (Concept 3): tiles, counts, the command list and its filters, service chips,
// the last command's times, and how the page is reached (menu, Ctrl+K, places, "open the voice page").
// The screen itself is tested in voicePageScreen.test.mjs. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  askFirstActions, builtInRows, filterRows, groupCounts, groupOf, headerLine, kindCounts, learnedRows, listeningLine, mineRows, NO_ROW_FILTER,
  parseTimes, searchSections, serviceChips, sortRows, suggestedRows, VOICE_PAGE, VP_HOME, VP_TILES, vpView,
} from "../../src/lib/voicePage.ts";
import { ACTIONS, matchCommand } from "../../src/lib/voice/commands.ts";
import { CATALOG } from "../../src/lib/voice/catalog.ts";
import { HUBS, hubOf, palettePages } from "../../src/lib/hubs.ts";
import { placeOf } from "../../src/lib/places.ts";

const MACROS = [{ phrase: "work mode", commands: ["open vs code", "open chrome"] }, { phrase: "gamer zone", commands: ["open godot"] }];
const STORE = {
  v: 1,
  scannedAt: 1,
  targets: {},
  commands: [
    { phrase: "open roveplay", kind: "project", steps: [], targets: [], source: "scan", on: true },
    { phrase: "open downloads", kind: "folder", steps: [], targets: [], source: "scan", on: false },
  ],
};
const SUGG = [{ key: "blender", say: "open blender", does: "Opens Blender", why: "New app found", kind: "app" }];
const all = () => [...builtInRows(), ...mineRows(MACROS), ...learnedRows(STORE, () => "Opens it"), ...suggestedRows(SUGG)];

test("twelve tiles: Concept 3 plus Mic & switches, Analytics and Health", () => {
  assert.deepEqual(VP_TILES.map((t) => t.title), ["Commands", "Create", "Listening", "Mic & switches", "Voices", "Models", "Memory", "Activity", "Analytics", "Health", "Test my voice", "Settings"]);
  for (const t of VP_TILES) assert.ok(t.icon, t.id);
});

test("a tile opens its sheet; Back and Esc close it; Esc on the home column does nothing", () => {
  let v = vpView(VP_HOME, { t: "open", sheet: "commands" });
  assert.equal(v.sheet, "commands");
  assert.equal(vpView(v, { t: "back" }).sheet, null);
  assert.equal(vpView(v, { t: "esc" }).sheet, null);
  assert.equal(vpView(VP_HOME, { t: "esc" }), VP_HOME);
});

test("every built-in command is listed once: the actions and the phrase catalog", () => {
  const rows = builtInRows();
  assert.equal(rows.length, ACTIONS.length + CATALOG.length);
  assert.equal(new Set(rows.map((r) => r.key)).size, rows.length);
  assert.ok(rows.every((r) => r.kind === "builtin" && r.on && !r.canToggle && r.say && r.does));
});

test("counts: built-in, made by me, made by Omnex and suggested; the header leaves suggestions out of the total", () => {
  const c = kindCounts(all());
  const built = ACTIONS.length + CATALOG.length;
  assert.deepEqual(c, { all: built + 2 + 2 + 1, builtin: built, mine: 2, omnex: 2, suggested: 1 });
  assert.equal(headerLine(c), `${built + 4} commands · 2 made by you · 2 made by Omnex · 1 waiting for your OK`);
  assert.equal(headerLine(kindCounts(builtInRows())), `${built} commands`);
});

test("groups: apps, websites, media and timers come from the action; Omnex-made ones from their kind", () => {
  assert.equal(groupOf("Computer: apps, windows and browser", "open_website"), "Websites");
  assert.equal(groupOf("Computer: apps, windows and browser", "open_app"), "Apps");
  assert.equal(groupOf("Computer: sound, files and system", "volume"), "Media & volume");
  assert.equal(groupOf("Questions and everyday", "timer"), "Timers & reminders");
  assert.equal(groupOf("Voice library"), "Voice");
  assert.equal(groupOf("Chat"), "Omnex");
  assert.equal(groupOf("Everyday"), "Everyday");
  const o = learnedRows(STORE, () => "");
  assert.deepEqual(o.map((r) => r.group), ["Projects", "Folders"]);
  assert.deepEqual(o.map((r) => r.on), [true, false]);
  assert.ok(o.every((r) => r.canToggle));
  assert.equal(mineRows(MACROS)[0].group, "Routines");
  assert.equal(mineRows(MACROS)[0].does, "open vs code, then open chrome");
  const g = groupCounts(all());
  assert.deepEqual(g.slice(0, 5).map((x) => x.group), ["Apps", "Projects", "Folders", "Websites", "Routines"]);
  assert.ok(g.every((x) => x.n > 0));
});

test("commands made for this computer: yours, Omnex's and the ones waiting for an OK, with usage and extras", () => {
  const store = {
    v: 1, scannedAt: 1, targets: {},
    commands: [
      { phrase: "search youtube for {thing}", kind: "website", steps: [{ action: "open_website", args: { target: "youtube" } }, { action: "open_app", args: { name: "Edge" } }], targets: [], source: "mine", on: true, origin: "mine", alts: ["youtube {thing}"], hotkey: "ctrl+alt+y", uses: 41, lastUsed: 5 },
      { phrase: "start voice lab", kind: "app", steps: [{ action: "open_app", args: { name: "Voice lab" } }], targets: [], source: "auto", on: false, origin: "auto", status: "suggested", note: "You do it often" },
      { phrase: "open godot", kind: "app", steps: [{ action: "open_app", args: { name: "Godot" } }], targets: [], source: "scan", on: true, schedule: { days: [1, 2, 3, 4, 5], time: "09:00" } },
    ],
  };
  const [mine, sugg, scan] = learnedRows(store, (c) => c.phrase);
  assert.equal(mine.kind, "mine");
  assert.equal(mine.group, "Routines");
  assert.equal(mine.used, 41);
  assert.equal(mine.extra, "+1 phrasing · ctrl+alt+y");
  assert.ok(mine.editable && mine.canToggle);
  assert.equal(sugg.kind, "suggested");
  assert.equal(sugg.why, "You do it often");
  assert.ok(sugg.editable && !sugg.canToggle);
  assert.equal(scan.kind, "omnex");
  assert.equal(scan.group, "Apps");
  assert.equal(scan.extra, "Weekdays at 09:00");
  assert.ok(!scan.editable);
  assert.deepEqual(kindCounts([mine, sugg, scan]), { all: 3, builtin: 0, mine: 1, omnex: 1, suggested: 1 });
});

test("search matches every word; filters by kind and group; sorting puts what waits first", () => {
  const rows = all();
  assert.deepEqual(filterRows(rows, { ...NO_ROW_FILTER, q: "GAMER zone" }).map((r) => r.say), ["gamer zone"]);
  assert.deepEqual(filterRows(rows, { ...NO_ROW_FILTER, kind: "mine" }).map((r) => r.say), ["work mode", "gamer zone"]);
  assert.deepEqual(filterRows(rows, { ...NO_ROW_FILTER, group: "Folders", kind: "omnex" }).map((r) => r.say), ["open downloads"]);
  assert.equal(filterRows(rows, { ...NO_ROW_FILTER, q: "zzzz" }).length, 0);
  const sorted = sortRows(rows, "kind");
  assert.deepEqual(sorted.slice(0, 5).map((r) => r.kind), ["suggested", "mine", "mine", "omnex", "omnex"]);
  assert.deepEqual(sorted.slice(1, 3).map((r) => r.say), ["gamer zone", "work mode"]);
  const az = sortRows(rows, "az").map((r) => r.say);
  assert.deepEqual(az, [...az].sort((a, b) => a.localeCompare(b)));
});

test("the listening line follows voice control's settings", () => {
  const p = { enabled: true, start: "wake", wakePhrase: "Hey Omnex", hotkey: "Ctrl+Shift+Space" };
  assert.equal(listeningLine(p), "Listening for “Hey Omnex”");
  assert.equal(listeningLine(p, true), "Press Ctrl+Shift+Space or the mic button to speak");
  assert.equal(listeningLine({ ...p, start: "hotkey" }), "Press Ctrl+Shift+Space or the mic button to speak");
  assert.equal(listeningLine({ ...p, enabled: false }), "Voice control is off");
  assert.equal(listeningLine(null), "Checking voice control…");
});

test("the last command's heard, understood and done times come from the voice panel's line", () => {
  assert.deepEqual(parseTimes("heard 180 ms · understood 40 ms (built-in) · done 310 ms · total 530 ms"), { heard: 180, understood: 40, done: 310 });
  assert.deepEqual(parseTimes("understood 2 ms (built-in)"), { heard: null, understood: 2, done: null });
  assert.deepEqual(parseTimes(""), { heard: null, understood: null, done: null });
});

test("service chips: speech 8081, Orpheus 8095 and the home AI 1234 from running_services", () => {
  assert.deepEqual(serviceChips(null).map((c) => c.state), ["checking", "checking", "checking"]);
  assert.deepEqual(serviceChips("error").map((c) => c.state), ["unknown", "unknown", "unknown"]);
  const list = [{ key: "whisper-server", port: 8081, running: true }, { key: "clone-api", port: 8095, running: false }, { key: "lmstudio", port: 1235, running: true }];
  const chips = serviceChips(list);
  assert.deepEqual(chips.map((c) => [c.name, c.state]), [["Speech", "up"], ["Orpheus voice", "down"], ["Home AI", "up"]]);
  assert.equal(chips[0].where, "127.0.0.1:8081");
  assert.equal(chips[2].where, ":1235", "a home AI on another port shows that port");
  assert.equal(serviceChips([])[0].state, "unknown");
});

test("the command box also finds sections: wake word, a voice name, risky actions", () => {
  assert.deepEqual(searchSections("wake word"), ["listening"]);
  assert.deepEqual(searchSections("kokoro"), ["voices"]);
  assert.deepEqual(searchSections("risky"), ["settings"]);
  assert.ok(searchSections("test").includes("test"));
  assert.ok(searchSections("analytics").includes("analytics"));
  assert.ok(searchSections("goals").includes("analytics"));
  assert.ok(searchSections("benchmark").includes("analytics"));
  assert.ok(searchSections("health").includes("health"));
  assert.ok(searchSections("export").includes("health"));
  assert.deepEqual(searchSections(""), []);
  assert.deepEqual(searchSections("zzzz"), []);
});

test("the risky-action list is every built-in that asks first", () => {
  const list = askFirstActions();
  assert.ok(list.some((a) => a.id === "power" && a.always));
  assert.ok(list.some((a) => a.id === "window" && !a.always));
  assert.ok(!list.some((a) => a.id === "open_page"));
  assert.equal(list.length, ACTIONS.filter((a) => a.risk !== "safe").length);
});

// ---------- reaching the page ----------

test("the Voice page is in the menu next to Voice Studio, in the Chat place, and in Ctrl+K", () => {
  assert.equal(VOICE_PAGE, "voicecontrol");
  const i = HUBS.findIndex((h) => h.id === VOICE_PAGE);
  assert.ok(i >= 0, "a menu entry");
  assert.equal(HUBS[i].label, "Voice");
  assert.equal(HUBS[i + 1].id, "voice", "Voice Studio stays its own page, right after it");
  assert.equal(hubOf(VOICE_PAGE)?.id, VOICE_PAGE);
  assert.equal(placeOf(VOICE_PAGE)?.label, "Chat");
  assert.equal(hubOf(VOICE_PAGE, true)?.label, "Chat");
  assert.ok(palettePages(false, false).some((p) => p.id === VOICE_PAGE && p.label === "Voice"));
  assert.ok(palettePages(false, false, true).some((p) => p.id === VOICE_PAGE));
});

test("saying “open the voice page” (or voice settings, voice commands) opens it; Voice Studio still opens Voice Studio", () => {
  for (const said of ["open the voice page", "go to voice", "open voice settings", "open voice commands page"]) {
    assert.deepEqual(matchCommand(said), { action: "open_page", args: { page: VOICE_PAGE } }, said);
  }
  assert.deepEqual(matchCommand("open voice studio"), { action: "open_page", args: { page: "voice" } });
});

test("App draws the page from its own lazily loaded file (N202)", () => {
  const app = fs.readFileSync(new URL("../../src/App.tsx", import.meta.url), "utf8");
  assert.ok(/onOpen\(\(\) => import\("\.\/pages\/VoicePage"\), "VoicePage"\)/.test(app), "loaded with onOpen");
  assert.ok(/page === "voicecontrol" && <VoicePage/.test(app), "drawn for its page id");
  assert.ok(!/import \{ VoicePage \}/.test(app), "never imported up front");
});

test("Settings no longer draws the voice card; it links to the Voice page", () => {
  const src = fs.readFileSync(new URL("../../src/pages/SettingsPage.tsx", import.meta.url), "utf8");
  assert.ok(!/<VoiceControlSettings/.test(src), "the voice card left Settings");
  assert.ok(/<VoiceMovedCard/.test(src), "a link to the Voice page instead");
});
