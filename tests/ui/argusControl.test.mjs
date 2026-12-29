// Argus Control (owner's answers 5, 11, 7c, 12): colors, SignalRGB (API first, effect links when it's off),
// the voice-pulse lights, Home Assistant device matching, protocols (data, read-back, spoken parsing with the AI
// only for leftovers, the runner), performance modes and the game watcher, and the settings.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { brightnessFor, colorHex, colorName, darken } from "../../src/lib/argus/control/colors.ts";
import { Rgb, colorUrl, effectUrl, matchEffect, parseEffects, parseState } from "../../src/lib/argus/control/signalrgb.ts";
import { pulseLevel, pulseTick } from "../../src/lib/argus/control/rgbPulse.ts";
import { findEntity, haPlan, haSummary, planLine } from "../../src/lib/argus/control/homeAssistant.ts";
import { READY, STAND_DOWN, allProtocols, cleanName, decodeStore, describeStep, encodeStore, findProtocol, readBack, remove, upsert, validateStep } from "../../src/lib/argus/control/protocols.ts";
import { parseAiSteps, parseClause, parseCreate, parseProtocol, splitClauses } from "../../src/lib/argus/control/protocolParse.ts";
import { reportLine, runProtocol } from "../../src/lib/argus/control/protocolRun.ts";
import { GameWatch, perfOf, perfSwitch } from "../../src/lib/argus/control/perfMode.ts";
import { CONTROL_DEFAULTS, CONTROL_KEY, decodeControl } from "../../src/lib/argus/control/settings.ts";

test("colors and brightness words", () => {
  assert.equal(colorHex("red"), "#ff0000");
  assert.equal(colorHex("Warm White"), "#ffc27a");
  assert.equal(colorHex("hex ff8800"), "#ff8800");
  assert.equal(colorHex("#00FF00".toLowerCase()), "#00ff00");
  assert.equal(colorHex("the color blue"), "#0040ff");
  assert.equal(colorHex("shorter"), null);
  assert.equal(colorName("#ff0000"), "red");
  assert.equal(darken("#ff8000", 50), "#804000");
  assert.equal(brightnessFor("30 percent", 80), 30);
  assert.equal(brightnessFor("dim", 80), 50);
  assert.equal(brightnessFor("brighter", 80), 100);
  assert.equal(brightnessFor("full", 10), 100);
  assert.equal(brightnessFor("banana", 10), null);
});

test("SignalRGB: effect names, links and API replies", () => {
  const names = ["Solid Color", "Rainbow", "Neon Shift", "Side To Side", "Screen Ambience", "Lava Lamp"];
  assert.equal(matchEffect("rainbow mode", names), "Rainbow");
  assert.equal(matchEffect("the neon shift effect", names), "Neon Shift");
  assert.equal(matchEffect("ambient", names), "Screen Ambience");
  assert.equal(matchEffect("lava", names), "Lava Lamp");
  assert.equal(matchEffect("lava", names, true), null, "strict: whole names only");
  assert.equal(matchEffect("focus", names), null);
  assert.equal(effectUrl("Solid Color", { color: "#ff0000", breathe: "false" }), "effect/apply/Solid%20Color?color=%23ff0000&breathe=false&-silentlaunch-");
  assert.equal(colorUrl("#FF0000"), "effect/apply/Solid%20Color?color=%23ff0000&breathe=false&-silentlaunch-");
  assert.equal(effectUrl("Bob's (Best)"), "effect/apply/Bob%27s%20%28Best%29?-silentlaunch-", "only characters the PC side allows");
  assert.deepEqual(parseState({ data: { id: "Neon Shift.html", attributes: { name: "Neon Shift", global_brightness: 50, enabled: true } } }), { name: "Neon Shift", id: "Neon Shift.html", brightness: 50, enabled: true });
  assert.equal(parseState(null), null);
  assert.deepEqual(parseEffects({ data: { items: [{ id: "-N-x", attributes: { name: "4th Dimension" } }, { id: "" }] } }), [{ id: "-N-x", name: "4th Dimension" }]);
});

