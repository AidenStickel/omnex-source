// Voice-built protocols end to end in the main window's code (protoOps.ts) with the Rust side faked: made by voice
// with Omnex's real voice commands as the check (a page name becomes a voice step, a risky command never does), the
// read-back that asks before saving (and names what it didn't understand), save, change, add, rename, delete, and a
// dramatic run that speaks the announcement, shows the HUD card and closes. Run: node --test tests/ui
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { close, load, React, render } from "../screens/harness.mjs";

after(close);

const store = {};
const answers = {
  settings_get_all: () => ({ ...store }),
  settings_set: ({ key, value }) => void (store[key] = value),
  pc_action: () => null,
  argus_rgb: () => {
    throw "no API";
  },
  argus_rgb_url: () => null,
};

test("made by voice, checked, read back, saved; change, add, rename and delete", async () => {
  await render(React.createElement("div"), answers);
  const ops = await load("src/lib/argus/control/protoOps.ts");
  const { controlLive } = await load("src/lib/argus/control/state.ts");
  const { READY, decodeStore } = await load("src/lib/argus/control/protocols.ts");
  controlLive.protocols = [...READY];

  // The check: Omnex's own commands. A page is a voice step; an app stays the rules' step; sending a message never.
  assert.deepEqual(ops.knownStep("open the downloads page"), { kind: "voice", value: "open the downloads page" });
  assert.equal(ops.knownStep("open spotify"), null);
  assert.equal(ops.knownStep("send a message saying hello"), null, "a protocol never sends text to the AI");
  assert.equal(ops.knownStep("delete the gaming protocol"), null, "a protocol never deletes one");

  const a = await ops.protoCreate("House party", "dim the lights to purple, open Spotify, set volume to sixty, juggle oranges", "create", controlLive.effects, null);
  assert.match(a.say, /^The House party protocol will set the lights to purple, set the lights to 30 percent, open spotify, then set the volume to 60 percent\./);
  assert.match(a.say, /I didn't understand “juggle oranges”\. Shall I save it without that part\? Or say it again\./);
  assert.ok(controlLive.pending);
  const saved = await ops.protoSave(decodeStore(store["argus.protocols"]));
  assert.match(saved.say, /run house party protocol/);
  assert.equal(decodeStore(store["argus.protocols"]).list[0].steps.length, 4);
  assert.ok(controlLive.protocols.some((p) => p.name === "House party"));

  const ch = await ops.protoCreate("house party", "dim the lights to blue and open discord", "change", controlLive.effects, null);
  assert.match(ch.say, /set the lights to blue, set the lights to 30 percent, then open discord\. That replaces its steps\. Shall I save it\?/);
  await ops.protoSave(decodeStore(store["argus.protocols"]));
  const add = await ops.protoCreate("house party", "open steam", "add", controlLive.effects, null);
  assert.match(add.say, /then open steam\./);
  await ops.protoSave(decodeStore(store["argus.protocols"]));
  assert.equal(decodeStore(store["argus.protocols"]).list[0].steps.length, 4);
  assert.match((await ops.protoCreate("banana", "open steam", "change", [], null)).say, /I don't have a banana protocol/);

  const rn = await ops.protoRename(decodeStore(store["argus.protocols"]), "house party", "party time");
  assert.equal(rn.say, "The House Party protocol is now called Party Time.");
  assert.deepEqual(decodeStore(store["argus.protocols"]).list.map((p) => p.name), ["Party time"]);
  const del = await ops.protoDelete(decodeStore(store["argus.protocols"]), "party time");
  assert.match(del.say, /Party Time protocol/);
  assert.equal(decodeStore(store["argus.protocols"]).list.length, 0);
  const hid = await ops.protoDelete(decodeStore(store["argus.protocols"]), "movie");
  assert.match(hid.say, /hidden/, "a ready-made one is hidden, not lost");
});

test("a dramatic run by name: announcement spoken, card shown, closing line spoken", async () => {
  await render(React.createElement("div"), answers);
  const ops = await load("src/lib/argus/control/protoOps.ts");
  const { controlLive } = await load("src/lib/argus/control/state.ts");
  const { READY } = await load("src/lib/argus/control/protocols.ts");
  const { HUD_EVENT } = await load("src/lib/argus/talk/hud.ts");
  const { CONTROL_DEFAULTS } = await load("src/lib/argus/control/settings.ts");
  controlLive.protocols = [...READY, { id: "house-party", name: "House party", steps: [{ kind: "volume", value: "60" }, { kind: "open_app", value: "spotify" }] }];
  const { listen } = await import("@tauri-apps/api/event");
  const cards = [];
  await listen(HUD_EVENT, (e) => e.payload?.panel && cards.push(e.payload.panel));
  const said = [];
  const log = [];
  const rec = (w) => async (...x) => void log.push([w, ...x]);
  const deps = { rgb: { color: rec("color"), effect: rec("effect"), brightness: rec("brightness"), off: rec("off"), on: rec("on") }, pc: rec("pc"), perf: rec("perf"), companionMode: rec("mode"), quiet: rec("quiet"), dnd: rec("dnd"), wallpaper: rec("wallpaper"), ha: rec("ha"), wait: async () => {} };
  const r = await ops.runNamedWith("house party", { ...CONTROL_DEFAULTS, rgbOn: false, protoSound: false }, deps, async () => null, async (t) => void said.push(t));
  assert.equal(r.quiet, true);
  assert.equal(said.length, 2);
  assert.match(said[0], /House Party protocol/);
  assert.match(said[1], /House Party protocol/);
  assert.deepEqual(log.map((x) => x[1]), ["volume", "open_app"]);
  await new Promise((res) => setTimeout(res, 20));
  assert.ok(cards.some((c) => c.id === "protocol" && c.status === "Complete."), JSON.stringify(cards.map((c) => c.status)));
  const quiet = await ops.runNamedWith("house party", { ...CONTROL_DEFAULTS, dramatic: false }, deps, async () => null);
  assert.ok(!/Initiating|initiated|Engaging|commencing|Starting|Running/.test(quiet.say), quiet.say);
  assert.match((await ops.runNamedWith("banana", CONTROL_DEFAULTS, deps, async () => null)).say, /I don't have a banana protocol/);
});
