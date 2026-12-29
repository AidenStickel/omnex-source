// Voice control: speed. Timings for each command (shown in the panel) and "act first, talk second":
// the action runs as soon as it's understood and the reply is spoken while Omnex already listens again.
// Tested with fake engines in tests/ui/voiceSmart.test.mjs.

export interface StageTimes {
  /** End of speech → text. */
  heardMs: number | null;
  /** Text → steps (built-in commands or the local AI). */
  understoodMs: number | null;
  /** Steps → done. */
  doneMs: number | null;
  /** End of speech → done. */
  totalMs: number | null;
  via: string;
}

let endAt = 0;
/** When the last utterance ended (performance ms), taken once by the reply's first sound (turnLog.firstAudio). */
export const takeSpeechEnd = () => {
  const t = endAt;
  endAt = 0;
  return t;
};

export class Timings {
  private marks: Record<string, number> = {};
  via = "";
  private now: () => number;
  constructor(now: () => number = () => performance.now()) {
    this.now = now;
  }

  mark(name: "speechEnd" | "heard" | "understood" | "done") {
    this.marks[name] = this.now();
    if (name === "speechEnd") endAt = this.marks[name];
  }

  summary(): StageTimes {
    const d = (a: string, b: string) => (this.marks[a] !== undefined && this.marks[b] !== undefined ? Math.round(this.marks[b] - this.marks[a]) : null);
    return { heardMs: d("speechEnd", "heard"), understoodMs: d("heard", "understood"), doneMs: d("understood", "done"), totalMs: d("speechEnd", "done"), via: this.via };
  }
}

export function formatTimes(t: StageTimes): string {
  const f = (label: string, v: number | null) => (v === null ? "" : `${label} ${v} ms`);
  return [f("heard", t.heardMs), f("understood", t.understoodMs) + (t.via ? ` (${t.via})` : ""), f("done", t.doneMs), f("total", t.totalMs)].filter((x) => x.trim()).join(" · ");
}

/** Runs the action, then starts the reply without waiting for it: resolves when the action is done, so
 *  listening can start again at once. `spoken` resolves when the reply has finished (or was cut off). */
export async function actThenSpeak<T>(act: () => Promise<T>, speak: (result: T) => Promise<void>): Promise<{ result: T; spoken: Promise<void> }> {
  const result = await act();
  const spoken = speak(result).catch(() => {});
  return { result, spoken };
}