function fakeInvoke(api) {
  const calls = [];
  const inv = async (cmd, args = {}) => {
    calls.push({ cmd, ...args });
    if (cmd === "argus_rgb") {
      if (!api) throw "SignalRGB's local API isn't answering.";
      if (args.op === "effects") return { data: { items: [{ id: "id-rainbow", attributes: { name: "Rainbow" } }] } };
      if (args.op === "state") return { data: { id: "Neon Shift.html", attributes: { name: "Neon Shift", global_brightness: 70, enabled: true } } };
      return { status: "ok" };
    }
    return null;
  };
  return { inv, calls };
}

test("SignalRGB without the API: colors, effects, dimming and off go through effect links", async () => {
  globalThis.localStorage?.removeItem?.("omnex.argus.rgbLast");
  const { inv, calls } = fakeInvoke(false);
  const rgb = new Rgb(inv);
  assert.equal(await rgb.color("#ff0000", "red"), "Lights set to red.");
  assert.equal(calls.find((c) => c.cmd === "argus_rgb_url").url, colorUrl("#ff0000"));
  assert.equal(await rgb.brightness(50), "Lights at 50 percent.");
  assert.equal(calls.filter((c) => c.cmd === "argus_rgb_url").at(-1).url, colorUrl("#800000"), "a darker red");
  assert.equal(await rgb.off(), "Lights off.");
  assert.equal(calls.at(-1).url, colorUrl("#000000"));
  await rgb.on();
  assert.equal(calls.at(-1).url, colorUrl("#ff0000"), "back to the last color");
  await rgb.effect("Rainbow");
  assert.equal(calls.at(-1).url, effectUrl("Rainbow"));
  await assert.rejects(() => new Rgb(inv).step("next"));
});

test("SignalRGB with the API: effects by id, brightness, on and off, restore", async () => {
  const { inv, calls } = fakeInvoke(true);
  const rgb = new Rgb(inv, 17000);
  await rgb.effect("Rainbow");
  assert.deepEqual(calls.filter((c) => c.op === "apply").map((c) => [c.id, c.port]), [["id-rainbow", 17000]]);
  assert.ok(!calls.some((c) => c.cmd === "argus_rgb_url"), "no link needed");
  await rgb.brightness(140);
  assert.equal(calls.at(-1).value, 100);
  await rgb.off();
  assert.deepEqual([calls.at(-1).op, calls.at(-1).value], ["enabled", 0]);
  const before = await rgb.state();
  assert.equal(before.brightness, 70);
  await rgb.restore(before);
  assert.deepEqual(calls.slice(-3).map((c) => c.op), ["apply", "brightness", "enabled"]);
});

test("pulse with Argus's voice: brightness follows the level, then goes back", async () => {
  assert.equal(pulseLevel(0, 30, 80), 30);
  assert.equal(pulseLevel(1, 30, 80), 80);
  assert.equal(pulseLevel(0.3, 30, 80), 54);
  const { inv, calls } = fakeInvoke(true);
  let speaking = true;
  let level = 1;
  const d = { invoke: inv, port: 16038, floor: 20, isSpeaking: () => speaking, level: () => level };
  let s = await pulseTick(d, { base: null, last: 0, noApi: false });
  assert.equal(s.base, 70, "the brightness before it spoke");
  level = 0;
  s = await pulseTick(d, s);
  assert.equal(calls.at(-1).value, 20);
  speaking = false;
  s = await pulseTick(d, s);
  assert.equal(calls.at(-1).value, 70, "back to where it was");
  assert.equal(s.base, null);
  const off = fakeInvoke(false);
  speaking = true;
  let t = await pulseTick({ ...d, invoke: off.inv }, { base: null, last: 0, noApi: false });
  assert.equal(t.noApi, true);
  const n = off.calls.length;
  t = await pulseTick({ ...d, invoke: off.inv }, t);
  assert.equal(off.calls.length, n, "no API: no more calls until the next line");
});

const HA = [
  { id: "light.desk_lamp", domain: "light", name: "Desk lamp", state: "off" },
  { id: "media_player.living_room_tv", domain: "media_player", name: "Living room TV", state: "on" },
  { id: "switch.fan_plug", domain: "switch", name: "Fan plug", state: "off" },
  { id: "scene.movie", domain: "scene", name: "Movie", state: "" },
];

