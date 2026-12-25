// Listens for "update voice commands" and opens the review window. Mounted once in App; the window itself
// loads only when it opens (it is not part of the start-up files). Also runs "Omnex makes commands by itself"
// as the owner picked (components/voice/autoRunner.ts, loaded only when it runs): when the PC is idle (and at
// once when the Start menu gains an app), once a day, or only when asked.
import { lazy, Suspense, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { VOICE_UPDATE_COMMANDS } from "../lib/voice/learned";

const VoiceCommandsReview = lazy(() => import("./VoiceCommandsReview").then((m) => ({ default: m.VoiceCommandsReview })));

const IDLE_MS = 5 * 60_000;
const EVERY_MS = 6 * 3_600_000;

export function VoiceCommandsReviewHost() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let lastInput = Date.now();
    let apps = -1;
    let busy = false;
    const mark = () => (lastInput = Date.now());
    const go = async (why: "idle" | "daily" | "asked" | "install", only?: Record<string, boolean>) => {
      if (busy) return;
      busy = true;
      try {
        await (await import("./voice/autoRunner")).runAuto(why, only);
      } catch {
        // tried again at the next chance
      } finally {
        busy = false;
      }
    };
    const on = () => {
      setOpen(true);
      // "Update voice commands": the review handles new apps; repeated, failed and chat requests run alongside.
      void go("asked", { installs: false });
    };
    const tick = async () => {
      const { prefs, last } = await (await import("./voice/autoRunner")).autoPrefs();
      const now = Date.now();
      if (prefs.when === "idle") {
        if (prefs.sources.installs) {
          const n = await invoke<number>("voice_apps_count").catch(() => -1);
          if (apps >= 0 && n >= 0 && n !== apps) void go("install", { repeats: false, failures: false, chats: false, installs: true });
          if (n >= 0) apps = n;
        }
        if (now - lastInput > IDLE_MS && now - last > EVERY_MS) void go("idle");
      } else if (prefs.when === "daily") {
        const d = new Date(now);
        const [h, m] = prefs.time.split(":").map(Number);
        const due = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m).getTime();
        if (now >= due && last < due) void go("daily");
      }
    };
    window.addEventListener(VOICE_UPDATE_COMMANDS, on);
    for (const e of ["keydown", "pointerdown", "wheel"]) window.addEventListener(e, mark, { passive: true });
    const t = window.setInterval(() => void tick().catch(() => {}), 120_000);
    return () => {
      window.removeEventListener(VOICE_UPDATE_COMMANDS, on);
      for (const e of ["keydown", "pointerdown", "wheel"]) window.removeEventListener(e, mark);
      window.clearInterval(t);
    };
  }, []);
  return open ? (
    <Suspense fallback={null}>
      <VoiceCommandsReview onClose={() => setOpen(false)} />
    </Suspense>
  ) : null;
}
