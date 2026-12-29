// Argus Hands by voice: runs the `argus_hands` action (phrases in src/lib/voice/argusHandsCommands.ts). Screen tasks
// start in the background (the reply comes at once, so "stop" is heard while Argus works) and report by voice when
// they finish, stop or pause. Games and in-game keys answer straight away. Loaded on first use.
import { invoke } from "@tauri-apps/api/core";
import type { RunCtx, RunResult } from "../../voice/registry";
import { clearRun, currentRun, explainTask, resumeRun, runTask, type HandsDeps, type Outcome } from "./loop.ts";
import { matchGame, summarize, type GameRow } from "./games.ts";
import { handsLive } from "./live.ts";
import { decodeHands, encodeHands, HANDS_KEYS, type HandsMode, type HandsSettings } from "./settings.ts";
import type { Obs } from "./plan.ts";

async function settings(): Promise<HandsSettings> {
  return decodeHands(await invoke<Record<string, string>>("settings_get_all").catch(() => ({})));
}

async function setSetting<K extends keyof HandsSettings>(k: K, v: HandsSettings[K]) {
  await invoke("settings_set", { key: HANDS_KEYS[k], value: encodeHands(k, v) }).catch(() => {});
}

function deps(s: HandsSettings, speak: (t: string) => void): HandsDeps {
  return {
    begin: async (label) => {
      handsLive.working = true;
      handsLive.pending = false;
      await invoke("argus_hands_begin", { label });
    },
    end: async () => {
      handsLive.working = false;
      await invoke("argus_hands_end").catch(() => {});
    },
    stopped: async () => (await invoke<{ stopped: boolean }>("argus_hands_state").catch(() => ({ stopped: true }))).stopped,
    observe: () => invoke<Obs>("argus_hands_observe"),
    act: (act) => invoke<string>("argus_hands_act", { act }),
    find: (target) => invoke<{ found: boolean; x: number; y: number }>("argus_hands_find", { target }),
    think: (system, text) => invoke<string>("voice_understand", { modelKey: s.model, engine: "local", system, text }),
    say: speak,
    sleep: (ms) => new Promise((r) => window.setTimeout(r, ms)),
  };
}

/** What a finished, stopped or paused run says. */
function report(out: Outcome, speak: (t: string) => void) {
  handsLive.working = false;
  handsLive.pending = out.status === "paused";
  if (out.status === "paused") void invoke("argus_hands_end").catch(() => {});
  speak(out.say);
}

let games: GameRow[] | null = null;
async function gameList(refresh = false): Promise<GameRow[]> {
  if (!games || refresh) games = await invoke<GameRow[]>("argus_games_list", { refresh });
  handsLive.games = games;
  return games;
}

async function launch(id: string, name: string): Promise<RunResult> {
  const r = await invoke<{ id: string; name: string }>("argus_games_launch", { id });
  return { say: `Launching ${r.name || name}.` };
}

const MODE_SAY: Record<HandsMode, string> = {
  auto: "I'll work on my own. I still stop for money, passwords, sending, deleting and permission prompts.",
  ask: "I'll ask before risky steps.",
  explain: "I'll only explain the steps and won't touch your screen.",
};

