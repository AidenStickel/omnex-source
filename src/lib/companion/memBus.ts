// Memory of you and lessons: what Omnex noticed, as small signals (main window only, tiny, no imports, so the
// camera, the games, voice commands and the lessons all load it without cycles). The memory learner keeps the
// signals that came before it started (up to 50) and the lesson runner waits on them ("game:start").

export type MemSignal =
  | { kind: "presence"; ev: "arrive" | "leave"; at: number }
  | { kind: "game:start"; game: string; at: number }
  | { kind: "game:stop"; game: string; at: number }
  | { kind: "game:end"; game: string; name: string; result: "win" | "lose" | "tie" | "done"; best: boolean; score?: number; streak: number; played: number; won: number; trophies: string[]; at: number }
  | { kind: "song"; title: string; liked: boolean; at: number }
  | { kind: "told"; text: string; memId?: string; at: number }
  | { kind: "forgot"; memId: string; at: number }
  | { kind: "lesson"; topic: string; title: string; score?: number; of?: number; guided?: boolean; at: number };

const subs = new Set<(s: MemSignal) => void>();
const early: MemSignal[] = [];

export function memNote(s: MemSignal) {
  if (!subs.size) {
    early.push(s);
    if (early.length > 50) early.shift();
  }
  subs.forEach((f) => {
    try {
      f(s);
    } catch {
      // one listener's mistake doesn't stop the others
    }
  });
}

/** Listens; with `backlog`, first gets what came before anyone listened. */
export function onMem(f: (s: MemSignal) => void, backlog = false): () => void {
  if (backlog) early.splice(0).forEach((s) => f(s));
  subs.add(f);
  return () => void subs.delete(f);
}
