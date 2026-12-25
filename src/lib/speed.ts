// N202: speed budgets. Rust keeps the budgets (metrics.rs) and the last page changes (channels.rs); App.tsx
// times each page change from the click to the next drawn frame with this. Run the tests: node --test tests/ui

/** A page change draws within 100 ms (same as metrics.rs BUDGET_PAGE_MS). */
export const BUDGET_PAGE_MS = 100;
/** Longer than this was not a page change: the window was hidden, asleep or waiting on a dialog. */
const IGNORE_OVER_MS = 10_000;

/** Times one page change at a time: start(page) on the click, done(page) once that page has drawn. */
export function pageTimer(now: () => number = () => performance.now()) {
  let pending: { page: string; at: number } | null = null;
  return {
    start(page: string) {
      pending = { page, at: now() };
    },
    /** The milliseconds since start(page), once; null when this page change wasn't started or doesn't count. */
    done(page: string): number | null {
      if (!pending || pending.page !== page) return null;
      const ms = now() - pending.at;
      pending = null;
      return ms <= IGNORE_OVER_MS ? Math.round(ms) : null;
    },
  };
}