/** Runs one Hands voice command. */
export async function handsVoice(op: string, arg: string, ctx?: RunCtx): Promise<RunResult> {
  const speak = (t: string) => void (ctx ? ctx.speak(t) : Promise.resolve()).catch(() => {});
  const s = await settings();
  switch (op) {
    case "do": {
      if (handsLive.working) return { say: "I'm already working on something. Say stop first." };
      clearRun();
      if (s.mode === "explain") return { say: (await explainTask(arg, deps(s, speak))).say };
      void runTask(arg, s, deps(s, speak)).then((o) => report(o, speak)).catch((e) => report({ status: "stuck", say: `That didn't work: ${String(e?.message ?? e)}` }, speak));
      return { say: s.mode === "ask" ? "On it. I'll ask before anything risky." : "On it. Say stop or press Escape to stop me." };
    }
    case "explain":
      return { say: (await explainTask(arg, deps(s, speak))).say };
    case "stop": {
      const had = handsLive.working || !!currentRun();
      await invoke("argus_hands_stop", { reason: "voice" }).catch(() => {});
      await invoke("argus_hands_end").catch(() => {});
      clearRun();
      handsLive.working = false;
      handsLive.pending = false;
      return { say: had ? "Stopped. Your screen is yours." : "I wasn't doing anything on screen." };
    }
    case "approve":
    case "deny": {
      if (!currentRun()?.pending) return { say: "There's nothing waiting." };
      handsLive.pending = false;
      void resumeRun(op === "approve", deps(s, speak)).then((o) => report(o, speak)).catch((e) => report({ status: "stuck", say: String(e?.message ?? e) }, speak));
      return { say: op === "approve" ? "Carrying on." : "Okay, skipping that." };
    }
    case "mode": {
      const m = (["ask", "auto", "explain"] as HandsMode[]).find((x) => x === arg) ?? "auto";
      await setSetting("mode", m);
      return { say: MODE_SAY[m] };
    }
    case "list":
      return { say: summarize(await gameList(false)) };
    case "scan": {
      const g = await gameList(true);
      return { say: `Found ${g.length} game${g.length === 1 ? "" : "s"}.` };
    }
    case "last":
      return launch("", "your last game").catch((e) => ({ say: String(e?.message ?? e) }));
    case "launch": {
      const all = await gameList(false);
      const byId = all.find((g) => g.id === arg);
      const m = byId ? { game: byId } : matchGame(all, arg);
      if (!m) return { say: `I couldn't find ${arg} in your games.` };
      if ("ambiguous" in m) return { say: `Which one: ${m.ambiguous.map((g) => g.name).join(", or ")}?` };
      return launch(m.game.id, m.game.name).catch((e) => ({ say: String(e?.message ?? e) }));
    }
    case "clip":
    case "record":
    case "screenshot":
    case "mute":
    case "deafen": {
      if (!s.gameVoice) return { say: "In-game voice is off. Turn it on in Companion, Hands and games." };
      try {
        await invoke("argus_game_hotkey", { what: op });
      } catch (e) {
        return { say: String((e as Error)?.message ?? e) };
      }
      const said: Record<string, string> = { clip: "Saved the last 30 seconds.", record: "Recording toggled.", screenshot: "Screenshot taken.", mute: "Discord mute toggled.", deafen: "Discord deafen toggled." };
      return { say: said[op], quiet: op === "screenshot" };
    }
    case "fps": {
      // Hands on screen on: its camera and tracking rates (60 fps hands, 2026-12-29); else the game's frame rate.
      const { hsFlag } = await import("../../camera/handscreen/flag");
      if (hsFlag.on) {
        const line = (await import("../../camera/handscreen/run")).handScreenView().fps;
        return { say: line ? `Hands on screen: ${line}.` : "Hands on screen is measuring its frame rate. Ask again in a second." };
      }
      const r = await invoke<{ fps: number | null; note: string }>("argus_game_fps").catch((e) => ({ fps: null, note: String(e?.message ?? e) }));
      return { say: r.note };
    }
    default:
      return { say: "I don't know that one yet." };
  }
}

/** Keeps the phrase table's flags fresh: the game list once, then "is a game in front?" every 5 seconds. */
let polling = 0;
export async function startHandsLive() {
  const s = await settings();
  handsLive.gameVoice = s.gameVoice;
  await gameList(false).catch(() => []);
  if (polling || typeof window === "undefined") return;
  polling = window.setInterval(() => {
    if (!handsLive.gameVoice) return void (handsLive.inGame = false);
    void invoke<{ id: string } | null>("argus_game_front").then((g) => (handsLive.inGame = !!g)).catch(() => {});
  }, 5000);
  // Esc or the corner fling stopped a run: say so.
  void import("@tauri-apps/api/event").then((ev) =>
    ev.listen<{ reason: string }>("argus-hands-stopped", (e) => {
      handsLive.working = false;
      if (e.payload?.reason && e.payload.reason !== "voice") window.dispatchEvent(new CustomEvent("argus-hands-stopped", { detail: e.payload.reason }));
    }),
  ).catch(() => {});
}
