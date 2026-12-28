// Voice-built, dramatic protocols (owner's answer 7, 2026-12-27): "Argus, create a protocol called House Party: dim the
// lights to purple, open Spotify, set volume to 60" makes the steps (each checked: built-in rules, then Omnex's own
// safe voice commands, then the AI; a part it can't place is named and it asks first), "change House Party to …",
// "add … to the House Party protocol", "rename …", "delete …" (asks first), and running one dramatically: the
// announcement, the sound, the HUD card ticking off, the light accent, the closing line. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { matchCommand } from "../../src/lib/voice/commands.ts";
import { installCompanion } from "../../src/lib/voice/companionCommands.ts";
import { installArgusControl, createRule } from "../../src/lib/voice/argusControlCommands.ts";
import { controlLive } from "../../src/lib/argus/control/state.ts";
import { READY, STAND_DOWN, titleName, validateStep, describeStep } from "../../src/lib/argus/control/protocols.ts";
import { parseProtocol, splitAtVerbs, splitNameBody, clauseSteps } from "../../src/lib/argus/control/protocolParse.ts";
import { runShow, protoCard, closingLine, announceLine, MARK, PROTO_CARD } from "../../src/lib/argus/control/protocolShow.ts";
import { runStepOf } from "../../src/lib/argus/control/protocolRun.ts";
import { CONTROL_DEFAULTS, decodeControl } from "../../src/lib/argus/control/settings.ts";

installCompanion();
installArgusControl();
controlLive.effects = ["Solid Color", "Rainbow", "Neon Shift"];
controlLive.protocols = [...READY, { id: "house-party", name: "House party", steps: [{ kind: "rgb_color", value: "#8000ff" }, { kind: "open_app", value: "spotify" }] }];

const ctl = (t) => {
  const m = matchCommand(t);
  const s = m?.steps?.[0] ?? m;
  return s?.action === "argus_control" || s?.action === "argus_protocol_delete" ? s.args : s ? { action: s.action } : null;
};

test("the name ends where the steps start: a colon, a comma, 'that', or the first step word", () => {
  assert.deepEqual(splitNameBody("House Party: dim the lights to purple, open Spotify, set volume to 60"), { name: "House party", body: "dim the lights to purple, open Spotify, set volume to 60" });
  assert.deepEqual(splitNameBody("movie night that dims the lights and opens netflix"), { name: "Movie night", body: "dims the lights and opens netflix" });
  assert.deepEqual(splitNameBody("house party, dim the lights, open spotify"), { name: "House party", body: "dim the lights, open spotify" });
  assert.deepEqual(splitNameBody("house party dim the lights to purple open spotify set volume to 60"), { name: "House party", body: "dim the lights to purple open spotify set volume to 60" });
  assert.deepEqual(splitNameBody("back to work to open vs code"), { name: "Back to work", body: "open vs code" });
  assert.deepEqual(splitNameBody("wake up open steam"), { name: "Wake up", body: "open steam" });
  assert.equal(splitNameBody("house party"), null, "no steps, no protocol");
});

test("by voice: the House Party sentence with punctuation, without it, and the older 'that' form", () => {
  assert.deepEqual(ctl("Argus, create a protocol called House Party: dim the lights to purple, open Spotify, set volume to 60."), { op: "proto_create", arg: "House party", body: "dim the lights to purple, open Spotify, set volume to 60" });
  assert.deepEqual(ctl("argus create a protocol called house party dim the lights to purple open spotify set volume to sixty"), { op: "proto_create", arg: "House party", body: "dim the lights to purple open spotify set volume to sixty" });
  assert.deepEqual(ctl("argus create a protocol called movie night that dims the lights and opens netflix"), { op: "proto_create", arg: "Movie night", body: "dims the lights and opens netflix" });
  assert.equal(createRule("open spotify", "open spotify"), null, "only 'create a protocol …'");
  assert.equal(createRule("create a protocol", "create a protocol"), null, "no name, no steps");
});

