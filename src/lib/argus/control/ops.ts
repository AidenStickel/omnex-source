// Argus Control: what the "argus_control" voice action does (loaded on first use). Lights, smart home,
// performance modes and protocols, all plain code; only a protocol made by voice may ask the home AI to
// understand the parts the built-in rules can't. Nothing here buys, sends messages, deletes files or types
// passwords. Tests: tests/ui/argusControl.test.mjs (the parts) and tests/ui/argusControlVoice.test.mjs.
import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { api } from "../../api";
import { colorHex, colorName, brightnessFor } from "./colors.ts";
import { findEntity, haCache, haPlan, haRun, haSummary, planLine, refreshHa } from "./homeAssistant.ts";
import { PERF_LABEL, perfOf, perfSwitch, type PerfMode } from "./perfMode.ts";
import { parseProtocol } from "./protocolParse.ts";
import { reportLine, runProtocol, type RunDeps } from "./protocolRun.ts";
import { PROTOCOLS_KEY, decodeControl, type ControlSettings } from "./settings.ts";
import { STAND_DOWN, allProtocols, decodeStore, encodeStore, findProtocol, readBack, remove, upsert, type Protocol } from "./protocols.ts";
import { Rgb, matchEffect, type Invoke } from "./signalrgb.ts";
import { controlLive, hasPending } from "./state.ts";

export interface OpResult { say: string; quiet?: boolean }
type Speak = (text: string) => Promise<void>;

const invoke: Invoke = (cmd, args) => tauriInvoke(cmd, args);
const TALK_BEFORE = "omnex.companion.talkBefore";

export async function loadAll() {
  const raw = await api.settingsAll().catch(() => ({}) as Record<string, string>);
  const store = decodeStore(raw[PROTOCOLS_KEY]);
  controlLive.protocols = allProtocols(store);
  return { raw, s: decodeControl(raw), store };
}

/** The helpers a protocol's steps use (the voice command, the page's Run button and the game watcher share them). */
export function makeDeps(s: ControlSettings, inv: Invoke = invoke): RunDeps {
  const rgb = new Rgb(inv, s.rgbPort);
  return {
    rgb,
    pc: (kind, args) => inv("pc_action", { kind, args, confirmed: true }),
    perf: (mode) => perfSwitch(inv, mode, s),
    companionMode: async (mode) => {
      const { saveCompanion, tell } = await import("../../companion/cmdKit");
      await saveCompanion({ mode: (mode === "off" ? "" : mode) as never });
      tell("mode", mode);
    },
    quiet: async (on) => {
      const { saveCompanion, loadCompanion } = await import("../../companion/cmdKit");
      const { unmute } = await import("../../voice/v3/quiet");
      const c = await loadCompanion();
      if (on) {
        if (c.talk > 0) localStorage.setItem(TALK_BEFORE, String(c.talk));
        await saveCompanion({ talk: 0 });
      } else {
        unmute();
        await saveCompanion({ talk: c.talk > 0 ? c.talk : Math.max(1, Math.min(3, Number(localStorage.getItem(TALK_BEFORE)) || 2)) });
      }
    },
    // Do not disturb: Omnex's spoken replies go quiet (text only) for up to 12 hours, until turned off.
    // Windows' own Focus Assist has no public switch, so it's left as it is.
    dnd: async (on) => {
      const q = await import("../../voice/v3/quiet");
      if (on) q.muteFor(12 * 3600000);
      else q.unmute();
    },
    wallpaper: (path) => inv("argus_wallpaper_set", { path }),
    ha: async (service, target) => {
      if (!haCache.list.length) await refreshHa(inv);
      const e = findEntity(target, haCache.list);
      if (!e) throw new Error(`Home Assistant has no device called ${target}`);
      const pl = haPlan(service === "turn_on" ? "on" : service === "turn_off" ? "off" : service === "toggle" ? "toggle" : service.replace("media_", ""), e);
      if (!pl) throw new Error(`${e.name} can't do that`);
      await haRun(inv, pl);
    },
    wait: (ms) => new Promise((r) => setTimeout(r, ms)),
  };
}

/** The home AI for a spoken protocol, by the owner's pick (Ollama, thinking off). */
export function makeAi(s: ControlSettings) {
  const tries = s.parseModel === "quality" ? ["ollama::qwen4:35b-a3b", "ollama::qwen3:1.7b"] : s.parseModel === "fast" ? ["ollama::qwen3:1.7b"] : [];
  return async (system: string, text: string): Promise<string | null> => {
    for (const modelKey of tries) {
      const a = await invoke<string>("voice_understand", { modelKey, engine: "local", system, text }).catch(() => null);
      if (a) return a;
    }
    const { askHome } = await import("../../voice/homeAi");
    return askHome(system, text, false).catch(() => null);
  };
}

async function saveStore(store: ReturnType<typeof decodeStore>) {
  await api.settingsSet(PROTOCOLS_KEY, encodeStore(store));
  controlLive.protocols = allProtocols(store);
}

/** Keep listening without the wake word for the yes or no (as the tour does). */
async function waitForYes() {
  const { voiceCtl } = await import("../../companion/cmdKit");
  const ctl = await voiceCtl();
  if (ctl.ui.phase === "wake" || ctl.ui.phase === "asleep") void ctl.idle(true, "Save it? Yes or no.");
}

export async function runNamed(name: string, speak?: Speak): Promise<OpResult> {
  const { s } = await loadAll();
  const p = /^stand ?down$/i.test(name.trim()) ? STAND_DOWN : findProtocol(name, controlLive.protocols);
  if (!p) return { say: `I don't have a ${name} protocol. Say “list my protocols” to hear them.` };
  const r = await runProtocol(p, makeDeps(s));
  const line = reportLine(p, r);
  if (speak) {
    await speak(line);
    return { say: "", quiet: true };
  }
  return { say: line };
}

