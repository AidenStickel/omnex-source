// "Are you sure?" questions. Tauri's dialog plugin replaces window.confirm with an async function that
// resolves to true or false once the person answers, so a plain `if (window.confirm(...))` sees a Promise
// (always truthy) and runs the action without asking. askYes awaits the answer whether confirm is the
// browser's sync one or Tauri's async one, and only a real yes counts: Cancel, a refused dialog
// (missing permission) or any error is a no.

/** Asks a yes/no question. Resolves true only when the person said yes. */
export async function askYes(message: string): Promise<boolean> {
  try {
    const w = (globalThis as { window?: { confirm?: (m: string) => unknown } }).window;
    if (typeof w?.confirm !== "function") return false;
    return (await w.confirm(message)) === true;
  } catch {
    return false;
  }
}
