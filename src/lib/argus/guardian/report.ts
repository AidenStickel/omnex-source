// Argus Guardian: what other parts read. The Talk part's "status report" includes guardianSummary(); the
// companion's "I'm back" adds guardianAwayLines() to its "While you were away". Both load the watch lazily.

/** Short lines: PC numbers, hogs, heat or space problems, startup items waiting, things not heard yet. */
export async function guardianSummary(): Promise<string[]> {
  return (await import("./watch")).summaryNow().catch(() => []);
}

/** The Guardian's part of "While you were away" since `since` (then marked as told; guarding stops). */
export async function guardianAwayLines(since: number): Promise<string[]> {
  return (await import("./watch")).awayLinesNow(since).catch(() => []);
}

/** "I'm leaving": guard the PC until you're back. */
export async function guardianLeaving(): Promise<void> {
  await (await import("./watch")).setGuard(true).catch(() => "");
}
