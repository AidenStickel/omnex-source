// Voice control round 2: computer and browser commands (zero tokens), their confirm and refuse rules,
// website addresses, suggestions when nothing matches, and sentence splitting for the natural voice.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { ACTIONS, describeStep, isForbidden, keyCombo, matchCommand, needsConfirm, needsCountdown, parseAiActions, siteUrl, suggestCommands, webSearchUrl } from "../../src/lib/voice/commands.ts";
import { splitSentences } from "../../src/lib/voice/text.ts";

const expect = (text, action, args = {}) => {
  const s = matchCommand(text);
  assert.ok(s, `no match for "${text}"`);
  assert.equal(s.action, action, `"${text}" → ${s.action} ${JSON.stringify(s.args)}`);
  for (const [k, v] of Object.entries(args)) assert.equal(s.args[k], v, `"${text}" ${k} = ${JSON.stringify(s.args[k])}`);
  return s;
};

test("the owner's live sentence opens a new Chrome tab without any AI", () => {
  expect("Can you open a new tab in my Google Chrome?", "new_tab", { browser: "chrome" });
  expect("open a new tab", "new_tab");
  expect("new tab", "new_tab");
  expect("open a new tab in edge for the weather", "new_tab", { browser: "edge", target: "the weather" });
  expect("open a new tab to youtube", "new_tab", { target: "youtube" });
});

test("websites open by name or address, optionally in a named browser", () => {
  expect("open youtube", "open_website", { target: "youtube" });
  expect("go to github.com", "open_website", { target: "github.com" });
  expect("open reddit in chrome", "open_website", { target: "reddit", browser: "chrome" });
  expect("go to youtube dot com", "open_website");
  expect("visit wikipedia", "open_website", { target: "wikipedia" });
});

test("web searches", () => {
  expect("search the web for best pizza near me", "web_search", { query: "best pizza near me" });
  expect("google how tall is mount everest", "web_search", { query: "how tall is mount everest" });
  expect("look up cat videos online", "web_search", { query: "cat videos" });
  expect("search youtube for lofi music", "web_search", { query: "lofi music", engine: "youtube" });
  // Searching Omnex itself stays as before.
  expect("search for invoices", "search", { query: "invoices" });
});

test("siteUrl turns names and spoken addresses into https links, and rejects other text", () => {
  assert.equal(siteUrl("youtube"), "https://www.youtube.com/");
  assert.equal(siteUrl("github.com"), "https://github.com/");
  assert.equal(siteUrl("youtube dot com"), "https://youtube.com/");
  assert.equal(siteUrl("https://example.org/a?b=1"), "https://example.org/a?b=1");
  assert.equal(siteUrl("the weather"), null);
  assert.equal(siteUrl("javascript:alert(1)"), null);
  assert.equal(siteUrl("file:///C:/Windows"), null);
  assert.equal(webSearchUrl("cats & dogs"), "https://www.google.com/search?q=cats%20%26%20dogs");
  assert.match(webSearchUrl("lofi", "youtube"), /^https:\/\/www\.youtube\.com\/results\?search_query=lofi$/);
});

test("apps open, switch, minimize, maximize, restore and close by name", () => {
  expect("open godot", "open_app", { name: "godot" });
  expect("launch VS Code", "open_app", { name: "vs code" });
  expect("start spotify", "open_app", { name: "spotify" });
  expect("open notepad", "open_app", { name: "notepad" });
  expect("open the moon", "open_app", { name: "moon" });
  expect("switch to chrome", "switch_app", { name: "chrome" });
  expect("minimize chrome", "window", { op: "minimize", name: "chrome" });
  expect("maximize this window", "window", { op: "maximize" });
  expect("restore spotify", "window", { op: "restore", name: "spotify" });
  expect("close notepad", "window", { op: "close", name: "notepad" });
  expect("quit spotify", "window", { op: "close", name: "spotify" });
  expect("show desktop", "show_desktop");
  expect("minimize everything", "show_desktop");
  // Pages of Omnex and AI models keep their meaning.
  expect("switch to code", "open_page", { page: "code" });
  expect("switch to claude", "switch_model", { query: "claude" });
  expect("open settings", "open_page", { page: "settings" });
});

