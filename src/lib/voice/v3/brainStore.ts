// Voice control 3: keeps what voice control learned (learning.ts) in the Omnex data folder on this computer
// (voice3/brain.json through voice3_store_get/set; never synced). Saves at most twice a second.
import { emptyBrain, parseBrain, type Brain } from "./learning";
import { storeGet, storeSet } from "./backend";

export const BRAIN_CHANGED = "omnex:voice3-brain";

export class BrainStore {
  brain: Brain = emptyBrain();
  loaded = false;
  private t: ReturnType<typeof setTimeout> | null = null;

  async load(): Promise<Brain> {
    this.brain = parseBrain(await storeGet("brain"));
    this.loaded = true;
    return this.brain;
  }

  /** Changes the brain and saves it shortly after. */
  update(fn: (b: Brain) => Brain) {
    this.brain = fn(this.brain);
    if (this.t) clearTimeout(this.t);
    this.t = setTimeout(() => {
      this.t = null;
      void storeSet("brain", JSON.stringify(this.brain)).catch(() => {});
      if (typeof window !== "undefined") window.dispatchEvent(new Event(BRAIN_CHANGED));
    }, 500);
  }
}