/** One "argus_control" step. `a` = the step's arguments (op, arg, and for smart home: target, value). */
export async function controlOp(a: Record<string, string | boolean>, speak?: Speak): Promise<OpResult> {
  const op = String(a.op ?? "");
  const arg = String(a.arg ?? "").trim();
  const { s, store } = await loadAll();
  const rgb = new Rgb(invoke, s.rgbPort);
  if (op.startsWith("rgb") && !s.rgbOn) return { say: "SignalRGB control is off. Turn it on in the Companion page's Control card." };
  if (op.startsWith("ha") && !s.haOn) return { say: "Home Assistant is off. Connect it in the Companion page's Control card." };
  switch (op) {
    case "rgb_color": {
      const hex = colorHex(arg);
      return hex ? { say: await rgb.color(hex, colorName(hex)) } : { say: `I don't know the color ${arg}.` };
    }
    case "rgb_effect": {
      const fx = matchEffect(arg, controlLive.effects);
      return fx ? { say: await rgb.effect(fx) } : { say: `SignalRGB has no ${arg} effect.` };
    }
    case "rgb_bright": {
      const cur = (await rgb.state())?.brightness ?? 100;
      const to = brightnessFor(arg || "dim", cur);
      return to === null ? { say: "How bright?" } : { say: await rgb.brightness(to) };
    }
    case "rgb_off": return { say: await rgb.off() };
    case "rgb_on": return { say: await rgb.on() };
    case "rgb_next": case "rgb_previous": case "rgb_shuffle":
      return { say: await rgb.step(op.slice(4) as "next" | "previous" | "shuffle").catch(() => "That needs SignalRGB's local API (SignalRGB → Settings).") };
    case "rgb_pulse": {
      const { CONTROL_KEY, encodeControl } = await import("./settings.ts");
      const on = arg !== "off";
      await api.settingsSet(CONTROL_KEY, encodeControl({ ...s, rgbPulse: on }));
      const { applyControl } = await import("./boot.ts");
      await applyControl();
      return { say: on ? "The lights will pulse with my voice. This needs SignalRGB's local API." : "The lights stay steady now." };
    }
    case "ha_scan": {
      const list = await refreshHa(invoke);
      return { say: haSummary(list) };
    }
    case "ha_do": {
      if (!haCache.list.length) await refreshHa(invoke).catch(() => []);
      const e = findEntity(String(a.target ?? ""), haCache.list);
      if (!e) return { say: `I can't find ${a.target} in Home Assistant.` };
      const pl = haPlan(arg, e, String(a.value ?? ""));
      if (!pl) return { say: `${e.name} can't do that.` };
      await haRun(invoke, pl);
      return { say: planLine(e, pl) };
    }
    case "perf": {
      const mode = (arg === "gaming" ? "gaming" : "ai") as PerfMode;
      const lines = await perfSwitch(invoke, mode, s);
      return { say: `${PERF_LABEL[mode]} performance. ${lines.slice(1).join(" ")}`.trim() };
    }
    case "perf_status": {
      const g = await invoke<{ mode: string }>("gpu_mode_get").catch(() => null);
      return { say: g ? `${PERF_LABEL[perfOf(g.mode)]} performance is on.` : "I can't read the graphics card mode right now." };
    }
    case "proto_run": return runNamed(arg, speak);
    case "proto_list": {
      const names = controlLive.protocols.map((p) => p.name);
      return { say: names.length ? `Your protocols: ${names.join(", ")}.` : "You have no protocols." };
    }
    case "proto_read": {
      const p = findProtocol(arg, controlLive.protocols);
      return { say: p ? readBack(p) : `I don't have a ${arg} protocol.` };
    }
    case "proto_create": {
      const name = arg;
      const parsed = await parseProtocol(name, String(a.body ?? ""), controlLive.effects, makeAi(s));
      if (!parsed.steps.length) return { say: `I couldn't turn that into steps. Try something like “create a protocol called ${name} that dims the lights and opens Netflix”.` };
      const existing = findProtocol(name, controlLive.protocols);
      const p: Protocol = { id: existing?.id ?? "", name, steps: parsed.steps };
      controlLive.pending = { protocol: p, until: Date.now() + 120000 };
      const skipped = parsed.unknown.length ? ` I skipped “${parsed.unknown.join("”, “")}”.` : "";
      const line = `${readBack(p)}${existing ? " It replaces the one you have." : ""}${skipped} Shall I save it?`;
      if (speak) {
        await speak(line);
        void waitForYes().catch(() => {});
        return { say: "", quiet: true };
      }
      return { say: line };
    }
    case "proto_save": {
      if (!hasPending()) return { say: "There's no new protocol waiting." };
      const p = controlLive.pending!.protocol;
      controlLive.pending = null;
      await saveStore(upsert(store, p));
      return { say: `Saved. Say “engage ${p.name.toLowerCase()} protocol” to run it.` };
    }
    case "proto_discard":
      controlLive.pending = null;
      return { say: "Okay, not saved." };
    case "proto_delete": {
      const p = findProtocol(arg, controlLive.protocols);
      if (!p) return { say: `I don't have a ${arg} protocol.` };
      await saveStore(remove(store, p.id, true));
      return { say: p.builtIn ? `The ${p.name} protocol is hidden. Reset it on the Companion page to bring it back.` : `Deleted the ${p.name} protocol.` };
    }
  }
  return { say: "Argus Control doesn't know that one." };
}
