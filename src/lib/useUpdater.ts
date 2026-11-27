import { useCallback, useEffect, useRef, useState } from "react";
import { useSettings } from "./settings";
import {
  CHECK_INTERVAL_MS,
  checkForUpdate,
  downloadAndInstall,
  friendlyUpdateError,
  type DownloadProgress,
  type Update,
} from "./updater";

export type UpdatePhase = "idle" | "checking" | "available" | "none" | "downloading" | "installing" | "error";

export interface UpdaterState {
  phase: UpdatePhase;
  update: Update | null;
  message: string | null;
  progress: DownloadProgress | null;
  dialogOpen: boolean;
  openDialog: () => void;
  checkNow: () => Promise<void>;
  install: () => Promise<void>;
  skip: () => Promise<void>;
  later: () => void;
}

/**
 * Owns update state for the main window (NestEgg behavior):
 * - automatic check at startup and every hour while open, unless turned off;
 * - an automatic find opens the dialog once per version; "Skip this version" silences it;
 * - a manual check always reports the result.
 */
export function useUpdater(enabled: boolean): UpdaterState {
  const { settings, loaded, set } = useSettings();
  const [phase, setPhase] = useState<UpdatePhase>("idle");
  const [update, setUpdate] = useState<Update | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [progress, setProgress] = useState<DownloadProgress | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const announced = useRef<string | null>(null);
  const skipRef = useRef(settings.updateSkipVersion);
  skipRef.current = settings.updateSkipVersion;
  const busy = useRef(false);

  const run = useCallback(
    async (manual: boolean) => {
      if (busy.current) return;
      busy.current = true;
      if (manual) setPhase("checking");
      setMessage(null);
      try {
        const u = await checkForUpdate();
        await set("updateLastCheck", Date.now());
        if (u && (manual || u.version !== skipRef.current)) {
          setUpdate(u);
          setPhase("available");
          if (manual || announced.current !== u.version) {
            announced.current = u.version;
            setDialogOpen(true);
          }
        } else {
          setUpdate(null);
          setPhase(manual ? "none" : "idle");
          if (manual) setMessage("You're on the latest version.");
        }
      } catch (e) {
        if (manual) {
          setPhase("error");
          setMessage(friendlyUpdateError(e));
        }
      } finally {
        busy.current = false;
      }
    },
    [set],
  );

  // Startup check (throttled) plus an hourly check while Omnex stays open.
  const autoOn = enabled && loaded && settings.updateAutoCheck;
  const lastCheck = useRef(settings.updateLastCheck);
  lastCheck.current = settings.updateLastCheck;
  useEffect(() => {
    if (!autoOn) return;
    if (Date.now() - lastCheck.current >= CHECK_INTERVAL_MS) void run(false);
    const t = window.setInterval(() => void run(false), CHECK_INTERVAL_MS);
    return () => window.clearInterval(t);
  }, [autoOn, run]);

  const install = useCallback(async () => {
    if (!update) return;
    setDialogOpen(true);
    setPhase("downloading");
    setProgress({ received: 0, total: null });
    try {
      await downloadAndInstall(update, setProgress, () => setPhase("installing"));
    } catch (e) {
      setPhase("error");
      setMessage(friendlyUpdateError(e));
    }
  }, [update]);

  const skip = useCallback(async () => {
    if (update) await set("updateSkipVersion", update.version);
    setUpdate(null);
    setDialogOpen(false);
    setPhase("idle");
  }, [update, set]);

  return {
    phase,
    update,
    message,
    progress,
    dialogOpen,
    openDialog: () => setDialogOpen(true),
    checkNow: () => run(true),
    install,
    skip,
    later: () => {
      setDialogOpen(false);
      if (phase === "error") setPhase(update ? "available" : "idle");
    },
  };
}
