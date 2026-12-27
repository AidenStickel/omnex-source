// Argus Mind start-up (after voice control installs the companion phrases): loads the settings (the phrase flags),
// records every voice turn (what was heard, and Argus's replies) in the memory, notes what Argus couldn't do for
// the self-improvement job, and starts the calendar reminders and the overnight improvement check.
import { loadMind } from "./api.ts";
import { CANT } from "./improve.ts";

let booted = false;
let lastHeard = { text: "", at: 0 };

export async function bootMind() {
  if (booted || typeof window === "undefined") return;
  booted = true;
  await loadMind(true).catch(() => null);
  const [{ heardHooks }, { ranHooks }, ops] = await Promise.all([import("../../voice/v3/turnLog"), import("../../voice/registry"), import("./ops.ts")]);
  heardHooks.push((heard, ok) => {
    if (!heard.trim()) return;
    lastHeard = { text: heard, at: Date.now() };
    void ops.recordTurn("you", heard, "voice");
    if (!ok) void import("./buildOps.ts").then((b) => b.noteCant(heard)).catch(() => {});
  });
  ranHooks.push((st, r) => {
    if (!r.say?.trim()) return;
    void ops.recordTurn("argus", r.say, "voice");
    if (CANT.test(r.say) && Date.now() - lastHeard.at < 60_000 && st.action !== "argus_mind") void import("./buildOps.ts").then((b) => b.noteCant(lastHeard.text)).catch(() => {});
  });
  const say = (t: string) => void import("../../companion/chat/say").then((m) => m.voiceCtl()).then((c) => c.speak(t, true)).catch(() => {});
  void import("./inboxOps.ts").then((m) => m.startReminders(say)).catch(() => {});
  void import("./buildOps.ts").then((m) => m.startImprove()).catch(() => {});
}
