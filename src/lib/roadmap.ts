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

export function featureName(id: number | string): string {
  return FEATURES[String(id)]?.[0] ?? `Feature ${id}`;
}

/** "Name (id)" list for a release. New features (N1…) show without an ID. */
export function plannedFor(releaseId: string): string[] {
  const r = RELEASES.find((x) => x.id === releaseId);
  return (r?.features ?? []).map((id) => (typeof id === "number" ? `${featureName(id)} (${id})` : featureName(id)));
}
