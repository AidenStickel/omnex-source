// Typed wrappers for the 4.9 Multi-AI commands (kept apart from api.ts so the
// release merges cleanly).

import { Channel, invoke } from "@tauri-apps/api/core";
import type { ProviderKind } from "./api";

export interface Target {
  providerId: string;
  model: string;
}

export type MultiMode = "compare" | "blind" | "debate" | "consensus" | "review" | "structured" | "chunked";

export interface MultiRequest {
  runId?: string;
  mode: MultiMode;
  prompt: string;
  targets: Target[];
  judge?: Target | null;
  rounds?: number;
  reviewPrompt?: string;
  schema?: string;
  longInput?: string;
  personaId?: string | null;
  conversationId?: string | null;
  allowSensitive?: boolean;
  useFallback?: boolean;
  confirmedCloud?: boolean;
}

export interface Step {
  index: number;
  role: "answer" | "debate" | "judge" | "merge" | "review" | "structured" | "chunk";
  label: string;
  round: number | null;
  providerId: string;
  model: string;
  text: string;
  error: string | null;
  latencyMs: number;
  inputTokens: number | null;
  outputTokens: number | null;
  costUsd: number | null;
  runId: string | null;
  note: string | null;
}

export interface MultiResult {
  runId: string;
  steps: Step[];
  totalCostUsd: number;
  finalText: string | null;
}

export interface EstRow {
  providerId: string;
  model: string;
  kind: ProviderKind | null;
  calls: number;
  estInputTokens: number;
  estOutputTokens: number;
  estCostUsd: number | null;
  priceKnown: boolean;
  contextTokens: number;
  fits: boolean;
  blocked: string | null;
  needsConfirm: boolean;
}

export interface Estimate {
  rows: EstRow[];
  calls: number;
  totalEstCostUsd: number;
  unpricedCalls: number;
  budget: { limitUsd: number | null; spentUsd: number; unpricedRequests: number; monthStart: number };
  overBudget: boolean;
  needsConsent: boolean;
  localFirst: boolean;
  cheapest: { providerId: string; model: string; estCostUsd: number | null; reason: string } | null;
  chunks: number | null;
}

export interface RouteChoice {
  providerId: string;
  model: string;
  kind: ProviderKind;
  reason: string;
  rule: string | null;
  needsConfirm: boolean;
  estCostUsd: number | null;
}

export interface Candidate {
  providerId: string;
  providerLabel: string;
  model: string;
  kind: ProviderKind;
  contextTokens: number;
  price: { inputPerM: number; outputPerM: number } | null;
  available: boolean;
}

export interface FallbackTarget {
  providerId: string;
  model: string;
  note: string;
}

export interface Persona {
  id: string;
  name: string;
  prompt: string;
  updatedAt: number;
}

export interface Score {
  providerId: string;
  model: string;
  runs: number;
  errors: number;
  errorRate: number;
  avgLatencyMs: number;
  avgOutputTokens: number;
  totalCostUsd: number;
  ups: number;
  downs: number;
  blindWins: number;
  blindLosses: number;
  score: number;
}

export interface Card {
  providerId: string;
  providerLabel: string;
  model: string;
  kind: ProviderKind;
  contextTokens: number;
  contextSource: "provider" | "default";
  vision: boolean | null;
  tools: boolean | null;
  inputPerM: number | null;
  outputPerM: number | null;
  subscription: boolean;
  available: boolean;
}

export interface Preset {
  id: string;
  label: string;
  providerId: string;
  baseUrl: string;
  models: string[];
  keyUrl: string;
  note: string;
}

export interface Rule {
  name: string;
  keywords: string[];
  target: string;
  enabled: boolean;
}

export interface Improved {
  text: string;
  providerId: string;
  model: string;
  note: string | null;
}

/** Setting keys used by the Multi-AI features. */
export const MULTI_KEYS = {
  rules: "router.rules",
  fallbackOrder: "fallback.order",
  fallbackEnabled: "fallback.enabled",
  fallbackCrossKind: "fallback.crossKind",
  localFirst: "localFirst.enabled",
  autoModel: "router.autoInChat",
} as const;

export const multi = {
  estimate: (request: MultiRequest) => invoke<Estimate>("multi_estimate", { request }),
  run: (request: MultiRequest, onStep: (s: Step) => void) => {
    const ch = new Channel<Step>();
    ch.onmessage = onStep;
    return invoke<MultiResult>("multi_run", { request, onEvent: ch });
  },
  cancel: (runId: string) => invoke<boolean>("multi_cancel", { runId }),
  improve: (text: string, providerId?: string | null, model?: string | null) =>
    invoke<Improved>("prompt_improve", { text, providerId: providerId ?? null, model: model ?? null }),

  routerPick: (prompt: string, conversationId: string | null) => invoke<RouteChoice>("router_pick", { prompt, conversationId }),
  candidates: () => invoke<Candidate[]>("router_candidates"),
  fallbackNext: (providerId: string, model: string, conversationId: string | null, error: string, tried: string[] = []) =>
    invoke<FallbackTarget | null>("fallback_next", { providerId, model, conversationId, error, tried }),

  personas: () => invoke<Persona[]>("persona_list"),
  personaSave: (id: string | null, name: string, prompt: string) => invoke<Persona>("persona_save", { id, name, prompt }),
  personaDelete: (id: string) => invoke<void>("persona_delete", { id }),
  personaStarters: () => invoke<Persona[]>("persona_add_starters"),
  personaAssign: (target: "conversation" | "project", targetId: string, personaId: string | null) =>
    invoke<void>("persona_assign", { target, targetId, personaId }),
  personaAssigned: (target: "conversation" | "project", targetId: string) =>
    invoke<string | null>("persona_assigned", { target, targetId }),

  vote: (runId: string, vote: number) => invoke<void>("score_vote", { runId, vote }),
  blindVote: (winnerRunId: string, otherRunIds: string[]) => invoke<void>("score_blind_vote", { winnerRunId, otherRunIds }),
  votes: (runIds: string[]) => invoke<Record<string, number>>("score_votes", { runIds }),
  leaderboard: (days = 0) => invoke<Score[]>("score_leaderboard", { days }),

  cards: () => invoke<Card[]>("model_cards"),
  presets: () => invoke<Preset[]>("preset_list"),
  presetApply: (id: string, prices: { model: string; inputPerM: number; outputPerM: number }[]) =>
    invoke<{ providerId: string; needsKey: boolean; hasKey: boolean; pricesSaved: number }>("preset_apply", { id, prices }),
};

export function targetKey(t: Target) {
  return `${t.providerId}::${t.model}`;
}

export function parseKey(k: string): Target | null {
  const i = k.indexOf("::");
  if (i <= 0 || i >= k.length - 2) return null;
  return { providerId: k.slice(0, i), model: k.slice(i + 2) };
}

export function parseJsonSetting<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
