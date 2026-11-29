export type DiffLine = { kind: "same" | "add" | "del"; text: string; oldNo?: number; newNo?: number };

/** Line diff: trims the common prefix/suffix, then runs LCS on the middle.
 * Returns null when the changed region is too large to diff in the UI. */
export function lineDiff(before: string, after: string, maxCells = 4_000_000): DiffLine[] | null {
  const a = before === "" ? [] : before.split("\n"), b = after === "" ? [] : after.split("\n");
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length, endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
  const n = endA - start, m = endB - start;
  if (n * m > maxCells) return null;
  // LCS lengths from the end so we can walk forward.
  const w = m + 1, t = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
    t[i * w + j] = a[start + i] === b[start + j] ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1]);
  const out: DiffLine[] = [];
  for (let k = 0; k < start; k++) out.push({ kind: "same", text: a[k], oldNo: k + 1, newNo: k + 1 });
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[start + i] === b[start + j]) { out.push({ kind: "same", text: a[start + i], oldNo: start + i + 1, newNo: start + j + 1 }); i++; j++; }
    else if (j < m && (i >= n || t[i * w + j + 1] >= t[(i + 1) * w + j])) { out.push({ kind: "add", text: b[start + j], newNo: start + j + 1 }); j++; }
    else { out.push({ kind: "del", text: a[start + i], oldNo: start + i + 1 }); i++; }
  }
  for (let k = 0; k < a.length - endA; k++) out.push({ kind: "same", text: a[endA + k], oldNo: endA + k + 1, newNo: endB + k + 1 });
  return out;
}

/** Keeps changed lines plus `context` lines around them; gaps become a single "…" marker (null). */
export function withContext(lines: DiffLine[], context = 3): (DiffLine | null)[] {
  const keep = new Array(lines.length).fill(false);
  lines.forEach((l, i) => { if (l.kind !== "same") for (let k = Math.max(0, i - context); k <= Math.min(lines.length - 1, i + context); k++) keep[k] = true; });
  const out: (DiffLine | null)[] = [];
  lines.forEach((l, i) => { if (keep[i]) out.push(l); else if (out.length === 0 || out[out.length - 1] !== null) out.push(null); });
  return out;
}
