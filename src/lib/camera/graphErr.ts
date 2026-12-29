// A MediaPipe graph that hit an internal error (e.g. "ROI width and height must be > 0") stays broken: every later
// call fails the same way. The camera loop rebuilds the models when it sees one (2026-12-27). Pure; tests in
// tests/ui/cameraSelfHeal.test.mjs.
export const brokenGraph = (msg: string): boolean => /Graph has errors|CalculatorGraph::Run\(\) failed|WaitUntilIdle failed|RET_CHECK failure/.test(msg);

/** How long the camera loop waits after a failed check: a broken graph rebuilds the models and retries in 2 s,
 *  anything else waits 30 s (as before). */
export async function errorPause(msg: string): Promise<number> {
  if (!brokenGraph(msg)) return 30000;
  (await import("./vision")).resetModels();
  return 2000;
}
