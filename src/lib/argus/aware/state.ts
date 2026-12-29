// Argus awareness: what waits for the owner's word right now, shared by the voice phrases (which only answer while
// something waits) and the runtime. Tiny and import-free so the phrase table can read it without loading anything.
import type { ScreenSignal } from "./screen.ts";
import type { Suggestion } from "./showAct.ts";

export const awareLive = {
  /** The last screen signal Argus mentioned ("Want me to look?"), for "what's wrong?" / "take a look". */
  signal: null as ScreenSignal | null,
  signalAt: 0,
  /** The show-and-act suggestion waiting for a yes ("start it", "add it", "search for it"). */
  offer: null as Suggestion | null,
  offerAt: 0,
};

/** How long "take a look" and "start it" stay meaningful after Argus offered (ms). */
export const OFFER_MS = 10 * 60_000;
export const lookWaiting = (now = Date.now()) => !!awareLive.signal && awareLive.signal.kind !== "finished" && now - awareLive.signalAt < OFFER_MS;
export const offerWaiting = (now = Date.now()) => !!awareLive.offer?.act && now - awareLive.offerAt < OFFER_MS;
