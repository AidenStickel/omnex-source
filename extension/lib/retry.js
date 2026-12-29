// How long to wait before trying Omnex again while it's closed (2026-12-29).
// Chrome puts the service worker to sleep and the keepalive alarm wakes it every 30 s; each wake used to
// forget the back-off and start a short-lived `omnex.exe` helper. The wait now survives wakes
// (chrome.storage.session), and after Omnex has been gone for 5 minutes it slows to once every 2 minutes.

export const FAST_MAX = 30_000;
export const SLOW_AFTER = 5 * 60_000;
export const SLOW_EVERY = 2 * 60_000;
const KEY = 'omnexRetry';

/** The wait before the next try, given how long Omnex has been unreachable and the current fast back-off. */
export function retryDelay(offlineMs, backoff) {
  if (offlineMs >= SLOW_AFTER) return SLOW_EVERY;
  return Math.min(Math.max(backoff, 1000), FAST_MAX);
}

/** How long to hold off at wake-up: ms left until the saved next try (0 = try now). */
export function waitLeft(saved, now) {
  if (!saved || typeof saved.next !== 'number') return 0;
  const left = saved.next - now;
  return left > 0 && left <= SLOW_EVERY ? left : 0;
}

const area = () => globalThis.chrome?.storage?.session;

export async function loadRetry() {
  try { return (await area()?.get(KEY))?.[KEY] || null; } catch { return null; }
}

export async function saveRetry(v) {
  try { await area()?.set({ [KEY]: v }); } catch { /* best effort */ }
}

export async function clearRetry() {
  try { await area()?.remove(KEY); } catch { /* best effort */ }
}
