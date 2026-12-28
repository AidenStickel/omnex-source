// "Remember my game is RovePlay" / "forget my game": the two actions' link to the voice brain (moved out of
// controller.ts, which is at its size cap).
import { hooks3 } from "./handlers3";
import { addFact, forgetFact, type Brain } from "./learning";

export function bindFactHooks(store: { update: (fn: (b: Brain) => Brain) => void }) {
  hooks3.remember = (key, value) => {
    store.update((b) => addFact(b, key, value));
    return `Okay, I'll remember ${key} is ${value}.`;
  };
  hooks3.forget = (key) => {
    let gone = "";
    store.update((b) => {
      const r = forgetFact(b, key);
      gone = r.removed?.key ?? "";
      return r.brain;
    });
    return gone ? `Forgot ${gone}.` : `I didn't know anything about ${key}.`;
  };
}
