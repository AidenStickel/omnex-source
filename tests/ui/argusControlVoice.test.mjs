// Argus Control by voice: the phrases ("Argus, set the lights to red", "lights off", "rainbow mode", "dim the
// lights", "engage gaming protocol", "create a protocol called movie night that…", "gaming performance", "turn on
// the desk lamp"), with the companion's phrases installed too, so "focus mode" and "game mode" stay the
// companion's and everyday commands still work. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { matchCommand } from "../../src/lib/voice/commands.ts";
import { installCompanion } from "../../src/lib/voice/companionCommands.ts";
import { CONTROL_CATALOG, CONTROL_CONFIRM, CONTROL_HOME, installArgusControl } from "../../src/lib/voice/argusControlCommands.ts";
import { controlLive } from "../../src/lib/argus/control/state.ts";
import { haCache } from "../../src/lib/argus/control/homeAssistant.ts";
import { READY } from "../../src/lib/argus/control/protocols.ts";

installCompanion();
installArgusControl();
controlLive.effects = ["Solid Color", "Rainbow", "Neon Shift", "Side To Side", "Screen Ambience"];
controlLive.protocols = [...READY, { id: "movie-night", name: "Movie night", steps: [{ kind: "rgb_off" }] }];

const step = (t) => {
  const m = matchCommand(t);
  return m?.steps?.[0] ?? m;
};
const ctl = (t) => {
  const s = step(t);
  return s?.action === "argus_control" || s?.action === "argus_protocol_delete" ? s.args : null;
};

test("SignalRGB lights", () => {
  const cases = {
    "argus set the lights to red": { op: "rgb_color", arg: "#ff0000" },
    "set the lights to warm white": { op: "rgb_color", arg: "#ffc27a" },
    "blue lights": { op: "rgb_color", arg: "#0040ff" },
    "lights purple": { op: "rgb_color", arg: "#8000ff" },
    "lights off": { op: "rgb_off" },
    "argus turn off the lights": { op: "rgb_off" },
    "turn the rgb back on": { op: "rgb_on" },
    "rainbow mode": { op: "rgb_effect", arg: "Rainbow" },
    "set the lights to neon": { op: "rgb_effect", arg: "Neon Shift" },
    "screen ambience effect": { op: "rgb_effect", arg: "Screen Ambience" },
    "dim the lights": { op: "rgb_bright", arg: "dim" },
    "dim the lights to 30 percent": { op: "rgb_bright", arg: "30" },
    "brighten the lights": { op: "rgb_bright", arg: "brighter" },
    "full brightness": { op: "rgb_bright", arg: "full" },
    "next effect": { op: "rgb_next" },
    "shuffle the lights": { op: "rgb_shuffle" },
    "pulse the lights with your voice": { op: "rgb_pulse", arg: "on" },
    "stop pulsing the lights": { op: "rgb_pulse", arg: "off" },
  };
  for (const [t, want] of Object.entries(cases)) assert.deepEqual(ctl(t), want, t);
});

test("protocols: run, list, read, delete (asks first), stand down, and made by voice", () => {
  assert.deepEqual(ctl("argus engage gaming protocol"), { op: "proto_run", arg: "gaming" });
  assert.deepEqual(ctl("run the movie night protocol"), { op: "proto_run", arg: "movie night" });
  assert.deepEqual(ctl("movie protocol"), { op: "proto_run", arg: "movie" });
  assert.equal(ctl("banana protocol"), null, "a bare name runs only a protocol that exists");
  assert.deepEqual(ctl("stand down"), { op: "proto_run", arg: "stand down" });
  assert.deepEqual(ctl("disengage the gaming protocol"), { op: "proto_run", arg: "stand down" });
  assert.deepEqual(ctl("list my protocols"), { op: "proto_list" });
  assert.deepEqual(ctl("what does the gaming protocol do"), { op: "proto_read", arg: "gaming" });
  assert.equal(step("delete the movie night protocol").action, "argus_protocol_delete");
  assert.deepEqual(ctl("argus create a protocol called movie night that dims the lights and opens netflix"), { op: "proto_create", arg: "Movie night", body: "dims the lights and opens netflix" });
});

