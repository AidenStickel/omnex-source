// Usage and cost (4.9): typed wrappers.

import { invoke } from "@tauri-apps/api/core";

export interface ModelRow {
  providerId: string;
  model: string;
  kind: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  unpriced: number;
}
export interface NamedCost {
  id: string;
  name: string;
  requests: number;
  tokens: number;
  costUsd: number;
}
export interface DayPoint {
  day: string;
  requests: number;
  tokens: number;
  costUsd: number;
}
export interface UsageReport {
  from: number;
  to: number;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  unpriced: number;
  models: ModelRow[];
  projects: NamedCost[];
  conversations: NamedCost[];
  daily: DayPoint[];
  heatmap: number[][];
  forecast: { monthSpentUsd: number; projectedUsd: number; budgetUsd: number | null; overBudget: boolean; daysElapsed: number; daysInMonth: number };
  savings: { localInputTokens: number; localOutputTokens: number; reference: string | null; savedUsd: number };
  subscriptionsMonthlyUsd: number;
}
export interface PriceRow {
  providerId: string;
  model: string;
  inputPerM: number;
  outputPerM: number;
  source: "built-in" | "override" | "openrouter" | "claude";
  checked: string;
  sourceUrl: string;
}
export interface Subscription {
  id: string;
  name: string;
  provider: string;
  monthlyUsd: number;
  renewsDay: number | null;
  active: boolean;
  notes: string;
}
export interface SubscriptionPreset {
  id: string;
  name: string;
  provider: string;
  monthlyUsd: number;
  source: string;
}
export type RangeKind = "month" | "7d" | "30d" | "all";

export const usage = {
  report: (rangeKind: RangeKind) => invoke<UsageReport>("usage_report", { rangeKind }),
  prices: () => invoke<PriceRow[]>("price_catalog"),
  refreshOpenRouter: () => invoke<number>("price_refresh_openrouter"),
  conversationCost: (conversationId: string) => invoke<{ costUsd: number; tokens: number; requests: number }>("conversation_cost", { conversationId }),
  costPreview: (providerId: string, model: string, chars: number) =>
    invoke<{ inputTokens: number; costUsd: number | null; cheaper: [string, string, number] | null }>("cost_preview", { providerId, model, chars }),
  subscriptions: () => invoke<Subscription[]>("subscription_list"),
  saveSubscription: (sub: Subscription) => invoke<Subscription>("subscription_save", { sub }),
  deleteSubscription: (id: string) => invoke<void>("subscription_delete", { id }),
  presets: () => invoke<SubscriptionPreset[]>("subscription_presets"),
  setTaskCap: (taskId: string, capUsd: number | null) => invoke<void>("task_set_cost_cap", { taskId, capUsd }),
  taskCost: (taskId: string) => invoke<[number, number | null]>("task_cost", { taskId }),
  exportCsv: (rangeKind: RangeKind) => invoke<string | null>("usage_export_csv", { rangeKind }),
};

export const usd = (v: number) => (v === 0 ? "$0" : v < 0.01 ? `$${v.toFixed(4)}` : v < 100 ? `$${v.toFixed(2)}` : `$${Math.round(v).toLocaleString()}`);
export const compact = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n));
