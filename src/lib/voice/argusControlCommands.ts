// Argus Control by voice (owner's answers 5, 11, 7c, 12; zero tokens): SignalRGB lights ("Argus, set the lights to
// red", "lights off", "rainbow mode", "dim the lights"), Home Assistant devices ("turn on the desk lamp", "pause
// the living room tv"), performance modes ("gaming performance", "give the graphics card to the AI") and
// protocols ("engage gaming protocol", "create a protocol called movie night that dims the lights and opens
// Netflix", "create a protocol called House Party: dim the lights to purple, open Spotify, set volume to 60",
// "change House Party to …", "rename the House Party protocol to Party Time", "stand down"). Loaded after start-up by
// src/lib/argus/control/boot.ts; the work runs in src/lib/argus/control/ops.ts and protoOps.ts. The full HUD's phrases
// ("HUD on") come in with these (argusHudCommands.ts). Tests: tests/ui/argusControlVoice.test.mjs,
// tests/ui/jarvisProtocols.test.mjs.
import { addActions, type ArgValue, type Step } from "./commands.ts";
import { addCatalog, CATALOG, type CatalogEntry } from "./catalog.ts";
import { colorHex } from "../argus/control/colors.ts";
import { findEntity, haCache } from "../argus/control/homeAssistant.ts";
import { cleanName, findProtocol } from "../argus/control/protocols.ts";
import { splitNameBody } from "../argus/control/protocolParse.ts";
import { installArgusHud } from "./argusHudCommands.ts";
import { matchEffect } from "../argus/control/signalrgb.ts";
import { controlLive, hasPending } from "../argus/control/state.ts";

type Slots = Record<string, string>;
const N = "[hey] [argus|hologram|companion] ";
const LIGHTS = "(lights|light|rgb|leds|lighting)";
const st = (op: string, args: Record<string, ArgValue> = {}): Step => ({ action: "argus_control", args: { op, ...args } });
const E = (describe: string, example: string, phrases: string[], to: (s: Slots) => Step | null): CatalogEntry => ({ group: "Argus Control", describe, example, phrases, to });
const num = (s: string | undefined) => (s && /^\d{1,3}$/.test(s) ? String(Math.min(100, Number(s))) : null);

/** A new protocol waits for "yes, save it" or "no": these go first so nothing else takes the answer. */
export const CONTROL_CONFIRM: CatalogEntry[] = [
  E("save the new protocol", "yes save it", ["(yes|yeah|yep|sure|ok|okay) [please] [save it|do it|keep it]", "save it", "(save|keep) (it|that|the protocol)", "sounds good", "confirm"], () => (hasPending() ? st("proto_save") : null)),
  E("don't save the new protocol", "dont save it", ["(no|nope|cancel|never mind|nevermind|dont save it|do not save it|forget it|scrap it)"], () => (hasPending() ? st("proto_discard") : null)),
];

/** "create a protocol called House Party: dim the lights…" with or without "that", a colon or commas: the name ends
 *  where the first step starts (protocolParse.ts splitNameBody). Uses the words as said (`s`) so colons and commas
 *  count. Runs before the phrase table (which can't tell where a name ends without "that"). */
const CREATE = /^(?:(?:hey )?(?:argus|hologram|companion)[, ]+)?(?:please )?(?:create|make|add|set up|build|new)(?: me)? (?:a |an )?(?:new )?(?:protocol|routine)(?: called| named)?\b/i;
export function createRule(n: string, s: string): Step | null {
  if (!CREATE.test(n)) return null;
  const tail = (raw: string) => raw.replace(/^[\s\S]*?\b(?:protocol|routine)\b(?:\s+(?:called|named))?[\s,:]*/i, "");
  const sp = splitNameBody(tail(s)) ?? splitNameBody(tail(n));
  return sp ? st("proto_create", { arg: sp.name, body: sp.body.replace(/[.!?]+$/, "") }) : null;
}

const colorOrEffect = (w: string | undefined): Step | null => {
  const hex = colorHex(w ?? "");
  if (hex) return st("rgb_color", { arg: hex });
  const fx = matchEffect(w ?? "", controlLive.effects, true);
  return fx ? st("rgb_effect", { arg: fx }) : null;
};

