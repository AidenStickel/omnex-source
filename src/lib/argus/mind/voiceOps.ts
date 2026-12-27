// Argus Mind: the voice actions `argus_mind` (op + arg) and `argus_send` (asks "Are you sure?" first), loaded on
// first use. Each op lives in ops.ts, inboxOps.ts or buildOps.ts; this only routes and keeps the replies short.
import type { RunCtx, RunResult } from "../../voice/registry";

export async function mindVoiceOp(op: string, arg: string, ctx: RunCtx): Promise<RunResult> {
  const speak = (t: string) => void ctx.speak(t);
  const say = (r: { say: string; quiet?: boolean }): RunResult => ({ say: r.say, quiet: r.quiet });
  switch (op) {
    case "recall": return say(await (await import("./ops.ts")).recall(arg));
    case "ask": return say(await (await import("./ops.ts")).answer(arg));
    case "askcloud": return say(await (await import("./ops.ts")).answer(arg, { forceCloud: true }));
    case "asklocal": {
      const o = await import("./ops.ts");
      return say(await o.answer(`${arg} locally`));
    }
    case "weather": return say(await (await import("./ops.ts")).weather(arg));
    case "weathertomorrow": return say(await (await import("./ops.ts")).weather(arg, true));
    case "city": return say(await (await import("./ops.ts")).setCity(arg));
    case "news": return say(await (await import("./ops.ts")).news());
    case "scores": {
      const [text, team] = arg.split("|");
      return say(await (await import("./ops.ts")).scores(text ?? "", team ?? ""));
    }
    case "fact": return say(await (await import("./ops.ts")).fact(arg));
    case "research": return say(await (await import("./ops.ts")).research(arg, speak));
    case "tips": return say(await (await import("./ops.ts")).gameTips(arg));
    case "tipsfor": {
      const [game, q] = arg.split("|");
      return say(await (await import("./ops.ts")).tipsFor(game ?? "", q ?? ""));
    }
    case "memoff": return say(await (await import("./ops.ts")).memoryToggle(false));
    case "memon": return say(await (await import("./ops.ts")).memoryToggle(true));
    case "forgettoday": return say(await (await import("./ops.ts")).forgetToday());
    case "forgetall": return say(await (await import("./ops.ts")).forgetAll(ctx.confirmed));
    case "cloudoff": return say(await (await import("./ops.ts")).keepCloudOff(true));
    case "cloudon": return say(await (await import("./ops.ts")).keepCloudOff(false));
    case "mail": return say(await (await import("./inboxOps.ts")).readMail(false));
    case "mailsum": return say(await (await import("./inboxOps.ts")).readMail(true));
    case "draft": {
      const [who, wish] = arg.split("|");
      return say(await (await import("./inboxOps.ts")).draftMail(who ?? "", wish ?? ""));
    }
    case "msgs": return say(await (await import("./inboxOps.ts")).readMsgs((arg || "all") as "discord" | "phone" | "all"));
    case "msgdraft": {
      const [who, wish] = arg.split("|");
      return say(await (await import("./inboxOps.ts")).draftMsg(who ?? "", wish ?? ""));
    }
    case "dropdraft": return say((await import("./inboxOps.ts")).dropDraft());
    case "agenda": return say(await (await import("./inboxOps.ts")).agenda(arg));
    case "addevent": return say(await (await import("./inboxOps.ts")).addEvent(arg));
    case "build": return say(await (await import("./buildOps.ts")).build(arg));
    case "fixpc": return say(await (await import("./buildOps.ts")).diagnose(arg));
    case "improve": return say(await (await import("./buildOps.ts")).improveRun(true));
    case "skills": return say(await (await import("./buildOps.ts")).pendingSkills());
    case "skillyes": return say(await (await import("./buildOps.ts")).approveSkill(arg, true));
    case "skillno": return say(await (await import("./buildOps.ts")).approveSkill(arg, false));
    case "learn": {
      const [b, { loadMind }] = await Promise.all([import("./buildOps.ts"), import("./api.ts")]);
      speak("I'll write a skill for that and test it; this takes a minute.");
      return { say: `New skill: ${await b.draftSkill(arg, (await loadMind()).s.selfImprove)}.` };
    }
    case "improvemode": {
      const { setMind } = await import("./api.ts");
      const m = arg === "auto" ? "auto" : arg === "asked" ? "asked" : "overnight";
      await setMind("selfImprove", m);
      return { say: m === "auto" ? "I'll improve myself fully on my own." : m === "asked" ? "I'll only improve myself when you ask." : "I'll improve myself overnight and ask you before big changes." };
    }
    default: return { say: `Argus doesn't know how to ${op} yet.` };
  }
}

/** Sending (an email, a reply, a fix step): the controller has already asked "Are you sure?". */
export async function mindSendOp(what: string, arg: string, ctx: RunCtx): Promise<RunResult> {
  if (what === "fix") return (await import("./buildOps.ts")).runFixStep(Math.max(0, Number(arg) - 1), ctx.confirmed);
  if (what === "forgetall") return (await import("./ops.ts")).forgetAll(ctx.confirmed);
  return (await import("./inboxOps.ts")).sendDraft(ctx.confirmed);
}