test("steps are checked: 'dim the lights to purple' is a color plus a dim, the rest by the built-in rules", async () => {
  assert.deepEqual(clauseSteps("dim the lights to purple"), [{ kind: "rgb_color", value: "#8000ff" }, { kind: "rgb_brightness", value: "30" }]);
  assert.deepEqual(clauseSteps("dim the lights to 40 percent"), [{ kind: "rgb_brightness", value: "40" }]);
  assert.deepEqual(splitAtVerbs("dim the lights to purple open spotify set volume to 60"), ["dim the lights to purple", "open spotify", "set volume to 60"]);
  assert.deepEqual(splitAtVerbs("say let's open the party then"), ["say let's open the party then"], "a 'say' keeps its words");
  const want = [{ kind: "rgb_color", value: "#8000ff" }, { kind: "rgb_brightness", value: "30" }, { kind: "open_app", value: "spotify" }, { kind: "volume", value: "60" }];
  const a = await parseProtocol("House party", "dim the lights to purple, open Spotify, set volume to 60", [], null);
  assert.deepEqual(a.steps, want);
  assert.deepEqual(a.unknown, []);
  const b = await parseProtocol("House party", "dim the lights to purple open spotify set volume to 60", [], null);
  assert.deepEqual(b.steps, want, "said without commas");
});

test("a part the rules don't know: Omnex's own voice commands next, then it's named (unknown → ask)", async () => {
  const known = (c) => (c === "open the downloads page" ? validateStep({ kind: "voice", value: c }) : null);
  const r = await parseProtocol("Party", "open spotify, open the downloads page, juggle three oranges", [], null, known);
  assert.deepEqual(r.steps, [{ kind: "open_app", value: "spotify" }, { kind: "voice", value: "open the downloads page" }]);
  assert.deepEqual(r.unknown, ["juggle three oranges"]);
  assert.equal(describeStep({ kind: "voice", value: "open the downloads page" }), "open the downloads page");
  assert.equal(validateStep({ kind: "voice", value: "<script>" }), null, "odd characters are refused");
});

test("change, add, rename and delete by voice (delete asks first)", () => {
  assert.deepEqual(ctl("change house party to dim the lights to blue and open discord"), { op: "proto_create", arg: "house party", body: "dim the lights to blue and open discord", mode: "change" });
  assert.deepEqual(ctl("add open steam to the house party protocol"), { op: "proto_create", arg: "house party", body: "open steam", mode: "add" });
  assert.deepEqual(ctl("rename the house party protocol to party time"), { op: "proto_rename", arg: "house party", to: "party time" });
  assert.equal(ctl("change banana to open steam")?.op, undefined, "only a protocol that exists");
  assert.deepEqual(ctl("delete the house party protocol"), { op: "proto_delete", arg: "house party" });
  assert.equal(matchCommand("delete the house party protocol").action, "argus_protocol_delete", "risk 'confirm': the controller asks first");
  assert.deepEqual(ctl("list my protocols"), { op: "proto_list" });
  assert.deepEqual(ctl("run house party protocol"), { op: "proto_run", arg: "house party" });
  assert.deepEqual(ctl("house party protocol"), { op: "proto_run", arg: "house party" });
});

const fakeDeps = (log, fail = new Set()) => {
  const rec = (what) => async (...a) => {
    log.push([what, ...a]);
    if (fail.has(what)) throw new Error(`${what} is broken`);
    return "";
  };
  return {
    rgb: { color: rec("color"), effect: rec("effect"), brightness: rec("brightness"), off: rec("off"), on: rec("on") },
    pc: rec("pc"), perf: rec("perf"), companionMode: rec("mode"), quiet: rec("quiet"), dnd: rec("dnd"), wallpaper: rec("wallpaper"), ha: rec("ha"), wait: async () => {}, voice: rec("voice"),
  };
};

const P = { id: "house-party", name: "House party", steps: [{ kind: "rgb_color", value: "#8000ff" }, { kind: "open_app", value: "spotify" }, { kind: "volume", value: "60" }] };
const O = { address: "sir", wit: "lots", dramatic: true, sound: true };

