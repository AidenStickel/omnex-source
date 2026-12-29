// "wrong" / "undo" right after a command: undo it, ask what was meant, learn the answer (v3/watch.ts). Moved out of
// controller.ts (at its size cap) for Fast Brain step 1.
import type { Decision } from "./resolve";
import type { BrainStore } from "./brainStore";
import { yesNo } from "./choice";
import { addCorrection, markWrong } from "./learning";

/** The controller parts it needs (private there; passed as `this`). */
interface WrongHost {
  prevHeard: string;
  lastRun: { id: number; at: number } | null;
  store: BrainStore;
  undoLast: () => Promise<string>;
  askFor: (q: string, o: never[], l: never[], answer: () => void, free: (more: string) => boolean) => Promise<void>;
  idle: (followUp?: boolean) => Promise<void>;
  set: (p: { reply: string }) => void;
  decide: (text: string) => Decision;
  command: (text: string) => Promise<void>;
}

export async function wrongAsk(h: WrongHost, text: string): Promise<void> {
  const said = h.prevHeard;
  const last = h.lastRun!;
  h.lastRun = null;
  if (!/undo/.test(text)) h.store.update((b) => markWrong(b, last.id, ""));
  const r = await h.undoLast();
  return h.askFor(`${r === "Undone." ? "Undone. " : ""}What did you mean?`, [], [], () => void h.idle(true), (more) => {
    if (yesNo(more) === "no") return void (h.set({ reply: "Okay." }), h.idle(true)), true;
    if (h.decide(more).kind === "run") h.store.update((b) => markWrong(addCorrection(b, said, more, "fix"), last.id, more));
    void h.command(more);
    return true;
  });
}
