// Voice control: the owner's own commands ("when I say work mode, open VS Code"), add / rename / remove. Moved out
// of controller.ts (at its size cap); the controller passes its macro list, save and memory.
import type { RunCtx } from "../registry";
import { macroFrom, type Macro, type VoiceMemory } from "../smart";
import { normalize } from "../text";

export interface MacroHost {
  list: () => Macro[];
  save: (list: Macro[]) => void;
  memory: () => VoiceMemory;
  setMemory: (m: VoiceMemory) => void;
}

export function macroOps(h: MacroHost): RunCtx["macros"] {
  return {
    list: h.list,
    add: (st) => {
      const m = macroFrom(st);
      if (!m) return "I couldn't use those steps. Say for example: when I say work mode, open VS Code and open Chrome.";
      h.save([...h.list().filter((x) => x.phrase !== m.phrase), m]);
      return `Okay. When you say “${m.phrase}”, I'll ${m.commands.join(", then ")}.`;
    },
    rename: (phrase) => {
      const old = h.memory().lastMacro;
      const m = h.list().find((x) => x.phrase === old);
      const to = normalize(phrase);
      if (!m || !to) return "There's no new custom command to rename.";
      h.save(h.list().map((x) => (x === m ? { ...x, phrase: to } : x)));
      h.setMemory({ ...h.memory(), lastMacro: to });
      return `It's called “${to}” now.`;
    },
    remove: (phrase) => {
      const to = normalize(phrase);
      const left = h.list().filter((x) => x.phrase !== to);
      if (left.length === h.list().length) return `There's no custom command called “${to}”.`;
      h.save(left);
      return `Forgot “${to}”.`;
    },
  };
}
