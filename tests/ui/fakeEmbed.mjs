// Test helper (not a test file): deterministic fake embeddings for the voice meaning ladder tests.
/** Bag-of-words vectors: each word hashes to a few dimensions. */
export function fakeVec(text, dims = 64) {
  const v = new Array(dims).fill(0);
  for (const w of text.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean)) {
    let h = 2166136261;
    for (const c of w) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
    v[h % dims] += 1;
    v[(h >>> 8) % dims] += 0.5;
  }
  return v;
}
export const fakeEmbed = (dims = 64) => async (texts) => texts.map((t) => fakeVec(t, dims));
