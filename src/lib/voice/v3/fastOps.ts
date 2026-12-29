// Fast Brain step 1: what the "argus_fast" voice action does (fastBrainCommands.ts). Lazy: loaded on first use.
import type { RunCtx, RunResult } from "../registry";

export async function fastOp(op: string, _arg: string, ctx: RunCtx): Promise<RunResult> {
  switch (op) {
    case "whatsnew":
      return (await import("./whatsNewRun")).runWhatsNew(ctx);
    case "speed": {
      const [{ speedLine, speedSummary, answerSamples }, { voiceController }] = await Promise.all([import("./speedMeter"), import("../../../components/VoiceControl")]);
      return { say: speedLine(speedSummary([...voiceController().store.brain.mistakes, ...answerSamples()])) };
    }
    default:
      return { say: "I don't know that one yet." };
  }
}
