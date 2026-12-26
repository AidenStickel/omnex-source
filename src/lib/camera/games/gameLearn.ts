// Calibration limits fix 9 (docs/tracking-guide section 9, item 9): the newer games teach the tracker too. A
// confirmed answer (math sprint's fingers, the board games' pointing, memory's signs, copy me's signs) becomes an
// example only when the reader read it as that answer, surely (track/hard.ts confirmedHand), at most once every two
// seconds per answer, as a "game" example (the auto-improver's "learns from games" setting decides).
import { readHand } from "../signs";
import { learnHand } from "../track/learn";
import { confirmedHand } from "../track/hard";
import type { Live } from "../loop";

const last = new Map<string, number>();

/** Learns the main hand as `want` when it is a clear, verified example. */
export function learnConfirmed(l: Live, want: { sign?: string | null; count?: number | null }, now = Date.now()) {
  const hands = (l.hands ?? []).filter((h) => !(h as { predicted?: boolean }).predicted);
  const h = hands[0];
  if (!h || h.length < 21) return;
  const rd = readHand(h);
  const ok = confirmedHand(rd, want, hands.length);
  if (!ok) return;
  const key = ok.sign ?? `#${ok.count}`;
  if (now - (last.get(key) ?? 0) < 2000) return;
  last.set(key, now);
  // Not a live check: it was kept because the reader agreed.
  learnHand(ok.sign, ok.count, rd.f, "game", undefined, false);
}
