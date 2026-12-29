// Runs Argus Talk's voice commands (talkCommands.ts, the "atalk…" companion ops): briefings, ending a conversation,
// whisper mode, the voice lock and voiceprint, personality, proactivity, monitors, the owner's city, the panels and
// moving Argus to another monitor ("go to monitor 3", "move to the left screen", "come to this screen") and "what are
// you doing?" (the popup card of his tasks).
import { emit } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { api, NAVIGATE } from "../../api";
import type { RunResult } from "../../voice/registry";
import { COMPANION_SETTINGS_EVENT } from "../../companion/settings";
import { HUD_EVENT } from "./hud";
import { line } from "./personality";
import { encodeTalk, talkKey, type TalkSettings } from "./settings";
import { talk } from "./state";
import { ARGUS_MOVE_EVENT, moveSay, type MoveReq } from "./camMove";

/** Set before going to the Companion page: it opens the Argus Talk card's voiceprint step. */
export const ENROLL_KEY = "omnex.argus.enroll";
export const ENROLL_EVENT = "omnex:argus-enroll";

export async function saveTalk(patch: Partial<TalkSettings>) {
  for (const [k, v] of Object.entries(patch) as [keyof TalkSettings, TalkSettings[keyof TalkSettings]][]) {
    (talk.s as unknown as Record<string, unknown>)[k] = v;
    await api.settingsSet(talkKey(k), encodeTalk(v)).catch(() => {});
  }
  await emit(COMPANION_SETTINGS_EVENT, {}).catch(() => {});
}

const PRO: Record<string, string> = { very: "I'll speak up more often.", asked: "I'll only speak when you ask.", matters: "I'll speak up when it matters." };
const MON: Record<string, string> = { follow: "I'll follow your attention across the monitors.", stay: "I'll stay where you put me.", home: "This monitor is my home now. I'll visit the others to show you things." };
const STY: Record<string, string> = { butler: "Very good. Butler it is.", professional: "Understood. Professional mode.", adaptive: "I'll adapt to what you're doing." };

export async function talkVoice(op: string, arg: string): Promise<RunResult> {
  const st = talk.style;
  switch (op) {
    case "atalkbrief": {
      const kind = arg === "morning" || arg === "evening" ? arg : "status";
      if (kind === "status" && !talk.s.briefStatus) return { say: "Status reports are off. Turn them on in Companion, Argus: talk." };
      const text = await (await import("./briefRun")).briefNow(kind);
      return { say: text, quiet: true };
    }
    case "atalkend": {
      (await import("../../../components/VoiceControl")).voiceController().endConversation();
      return { say: line("endConvo", st, {}, Math.random()) };
    }
    case "atalkwhisper":
      talk.whisperUntil = arg === "on" ? Date.now() + 3600000 : 0;
      if (arg !== "on") talk.whisperNow = false;
      return { say: arg === "on" ? "Whisper mode on for an hour." : "Whisper mode off." };
    case "atalkowner":
      await saveTalk({ ownerOnly: arg === "on" });
      if (arg !== "on") return { say: "I'll listen to anyone now." };
      return { say: talk.print ? "I'll only obey your voice." : "I'll only obey your voice once I know it. Say “learn my voice”." };
    case "atalkenroll":
      try {
        sessionStorage.setItem(ENROLL_KEY, "1");
      } catch {
        // the event below still opens it if the page is showing
      }
      window.dispatchEvent(new Event(ENROLL_EVENT));
      window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "companion" }));
      void invoke("app_show_main", { page: null }).catch(() => {});
      return { say: line("enrollStart", st) };
    case "atalkstyle":
      if (arg !== "butler" && arg !== "professional" && arg !== "adaptive") return { say: "", quiet: true };
      await saveTalk({ personality: arg });
      return { say: STY[arg] };
    case "atalkpro":
      if (arg !== "very" && arg !== "asked" && arg !== "matters") return { say: "", quiet: true };
      await saveTalk({ proactivity: arg });
      return { say: PRO[arg] };
    case "atalkhome": {
      // The welcome-home routine (welcomeRun.ts): it speaks the line itself, then the song, lights and briefing.
      const w = await import("./welcomeRun");
      if (arg === "stop") return { say: w.stopWelcome() ? "Stopped." : "Nothing is playing." };
      return { say: await w.startWelcome(), quiet: true };
    }
    case "atalkmon":
      if (arg !== "follow" && arg !== "stay" && arg !== "home") return { say: "", quiet: true };
      // Home: the monitor it's on now (the companion window saves which one).
      await saveTalk(arg === "home" ? { monitors: "home", homeScreen: -1 } : { monitors: arg });
      return { say: MON[arg] };
    case "atalkplace": {
      const found = await invoke<{ name: string; lat: number; lon: number }[]>("argus_geocode", { name: arg }).catch(() => null);
      if (found === null) return { say: "I can't look places up right now. Is the internet on?" };
      const p = found[0];
      if (!p) return { say: `I couldn't find ${arg}.` };
      await saveTalk({ location: JSON.stringify({ name: p.name, lat: p.lat, lon: p.lon }) });
      return { say: line("placeSaved", st, { place: p.name.split(",")[0] }) };
    }
    case "atalkmove": {
      const req: MoveReq | null = arg === "look" ? { kind: "look" } : arg === "left" ? { kind: "step", dir: -1 } : arg === "right" ? { kind: "step", dir: 1 } : /^[1-9]$/.test(arg) ? { kind: "to", n: Number(arg) } : null;
      if (!req) return { say: "", quiet: true };
      // How many monitors there are (the main window can ask too); unknown = just try.
      const count = req.kind === "to" ? await invoke<unknown[]>("companion_screens").then((l) => l.length).catch(() => 0) : 0;
      const say = moveSay(req, count);
      if (say.go) await emit(ARGUS_MOVE_EVENT, req).catch(() => {});
      return { say: say.text };
    }
    case "atalkhud":
      await emit(HUD_EVENT, { hide: "*" }).catch(() => {});
      return { say: "", quiet: true };
    case "atalkdoing":
      // "What are you doing?": the live "What I'm doing" card beside him and a short spoken answer (cardsRt.ts).
      return { say: await (await import("./cardsRt")).doingNow() };
  }
  return { say: "", quiet: true };
}
