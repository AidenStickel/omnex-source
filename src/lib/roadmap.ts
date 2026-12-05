// Single source of truth for the release plan; also feeds docs/build-roadmap-pdf.mjs.
import data from "../../docs/roadmap.json";

export interface Release {
  id: string;
  name: string;
  goal: string;
  exit: string;
  status?: string;
  features: (number | string)[];
  tasks?: string[];
}

export const RELEASES = data.releases as Release[];
const FEATURES = data.features as Record<string, string[]>;

/** 5.12: compares versions by number per segment ("5.10" > "5.9"; "5.8.4" > "5.8"). */
export function cmpVersion(a: string, b: string): number {
  const pa = a.split(".").map((x) => parseInt(x, 10) || 0);
  const pb = b.split(".").map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/** 5.12: a release counts as built when roadmap.json says so or a shipped version (changelog) belongs to it. */
export function isBuilt(r: Pick<Release, "id" | "status">, shipped: string[]): boolean {
  return r.status === "built" || shipped.some((v) => v === r.id || (v.startsWith(r.id + ".") && v.split(".").length === r.id.split(".").length + 1));
}

export function featureName(id: number | string): string {
  return FEATURES[String(id)]?.[0] ?? `Feature ${id}`;
}

/** "Name (id)" list for a release. New features (N1…) show without an ID. */
export function plannedFor(releaseId: string): string[] {
  const r = RELEASES.find((x) => x.id === releaseId);
  return (r?.features ?? []).map((id) => (typeof id === "number" ? `${featureName(id)} (${id})` : featureName(id)));
}