test("Home Assistant: the device a phrase means and the service it needs", () => {
  assert.equal(findEntity("the desk lamp", HA)?.id, "light.desk_lamp");
  assert.equal(findEntity("living room tv", HA)?.id, "media_player.living_room_tv");
  assert.equal(findEntity("fan plug", HA)?.id, "switch.fan_plug");
  assert.equal(findEntity("camera", HA), null);
  assert.equal(findEntity("desk lamp", HA, ["media_player"]), null);
  const lamp = HA[0];
  const tv = HA[1];
  assert.deepEqual(haPlan("on", lamp), { domain: "light", service: "turn_on", entity: "light.desk_lamp" });
  assert.deepEqual(haPlan("brightness", lamp, "40").data, { brightness_pct: 40 });
  assert.deepEqual(haPlan("color", lamp, "red").data, { rgb_color: [255, 0, 0] });
  assert.equal(haPlan("pause", lamp), null);
  assert.equal(haPlan("pause", tv).service, "media_pause");
  assert.deepEqual(haPlan("volume", tv, "20").data, { volume_level: 0.2 });
  assert.equal(haPlan("on", HA[3]).service, "turn_on");
  assert.equal(haPlan("off", HA[3]), null, "scenes only turn on");
  assert.equal(planLine(tv, haPlan("pause", tv)), "Living room TV paused.");
  assert.equal(haSummary(HA), "Home Assistant has 1 light, 1 switch, 1 TV or speaker, 1 scene.");
});

test("protocols: ready-made ones, checked steps, read-back, saving and finding", () => {
  assert.deepEqual(READY.map((p) => p.name), ["Gaming", "Work", "Night", "Focus", "Movie"]);
  for (const p of [...READY, STAND_DOWN]) for (const s of p.steps) assert.deepEqual(validateStep(s), s, `${p.name}: ${s.kind}`);
  assert.equal(validateStep({ kind: "open_url", value: "javascript:alert(1)" }), null);
  assert.equal(validateStep({ kind: "rgb_color", value: "red" }).value, "#ff0000");
  assert.equal(validateStep({ kind: "rgb_brightness", value: "150" }).value, "100");
  assert.equal(validateStep({ kind: "wait", value: "90" }).value, "30");
  assert.equal(validateStep({ kind: "buy", value: "x" }), null);
  assert.equal(validateStep({ kind: "open_app", value: "evil\" && del" }), null);
  assert.equal(validateStep({ kind: "ha", value: "unlock:front door" }), null);
  assert.equal(describeStep({ kind: "open_url", value: "https://www.netflix.com" }), "open netflix.com");
  assert.equal(readBack({ name: "Movie night", steps: [{ kind: "rgb_brightness", value: "30" }, { kind: "open_url", value: "https://www.netflix.com" }] }), "The Movie night protocol will set the lights to 30 percent, then open netflix.com.");
  assert.equal(cleanName("the movie night protocol"), "Movie night");
  let store = decodeStore("");
  store = upsert(store, { id: "", name: "movie night", steps: [{ kind: "rgb_off" }] });
  assert.equal(allProtocols(store).length, 6);
  assert.equal(findProtocol("movie night", allProtocols(store))?.id, "movie-night");
  assert.equal(findProtocol("game", allProtocols(store))?.id, "gaming");
  assert.equal(findProtocol("banana", allProtocols(store)), null);
  // Editing a ready-made one keeps it in place; deleting the edit brings the original back; hiding hides it.
  store = upsert(store, { id: "gaming", name: "Gaming", steps: [{ kind: "rgb_color", value: "#ff0000" }] });
  assert.equal(allProtocols(store)[0].steps.length, 1);
  assert.equal(allProtocols(remove(store, "gaming")).find((p) => p.id === "gaming").steps.length, READY[0].steps.length);
  assert.ok(!allProtocols(remove(store, "gaming", true)).some((p) => p.id === "gaming"));
  const round = decodeStore(encodeStore(store));
  assert.deepEqual(round.list.map((p) => p.id), ["movie-night", "gaming"]);
  assert.deepEqual(decodeStore("{bad"), { v: 1, list: [], hidden: [] });
});

