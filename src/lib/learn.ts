// 5.14 (N188) Learn from the web: the status line under the button and the weekly refresh line (learn.rs does
// the reading, the filing and the refresh; this only words what it reports).

export type Learning = {
  running: boolean;
  topics: string;
  topic: string;
  added: number;
  skipped: number;
  removed: number;
  pages: number;
  note: string;
  anyChat: boolean;
  weekly: boolean;
  refreshedAt: number;
};

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** "Reading about Rust releases… 3 new" while running, else "12 pages learned, 3 new, 1 removed". */
export function learnLine(s: Learning | null): string {
  if (!s) return "";
  if (s.running) return `Reading about ${s.topic || "your topics"}… ${s.added} new${s.removed ? `, ${s.removed} removed` : ""}`;
  const extra = [s.added ? `${s.added} new` : "", s.removed ? `${s.removed} removed` : ""].filter(Boolean).join(", ");
  return `${plural(s.pages, "page")} learned${extra ? `, ${extra}` : ""}`;
}

/** When the pages were last read, and when the weekly refresh comes next. */
export function refreshLine(s: Learning | null, now: number = Date.now()): string {
  if (!s) return "";
  const day = 86_400_000;
  const ago = (t: number) => {
    const d = Math.floor((now - t) / day);
    return d <= 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`;
  };
  const last = s.refreshedAt > 0 ? `Last read ${ago(s.refreshedAt)}.` : "Not read in full yet.";
  if (!s.weekly) return `${last} Weekly refresh is off.`;
  if (s.pages === 0) return last;
  const next = s.refreshedAt > 0 ? Math.ceil((s.refreshedAt + 7 * day - now) / day) : 0;
  return `${last} ${next > 1 ? `Next refresh in ${next} days.` : "Next refresh soon."}`;
}
