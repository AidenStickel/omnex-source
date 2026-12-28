// Smart pick at run time (rule: smartPick.ts): the installed local chat models, and the model one message goes to.
// Loaded on demand (the Home ask box and a chat's first Smart pick send), so it adds nothing to start-up.
import { api, type ModelInfo, type ProviderStatus } from "./api";
import { isEmbeddingModel, loadModels, refreshProviders } from "./providers";
import { decodeMind } from "./argus/mind/settings";
import { smartModel, smartRoute, type SmartRoute } from "./smartPick";
import { SMART_PICK } from "./smartPickKey";

const chatModels = async (p: ProviderStatus, refresh: boolean) =>
  (await loadModels(p.id, refresh).catch(() => [] as ModelInfo[])).filter((m) => !m.cloud && !isEmbeddingModel(m.id)).map((m) => `${p.id}::${m.id}`);

/** Every chat model on this PC's running local AIs ("provider::model"). */
export async function localModels(refresh = false): Promise<string[]> {
  const list = await refreshProviders().catch(() => [] as ProviderStatus[]);
  const out: string[] = [];
  for (const p of list.filter((s) => s.kind === "local" && s.available && !s.blockedByOffline)) out.push(...(await chatModels(p, refresh)));
  return out;
}

/** With no local model: the first model of any AI that is set up (never the test AI). */
async function anyModel(): Promise<string | null> {
  const list = await refreshProviders().catch(() => [] as ProviderStatus[]);
  for (const p of list.filter((s) => s.kind !== "mock" && s.kind !== "local" && s.available && !s.blockedByOffline)) {
    const m = (await loadModels(p.id).catch(() => [] as ModelInfo[])).find((x) => !isEmbeddingModel(x.id));
    if (m) return `${p.id}::${m.id}`;
  }
  return null;
}

export interface SmartChoice { providerId: string; model: string; route: SmartRoute; reason: string; local: boolean }

/** The model for one message. `key` is Smart pick or a model the user chose; null when no AI is set up at all. */
export async function resolveModel(key: string, text: string, attachments = 0): Promise<SmartChoice | null> {
  const { route, reason } = smartRoute(text, attachments);
  let pick: string | null = key;
  let local = true;
  if (key === SMART_PICK) {
    const mind = decodeMind(await api.settingsAll().catch(() => ({}) as Record<string, string>));
    pick = smartModel(route, await localModels(), mind.quickModel, mind.localModel);
    if (!pick) (pick = await anyModel()), (local = false);
  }
  if (!pick) return null;
  const [providerId, ...rest] = pick.split("::");
  return { providerId, model: rest.join("::"), route, reason, local };
}
