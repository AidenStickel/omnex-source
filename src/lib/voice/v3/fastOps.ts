// Fast Brain step 1: what the "argus_fast" voice action does (fastBrainCommands.ts). Lazy: loaded on first use.
import type { RunCtx, RunResult } from "../registry";

export async function fastOp(op: string, arg: string, ctx: RunCtx): Promise<RunResult> {
  switch (op) {
    case "whatsnew":
      return (await import("./whatsNewRun")).runWhatsNew(ctx);
    case "speed": {
      const [{ speedLine, speedSummary, answerSamples }, { voiceController }] = await Promise.all([import("./speedMeter"), import("../../../components/VoiceControl")]);
      return { say: speedLine(speedSummary([...voiceController().store.brain.mistakes, ...answerSamples()])) };
    }
    case "panel": {
      // "show PC details" / "hide messages" (argus/talk/morePanels.ts): the panel and its highlight, said.
      const [how, id] = arg.split("|");
      const m = await import("../../argus/talk/morePanelsRun");
      const { MORE_IDS, MORE_TITLES } = await import("../../argus/talk/morePanels");
      const which = MORE_IDS.find((x) => x === id);
      if (!which) return { say: "I don't have that panel." };
      if (how === "hide") return m.hideMore(which), { say: "Hidden." };
      return { say: (await m.showMore(which, { asked: true })) ?? `Here's ${MORE_TITLES[which].toLowerCase()}.` };
    }
    default:
      return { say: "I don't know that one yet." };
  }
}