test("sound and media", () => {
  expect("volume up", "volume", { op: "up" });
  expect("turn it down", "volume", { op: "down" });
  expect("louder", "volume", { op: "up" });
  expect("mute", "volume", { op: "mute" });
  expect("set the volume to 40 percent", "volume", { op: "set", level: "40" });
  expect("pause the music", "media", { op: "pause" });
  expect("play", "media", { op: "play" });
  expect("next song", "media", { op: "next" });
  expect("previous track", "media", { op: "previous" });
  expect("stop the music", "media", { op: "pause" });
  // Plain "stop" still stops Omnex speaking.
  expect("stop", "stop");
});

test("files and folders", () => {
  expect("open my downloads", "open_folder", { place: "downloads" });
  expect("show my documents", "open_folder", { place: "documents" });
  expect("open the pictures folder", "open_folder", { place: "pictures" });
  expect("open the folder game assets", "open_folder", { place: "game assets" });
  expect("open the file Budget 2026.xlsx", "open_file", { name: "Budget 2026.xlsx" });
  expect("create a folder called Ideas on the desktop", "create_folder", { name: "Ideas", place: "desktop" });
  expect("make a new folder named Sprites in documents", "create_folder", { name: "Sprites", place: "documents" });
});

test("keys, Windows settings, screenshots and power", () => {
  expect("press control s", "press_keys", { keys: "ctrl+s" });
  expect("press enter", "press_keys", { keys: "enter" });
  expect("hit escape", "press_keys", { keys: "escape" });
  expect("press alt tab", "press_keys", { keys: "alt+tab" });
  expect("press the export button", "press", { label: "export" });
  expect("open sound settings", "windows_settings", { page: "sound" });
  expect("open windows settings", "windows_settings", { page: "home" });
  expect("open bluetooth settings", "windows_settings", { page: "bluetooth" });
  expect("take a screenshot", "screenshot");
  expect("lock the computer", "power", { op: "lock" });
  expect("restart the pc", "power", { op: "restart" });
  expect("shut down the computer", "power", { op: "shutdown" });
  expect("put the computer to sleep", "power", { op: "sleep" });
  // "go to sleep" still means: stop listening.
  expect("go to sleep", "voice_sleep");
});

test("keyCombo reads spoken shortcuts and refuses non-keys and command runners", () => {
  assert.equal(keyCombo("control s"), "ctrl+s");
  assert.equal(keyCombo("Control Shift Escape"), "ctrl+shift+escape");
  assert.equal(keyCombo("page down"), "pagedown");
  assert.equal(keyCombo("f5"), "f5");
  assert.equal(keyCombo("the export button"), null);
  assert.equal(keyCombo("save"), null);
  assert.equal(keyCombo("windows r"), null, "Win+R opens the Run box");
  assert.equal(keyCombo("windows x"), null);
});

test("what needs a confirm: typing into other apps, keys and power (closing asks only for several windows or unsaved work)", () => {
  const c = (action, args = {}, meta) => needsConfirm({ action, args, meta });
  assert.equal(c("window", { op: "close", name: "notepad" }), false, "Voice control 3: the close flow asks when it must");
  assert.equal(c("window", { op: "minimize", name: "chrome" }), false);
  assert.equal(c("press_keys", { keys: "enter" }), true);
  for (const op of ["lock", "sleep", "restart", "shutdown"]) assert.equal(c("power", { op }), true, op);
  assert.equal(c("type_text", { text: "hello" }), false, "typing into Omnex");
  assert.equal(c("type_text", { text: "hello" }, { external: true }), true, "typing into another program");
  for (const a of ["open_app", "open_website", "new_tab", "web_search", "switch_app", "show_desktop", "screenshot", "open_folder", "open_file", "create_folder", "windows_settings"]) assert.equal(c(a, { name: "x", target: "x", query: "x", place: "x", page: "sound" }), false, a);
  assert.equal(c("volume", { op: "up" }), false);
  assert.equal(c("media", { op: "next" }), false);
});

