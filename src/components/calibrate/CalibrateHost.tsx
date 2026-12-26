// Calibration host (mounted once in the app shell): opens the calibration window when a Calibrate button or the
// voice command "calibrate my voice" asks (CALIBRATE_OPEN), and, only with the "when it would help" reminder
// setting, checks once a few minutes after start whether a calibration would help (remindCheck.ts).
import { lazy, Suspense, useEffect, useState } from "react";
import { api } from "../../lib/api";
import { CALIBRATE_OPEN, REMIND_KEY } from "../../lib/calibrate/events";

const CalibrateDialog = lazy(() => import("./CalibrateDialog"));

export function CalibrateHost() {
  const [open, setOpen] = useState<{ tool: string; only?: string[] } | null>(null);
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ tool?: string; only?: string[] }>).detail ?? {};
      setOpen({ tool: d.tool || "voice", only: d.only });
    };
    window.addEventListener(CALIBRATE_OPEN, on);
    const t = window.setTimeout(() => {
      void api.settingsAll().then(async (raw) => {
        if (raw[REMIND_KEY] === "help") await (await import("./remindCheck")).checkReminders();
      }).catch(() => {});
    }, 180_000);
    return () => {
      window.removeEventListener(CALIBRATE_OPEN, on);
      window.clearTimeout(t);
    };
  }, []);
  if (!open) return null;
  return (
    <Suspense fallback={null}>
      <CalibrateDialog key={`${open.tool}:${open.only?.join(",") ?? ""}`} tool={open.tool} only={open.only} onClose={() => setOpen(null)} />
    </Suspense>
  );
}
