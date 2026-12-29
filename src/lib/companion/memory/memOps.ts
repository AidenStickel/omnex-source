// Memory of you by voice (main window, loaded when used): "what do you remember about me?" (with Omnex's shared
// memory, ops1b.ts), "forget that" (the moment he just brought up), "forget everything" (asks first), "stop / start
// learning my routine", "what's my usual …" and the yes to "want your usual lo-fi?". The phrases live in
// voice/companionCommandsMem.ts.
import { workspaces } from "../../api";
import type { RunResult } from "../../voice/registry";
import { refreshFollow, saveCompanion, tell, voiceCtl } from "../cmdKit";
import { live } from "../live";
import { rememberLine } from "./moments";
import { usualLine, usualWhat } from "./routine";

const answer = (say: string, anim = ""): RunResult => {
  if (anim) tell("play", anim);
  return { say };
};

/** What he remembers on his own (routine + best moments), for "what do you remember about me?". */
export async function recallMine(): Promise<string> {
  const { memNow } = await import("./learn");
  const m = memNow();
  const now = Date.now();
  return [usualLine(m.routine, new Date(now), "all"), rememberLine(m.moments, now, 3)].filter(Boolean).join(" ");
}

export async function memVoice(op: string, arg: string): Promise<RunResult> {
  const { memNow, setMem, wipeMem } = await import("./learn");
  switch (op) {
    case "memforget": {
      const lm = live.lastMoment;
      live.lastMoment = null;
      const m = lm ? memNow().moments.find((x) => x.id === lm.id) : undefined;
      if (!m) return answer("There's nothing new to forget.");
      setMem((d) => ({ ...d, moments: d.moments.filter((x) => x.id !== m.id) }));
      if (m.memId) await workspaces.memoryDelete(m.memId).catch(() => {});
      return answer("Forgotten.", "sorry");
    }
    case "memwipe":
      live.ask = { kind: "confirm", op: "memwipe", arg: "", until: Date.now() + 20000 };
      await refreshFollow();
      void voiceCtl().then((c) => {
        if (c.ui.phase === "wake" || c.ui.phase === "asleep") void c.idle(true, "Yes or no?");
      });
      return answer("Forget your routine and every moment I remember? This can't be undone. Things you told any AI stay in Omnex's memory. Yes or no?");
    case "memwipeyes":
      await wipeMem();
      return answer("Done. I forgot your routine and our moments. I'll start fresh.", "sorry");
    case "memlearn": {
      const on = arg !== "off";
      await saveCompanion({ memLearn: on });
      return answer(on ? "Okay, I'll learn your routine again." : "Okay, I stopped learning your routine. What I already know stays until you delete it.", on ? "happy" : "");
    }
    case "memusual": {
      const w = usualWhat(arg);
      const line = usualLine(memNow().routine, new Date(), w);
      return answer(line || "I don't know your usual yet. Give me a few more days.");
    }
    case "memmusic":
      await (await voiceCtl()).handleTyped(`play ${arg}`).catch(() => {});
      return answer("");
    default:
      return answer("");
  }
}