test("power changes count down 10 seconds; lock doesn't", () => {
  assert.equal(needsCountdown({ action: "power", args: { op: "shutdown" } }), true);
  assert.equal(needsCountdown({ action: "power", args: { op: "restart" } }), true);
  assert.equal(needsCountdown({ action: "power", args: { op: "sleep" } }), true);
  assert.equal(needsCountdown({ action: "power", args: { op: "lock" } }), false);
  assert.equal(needsCountdown({ action: "open_app", args: { name: "x" } }), false);
});

test("buy, pay and send-money buttons are never pressed, and passwords are never typed", () => {
  for (const label of ["Buy now", "Pay $20", "Place order", "Checkout", "Send money", "Transfer funds", "Donate", "Purchase", "Subscribe"]) {
    assert.ok(isForbidden({ action: "press", args: { label } }), label);
  }
  assert.ok(isForbidden({ action: "press", args: { label: "the green one" }, meta: { label: "Complete purchase" } }));
  assert.ok(!isForbidden({ action: "press", args: { label: "Save" } }));
  assert.ok(isForbidden({ action: "type_text", args: { text: "password: hunter2" } }));
  assert.ok(isForbidden({ action: "type_text", args: { text: "4111 1111 1111 1111" } }));
  assert.ok(!isForbidden({ action: "type_text", args: { text: "see you at five" } }));
});

test("the AI may plan PC actions, but only with valid options", () => {
  assert.ok(parseAiActions('{"actions":[{"action":"volume","args":{"op":"set","level":"30"}}]}').ok);
  assert.ok(parseAiActions('{"actions":[{"action":"power","args":{"op":"lock"}}]}').ok);
  assert.equal(parseAiActions('{"actions":[{"action":"power","args":{"op":"format"}}]}').ok, false);
  assert.equal(parseAiActions('{"actions":[{"action":"window","args":{"op":"explode"}}]}').ok, false);
  assert.equal(parseAiActions('{"actions":[{"action":"pc_raw","args":{}}]}').ok, false, "internal undo steps can't be planned");
});

test("describeStep explains PC actions", () => {
  assert.match(describeStep({ action: "window", args: { op: "close", name: "notepad" } }), /Close.*notepad/i);
  assert.match(describeStep({ action: "power", args: { op: "shutdown" } }), /Shut down/i);
  assert.match(describeStep({ action: "type_text", args: { text: "hi" }, meta: { external: true } }), /other program|focused/i);
});

test("suggestions: the three closest built-in commands for anything not understood", () => {
  const s = suggestCommands("could you make the music quieter");
  assert.equal(s.length, 3);
  assert.equal(new Set(s).size, 3);
  for (const x of s) assert.ok(matchCommand(x), `suggestion "${x}" must itself work`);
  assert.ok(suggestCommands("open a tab please browser").some((x) => /tab/.test(x)));
  assert.equal(suggestCommands("").length, 3);
});

test("the help list includes the new commands", () => {
  for (const id of ["new_tab", "open_website", "web_search", "open_app", "switch_app", "window", "volume", "media", "open_folder", "press_keys", "power", "screenshot"]) {
    assert.ok(ACTIONS.some((a) => a.id === id), id);
  }
});

test("splitSentences keeps short sentences whole and cuts long ones for fast first words", () => {
  assert.deepEqual(splitSentences("Hello there. How are you? Fine!"), ["Hello there.", "How are you?", "Fine!"]);
  assert.deepEqual(splitSentences(""), []);
  const long = "word ".repeat(120).trim();
  const parts = splitSentences(long, 200);
  assert.ok(parts.length > 1);
  for (const p of parts) assert.ok(p.length <= 200);
  assert.equal(parts.join(" "), long);
  // Numbers like 3.5 don't split.
  assert.deepEqual(splitSentences("It costs 3.5 dollars. Ok."), ["It costs 3.5 dollars.", "Ok."]);
});
