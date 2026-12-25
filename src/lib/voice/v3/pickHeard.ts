// Voice control 3: the two-model check. Parakeet and whisper.cpp hear every command at once; when their words
// differ, the one that is a command wins, and when both are commands the one with more of the owner's own
// words (app names, learned commands, facts) wins, else Parakeet. Measured on the clip set: either one is right
// 93.8% of the time against 87.5% for Parakeet alone. Tests: tests/ui/voice3Resolve.test.mjs.
import { normalize } from "../text.ts";

const known = (text: string, words: Set<string>) => normalize(text).split(" ").filter((w) => w.length > 2 && words.has(w)).length;

export function pickHeard(main: string, alt: string, isCommand: (t: string) => boolean, vocab: string[]): string {
  const a = isCommand(main);
  const b = isCommand(alt);
  if (a !== b) return a ? main : alt;
  if (!a) return main;
  const words = new Set(vocab.flatMap((v) => normalize(v).split(" ")).filter((w) => w.length > 2));
  return known(alt, words) > known(main, words) ? alt : main;
}
