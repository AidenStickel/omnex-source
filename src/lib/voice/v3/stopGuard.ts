// Fast Brain step 1, Task 7: no accidental "stop listening". The run log of 2026-12-28 shows "Stop listening." heard
// 30 times in a day; each one muted Argus until the owner clicked the mic. Now the mute words mute only when said
// to Argus (after the wake phrase, with his name, or typed); otherwise he asks "Stop listening?" and waits for yes.
// Words inside a longer sentence never match the command at all (commands.ts anchors it). Pure, in the start-up
// bundle (the controller calls it). Tests: tests/ui/stopGuard.test.mjs, tests/ui/voice3Controller.test.mjs.
import type { Step } from "../commands.ts";
import { saysMute } from "./mute.ts";

export function stopCheck(steps: Step[], text: string, addressed: boolean): "run" | "ask" {
  if (steps.length !== 1 || steps[0].action !== "voice_sleep" || !saysMute(text)) return "run";
  return addressed ? "run" : "ask";
}
