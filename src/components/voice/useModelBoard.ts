// The model slots board: loaded once, again after every switch, and every 1.5 s while a download or a
// preset test runs.
import { useCallback, useEffect, useState } from "react";
import { errorText } from "../../lib/api";
import { MODEL_SLOTS_CHANGED, modelSlots } from "../../lib/modelSlotsApi";
import type { Board } from "../../lib/voice/modelSlots";

export function useModelBoard() {
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState("");
  const reload = useCallback((fresh = false) => {
    void modelSlots
      .board(fresh)
      .then((b) => { setBoard(b); setError(""); })
      .catch((e) => setError(errorText(e)));
  }, []);
  useEffect(() => {
    reload();
    const on = () => reload();
    window.addEventListener(MODEL_SLOTS_CHANGED, on);
    return () => window.removeEventListener(MODEL_SLOTS_CHANGED, on);
  }, [reload]);
  const running = !!board?.jobs.some((j) => j.stage !== "done" && j.stage !== "failed");
  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(() => reload(), 1500);
    return () => window.clearInterval(t);
  }, [running, reload]);
  return { board, error, reload };
}
