// Voice & command calibration: the tool as the shared calibration window sees it (src/lib/calibrate/tools.ts
// loads this when the window opens). Steps come from this computer (the wake phrase, the companion's names, the
// owner's most used apps and projects); the wake word pauses while the window is open so "Hey Omnex" practice
// doesn't run anything, and the calibration's own microphone closes with it.
import { getVersion } from "@tauri-apps/api/app";
import { api } from "../../../lib/api";
import { character } from "../../../lib/companion/characters";
import { decodeCompanion } from "../../../lib/companion/settings";
import { decodePrefs } from "../../../lib/voice/engines";
import { Capture } from "../../../lib/voice/calib/capture";
import { voiceSteps, type VoiceCalCtx } from "../../../lib/voice/calib/voiceSteps";
import { readout } from "../../../lib/voice/v3/learning";
import { MIC_KEY } from "../../../lib/voice/v3/switches";
import { teachHost } from "../../../lib/voice/v3/teach";
import { profileValue, WAKE_KEY } from "../../../lib/voice/v3/calibrateRun";
import { voiceController } from "../../VoiceControl";
import type { CalToolUi, StepBodyProps } from "../types";
import { VoiceStepBody, type VoiceEnv } from "./VoiceStepBody";
import { voiceSections } from "./voiceTool";

/** The owner's most used apps and projects, then remembered facts ("my game project is RovePlay"). */
function ownNames(): string[] {
  const b = teachHost()?.store.brain;
  if (!b) return [];
  const used = Object.values(b.uses).filter((u) => /open_app|switch_app|open_project|project/.test(u.action) && u.value).sort((x, y) => y.n - x.n).map((u) => u.value);
  return [...new Set([...used, ...b.facts.map((f) => f.value)].filter((n) => n.length >= 3 && n.length <= 30 && n.split(" ").length <= 3))].slice(0, 8);
}

export async function loadVoiceTool(): Promise<CalToolUi> {
  const raw = await api.settingsAll().catch(() => ({}) as Record<string, string>);
  const comp = decodeCompanion(raw);
  const ctx: VoiceCalCtx = {
    wakePhrase: decodePrefs(raw).wakePhrase || "Hey Omnex",
    companionNames: [...new Set([...character(comp.character).wakeNames, ...(comp.name ? [comp.name] : [])])],
    names: ownNames(),
  };
  const env: VoiceEnv = { cap: new Capture(), sensitivity: (profile) => Number(profileValue(raw, WAKE_KEY, profile)) || 4 };
  let pausedHere = false;
  const Body = (p: StepBodyProps) => <VoiceStepBody {...p} env={env} />;
  return {
    tool: { id: "voice", title: "Calibrate voice & commands", sections: voiceSections(), steps: voiceSteps(ctx) },
    Body,
    open() {
      const ctl = voiceController();
      if (ctl.ui.phase !== "off" && !ctl.ui.wakePaused) (ctl.pauseWake(), (pausedHere = true));
    },
    close() {
      env.cap.close();
      if (pausedHere) voiceController().resumeWake();
      pausedHere = false;
    },
    async signals() {
      const now = await api.settingsAll().catch(() => ({}) as Record<string, string>);
      const mic = now[MIC_KEY] || "default";
      const b = teachHost()?.store.brain;
      const acc = b ? readout(b).accuracy : null;
      return { version: await getVersion().catch(() => undefined), sections: { mic: { fingerprint: mic }, wake: { fingerprint: mic }, commands: { metric: acc } } };
    },
  };
}
