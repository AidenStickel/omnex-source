// Camera page: your hand moves (lib/camera/handsplus/store.ts), kept fresh when they change.
import { useEffect, useState } from "react";
import { loadMoves, MOVES_EVENT } from "../../lib/camera/handsplus/store";
import type { HandMove } from "../../lib/camera/handsplus/moves";

export function useHandMoves(): HandMove[] {
  const [list, setList] = useState<HandMove[]>(() => loadMoves());
  useEffect(() => {
    const f = () => setList(loadMoves());
    window.addEventListener(MOVES_EVENT, f);
    return () => window.removeEventListener(MOVES_EVENT, f);
  }, []);
  return list;
}
