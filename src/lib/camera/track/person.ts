// Camera calibration: profiles per person (owner's answer 5). Each person's learned camera data (the tracking
// profile, the networks and their history) lives under its own key: the owner ("me") keeps the plain key, so nothing
// moves for someone who never adds a profile; others get "<key>@<id>" (the calibration framework's rule). No face
// recognition: "it's Sam" or picking Sam switches. Pure: tests/ui/cameraCalib.test.mjs.

export const OWNER = "me";

/** A usable profile id ("me" for anything else). */
export const cleanPerson = (id: unknown): string => (typeof id === "string" && /^[a-z0-9-]{1,24}$/.test(id) ? id : OWNER);

/** The key that keeps `base` for a person. */
export function personKey(base: string, id: string): string {
  const c = cleanPerson(id);
  return c === OWNER ? base : `${base}@${c}`;
}
