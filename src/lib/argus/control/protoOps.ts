// Argus Control: the protocol voice ops (loaded with ops.ts on first use), owner's answer 7 (2026-12-27):
//   create   "Argus, create a protocol called House Party: dim the lights to purple, open Spotify, set volume to 60"
//            → each step checked (built-in rules, then Omnex's own safe voice commands, then the home AI); read back
//            with "Shall I save it?"; a part it can't place is named and it asks before saving the rest.
//   change   "change House Party to dim the lights to blue and open Discord" (same check, replaces the steps)
//   add      "add open Steam to the House Party protocol" (adds steps at the end)
//   rename   "rename the House Party protocol to Party Time"
//   save / discard / delete (delete asks first: the action's risk is "confirm")
//   run      dramatically (protocolShow.ts): announcement, sound, HUD card ticking off, light accent.
// Nothing here buys, sends messages, deletes files or types passwords. Tests: tests/ui/jarvisProtocols.test.mjs.
import { api } from "../../api";
import { actionDef, matchCommand, type Step } from "../../voice/commands";
import { numberWordsToDigits } from "../../voice/everyday";
import type { RunCtx } from "../../voice/registry";
import { witLine } from "../../convo/wit";
import { talk } from "../talk/state";
import { parseProtocol, type Known } from "./protocolParse.ts";
import { ACCENT_STEPS, powerUp, runShow } from "./protocolShow.ts";
import { PROTOCOLS_KEY, type ControlSettings } from "./settings.ts";
import { STAND_DOWN, allProtocols, cleanName, encodeStore, findProtocol, readBack, remove, slug, titleName, upsert, validateStep, type Protocol, type ProtoStep, type ProtoStore } from "./protocols.ts";
import { Rgb, type Invoke } from "./signalrgb.ts";
import { controlLive, hasPending } from "./state.ts";

export interface OpResult { say: string; quiet?: boolean }
export type Speak = (text: string) => Promise<void>;
type Ai = ((system: string, text: string) => Promise<string | null>) | null;

/** Voice commands a protocol may never hold: they send text to the AI, make or delete things, or run protocols. */
const NOT_IN_PROTOCOLS = new Set(["send_message", "new_chat", "macro_create", "argus_protocol_delete", "type_text", "press", "press_keys"]);

/** A voice command a protocol step may run: a real, complete, safe command (not another protocol). */
export function safeCommand(st: Step | null): st is Step {
  if (!st || st.missing || NOT_IN_PROTOCOLS.has(st.action)) return false;
  if (st.action === "argus_control" && /^proto/.test(String(st.args.op ?? ""))) return false;
  return actionDef(st.action)?.risk === "safe";
}

/** The check `parseProtocol` uses for parts its rules don't know: Omnex's own voice commands. A plain app ("open
 *  spotify") stays the rules' open_app step. */
export const knownStep: Known = (clause) => {
  const st = matchCommand(clause);
  return safeCommand(st) && st.action !== "open_app" ? validateStep({ kind: "voice", value: clause }) : null;
};

const wit = (extra: { p?: string; why?: string } = {}) => ({ address: talk.s.address, name: talk.s.callName || talk.userName, wit: talk.s.wit, serious: talk.style === "professional", ...extra });

/** Keep listening without the wake word for the yes or no (as the tour does). */
async function waitForYes() {
  const { voiceCtl } = await import("../../companion/cmdKit");
  const ctl = await voiceCtl();
  if (ctl.ui.phase === "wake" || ctl.ui.phase === "asleep") void ctl.idle(true, "Save it? Yes or no.");
}

/** The voice controller's run context, for a protocol run from the page (no spoken command in hand). */
async function ctxNow(): Promise<RunCtx> {
  const { voiceCtl } = await import("../../companion/cmdKit");
  const ctl = (await voiceCtl()) as unknown as { ctx(confirmed: boolean): RunCtx };
  return ctl.ctx(false);
}

/** Runs a voice command step: matched again and refused unless it is still a safe, complete command. */
export function voiceStep(ctx?: RunCtx) {
  return async (text: string) => {
    const st = matchCommand(text);
    if (!safeCommand(st)) throw new Error(`“${text}” isn't a command a protocol can run`);
    const { runStep } = await import("../../voice/registry");
    const r = await runStep(st, ctx ?? (await ctxNow()));
    if (/^That didn't work/.test(r.say)) throw new Error(r.say.replace(/^That didn't work:\s*/, ""));
  };
}

async function saveStore(store: ProtoStore) {
  await api.settingsSet(PROTOCOLS_KEY, encodeStore(store));
  controlLive.protocols = allProtocols(store);
}

/** A quick light accent: brightness up, down, up and back (with SignalRGB's API), else a cyan flash and back. */
export async function accent(inv: Invoke, s: ControlSettings, wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))) {
  if (!s.rgbOn) return;
  const rgb = new Rgb(inv, s.rgbPort);
  const st = await rgb.state();
  if (st) {
    for (const b of ACCENT_STEPS) {
      await rgb.brightness(b).catch(() => {});
      await wait(160);
    }
    await rgb.brightness(st.brightness).catch(() => {});
    return;
  }
  const last = rgb.last;
  if (!last) return;
  await rgb.color("#2fe6ff", "cyan");
  await wait(700);
  if (last.kind === "effect") await rgb.effect(last.value);
  else await rgb.color(last.value);
}

