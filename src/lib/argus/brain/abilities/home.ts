// Argus JARVIS brain (owner, 2026-12-28: "my home and devices", "building things"): the home and building abilities,
// wrapping Argus Control (SignalRGB lights, Home Assistant devices like TVs, speakers and lamps, performance modes,
// protocols: src/lib/argus/control/ops.ts) and Argus Mind's "build me …" (a Code page session with the home AI in a
// new project folder: mind/buildOps.ts). Pure. Tests: tests/ui/brainAbilities.test.mjs.
import { act, ext, NONE, schema, str, type Ability, type Args } from "../abilities.ts";

const s = (a: Args, k: string) => String(a[k] ?? "").trim();
const HA_ACTIONS = ["on", "off", "toggle", "brightness", "color", "play", "pause", "stop", "next", "previous", "volume_up", "volume_down", "volume", "mute", "unmute"];
const ctl = (op: string, extra: Record<string, string> = {}) => ({ action: "argus_control", args: { op, ...extra } });

export const HOME_ABILITIES: Ability[] = [
  act("pc_lights", "The PC's RGB lights (SignalRGB): a color, brightness, or on/off.", schema([["color", str("a color name, like red or warm white"), false], ["brightness", str("like 50%, dim or bright"), false], ["power", str("on or off", ["on", "off"]), false]]),
    (a) => (s(a, "power") === "off" ? ctl("rgb_off") : s(a, "color") ? ctl("rgb_color", { arg: s(a, "color") }) : s(a, "brightness") ? ctl("rgb_bright", { arg: s(a, "brightness") }) : ctl("rgb_on")),
    { covers: [], words: ["lights", "rgb", "led", "glow", "color", "brightness", "make it red", "dim the lights"], label: (a) => (s(a, "power") === "off" ? "Turn the lights off" : s(a, "color") ? `Set the lights to ${s(a, "color")}` : "Change the lights") }),
  act("home_device", "Control a smart home device (Home Assistant): TV, speaker, lamp, plug, fan. On, off, volume, play, pause, brightness, color.", schema([["device", str("its name, like living room tv or desk lamp")], ["action", str("what to do", HA_ACTIONS)], ["value", str("a level or color when needed, like 40 or blue"), false]]),
    (a) => ctl("ha_do", { arg: s(a, "action"), target: s(a, "device"), value: s(a, "value") }),
    { covers: [], words: ["tv", "television", "speaker", "lamp", "plug", "fan", "smart home", "living room", "bedroom", "turn on the", "turn off the"], label: (a) => `${s(a, "device")}: ${s(a, "action").replace(/_/g, " ")}` }),
  act("find_home_devices", "Find (refresh) the smart home devices Home Assistant has.", NONE, () => ctl("ha_scan"), { covers: [], risk: "safe", words: ["smart home devices", "what devices", "home assistant"] }),
  act("performance_mode", "Switch the PC between gaming and AI performance (who gets the graphics card).", schema([["mode", str("gaming or ai", ["gaming", "ai"])]]), (a) => ctl("perf", { arg: s(a, "mode") }), { covers: [], words: ["gaming mode", "performance", "free up the gpu", "graphics card"] }),
  act("run_protocol", "Run one of the owner's protocols (a saved routine) by name.", schema([["name", str("the protocol's name")]]), (a) => ctl("proto_run", { arg: s(a, "name") }), { covers: [], words: ["protocol", "routine", "engage", "house party", "movie night", "focus mode"] }),
  act("build_something", "Build an app, game or tool: starts a Code session with the home AI in a new project folder and reports back.", schema([["what", str("what to build, like a timer app that beeps every hour")]]),
    (a) => ({ action: "argus_mind", args: { op: "build", arg: s(a, "what") } }), { covers: [], words: ["build", "make me an app", "code me", "write a program", "create a tool", "make a game"], label: (a) => `Start building ${s(a, "what")}` }),
  ext("get_to_know_me", "A short interview (10–15 minutes) so Argus learns the owner's apps, games, projects, people, routines and likes.", NONE, "undoable", ["get to know me", "interview me", "learn about me", "ask me questions"]),
];