export const CONTROL_CATALOG: CatalogEntry[] = [
  // ---- protocols ----
  E("make a protocol by voice", "create a protocol called movie night that dims the lights and opens netflix",
    [`${N}(create|make|add|set up|build) [me] (a|an) [new] (protocol|routine) [called|named] {name} (that|which|to|where it|so it) {body}`],
    (s) => (cleanName(s.name ?? "") && s.body ? st("proto_create", { arg: cleanName(s.name), body: s.body }) : null)),
  E("stand down (end a protocol)", "stand down", [`${N}stand down`, `${N}(disengage|end|stop|cancel|exit) [the] [{name}] protocol`], () => st("proto_run", { arg: "stand down" })),
  E("run a protocol", "engage gaming protocol",
    [`${N}(engage|run|start|activate|initiate|begin|launch|do) [the|my] {name} protocol [now|please]`, `${N}protocol {name}`],
    (s) => (s.name ? st("proto_run", { arg: s.name }) : null)),
  E("run a protocol by its name", "gaming protocol", [`${N}{name} protocol [engage|engaged|now|please]`], (s) => (s.name && findProtocol(s.name, controlLive.protocols) ? st("proto_run", { arg: s.name }) : null)),
  E("change a protocol's steps", "change movie night to dim the lights and open netflix",
    [`${N}(change|update|edit|redo|rewrite) [the|my] {name} [protocol] (to|so it|so that it|so it will) {body}`],
    (s) => (s.name && s.body && findProtocol(s.name, controlLive.protocols) ? st("proto_create", { arg: s.name, body: s.body, mode: "change" }) : null)),
  E("add steps to a protocol", "add open steam to the movie night protocol",
    [`${N}add {body} to [the|my] {name} protocol`],
    (s) => (s.name && s.body && findProtocol(s.name, controlLive.protocols) ? st("proto_create", { arg: s.name, body: s.body, mode: "add" }) : null)),
  E("rename a protocol", "rename the movie night protocol to film night",
    [`${N}(rename|call) [the|my] {name} protocol [to] {to}`, `${N}change the name of [the|my] {name} protocol to {to}`],
    (s) => (s.name && s.to && findProtocol(s.name, controlLive.protocols) ? st("proto_rename", { arg: s.name, to: s.to }) : null)),
  E("list your protocols", "list my protocols", ["(list|show|name|tell me) [me] [all] [of] my protocols", "what protocols (do i have|are there|have i got|can you run)", "what are my protocols"], () => st("proto_list")),
  E("what a protocol does", "what does the gaming protocol do", ["what does [the|my] {name} protocol do", "(read|describe|explain) [me] [the|my] {name} protocol"], (s) => st("proto_read", { arg: s.name ?? "" })),
  E("delete a protocol (asks first)", "delete the movie night protocol", [`${N}(delete|remove|forget) [the|my] {name} protocol`], (s) => ({ action: "argus_protocol_delete", args: { op: "proto_delete", arg: s.name ?? "" } })),
  // ---- SignalRGB lights ----
  E("lights off", "lights off", [`${N}(turn|switch) off [the|my|all the] ${LIGHTS}`, `${N}(turn|switch) [the|my] ${LIGHTS} off`, `${N}${LIGHTS} off`, `${N}kill the lights`, `${N}lights out`], () => st("rgb_off")),
  E("lights on", "lights on", [`${N}(turn|switch) on [the|my|all the] ${LIGHTS}`, `${N}(turn|switch) [the|my] ${LIGHTS} [back] on`, `${N}${LIGHTS} [back] on`], () => st("rgb_on")),
  E("dim the lights to a percent", "dim the lights to 30 percent",
    [`${N}(dim|set|turn|put) [the|my] ${LIGHTS} [brightness] [down] to {n} [percent]`, `${N}(set|turn|put) [the] [light|lights|rgb] brightness to {n} [percent]`, `${N}${LIGHTS} (to|at) {n} percent`],
    (s) => (num(s.n) ? st("rgb_bright", { arg: num(s.n)! }) : null)),
  E("dim the lights", "dim the lights", [`${N}dim [the|my] ${LIGHTS} [a bit|a little|some|more]`, `${N}${LIGHTS} (dimmer|darker|down)`, `${N}(turn|bring) [the|my] ${LIGHTS} down`, `${N}darker lights`], () => st("rgb_bright", { arg: "dim" })),
  E("brighter lights", "brighten the lights", [`${N}brighten [the|my] ${LIGHTS} [up]`, `${N}${LIGHTS} (brighter|up)`, `${N}(turn|bring) [the|my] ${LIGHTS} up`, `${N}brighter lights`], () => st("rgb_bright", { arg: "brighter" })),
  E("full brightness", "full brightness", [`${N}full brightness`, `${N}${LIGHTS} (to|at) (full|max|maximum) [brightness]`, `${N}max brightness`], () => st("rgb_bright", { arg: "full" })),
  E("set the lights to a color", "set the lights to red",
    [`${N}(set|turn|make|change|switch|put) [the|my] ${LIGHTS} [color|colour] [to] {c}`, `${N}${LIGHTS} [to] {c}`, `${N}{c} lights [please]`, `${N}make (it|everything) {c}`],
    (s) => colorOrEffect(s.c)),
  E("a lighting effect", "rainbow mode",
    [`${N}(set|change|switch) [the|my] ${LIGHTS} (effect|mode) to {e}`, `${N}{e} (mode|effect) [on|please]`, `${N}(use|start|play|show) [the] {e} (effect|lights|lighting)`],
    (s) => {
      const fx = matchEffect(s.e ?? "", controlLive.effects, true);
      return fx ? st("rgb_effect", { arg: fx }) : null;
    }),
  E("next lighting effect", "next effect", [`${N}next [lighting|light|rgb] effect`], () => st("rgb_next")),
  E("previous lighting effect", "previous effect", [`${N}(previous|last) [lighting|light|rgb] effect`], () => st("rgb_previous")),
  E("shuffle the lights", "shuffle the lights", [`${N}(shuffle|randomize) [the] (lights|effects|lighting|rgb)`, `${N}random (lighting|light|rgb) effect`], () => st("rgb_shuffle")),
  E("lights pulse with Argus's voice", "pulse the lights with your voice",
    [`${N}(pulse|sync) [the] lights (with|to) your voice`, `${N}(make|let) the lights (pulse|follow|move) (with|to) your voice`, `${N}lights follow your voice`], () => st("rgb_pulse", { arg: "on" })),
  E("lights stop pulsing", "stop pulsing the lights", [`${N}stop (pulsing|syncing) [the lights] [with your voice]`, `${N}(dont|do not) (pulse|sync) the lights [with your voice]`], () => st("rgb_pulse", { arg: "off" })),
  // ---- performance modes ----
  E("gaming performance", "gaming performance",
    [`${N}(switch to|go to|use|engage|enable|turn on|start) gaming performance [mode]`, `${N}gaming performance [mode] [on|please]`, `${N}performance mode (gaming|game)`,
      `${N}(free|clear) [up] the (graphics card|gpu) [for (gaming|games|my game)]`, `${N}give the (graphics card|gpu) to (the game|games|my game|gaming)`],
    () => st("perf", { arg: "gaming" })),
  E("AI performance", "ai performance",
    [`${N}(switch to|go to|use|engage|enable|turn on|start) ai performance [mode]`, `${N}ai performance [mode] [on|please]`, `${N}performance mode ai`, `${N}give the (graphics card|gpu) (back to|to) the ai`],
    () => st("perf", { arg: "ai" })),
  E("which performance mode", "which performance mode is on", [`${N}(what|which) performance mode (am i in|is on|is it|are we in)`, `${N}(whats|what is) the performance mode`], () => st("perf_status")),
];

