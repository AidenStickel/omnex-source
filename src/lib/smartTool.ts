// Text tools (translate or rewrite a selection), summaries and other one-shot calls need a real model. In a chat
// still on Smart pick (nothing sent yet) the key is "smart::local", which no AI answers, so it is resolved here first:
// the quick or smart local model for this text (rule: smartPick.ts). When no local model is found the key goes as is
// and the app side runs it on the Argus → Mind quick model (providers::resolve_smart).
import { isSmartPick, liveKey } from "./smartPickKey.ts";

export interface ToolModel { providerId: string; model: string }
type Resolve = (key: string, text: string) => Promise<ToolModel | null>;

const runtime: Resolve = async (key, text) => (await import("./smartPickRt.ts")).resolveModel(key, text);

/** The provider and model a one-shot call on `text` uses. */
export async function toolModel(providerId: string, model: string, text: string, resolve: Resolve = runtime): Promise<ToolModel> {
  const key = liveKey(`${providerId}::${model}`);
  const [p, ...rest] = key.split("::");
  if (!isSmartPick(key)) return { providerId: p, model: rest.join("::") };
  const r = await resolve(key, text).catch(() => null);
  return r ? { providerId: r.providerId, model: r.model } : { providerId: p, model: rest.join("::") };
}
