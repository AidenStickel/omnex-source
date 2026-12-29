// Calibration framework: profiles per person (owner's answer 5). Each person calibrates once; their learned
// voice and camera data are kept apart. Switch by saying "it's Sam" or by picking in the calibration window or
// a game; no face recognition. Saved per computer in the setting device.profiles (never synced).
// Keep per-profile data with profileKey(base, id): the owner's profile ("me") keeps the plain key, so nothing
// moves for someone who never adds a profile; others get "<base>@<id>". Pure. Tests: tests/ui/calibrate.test.mjs.

export interface Profile { id: string; name: string; at: number }
export interface ProfileList { v: 1; list: Profile[]; active: string }

export const DEFAULT_PROFILE = "me";
export const PROFILES_KEY = "device.profiles";
export const MAX_PROFILES = 12;

const owner = (): Profile => ({ id: DEFAULT_PROFILE, name: "Me", at: 0 });

export function parseProfiles(raw: string | null | undefined): ProfileList {
  let v: { list?: unknown; active?: unknown } = {};
  try {
    v = JSON.parse(raw || "{}") ?? {};
  } catch {
    v = {};
  }
  const list: Profile[] = [owner()];
  if (Array.isArray(v.list)) {
    for (const p of v.list as Profile[]) {
      if (!p || typeof p.id !== "string" || typeof p.name !== "string" || !/^[a-z0-9-]{1,24}$/.test(p.id)) continue;
      if (p.id === DEFAULT_PROFILE) list[0] = { ...owner(), name: p.name.slice(0, 24) || "Me" };
      else if (!list.some((x) => x.id === p.id) && list.length < MAX_PROFILES) list.push({ id: p.id, name: p.name.slice(0, 24), at: typeof p.at === "number" ? p.at : 0 });
    }
  }
  const active = typeof v.active === "string" && list.some((p) => p.id === v.active) ? v.active : DEFAULT_PROFILE;
  return { v: 1, list, active };
}

export const activeProfile = (pl: ProfileList): string => (pl.list.some((p) => p.id === pl.active) ? pl.active : DEFAULT_PROFILE);
export const profileName = (pl: ProfileList, id = activeProfile(pl)): string => pl.list.find((p) => p.id === id)?.name ?? "Me";

/** The key that keeps `base` for one profile. */
export const profileKey = (base: string, id: string): string => (!id || id === DEFAULT_PROFILE ? base : `${base}@${id}`);

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24);
const cleanName = (name: string) => name.replace(/[^\p{L}\p{N} '-]/gu, "").trim().replace(/\s+/g, " ").slice(0, 24);
const title = (name: string) => name.replace(/(^|\s)\p{Ll}/gu, (c) => c.toUpperCase());

/** Adds a person (or finds them by name). `id` is "" when the name can't be used or the list is full. */
export function addProfile(pl: ProfileList, name: string, now: number): { list: ProfileList; id: string } {
  const n = cleanName(name);
  const id = slug(n);
  if (!id) return { list: pl, id: "" };
  const found = pl.list.find((p) => p.id === id || p.name.toLowerCase() === n.toLowerCase());
  if (found) return { list: pl, id: found.id };
  if (id === DEFAULT_PROFILE || pl.list.length >= MAX_PROFILES) return { list: pl, id: "" };
  return { list: { ...pl, list: [...pl.list, { id, name: title(n), at: now }] }, id };
}

export const setActive = (pl: ProfileList, id: string): ProfileList => (pl.list.some((p) => p.id === id) ? { ...pl, active: id } : pl);

/** Removes a person (never the owner); removing the active one goes back to the owner. */
export function removeProfile(pl: ProfileList, id: string): ProfileList {
  if (id === DEFAULT_PROFILE) return pl;
  const list = pl.list.filter((p) => p.id !== id);
  return { ...pl, list, active: pl.active === id ? DEFAULT_PROFILE : pl.active };
}

/** "it's Sam" / "this is Sam" (known names only, so "it's fine" stays ordinary talk), "it's me" (the owner),
 *  "switch to Sam's profile", "switch profile to Sam", "new profile for Sam" (these may add a person). */
export function parseProfileSwitch(text: string, pl: ProfileList): { id: string; name: string; create: boolean } | null {
  const t = text.toLowerCase().replace(/[’`]/g, "'").replace(/[^\p{L}\p{N}' -]/gu, " ").replace(/\s+/g, " ").trim();
  const known = (name: string) => {
    const n = name.trim();
    if (n === "me" || n === "myself") return pl.list[0];
    return pl.list.find((p) => p.name.toLowerCase() === n || p.id === slug(n)) ?? null;
  };
  const hit = (name: string, mayCreate: boolean) => {
    const k = known(name) ?? (mayCreate ? known(`${name}s`) : null);
    if (k) return { id: k.id, name: k.name, create: false };
    if (!mayCreate) return null;
    const n = title(cleanName(name));
    const id = slug(n);
    return id && id !== DEFAULT_PROFILE ? { id, name: n, create: true } : null;
  };
  let m = t.match(/^(?:it'?s|it is|this is)\s+([\p{L}][\p{L}' -]{0,23}?)(?:\s+(?:here|now|again|talking|speaking))?$/u);
  if (m) return hit(m[1], false);
  m = t.match(/^(?:switch|change)\s+(?:to\s+)?([\p{L}][\p{L} -]{0,23}?)'?s\s+profile$/u) ?? t.match(/^(?:switch|change)\s+(?:the\s+)?profile\s+to\s+([\p{L}][\p{L}' -]{0,23})$/u);
  if (m) return hit(m[1], true);
  m = t.match(/^(?:new|add a|make a)\s+profile\s+(?:for|called|named)\s+([\p{L}][\p{L}' -]{0,23})$/u);
  return m ? hit(m[1], true) : null;
}