test("a spoken protocol: built-in rules first", () => {
  assert.deepEqual(parseCreate("Argus, create a protocol called movie night that dims the lights and opens Netflix"), { name: "Movie night", body: "dims the lights and opens netflix" });
  assert.deepEqual(parseCreate("make a routine named wind down: lights warm white, volume to 20"), { name: "Wind down", body: "lights warm white, volume to 20" });
  assert.equal(parseCreate("open netflix"), null);
  assert.deepEqual(splitClauses("dims the lights, opens netflix and then says enjoy"), ["dims the lights", "opens netflix", "says enjoy"]);
  const cases = {
    "dims the lights": { kind: "rgb_brightness", value: "30" },
    "dim the lights to 15 percent": { kind: "rgb_brightness", value: "15" },
    "opens netflix": { kind: "open_url", value: "https://www.netflix.com" },
    "launch steam": { kind: "open_app", value: "steam" },
    "closes discord": { kind: "close_app", value: "discord" },
    "set the lights to red": { kind: "rgb_color", value: "#ff0000" },
    "warm white lights": { kind: "rgb_color", value: "#ffc27a" },
    "rainbow mode": { kind: "rgb_effect", value: "Rainbow" },
    "turns off the lights": { kind: "rgb_off" },
    "switches to gaming performance": { kind: "perf_mode", value: "gaming" },
    "free the graphics card": { kind: "perf_mode", value: "gaming" },
    "focus mode": { kind: "companion_mode", value: "focus" },
    "do not disturb": { kind: "dnd", value: "on" },
    "stay quiet": { kind: "quiet", value: "on" },
    "set the volume to 20": { kind: "volume", value: "20" },
    "plays music": { kind: "media", value: "play" },
    "says enjoy the movie": { kind: "say", value: "enjoy the movie" },
    "wait 5 seconds": { kind: "wait", value: "5" },
    "turns on the desk lamp": { kind: "ha", value: "turn_on:desk lamp" },
    "turn the tv off": { kind: "ha", value: "turn_off:tv" },
  };
  for (const [c, want] of Object.entries(cases)) assert.deepEqual(parseClause(c), want, c);
  assert.equal(parseClause("orders a pizza"), null);
});

test("a spoken protocol: the AI only for the parts the rules don't know, and its steps are checked", async () => {
  let asked = null;
  const ai = async (system, text) => {
    asked = text;
    return '<think>hmm</think>[{"kind":"open_app","value":"spotify"},{"kind":"buy","value":"pizza"}]';
  };
  const p = await parseProtocol("Chill", "dims the lights and starts my chill playlist on spotify", [], ai);
  assert.deepEqual(JSON.parse(asked), ["starts my chill playlist on spotify"], "only the leftover part");
  assert.deepEqual(p.steps, [{ kind: "rgb_brightness", value: "30" }, { kind: "open_app", value: "spotify" }]);
  assert.equal(p.usedAi, true);
  const none = await parseProtocol("Chill", "dims the lights and orders a pizza", [], null);
  assert.deepEqual(none.unknown, ["orders a pizza"]);
  assert.equal(none.steps.length, 1);
  const zero = await parseProtocol("X", "dims the lights", [], async () => { throw new Error("should not ask"); });
  assert.equal(zero.usedAi, false, "no AI when the rules understood everything");
  assert.deepEqual(parseAiSteps("no json here"), []);
});

function fakeDeps() {
  const log = [];
  const rec = (name) => async (...a) => void log.push([name, ...a]);
  return {
    log,
    deps: {
      rgb: { color: rec("color"), effect: rec("effect"), brightness: rec("brightness"), off: rec("off"), on: rec("on") },
      pc: async (kind, args) => {
        if (kind === "open_app" && args.name === "missing") throw new Error("App not found");
        log.push(["pc", kind, args]);
      },
      perf: rec("perf"), companionMode: rec("mode"), quiet: rec("quiet"), dnd: rec("dnd"), wallpaper: rec("wallpaper"), ha: rec("ha"), wait: rec("wait"),
    },
  };
}

