// Voice control 3: keeps what voice control learned (learning.ts) in the Omnex data folder on this computer
// (voice3/brain.json through voice3_store_get/set; never synced). Saves at most twice a second.
// Profiles per person (calibration): another person's brain is "brain@<id>" (use() switches, saving first).
import { emptyBrain, parseBrain, type Brain } from "./learning";
import { storeGet, storeSet } from "./backend";

export const BRAIN_CHANGED = "omnex:voice3-brain";

export class BrainStore {
  brain: Brain = emptyBrain();
  loaded = false;
  /** "brain" for the owner, "brain@sam" for Sam's profile. */
  kind = "brain";
  private t: ReturnType<typeof setTimeout> | null = null;

  async load(): Promise<Brain> {
    const kind = this.kind;
    const b = parseBrain(await storeGet(kind));
    if (kind !== this.kind) return this.brain;
    this.brain = b;
    this.loaded = true;
    return this.brain;
  }

  /** Switches to another person's brain: the current one is saved first, then theirs loads. */
  async use(kind: string): Promise<Brain> {
    if (kind === this.kind && this.loaded) return this.brain;
    if (this.t) {
      clearTimeout(this.t);
      this.t = null;
      await storeSet(this.kind, JSON.stringify(this.brain)).catch(() => {});
    }
    this.kind = kind;
    await this.load();
    if (typeof window !== "undefined") window.dispatchEvent(new Event(BRAIN_CHANGED));
    return this.brain;
  }

  /** Changes the brain and saves it shortly after. */
  update(fn: (b: Brain) => Brain) {
    this.brain = fn(this.brain);
    if (this.t) clearTimeout(this.t);
    this.t = setTimeout(() => {
      this.t = null;
      void storeSet(this.kind, JSON.stringify(this.brain)).catch(() => {});
      if (typeof window !== "undefined") window.dispatchEvent(new Event(BRAIN_CHANGED));
    }, 500);
  }
}
