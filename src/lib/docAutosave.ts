// 5.12: debounced autosave for Documents. The content is snapshotted when the save is scheduled, so a
// save that fires after the user opened another document (or left the page) still writes the right text
// under the right id. flush() saves at once (before open, convert and unmount); cancel() drops a pending
// save (before delete).

export interface DocSnapshot {
  id: string;
  title: string;
  format: string;
  content: string;
  projectId: string;
}

export class Autosaver {
  private snap: DocSnapshot | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running = 0;
  private save: (s: DocSnapshot) => Promise<void>;
  private delay: number;

  constructor(save: (s: DocSnapshot) => Promise<void>, delay = 900) {
    this.save = save;
    this.delay = delay;
  }

  /** Replace any pending save with this snapshot and restart the timer. A different document's pending save is written first. */
  schedule(s: DocSnapshot): void {
    if (this.snap && this.snap.id !== s.id) void this.flush();
    this.snap = s;
    this.clearTimer();
    this.timer = setTimeout(() => void this.flush(), this.delay);
  }

  /** Save the pending snapshot now (no-op when nothing is pending). */
  async flush(): Promise<void> {
    this.clearTimer();
    const s = this.snap;
    this.snap = null;
    if (!s) return;
    this.running++;
    try {
      await this.save(s);
    } finally {
      this.running--;
    }
  }

  /** Drop the pending save (all of them, or only this document's). */
  cancel(id?: string): void {
    if (id && this.snap?.id !== id) return;
    this.clearTimer();
    this.snap = null;
  }

  /** True while a save is waiting or being written. */
  busy(): boolean {
    return this.snap !== null || this.running > 0;
  }

  pending(): DocSnapshot | null {
    return this.snap;
  }

  private clearTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }
}
