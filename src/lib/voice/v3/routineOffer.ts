// "You often open Spotify and Notepad in the morning. Want a “start my morning” command for that?" Moved out of
// controller.ts (at its size cap) for Fast Brain step 1; the controller calls it after a command finishes.
import type { Macro } from "../smart";
import type { BrainStore } from "./brainStore";
import { YES_NO, type ChoiceOption } from "./choice";
import { markOffered, noticedRoutine } from "./learning";

/** The controller parts the offer needs (private there; passed as `this`). */
interface RoutineHost {
  store: BrainStore;
  ui: { macros: Macro[] };
  saveMacros: (list: Macro[]) => void;
  set: (p: { reply: string }) => void;
  say: (text: string) => void;
  idle: (followUp?: boolean) => Promise<void>;
  askFor: (q: string, o: ChoiceOption[], l: { id: string; label: string }[], answer: (id: string) => void) => Promise<void>;
}

/** Asks once about a morning routine it noticed; false when there is none to offer. */
export async function offerRoutine(h: RoutineHost): Promise<boolean> {
  const apps = noticedRoutine(h.store.brain);
  if (!apps) return false;
  h.store.update((b) => markOffered(b, apps));
  await h.askFor(`You often open ${apps.join(" and ")} in the morning. Want a “start my morning” command for that?`, YES_NO, [{ id: "yes", label: "Yes" }, { id: "no", label: "No" }], (id) => {
    if (id === "yes") h.saveMacros([...h.ui.macros.filter((m) => m.phrase !== "start my morning"), { phrase: "start my morning", commands: apps.map((a) => `open ${a}`) }]);
    const msg = id === "yes" ? "Done. Say “start my morning” any time." : "Okay, I won't ask again.";
    h.set({ reply: msg });
    h.say(msg);
    void h.idle(true);
  });
  return true;
}