// ---- Home Assistant (only devices it has; checked against the cached list) ----
const dev = (thing: string | undefined, domains?: string[]) => (controlLive.haOn && thing ? findEntity(thing, haCache.list, domains) : null);
const ha = (op: string, thing: string | undefined, domains?: string[], value = ""): Step | null => {
  const e = dev(thing, domains);
  return e ? st("ha_do", { arg: op, target: e.name, value }) : null;
};
const MEDIA = ["media_player"];
/** "desk lamp to warm white" → the light and the color, trying each place the name could end. */
function lampColor(rest: string | undefined): Step | null {
  const w = (rest ?? "").split(" ");
  for (let i = 1; i < w.length; i++) {
    const c = w.slice(i).join(" ");
    const thing = w.slice(0, i).join(" ").replace(/ to$/, "");
    if (colorHex(c) && dev(thing, ["light"])) return ha("color", thing, ["light"], c);
  }
  return null;
}
export const CONTROL_HOME: CatalogEntry[] = [
  E("smart home: find devices", "find my smart home devices", [`${N}(find|scan for|refresh|discover|update) [my] (smart home devices|home assistant devices|smart devices|devices in home assistant)`, "what smart home devices do i have"], () => st("ha_scan")),
  E("smart home: turn a device on", "turn on the desk lamp", [`${N}(turn|switch) on [the|my] {thing}`, `${N}(turn|switch) [the|my] {thing} on`], (s) => ha("on", s.thing)),
  E("smart home: turn a device off", "turn off the desk lamp", [`${N}(turn|switch) off [the|my] {thing}`, `${N}(turn|switch) [the|my] {thing} off`], (s) => ha("off", s.thing)),
  E("smart home: a scene", "activate the movie scene", [`${N}(activate|start|turn on|set) [the] {thing} scene`], (s) => ha("on", s.thing, ["scene"]) ?? ha("on", `${s.thing} scene`, ["scene"])),
  E("smart home: light brightness", "set the desk lamp to 40 percent", [`${N}(set|dim|turn) [the|my] {thing} to {n} percent`], (s) => (num(s.n) ? ha("brightness", s.thing, ["light"], num(s.n)!) : null)),
  E("smart home: light color", "make the desk lamp blue", [`${N}(set|turn|make) [the|my] {rest}`], (s) => lampColor(s.rest)),
  E("TV or speaker: pause", "pause the living room tv", [`${N}pause [the|my] {thing}`], (s) => ha("pause", s.thing, MEDIA)),
  E("TV or speaker: play", "play the living room tv", [`${N}(play|resume|unpause) [the|my] {thing}`], (s) => ha("play", s.thing, MEDIA)),
  E("TV or speaker: stop", "stop the living room tv", [`${N}stop [the|my] {thing}`], (s) => ha("stop", s.thing, MEDIA)),
  E("TV or speaker: next", "next on the living room tv", [`${N}(next|skip) (on|for) [the|my] {thing}`], (s) => ha("next", s.thing, MEDIA)),
  E("TV or speaker: volume", "set the living room tv volume to 20", [`${N}(set|turn|put) [the|my] {thing} volume to {n} [percent]`, `${N}{thing} volume [to] {n} [percent]`], (s) => (num(s.n) ? ha("volume", s.thing, MEDIA, num(s.n)!) : null)),
  E("TV or speaker: louder", "turn up the living room tv", [`${N}turn up [the|my] {thing}`, `${N}turn [the|my] {thing} up`], (s) => ha("volume_up", s.thing, MEDIA)),
  E("TV or speaker: quieter", "turn down the living room tv", [`${N}turn down [the|my] {thing}`, `${N}turn [the|my] {thing} down`], (s) => ha("volume_down", s.thing, MEDIA)),
  E("TV or speaker: mute", "mute the living room tv", [`${N}mute [the|my] {thing}`], (s) => ha("mute", s.thing, MEDIA)),
];

