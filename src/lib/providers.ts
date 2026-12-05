// Shared provider/model state for pickers. Statuses refresh on demand;
// model lists are cached per provider for the session.

import { useCallback, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { api, errorText, OFFLINE_CHANGED, type ModelInfo, type ProviderStatus } from "./api";

let statusCache: ProviderStatus[] | null = null;
const modelCache = new Map<string, ModelInfo[]>();
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((l) => l());
}

export async function refreshProviders(): Promise<ProviderStatus[]> {
  statusCache = await api.providerStatusList();
  notify();
  return statusCache;
}

export async function loadModels(providerId: string, refresh = false): Promise<ModelInfo[]> {
  if (!refresh && modelCache.has(providerId)) return modelCache.get(providerId)!;
  const models = await api.providerModels(providerId, refresh);
  modelCache.set(providerId, models);
  notify();
  return models;
}

export function cachedModels(providerId: string): ModelInfo[] | undefined {
  return modelCache.get(providerId);
}

export function clearModelCache(providerId?: string) {
  if (providerId) modelCache.delete(providerId);
  else modelCache.clear();
  notify();
}

/** Provider statuses plus models of every available provider. */
export function useProviders() {
  const [, setTick] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    const l = () => setTick((t) => t + 1);
    listeners.add(l);
    if (!statusCache) void refreshProviders().catch(() => {});
    const un = listen(OFFLINE_CHANGED, () => void refreshProviders().catch(() => {}));
    return () => {
      listeners.delete(l);
      void un.then((f) => f());
    };
  }, []);

  useEffect(() => {
    for (const p of statusCache ?? []) {
      if (p.available && !modelCache.has(p.id) && !errors[p.id]) {
        loadModels(p.id).catch((e) => setErrors((x) => ({ ...x, [p.id]: errorText(e) })));
      }
    }
  });

  const refresh = useCallback(async () => {
    setErrors({});
    clearModelCache();
    await refreshProviders();
  }, []);

  return { statuses: statusCache ?? [], models: modelCache, errors, refresh };
}

export const KIND_LABEL: Record<string, string> = { mock: "Test", local: "Local", cloud: "Cloud" };

/** 5.12 (CHAT-32): embedding and reranker models can't chat (pure). */
export function isEmbeddingModel(id: string): boolean {
  return /embed|minilm|\bbge\b|bge-|e5-|gte-|rerank|nomic-bert/i.test(id);
}

/** 5.9 (N91): the first local model that is running (for messages the privacy firewall flags).
 *  5.12 (CHAT-32): statuses are checked again (a server may have stopped) and only chat models count. */
export async function firstLocalModel(): Promise<{ providerId: string; model: string } | null> {
  const list = await refreshProviders().catch(() => statusCache ?? ([] as ProviderStatus[]));
  for (const p of list.filter((s) => s.kind === "local" && s.available)) {
    const models = await loadModels(p.id, true).catch(() => [] as ModelInfo[]);
    const m = models.find((x) => !x.cloud && !isEmbeddingModel(x.id));
    if (m) return { providerId: p.id, model: m.id };
  }
  return null;
}
