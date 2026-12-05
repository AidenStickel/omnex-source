// Accounts and cloud sync (4.6). Typed wrappers around the cloud commands.

import { invoke } from "@tauri-apps/api/core";

export interface SyncStatus {
  state: "off" | "idle" | "syncing" | "error" | "offline" | "";
  lastSyncAt: number;
  pending: number;
  lastError: string | null;
  needsPassphrase: boolean;
  hasVault: boolean;
  vaultUnlocked: boolean;
  live?: boolean;
  /** 5.12: a warning that doesn't stop sync (clock off, files waiting). */
  notice?: string | null;
}

export interface AuthStatus {
  configured: boolean;
  url: string;
  signedIn: boolean;
  email: string | null;
  offlineChosen: boolean;
  /** Signed in with an account stored only on this PC (no server). */
  localAccount: boolean;
  sync: SyncStatus;
}

export interface SavedAccount {
  email: string;
  name: string;
  kind: "cloud" | "local";
  lastUsed: number;
  hasPassword: boolean;
}

export interface Profile {
  email: string | null;
  name: string;
  avatar: string | null;
  kind: "cloud" | "local" | "none";
}

export const PROFILE_CHANGED = "omnex:profile-changed";

/** 5.12 (CORE-23): reads a picked file as a data: URL. The app's CSP allows data: images but not blob:,
 *  so object URLs fail in the installed app. */
export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("Could not read that file."));
    r.readAsDataURL(file);
  });
}

/** Resizes an image file to a square JPEG data URL (for the profile picture). */
export function imageToAvatar(file: File, size = 160): Promise<string> {
  return fileToDataUrl(file).then(
    (url) =>
      new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          const c = document.createElement("canvas");
          c.width = c.height = size;
          const ctx = c.getContext("2d");
          if (!ctx) return reject(new Error("No canvas"));
          const s = Math.min(img.width, img.height);
          ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
          resolve(c.toDataURL("image/jpeg", 0.85));
        };
        img.onerror = () => reject(new Error("That file is not a picture."));
        img.src = url;
      }),
  );
}

export const SYNC_CHANGED = "omnex://sync-changed";
export const SETTINGS_CHANGED = "omnex://settings-changed";

export const account = {
  status: () => invoke<AuthStatus>("auth_status"),
  configure: (url: string, anonKey: string) => invoke<void>("auth_configure", { url, anonKey }),
  signUp: (email: string, password: string) => invoke<"signed_in" | "confirm_email" | "local">("auth_sign_up", { email, password }),
  signIn: (email: string, password: string, remember = false) => invoke<void>("auth_sign_in", { email, password, remember }),
  signInSaved: (email: string) => invoke<void>("auth_sign_in_saved", { email }),
  accounts: () => invoke<SavedAccount[]>("auth_accounts"),
  forgetAccount: (email: string) => invoke<void>("auth_forget_account", { email }),
  profile: () => invoke<Profile>("auth_profile"),
  setProfile: (name: string, avatar: string | null) => invoke<void>("auth_profile_set", { name, avatar }),
  changePassword: (current: string, newPassword: string) => invoke<void>("auth_change_password", { current, newPassword }),
  resetPassword: (email: string) => invoke<void>("auth_reset_password", { email }),
  google: () => invoke<void>("auth_google"),
  signOut: () => invoke<void>("auth_sign_out"),
  useOffline: (on: boolean) => invoke<void>("auth_use_offline", { on }),
  syncNow: () => invoke<void>("sync_now"),
  /** 5.12: pull everything again and re-upload this computer's rows (after a server restore). */
  resync: () => invoke<number>("sync_resync"),
  vaultCreate: (passphrase: string) => invoke<void>("vault_create", { passphrase }),
  vaultUnlock: (passphrase: string) => invoke<number>("vault_unlock", { passphrase }),
};

/** Rough strength for the sync passphrase: 0 weak … 3 strong. */
export function passphraseStrength(p: string): number {
  let s = 0;
  if (p.length >= 8) s++;
  if (p.length >= 14) s++;
  if (/[A-Z]/.test(p) && /[a-z]/.test(p) && (/\d/.test(p) || /[^A-Za-z0-9]/.test(p))) s++;
  if (p.split(/\s+/).filter(Boolean).length >= 3) s = Math.max(s, 2);
  return Math.min(s, 3);
}
