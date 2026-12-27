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
