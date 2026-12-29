// Camera page tabs (Part 6: fewer, clearer tabs with Gestures as its own). Old tab names that arrive by voice or a
// link still open the right place. Pure: tests/ui/cameraGestureManager.test.mjs.

export const CAMERA_TABS = [
  ["live", "Live"],
  ["gestures", "Gestures"],
  ["face", "Face & body"],
  ["games", "Games"],
  ["media", "Scan & record"],
  ["settings", "Settings"],
] as const;
export type CameraTab = (typeof CAMERA_TABS)[number][0];

export const MEDIA_TABS = [
  ["scan", "Scan"],
  ["record", "Record"],
  ["call", "Call"],
] as const;
export type MediaTab = (typeof MEDIA_TABS)[number][0];

/** Where a tab name goes: a top tab, and maybe a Scan & record or Settings sub-tab ("settings:privacy"), or the
 *  Gestures hub on Live ("hub:practice:thumbsUp", "hub:guide"). */
export function cameraTabFor(name: string): { tab: CameraTab; media?: MediaTab; settings?: string; hub?: string } | null {
  const [top, sub] = name.split(":");
  if (top === "hub") return { tab: "live", hub: name.slice(4) || "guide" };
  if (top === "ask" || top === "show") return { tab: "live" };
  if (top === "moves" || top === "face") return { tab: "face" };
  if (top === "mouse") return { tab: "gestures" };
  if (top === "people") return { tab: "settings", settings: "privacy" };
  if (top === "scan" || top === "record" || top === "call") return { tab: "media", media: top };
  if (top === "settings") return sub ? { tab: "settings", settings: sub } : { tab: "settings" };
  if (CAMERA_TABS.some(([id]) => id === top)) return { tab: top as CameraTab };
  return null;
}
