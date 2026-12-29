// Argus Control: small live state the voice phrases read synchronously (no imports, in the phrase table's chunk):
// the effects SignalRGB has, whether a new protocol waits for "save it", and the protocol names to match.
import type { Protocol } from "./protocols.ts";

export const controlLive: {
  effects: string[];
  /** A protocol made by voice, read back and waiting for "yes, save it" (two minutes). */
  pending: { protocol: Protocol; until: number } | null;
  protocols: Protocol[];
  rgbOn: boolean;
  haOn: boolean;
} = { effects: [], pending: null, protocols: [], rgbOn: true, haOn: false };

export const hasPending = (now = Date.now()) => !!controlLive.pending && controlLive.pending.until > now;
