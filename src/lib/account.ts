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

export const SYNC_CHANGED = "omnex://sync-changed";
export const SETTINGS_CHANGED = "omnex://settings-changed";

export const account = {
  status: () => invoke<AuthStatus>("auth_status"),
  configure: (url: string, anonKey: string) => invoke<void>("auth_configure", { url, anonKey }),
  signUp: (email: string, password: string) => invoke<"signed_in" | "confirm_email" | "local">("auth_sign_up", { email, password }),
  signIn: (email: string, password: string) => invoke<void>("auth_sign_in", { email, password }),
  resetPassword: (email: string) => invoke<void>("auth_reset_password", { email }),
  google: () => invoke<void>("auth_google"),
  signOut: () => invoke<void>("auth_sign_out"),
  useOffline: (on: boolean) => invoke<void>("auth_use_offline", { on }),
  syncNow: () => invoke<void>("sync_now"),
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