/** Runs a protocol by name: the show when "Dramatic protocols" is on (default), else quietly as before. */
export async function runNamedWith(name: string, s: ControlSettings, deps: import("./protocolRun.ts").RunDeps, inv: Invoke, speak?: Speak): Promise<OpResult> {
  const p = /^stand ?down$/i.test(name.trim()) ? STAND_DOWN : findProtocol(name, controlLive.protocols);
  if (!p) return { say: `I don't have a ${name} protocol. Say “list my protocols” to hear them.` };
  const { showPanel } = await import("../talk/panels");
  const quiet = (await import("../../voice/v3/quiet")).mutedUntil() > Date.now();
  // Stand down is the way back to normal: no fanfare.
  const dramatic = s.dramatic && p.id !== STAND_DOWN.id;
  const r = await runShow(p, deps, { speak, playSound: () => powerUp(), card: (c) => showPanel(c), accent: () => accent(inv, s), wait: (ms) => new Promise((res) => setTimeout(res, ms)) }, { ...wit(), dramatic, sound: s.protoSound && !quiet });
  if (speak) {
    await speak(r.line);
    return { say: "", quiet: true };
  }
  return { say: dramatic ? `${r.announce} ${r.line}` : r.line };
}

export type CreateMode = "create" | "change" | "add";

/** create / change / add: parse, check, read back and wait for "yes, save it". */
export async function protoCreate(name: string, body: string, mode: CreateMode, effects: string[], ai: Ai, speak?: Speak): Promise<OpResult> {
  const existing = findProtocol(name, controlLive.protocols);
  if (mode !== "create" && !existing) return { say: `I don't have a ${name} protocol. Say “create a protocol called ${name} …” to make it.` };
  const shown = existing?.name ?? cleanName(name);
  // "sixty," → "60,": spoken numbers become digits, with the commas kept as separators.
  const said = numberWordsToDigits(body.toLowerCase().replace(/\s*([,;:.!?])\s*/g, " $1 ").replace(/\s+/g, " ").trim()).replace(/\s+([,;:.!?])/g, "$1");
  const parsed = await parseProtocol(shown, said, effects, ai, knownStep);
  if (!parsed.steps.length)
    return { say: `I couldn't turn ${parsed.unknown.length ? `“${parsed.unknown.join("”, “")}”` : "that"} into steps. Try something like “create a protocol called ${titleName(shown)}: dim the lights, open Spotify, set the volume to 60”.` };
  const steps: ProtoStep[] = mode === "add" && existing ? [...existing.steps, ...parsed.steps] : parsed.steps;
  const p: Protocol = { id: existing?.id ?? "", name: shown, steps };
  controlLive.pending = { protocol: p, until: Date.now() + 120000 };
  const note = mode === "create" && existing ? " It replaces the one you have." : mode === "change" ? " That replaces its steps." : "";
  const ask = parsed.unknown.length ? ` I didn't understand “${parsed.unknown.join("”, “")}”. Shall I save it without ${parsed.unknown.length === 1 ? "that part" : "those parts"}? Or say it again.` : " Shall I save it?";
  const line = `${readBack(p)}${note}${ask}`;
  if (speak) {
    await speak(line);
    void waitForYes().catch(() => {});
    return { say: "", quiet: true };
  }
  return { say: line };
}

export async function protoSave(store: ProtoStore): Promise<OpResult> {
  if (!hasPending()) return { say: "There's no new protocol waiting." };
  const p = controlLive.pending!.protocol;
  controlLive.pending = null;
  await saveStore(upsert(store, p));
  return { say: witLine("protoSaved", wit({ p: titleName(p.name).toLowerCase() })) };
}

export async function protoDelete(store: ProtoStore, name: string): Promise<OpResult> {
  const p = findProtocol(name, controlLive.protocols);
  if (!p) return { say: `I don't have a ${name} protocol.` };
  await saveStore(remove(store, p.id, true));
  return { say: p.builtIn ? `The ${p.name} protocol is hidden. Reset it on the Companion page to bring it back.` : witLine("protoDeleted", wit({ p: titleName(p.name) })) };
}

/** "rename the House Party protocol to Party Time": same steps, new name (a ready-made one is copied and hidden). */
export async function protoRename(store: ProtoStore, from: string, to: string): Promise<OpResult> {
  const p = findProtocol(from, controlLive.protocols);
  const name = cleanName(to);
  if (!p) return { say: `I don't have a ${from} protocol.` };
  if (!name) return { say: "What should it be called?" };
  const clash = findProtocol(name, controlLive.protocols);
  if (clash && clash.id !== p.id && clash.name.toLowerCase() === name.toLowerCase()) return { say: `You already have a ${clash.name} protocol.` };
  const moved = upsert(remove(store, p.id, !!p.builtIn), { id: slug(name), name, steps: p.steps });
  await saveStore(moved);
  return { say: `The ${titleName(p.name)} protocol is now called ${titleName(name)}.` };
}