test("the dramatic run: announced in the films' style, sound, card ticking off, accent, then 'complete'", async () => {
  const log = [];
  const cards = [];
  const said = [];
  let sounds = 0;
  let accents = 0;
  const r = await runShow(P, fakeDeps(log), { speak: async (t) => void said.push(t), playSound: () => sounds++, card: (c) => cards.push(c), accent: async () => void accents++, wait: async () => {} }, { ...O, rnd: () => 0.1 });
  assert.match(r.announce, /House Party protocol/);
  assert.match(r.announce, /sir/);
  assert.equal(said[0], r.announce, "the announcement is spoken first");
  assert.equal(sounds, 1);
  assert.equal(accents, 1);
  assert.deepEqual(log.map((x) => x[0]), ["color", "pc", "pc"]);
  assert.ok(cards.every((c) => c.id === PROTO_CARD && c.title === "House Party protocol"));
  assert.equal(cards[0].rows.filter((x) => x.text.startsWith(MARK.wait)).length, 3, "every step waits at first");
  const last = cards[cards.length - 1];
  assert.ok(last.rows.every((x) => x.text.startsWith(MARK.ok)), "then every step is ticked");
  assert.equal(last.status, "Complete.");
  assert.ok(last.ttlMs > 0, "the finished card fades");
  assert.match(r.line, /House Party protocol/);
  assert.deepEqual(r.report.failed, []);
});

test("a failed step is ticked with a cross and named; the rest still run; the ready-made lines still close", async () => {
  const log = [];
  const cards = [];
  const r = await runShow(P, fakeDeps(log, new Set(["color"])), { playSound: () => {}, card: (c) => cards.push(c), wait: async () => {} }, { ...O, rnd: () => 0.5 });
  assert.equal(r.report.failed.length, 1);
  assert.deepEqual(log.map((x) => x[0]), ["color", "pc", "pc"]);
  const last = cards[cards.length - 1];
  assert.ok(last.rows[0].text.startsWith(MARK.fail));
  assert.equal(last.level, "warn");
  assert.match(r.line, /One step didn't work: set the lights to purple \(color is broken\)/);
  const gaming = READY.find((p) => p.id === "gaming");
  const g = await runShow(gaming, fakeDeps([]), { playSound: () => {}, card: () => {}, wait: async () => {} }, { ...O, rnd: () => 0.1 });
  assert.match(g.announce, /Gaming protocol/, "the ready-made protocols get the announcement too");
  assert.equal(g.line, "Gaming protocol engaged. The graphics card is all yours.", "and keep their own closing line");
});

test("dramatic off: no announcement, sound or card; sound off keeps the rest", async () => {
  let shows = 0;
  let sounds = 0;
  const r = await runShow(P, fakeDeps([]), { playSound: () => sounds++, card: () => shows++, wait: async () => {} }, { ...O, dramatic: false });
  assert.equal(r.announce, "");
  assert.equal(shows + sounds, 0);
  await runShow(P, fakeDeps([]), { playSound: () => sounds++, card: () => shows++, wait: async () => {} }, { ...O, sound: false });
  assert.equal(sounds, 0);
  assert.ok(shows > 0);
  assert.equal(CONTROL_DEFAULTS.dramatic, true);
  assert.equal(CONTROL_DEFAULTS.protoSound, true);
  assert.equal(decodeControl({ "device.argus.control": JSON.stringify({ dramatic: false }) }).dramatic, false);
});

test("words: titles, the card, the announcement follows the address setting, and a voice step needs voice control", async () => {
  assert.equal(titleName("house party"), "House Party");
  assert.equal(titleName("movie night's end"), "Movie Night's End");
  const card = protoCard(P, ["ok", "run", "wait"], false);
  assert.deepEqual(card.meters, [{ label: "Steps", pct: 33, value: "1 / 3" }]);
  assert.equal(card.status, "Running…");
  assert.equal(card.ttlMs, 0, "stays while running");
  assert.ok(!/sir/.test(announceLine(P, { ...O, address: "none", rnd: () => 0.2 })));
  assert.match(closingLine(STAND_DOWN, { done: [], failed: [], say: [] }, { ...O, rnd: () => 0.9 }), /Stand Down protocol/);
  await assert.rejects(runStepOf({ kind: "voice", value: "open downloads" }, { ...fakeDeps([]), voice: undefined }), /voice control/);
});
