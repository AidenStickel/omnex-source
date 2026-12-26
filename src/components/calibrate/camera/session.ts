// Camera calibration: what this window session captured so far (hand shapes with their labels). The per-item
// self-test and the drills count them before Stop applies them, so later steps build on earlier ones right away.
// Cleared when the window opens.
export interface SessionEx {
  l: string;
  f: number[];
  count: number | null;
}

let list: SessionEx[] = [];
export const sessionExamples = () => list;
export const clearSession = () => void (list = []);
export function addSession(sample: unknown) {
  const v = sample as { k?: string; sign?: string | null; count?: number | null; f?: number[][]; items?: unknown[] } | null;
  if (!v) return;
  if (v.k === "drill") return (v.items ?? []).forEach(addSession);
  if (v.k !== "hand" || !Array.isArray(v.f)) return;
  const l = v.sign ?? `#${v.count}`;
  for (const f of v.f) list.push({ l, f, count: v.count ?? null });
  list = list.slice(-600);
}