test("the runner: steps in order, failures reported, the rest still run, lines said last", async () => {
  const { log, deps } = fakeDeps();
  const r = await runProtocol(READY[0], deps);
  assert.deepEqual(log.map((l) => l[0]), ["perf", "effect", "brightness", "mode", "dnd"]);
  assert.equal(reportLine(READY[0], r), "Gaming protocol engaged. The graphics card is all yours.");
  const p = { id: "x", name: "Test", steps: [{ kind: "open_app", value: "missing" }, { kind: "volume", value: "20" }, { kind: "ha", value: "turn_on:desk lamp" }, { kind: "close_app", value: "discord" }] };
  const { log: l2, deps: d2 } = fakeDeps();
  const r2 = await runProtocol(p, d2);
  assert.equal(r2.failed.length, 1);
  assert.deepEqual(l2.find((x) => x[1] === "volume"), ["pc", "volume", { op: "set", level: "20" }]);
  assert.deepEqual(l2.find((x) => x[0] === "ha"), ["ha", "turn_on", "desk lamp"]);
  assert.deepEqual(l2.find((x) => x[1] === "window"), ["pc", "window", { op: "close", name: "discord" }]);
  assert.equal(reportLine(p, r2), "Test protocol engaged. One step didn't work: open missing (App not found).");
});

test("performance modes: Gaming frees the card, AI gets it back and restarts what Gaming paused", async () => {
  globalThis.localStorage?.removeItem?.("omnex.argus.voiceStopped");
  const calls = [];
  const inv = async (cmd, args = {}) => {
    calls.push([cmd, args]);
    if (cmd === "local_models") return [{ id: "qwen4:35b-a3b", instances: ["qwen4:35b-a3b"] }, { id: "qwen3:1.7b", instances: [] }];
    if (cmd === "voicelab_stop" && args.key !== "clone-api" && args.key !== "clone-model") throw "has already stopped";
    return null;
  };
  const lines = await perfSwitch(inv, "gaming", { unloadOllama: true, pauseVoice: true });
  assert.deepEqual(calls[0], ["gpu_mode_set", { mode: "game" }]);
  assert.deepEqual(calls.filter((c) => c[0] === "local_model_action").map((c) => c[1].model), ["qwen4:35b-a3b"], "only loaded models");
  assert.deepEqual(lines, ["Graphics card: Game mode.", "Unloaded 1 Ollama model.", "Paused the voice servers."]);
  calls.length = 0;
  await perfSwitch(inv, "ai", { unloadOllama: true, pauseVoice: true });
  assert.deepEqual(calls.map((c) => [c[0], c[1].mode ?? c[1].key]), [["gpu_mode_set", "code"], ["voicelab_start", "clone-model"], ["voicelab_start", "clone-api"]], "models first, then the API");
  calls.length = 0;
  await perfSwitch(inv, "gaming", { unloadOllama: false, pauseVoice: false });
  assert.deepEqual(calls.map((c) => c[0]), ["gpu_mode_set"], "the voice servers stay unless allowed");
  assert.equal(perfOf("game"), "gaming");
  assert.equal(perfOf("images"), "ai");
});

test("the game watcher: enter when a game starts, leave after two empty readings, never undo the owner's pick", () => {
  const w = new GameWatch();
  assert.equal(w.tick(null, "ai"), null);
  assert.equal(w.tick("Hades", "ai"), "enter");
  assert.equal(w.tick("Hades", "gaming"), null);
  assert.equal(w.tick(null, "gaming"), null, "one empty reading (a quick restart) doesn't count");
  assert.equal(w.tick("Hades", "gaming"), null);
  assert.equal(w.tick(null, "gaming"), null);
  assert.equal(w.tick(null, "gaming"), "leave");
  const owner = new GameWatch();
  assert.equal(owner.tick("Hades", "gaming"), null, "already Gaming: the owner picked it");
  owner.tick(null, "gaming");
  assert.equal(owner.tick(null, "gaming"), null, "so it isn't switched back");
});

test("settings: defaults, ranges and lists", () => {
  assert.deepEqual(decodeControl({}), CONTROL_DEFAULTS);
  assert.equal(CONTROL_DEFAULTS.pauseVoice, false, "the voice servers pause only when the owner allows it");
  assert.equal(CONTROL_DEFAULTS.autoPerf, true);
  const s = decodeControl({ [CONTROL_KEY]: JSON.stringify({ rgbPort: 99, rgbPulse: true, parseModel: "fast", gameFolders: ["D:\\Games", 3, ""], ignoreGames: ["x.exe"] }) });
  assert.equal(s.rgbPort, 1024);
  assert.equal(s.rgbPulse, true);
  assert.equal(s.parseModel, "fast");
  assert.deepEqual(s.gameFolders, ["D:\\Games"]);
  assert.deepEqual(decodeControl({ [CONTROL_KEY]: "{oops" }), CONTROL_DEFAULTS);
});
