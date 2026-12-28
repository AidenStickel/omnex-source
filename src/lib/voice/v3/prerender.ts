// Speech made ahead of time (lessons, 2026-12-27): lines are turned into audio one at a time, in order, before
// they're said, so each plays whole at a normal pace instead of streaming behind the voice. One at a time keeps
// the 8 GB card free for the brain; a failed line resolves null and is made live when it's said.
import { splitSentences } from "../text.ts";

/** A line in voice-server requests: its sentences, short ones joined up to `max` characters. Each request has a
 *  fixed cost (the server's quality check and retries), so "1: 1985. 2: 1992." goes as one, not two. */
export function speechChunks(text: string, max = 180): string[] {
  const out: string[] = [];
  for (const s of splitSentences(text)) {
    const last = out[out.length - 1];
    if (last !== undefined && last.length + 1 + s.length <= max) out[out.length - 1] = `${last} ${s}`;
    else out.push(s);
  }
  return out;
}

/** Checked main-voice lines (2026-12-28): the first sentence goes alone so speech starts soon, the rest join up
 *  to `max` like speechChunks. Each part is made whole and checked; a failed part is said by the quick voice. */
export function checkedChunks(text: string, max = 180): string[] {
  const [first, ...rest] = splitSentences(text);
  if (first === undefined) return [];
  return [first, ...speechChunks(rest.join(" "), max)];
}

/** How a main-voice reply is made: lines made ahead play as made; with the quick voice ready every reply goes
 *  sentence by sentence through the server's check (long replies used to stream, and a stream is only checked at
 *  its opening, so cut-offs and babble at the end got through); otherwise long replies stream. */
export type SpeakPlan = "prepared" | "checked" | "stream" | "whole";
export function speakPlan(o: { prepared: boolean; checked: boolean; stream: boolean; long: boolean }): SpeakPlan {
  if (o.prepared) return "prepared";
  if (o.checked) return "checked";
  return o.stream && o.long ? "stream" : "whole";
}

export class PreRender {
  private map = new Map<string, Promise<string | null>>();
  private chain: Promise<unknown> = Promise.resolve();
  private gen = 0;
  private readonly max: number;
  constructor(max = 48) {
    this.max = max;
  }

  /** Queues a line (by key) after the ones already queued. The same key queues once. */
  add(key: string, synth: () => Promise<string>): Promise<string | null> {
    const had = this.map.get(key);
    if (had) return had;
    if (this.map.size >= this.max) this.map.delete(this.map.keys().next().value as string);
    const my = this.gen;
    const p = this.chain.then(() => (my === this.gen ? synth().catch(() => null) : null));
    this.chain = p;
    this.map.set(key, p);
    return p;
  }

  /** The line's audio (or null when it failed), if it was queued. */
  get(key: string): Promise<string | null> | undefined {
    return this.map.get(key);
  }

  has(key: string): boolean {
    return this.map.has(key);
  }

  get size(): number {
    return this.map.size;
  }

  /** Forgets every line; lines still queued are skipped. */
  clear(): void {
    this.gen++;
    this.map.clear();
    this.chain = Promise.resolve();
  }
}
