// In-app updates from GitHub Releases, modeled on NestEgg:
//   check github.com/AidenStickel/Omnex → "Update available" dialog with notes →
//   Download and install (progress) → installer runs → Omnex restarts.
// Tauri's updater verifies each download against the signing public key in
// tauri.conf.json before installing; an unsigned or altered file is refused.
//
// Network use: one request for latest.json on GitHub, then the installer
// download when the user chooses Download and install. Nothing about the user is sent.

import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { windowDownload } from "./useDownloads";

export const UPDATE_REPO = "AidenStickel/Omnex";
export const RELEASES_URL = `https://github.com/${UPDATE_REPO}/releases`;

/** Automatic checks (startup and while open) run at most this often. */
export const CHECK_INTERVAL_MS = 60 * 60 * 1000;

export type { Update };

/**
 * 5.8.4 (N108): Stable checks GitHub's latest release (as before). Beta asks the backend, which
 * also looks at the beta release and offers whichever is newer; the result behaves like an Update.
 */
export async function checkForUpdate(): Promise<Update | null> {
  const channel = await invoke<string>("update_channel_get").catch(() => "stable");
  if (channel !== "beta") return await check({ timeout: 20000 });
  const info = await invoke<{ version: string; currentVersion: string; body: string | null; date: string | null; channel: string } | null>("update_check_channel");
  if (!info) return null;
  const shim = {
    ...info,
    // The backend's update_install_channel reports to Downloads itself.
    tracked: true,
    body: info.channel === "beta" ? `Beta. ${info.body ?? ""}` : info.body ?? undefined,
    async downloadAndInstall(cb?: (e: { event: string; data: { contentLength?: number; chunkLength: number } }) => void) {
      const un = await listen<{ event: string; total?: number; chunk?: number }>("omnex://update-progress", (e) => {
        const d = e.payload;
        cb?.({ event: d.event, data: { contentLength: d.total ?? undefined, chunkLength: d.chunk ?? 0 } });
      });
      try {
        await invoke("update_install_channel");
      } finally {
        un();
      }
    },
  };
  return shim as unknown as Update;
}

export interface DownloadProgress {
  received: number;
  total: number | null;
}

export async function downloadAndInstall(
  update: Update,
  onProgress: (p: DownloadProgress) => void,
  onInstalling: () => void,
): Promise<void> {
  let received = 0;
  let total: number | null = null;
  // Downloads: the Stable updater runs here in the window, so it reports to the tracker itself.
  const dl = (update as { tracked?: boolean }).tracked ? null : windowDownload({ kind: "update", source: "updater", key: update.version, name: `Omnex ${update.version} update` });
  await dl?.begin();
  try {
    await update.downloadAndInstall((e) => {
      if (e.event === "Started") {
        total = e.data.contentLength ?? null;
        onProgress({ received, total });
      } else if (e.event === "Progress") {
        received += e.data.chunkLength;
        dl?.report(received, total);
        onProgress({ received, total });
      } else if (e.event === "Finished") {
        void dl?.end(true);
        onInstalling();
      }
    });
  } catch (e) {
    await dl?.end(false, String(e));
    throw e;
  }
  // On Windows the NSIS installer closes Omnex itself; relaunch covers the rest.
  await relaunch();
}

export function formatMB(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** 4.6.2: plain-language fix for macOS App Translocation (unsigned app opened from Downloads or the .dmg). */
export const MAC_READ_ONLY = "macOS is running Omnex from a temporary read-only copy, so the update can't install. Quit Omnex, drag it into Applications, run this in Terminal: xattr -dr com.apple.quarantine /Applications/Omnex.app — then open Omnex from Applications and update again.";

export function friendlyUpdateError(e: unknown): string {
  const msg = typeof e === "string" ? e : e instanceof Error ? e.message : String(e);
  if (/read-only file system|os error 30|AppTranslocation/i.test(msg)) return MAC_READ_ONLY;
  if (/404|not found|valid release JSON/i.test(msg)) return "No update has been published on GitHub yet.";
  if (/signature/i.test(msg)) return "The update's signature did not verify, so it was not installed.";
  if (/network|dns|connect|timed out|timeout|request/i.test(msg)) return "Couldn't reach GitHub. Check your connection.";
  return msg;
}
