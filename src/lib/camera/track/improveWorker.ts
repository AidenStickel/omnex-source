// Camera Part 4b: the self-improve pass off the window's thread (training the small networks takes a moment), so
// games and drawing stay smooth while it learns. Gets improvePass's arguments, answers with its result.
import { improvePass } from "./improveRun";

type Args = Parameters<typeof improvePass>;
const ctx = self as unknown as { onmessage: ((e: MessageEvent<Args>) => void) | null; postMessage: (m: unknown) => void };

ctx.onmessage = (e) => {
  try {
    ctx.postMessage({ ok: true, r: improvePass(...e.data) });
  } catch (err) {
    ctx.postMessage({ ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
