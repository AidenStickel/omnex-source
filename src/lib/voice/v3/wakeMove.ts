// The one-time wake phrase move (owner, 2026-12-28): "Hey Pal" becomes "Hey Argus" ("Argus" alone wakes it too).
// Pure; fastBoot.ts writes it through the app's own settings call. Tests: tests/ui/fastBrainCommands.test.mjs.
export const WAKE_KEY = "device.voice.wakePhrase";
export const WAKE_MIGRATED_KEY = "device.voice.wakeMigrated";
export const OLD_WAKE = "Hey Pal";
export const NEW_WAKE = "Hey Argus";

/** The settings to write once: "Hey Pal" becomes "Hey Argus"; the marker means it never happens again. Pure. */
export function wakeMigration(raw: Record<string, string>): Record<string, string> | null {
  if (raw[WAKE_MIGRATED_KEY] === "1") return null;
  const now = (raw[WAKE_KEY] ?? "").trim().toLowerCase().replace(/[^a-z ]/g, "");
  return now === OLD_WAKE.toLowerCase() ? { [WAKE_KEY]: NEW_WAKE, [WAKE_MIGRATED_KEY]: "1" } : { [WAKE_MIGRATED_KEY]: "1" };
}
