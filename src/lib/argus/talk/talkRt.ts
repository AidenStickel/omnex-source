// Argus Talk in the main window (started and stopped with the companion bridge, mainBridge.ts). Keeps the settings
// and live state in step, hooks voice control (the owner's voice, whispering, whisper-mode replies, conversations,
// fast spoken answers), watches what's in front (adaptive personality, full-screen games, away) and gives the morning
// and evening briefings by themselves through the proactivity gate.
import { Channel, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { api } from "../../api";
import type { VoiceController } from "../../voice/controller";
import { appKind, parseAppMap } from "../../companion/appKinds";
import { isHolo } from "../../companion/holo/id";
import { live } from "../../companion/live";
import { COMPANION_SETTINGS_EVENT, decodeCompanion } from "../../companion/settings";
import { hub } from "../../companion/chat/hub";
import { inHours, quietHours, setHoursWhisper } from "../../voice/v3/quiet";
import { setReplyVolume } from "../../voice/v3/speaker";
import { eveningDue, morningDue } from "./briefing";
import { onStep, startCards, stopCards } from "./cardsRt";
import { utteranceStats, WhisperMeter, whisperText, WHISPER_VOLUME } from "./convo";
import { styleFor } from "./personality";
import { modelFor } from "./route";
import { BRIEF_DONE_KEY, decodeTalk, parsePrint, VOICEPRINT_KEY } from "./settings";
import { talk, whispering } from "./state";
import { fastAnswer } from "./talkAnswer";
import { talkLive } from "./talkCommands";
import { argusCam, camNow } from "./camMove";
import { verify, VERIFY_MIN_SEC } from "./voiceprint";
import { styleAck } from "../../convo/signature";

interface Sense { fullscreen: boolean; game: boolean; idleSecs: number; frontExe: string; frontTitle: string }

const ctlOf = async () => (await import("../../../components/VoiceControl")).voiceController() as VoiceController;
const meter = new WhisperMeter();
let stops: (() => void)[] = [];
let running = false;
let appRows: ReturnType<typeof parseAppMap> = [];
let briefing = false;

async function apply() {
  const raw: Record<string, string> = await api.settingsAll().catch(() => ({}));
  const s = decodeTalk(raw);
  const c = decodeCompanion(raw);
  talk.s = s;
  talk.argus = c.on && isHolo(c.character);
  talk.userName = c.userName;
  talk.replyLen = c.replyLen;
  talk.print = parsePrint(raw[VOICEPRINT_KEY]);
  talk.briefDone = raw[BRIEF_DONE_KEY] ?? "";
  appRows = parseAppMap(c.appMap);
  talkLive.argus = talk.argus;
  talkLive.convo = s.convo;
  // Moves with the camera: the gesture code reads these (camMove.ts).
  camNow.out = talk.argus;
  camNow.cfg = argusCam(true, s) ?? camNow.cfg;
  live.convoMs = talk.argus && s.convo ? s.convoSecs * 1000 : 0;
  setHoursWhisper(talk.argus && s.whisper);
  const ctl = await ctlOf();
  ctl.onUtterance = talk.argus ? check : null;
  ctl.shapeSpeech = talk.argus ? shape : null;
  if (!talk.argus) setReplyVolume(1);
  hub.fast = talk.argus && s.fastVoice ? (text) => fastAnswer(text, toAgent) : null;
  void import("../../companion/cmdKit").then((m) => m.refreshFollow(c)).catch(() => {});
  if (talk.argus && s.fastVoice && !talk.models.length) void refreshModels();
}

/** The full agent answers instead (no fast model, or it failed before saying anything). */
function toAgent(text: string) {
  const f = hub.fast;
  hub.fast = null;
  hub.voice({ op: "send", text });
  hub.fast = f;
}

let warmed = false;
async function refreshModels() {
  talk.models = await invoke<string[]>("argus_models").catch(() => []);
  // Load the quick model once (a cold load took ~7 s on the owner's PC); Ollama keeps it 30 minutes.
  const quick = modelFor("quick", talk.models, talk.s.quickModel, talk.s.hardModel);
  if (!warmed && quick) (warmed = true), void invoke("argus_ask", { model: quick, system: "Answer with one word.", text: "Hello", maxTokens: 16, fast: true, onEvent: new Channel<string>() }).catch(() => {});
}

/** Each utterance: whispering, and (with a voiceprint) whether it's the owner. Runs while hearing does. */
async function check(samples: Float32Array, rate: number, wav: string): Promise<boolean> {
  if (talk.s.whisper) talk.whisperNow = meter.isWhisper(utteranceStats(samples, rate));
  if (!talk.s.ownerOnly || !talk.print) return true;
  const sec = samples.length / rate;
  if (sec < VERIFY_MIN_SEC) return true;
  const v = await invoke<number[]>("argus_voiceprint", { wavBase64: wav }).catch(() => null);
  const verdict = verify(talk.print, v, sec, talk.s.ownerMatch);
  if (verdict === "other") console.debug("[argus] not the owner's voice: ignored");
  return verdict !== "other";
}

/** Whisper mode: shorter and softer replies; normal volume otherwise. */
function shape(text: string): string {
  const w = whispering(inHours(quietHours()));
  setReplyVolume(w ? WHISPER_VOLUME : 1);
  // Conversation answer 18: "Done." becomes "Consider it done, sir." (plain at work).
  const t = talk.s.signature && !w ? styleAck(text, "argus", { address: talk.s.address, name: talk.s.callName || talk.userName }, Math.random(), talk.style === "professional", talk.s.wit) : text;
  return w ? whisperText(t) : t;
}

/** Every 20 s: what's in front (personality, full screen), idle time (away), and the briefings that are due. */
async function look() {
  const s = await invoke<Sense>("companion_sense").catch(() => null);
  if (s) {
    talk.front = appKind(s.frontExe, s.frontTitle, appRows);
    talk.fullscreen = s.fullscreen;
    talk.idle = s.idleSecs;
  }
  talk.style = styleFor(talk.s.personality, talk.front, live.mode);
  if (!talk.argus || briefing || !s) return;
  const now = Date.now();
  const active = s.idleSecs < 60 && !s.fullscreen;
  const kind = morningDue(talk.s.briefMorning, now, talk.briefDone, active) ? "morning" : eveningDue(talk.s.briefEvening, now, talk.briefDone, active) ? "evening" : null;
  if (!kind) return;
  briefing = true;
  try {
    await (await import("./briefRun")).briefAuto(kind);
  } finally {
    briefing = false;
  }
}

let hooked = false;
/** HUD panels and popup cards for finished voice commands (PC stats, search results, answers, weather, the camera
 *  on/off, timers cancelled) while Argus is out (cardsRt.ts onStep). */
function hookPanels() {
  if (hooked) return;
  hooked = true;
  void import("../../voice/registry").then(({ ranHooks }) => ranHooks.push(onStep)).catch(() => {});
}

export function startTalk() {
  if (running) return;
  running = true;
  hookPanels();
  startCards(ctlOf);
  void apply().then(look);
  const t = window.setInterval(() => void look(), 20000);
  const m = window.setInterval(() => void (talk.argus && talk.s.fastVoice && refreshModels()), 5 * 60000);
  const un = listen(COMPANION_SETTINGS_EVENT, () => void apply());
  stops = [() => window.clearInterval(t), () => window.clearInterval(m), () => void un.then((f) => f())];
  // Live awareness and gentle screen watching (spec 2026-12-27-jarvis-next.md), its own lazy chunk.
  void import("../aware/run").then((a) => a.startAware()).catch(() => {});
}

export function stopTalk() {
  if (!running) return;
  running = false;
  stopCards();
  void import("../aware/run").then((a) => a.stopAware()).catch(() => {});
  stops.forEach((f) => f());
  stops = [];
  talk.argus = false;
  talkLive.argus = false;
  camNow.out = false;
  live.convoMs = 0;
  hub.fast = null;
  setHoursWhisper(false);
  setReplyVolume(1);
  void ctlOf().then((c) => ((c.onUtterance = null), (c.shapeSpeech = null))).catch(() => {});
}