let installed = false;
/** Puts the phrases and the actions in (once). */
export function installArgusControl() {
  if (installed) return;
  installed = true;
  addActions(
    [
      { id: "argus_control", describe: "Argus Control: SignalRGB lights (color, effect, brightness, on/off), Home Assistant devices, Gaming or AI performance, and protocols (run, list, make by voice).", params: [{ name: "op", type: "text", required: true, describe: "rgb_color|rgb_effect|rgb_bright|rgb_off|rgb_on|perf|proto_run|proto_create|ha_do|…" }, { name: "arg", type: "text", required: false, describe: "details" }], risk: "safe", examples: ["set the lights to red", "engage gaming protocol"], group: "Argus Control" },
      { id: "argus_protocol_delete", describe: "Delete one of your protocols (asks first).", params: [{ name: "arg", type: "text", required: true, describe: "protocol name" }], risk: "confirm", examples: ["delete the movie night protocol"], group: "Argus Control" },
    ],
    [createRule],
    (s) => (s.action === "argus_protocol_delete" ? `Delete the ${s.args.arg} protocol` : s.action === "argus_control" ? `Argus Control: ${s.args.op}` : null),
  );
  addCatalog([...CONTROL_CATALOG]);
  // The yes / no for a new protocol go first; smart home phrases go last (they only match devices Home Assistant has).
  for (const e of CONTROL_CONFIRM) CATALOG.unshift(e);
  CATALOG.push(...CONTROL_HOME.filter((e) => !CATALOG.includes(e)));
  addCatalog([]);
  installArgusHud();
  if (typeof window !== "undefined")
    void import("./registry.ts").then(({ EXTRA }) => {
      const run = async (a: Step["args"], ctx: import("./registry.ts").RunCtx) => (await import("../argus/control/ops")).controlOp(a, ctx.speak, ctx);
      EXTRA.argus_control = run;
      EXTRA.argus_protocol_delete = run;
    }).catch(() => {});
}
