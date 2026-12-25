// "Train yourself": whether it runs, its progress line, and Pause / Resume / Stop (owner, 2026-12-25).
// Plain module (no app imports) so the tests can load it; teach.ts re-exports it.
let training = false;
/** Progress of a running "train yourself", for the Voice page. */
export let trainStatus = "";
export const TRAIN_CHANGED = "omnex:voice-teach";
const changed = () => typeof window !== "undefined" && window.dispatchEvent(new Event(TRAIN_CHANGED));

export const isTraining = () => training;
export function setTraining(on: boolean, status = "") {
  training = on;
  trainStatus = paused && on ? `Paused · ${status}` : status;
  if (!on) {
    paused = false;
    stopped = false;
  }
  lastStep = status;
  changed();
}

// ---------- Pause, Resume and Stop for a running "train yourself" (owner, 2026-12-25) ----------
let paused = false;
let stopped = false;
let lastStep = "";
const waiters: (() => void)[] = [];
/** Thrown inside a run when the owner presses Stop: nothing it worked out is kept. */
export class TrainStopped extends Error {
  constructor() {
    super("Stopped practising. Nothing was changed.");
  }
}
export const isTrainPaused = () => paused;
export function pauseTrain() {
  if (!training || stopped) return;
  paused = true;
  trainStatus = `Paused · ${lastStep}`;
  changed();
}
export function resumeTrain() {
  paused = false;
  trainStatus = lastStep;
  waiters.splice(0).forEach((w) => w());
  changed();
}
export function stopTrain() {
  if (!training) return;
  stopped = true;
  paused = false;
  trainStatus = "Stopping…";
  waiters.splice(0).forEach((w) => w());
  changed();
}
/** Called between steps of a run: waits while paused, throws TrainStopped after Stop. */
export async function trainCheckpoint(): Promise<void> {
  while (paused && !stopped) await new Promise<void>((r) => waiters.push(r));
  if (stopped) throw new TrainStopped();
}

