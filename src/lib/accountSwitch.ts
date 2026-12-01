// 5.6.11: every Claude / ChatGPT account switch goes through here, so the workspace switcher, the plan
// meters and the live token tracker all jump to the new account at once (owner: "it automatically
// switches to your new workplace for that account, refreshing your usage meter").
import { invoke } from "@tauri-apps/api/core";
import { clearModelCache, refreshProviders } from "./providers";

export const AI_ACCOUNT_SWITCHED = "omnex:ai-account-switched";
export interface AiAccountSwitched { provider: string; id: string | null; label?: string }

/** Makes `id` (null = this computer's own sign-in) the account in use for `provider`. */
export async function switchAiAccount(provider: string, id: string | null, label?: string): Promise<void> {
  await invoke("connection_account_select", { provider, id });
  clearModelCache();
  await refreshProviders().catch(() => {});
  window.dispatchEvent(new CustomEvent<AiAccountSwitched>(AI_ACCOUNT_SWITCHED, { detail: { provider, id, label } }));
}

/** Runs `fn` whenever an account switch happens anywhere in the app. */
export function onAiAccountSwitched(fn: (d: AiAccountSwitched) => void): () => void {
  const h = (e: Event) => fn((e as CustomEvent<AiAccountSwitched>).detail);
  window.addEventListener(AI_ACCOUNT_SWITCHED, h);
  return () => window.removeEventListener(AI_ACCOUNT_SWITCHED, h);
}
