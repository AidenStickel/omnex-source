// Camera Parts 2 and 3: what the vision loop noticed, as events (main window only, tiny, no imports so every
// consumer can load it without cycles): expressions, hand signs, finger counts, head moves, body moves, gestures,
// blinks and winks, air-drawn shapes outside games. Reactions, sign and move commands, the pose uses and the games
// listen here. Plus the reaction bus: CRT Bot reacting in the call view, recordings, photos and the Companion page
// stage.

export type CamKind = "expr" | "sign" | "head" | "pose" | "gesture" | "count" | "blink" | "wink" | "unsure" | "draw";
export interface CamEvent {
  kind: CamKind;
  /** "smile", "peace", "nod", "armsUp", "thumbsUp", the count as text, an air-drawn "check"… (for "draw", `level`
   *  is how clearly it was that shape, 0..1). */
  id: string;
  level?: number;
  /** Which player (two people in view), when known. */
  player?: 1 | 2;
  at: number;
}

const subs = new Set<(e: CamEvent) => void>();
export function onCam(f: (e: CamEvent) => void): () => void {
  subs.add(f);
  return () => void subs.delete(f);
}
export function emitCam(e: CamEvent) {
  subs.forEach((f) => {
    try {
      f(e);
    } catch {
      // one listener's mistake doesn't stop the others
    }
  });
}
/** "sign:peace", "head:nod"… (the ids Simon says, copy me and the custom commands use). */
export const camId = (e: CamEvent) => `${e.kind === "expr" ? "expr" : e.kind}:${e.id}`;

// ---------- the reaction bus ----------

export interface BotReact {
  anim: string;
  fallback: string;
  at: number;
}
const reacts = new Set<(r: BotReact) => void>();
let lastReact: BotReact | null = null;
/** Something CRT Bot should show everywhere he is drawn in this window. */
export function emitReact(anim: string, fallback: string) {
  lastReact = { anim, fallback, at: Date.now() };
  reacts.forEach((f) => f(lastReact as BotReact));
}
export function onReact(f: (r: BotReact) => void): () => void {
  reacts.add(f);
  return () => void reacts.delete(f);
}
/** The latest reaction, if it was within `ms` (a photo-bomb uses it). */
export const recentReact = (ms = 3000): BotReact | null => (lastReact && Date.now() - lastReact.at <= ms ? lastReact : null);
