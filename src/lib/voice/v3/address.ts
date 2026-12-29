// Fast Brain step 1, Task 0 (owner, 2026-12-28): "Hey Argus, open Spotify" said while Argus is already listening
// must work like "open Spotify". A leading address ("hey argus", "argus", "ok argus", "hey pal", the wake phrase),
// with greetings and fillers ("um", "so") before it, is taken off before ANY matching. A name later in the sentence
// ("I like Argus") stays. In the start-up bundle (the controller calls it), so it stays tiny.
// Tests: tests/ui/voiceAddress.test.mjs.

const FILLERS = new Set(["hey", "hi", "hello", "ok", "okay", "yo", "um", "uh", "umm", "uhh", "so", "well", "oh", "and"]);
const word = (w: string) => w.toLowerCase().replace(/['\u2019]/g, "").replace(/[^a-z0-9]/g, "");

/** The names Argus answers to: Argus (and how speech engines write it), Pal, and the wake phrase's own name. */
export function addressNames(wake = ""): string[] {
  const own = wake.split(/\s+/).map(word).filter((w) => w && !FILLERS.has(w)).join(" ");
  return [...new Set(["argus", "argos", "pal", own].filter(Boolean))];
}

/** `text` without a leading address. "argus" alone gives "" (just listen). */
export function stripAddress(text: string, names: string[] = addressNames()): string {
  const want = names.map((n) => n.split(/\s+/).map(word).filter((w) => w && !FILLERS.has(w))).filter((n) => n.length);
  let words = text.trim().split(/\s+/).filter(Boolean);
  for (let round = 0; round < 3; round++) {
    let i = 0;
    while (i < words.length && i < 3 && FILLERS.has(word(words[i]))) i++;
    const hit = want.find((n) => n.every((w, k) => word(words[i + k] ?? "") === w));
    if (!hit) break;
    words = words.slice(i + hit.length);
    if (words.length) words[0] = words[0].replace(/^[^\p{L}\p{N}]+/u, "");
    words = words.filter(Boolean);
  }
  const out = words.join(" ");
  return out === text.trim().split(/\s+/).filter(Boolean).join(" ") ? text : out.replace(/^[\s,.:;!?-]+/, "");
}
