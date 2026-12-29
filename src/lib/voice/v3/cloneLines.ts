// Justin's set lines, made ahead into the disk cache (src-tauri/src/clone_voice) while his model is loaded and the
// PC is idle, so after the first day almost every set line plays at once with the model unloaded. The list: the
// instant-reply lines, welcome home, time-of-day greetings, styled "Done." lines, the status quip and timer and
// reminder lines, cut into the same pieces the speaker sends. Loaded lazily. Tests: tests/ui/cloneIdle.test.mjs.
import { checkedChunks, speechChunks } from "./prerender.ts";
import { welcomeLine } from "../../argus/talk/welcome.ts";
import { styleAck, statusQuip, timeGreeting } from "../../convo/signature.ts";
import { formatDuration } from "../everyday.ts";
import type { Address } from "../../argus/talk/settings.ts";

/** Timer lengths people set most (seconds). */
const TIMERS = [30, 60, 120, 180, 300, 600, 900, 1200, 1500, 1800, 2700, 3600];

/** Every set line for this form of address, in the pieces the speaker sends (each piece is cached on its own). */
export function setLines(o: { address: Address; name?: string; warm?: readonly string[] }): string[] {
  const a = { address: o.address, name: o.name };
  const whole: string[] = [...(o.warm ?? [])];
  whole.push(welcomeLine(o.address, o.name ?? ""));
  for (const hour of [8, 14, 19, 23]) for (const pick of [0, 0.4, 0.8]) whole.push(timeGreeting(hour, a, pick));
  for (const pick of [0, 0.2, 0.4, 0.6, 0.8]) whole.push(styleAck("Done.", "argus", a, pick), styleAck("Done.", "argus", a, pick, true));
  whole.push(statusQuip(null, a));
  for (const s of TIMERS) whole.push(`${formatDuration(s)} timer is done.`);
  whole.push("Time's up.", "It's time.", "Timer set.", "Reminder set.");
  const out = new Set<string>();
  for (const line of whole) for (const piece of [...checkedChunks(line), ...speechChunks(line)]) if (piece.trim() && piece.length <= 200) out.add(piece.trim());
  return [...out];
}

/** Queues the set lines with the main voice when it is Justin's clone on the clone API (only that is made ahead).
 *  Returns how many lines went to the queue's check, or 0 when the main voice isn't the clone. */
export async function queueSetLines(): Promise<number> {
  const [{ invoke }, { api }, { decodePrefs }, { decodeTalk }, { WARM }] = await Promise.all([
    import("@tauri-apps/api/core"),
    import("../../api"),
    import("../engines"),
    import("../../argus/talk/settings"),
    import("./speaker"),
  ]);
  const raw = await api.settingsAll();
  const p = decodePrefs(raw);
  if (p.speaking !== "server" || !/:8095\/?$/.test(p.serverUrl.trim()) || !/^(clone|char):/i.test(p.serverVoice.trim())) return 0;
  const t = decodeTalk(raw);
  const lines = setLines({ address: t.address, name: t.callName, warm: WARM });
  await invoke("clone_voice", { op: "prerender", req: { url: p.serverUrl, voice: p.serverVoice, speed: p.naturalSpeed, lines } });
  return lines.length;
}