test("a new protocol waits for yes or no; without one, yes and no mean what they did", () => {
  const before = step("yes save it");
  assert.notEqual(before?.args?.op, "proto_save");
  controlLive.pending = { protocol: { id: "", name: "Movie night", steps: [{ kind: "rgb_off" }] }, until: Date.now() + 60000 };
  assert.deepEqual(ctl("yes save it"), { op: "proto_save" });
  assert.deepEqual(ctl("yes"), { op: "proto_save" });
  assert.deepEqual(ctl("no"), { op: "proto_discard" });
  controlLive.pending = { protocol: { id: "", name: "X", steps: [] }, until: Date.now() - 1 };
  assert.notEqual(step("yes")?.args?.op, "proto_save", "expired after two minutes");
  controlLive.pending = null;
});

test("performance modes", () => {
  assert.deepEqual(ctl("gaming performance"), { op: "perf", arg: "gaming" });
  assert.deepEqual(ctl("argus switch to gaming performance mode"), { op: "perf", arg: "gaming" });
  assert.deepEqual(ctl("free up the graphics card"), { op: "perf", arg: "gaming" });
  assert.deepEqual(ctl("give the graphics card back to the ai"), { op: "perf", arg: "ai" });
  assert.deepEqual(ctl("ai performance"), { op: "perf", arg: "ai" });
  assert.deepEqual(ctl("which performance mode is on"), { op: "perf_status" });
});

test("Home Assistant devices match only when it's on and has them", () => {
  assert.equal(ctl("turn on the desk lamp"), null, "off: no Home Assistant");
  controlLive.haOn = true;
  haCache.list = [
    { id: "light.desk_lamp", domain: "light", name: "Desk lamp", state: "off" },
    { id: "media_player.living_room_tv", domain: "media_player", name: "Living room TV", state: "on" },
  ];
  assert.deepEqual(ctl("turn on the desk lamp"), { op: "ha_do", arg: "on", target: "Desk lamp", value: "" });
  assert.deepEqual(ctl("turn the desk lamp off"), { op: "ha_do", arg: "off", target: "Desk lamp", value: "" });
  assert.deepEqual(ctl("set the desk lamp to 40 percent"), { op: "ha_do", arg: "brightness", target: "Desk lamp", value: "40" });
  assert.deepEqual(ctl("pause the living room tv"), { op: "ha_do", arg: "pause", target: "Living room TV", value: "" });
  assert.deepEqual(ctl("set the living room tv volume to 20"), { op: "ha_do", arg: "volume", target: "Living room TV", value: "20" });
  assert.deepEqual(ctl("find my smart home devices"), { op: "ha_scan" });
  assert.equal(ctl("pause the desk lamp"), null, "a lamp isn't a media player");
  assert.notEqual(step("turn off the camera")?.action, "argus_control", "not a Home Assistant device");
  controlLive.haOn = false;
  haCache.list = [];
});

test("other commands stay theirs", () => {
  assert.equal(step("focus mode")?.action, "companion");
  assert.equal(step("game mode")?.action, "companion");
  assert.equal(step("you talk too much")?.action, "companion");
  assert.equal(step("make it shorter")?.action, "send_message");
  assert.equal(step("volume up")?.action, "volume");
  assert.equal(step("pause the music")?.action, "media");
  assert.equal(step("dark mode")?.action, "set_theme");
  assert.equal(step("open steam")?.action, "open_app");
});

test("every example says what it does", () => {
  controlLive.haOn = true;
  haCache.list = [
    { id: "light.desk_lamp", domain: "light", name: "Desk lamp", state: "off" },
    { id: "media_player.living_room_tv", domain: "media_player", name: "Living room TV", state: "on" },
    { id: "scene.movie", domain: "scene", name: "Movie", state: "" },
  ];
  controlLive.pending = { protocol: { id: "", name: "X", steps: [{ kind: "rgb_off" }] }, until: Date.now() + 60000 };
  for (const e of [...CONTROL_CONFIRM, ...CONTROL_CATALOG, ...CONTROL_HOME]) {
    const s = step(e.example);
    assert.ok(s && (s.action === "argus_control" || s.action === "argus_protocol_delete"), `${e.describe}: “${e.example}” → ${JSON.stringify(s)}`);
  }
  controlLive.pending = null;
  controlLive.haOn = false;
  haCache.list = [];
});
