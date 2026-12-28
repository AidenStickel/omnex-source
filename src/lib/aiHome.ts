// AI hub (Pill Tabs phase 2, P2-D): the example's one-press "Best models for this PC" hero, the "Your models"
// table and the "Who answers" panel, from what the Local AI Center already reads. Pure functions (tests import them).
import type { FeatureKey, Run } from "./onepress/types.ts";

export const FLOW = ["Detect this PC", "Find the best models", "Estimate the fit", "Real speed test", "Set up every feature"];

export const FEATURE_LABEL: Record<FeatureKey, string> = {
  quick: "Quick brain", smart: "Smart brain", coding: "Coding", hearing: "Hearing", voice: "Speaking voice",
  vision: "Vision", embed: "Memory search", image: "Image generation", knowledge: "Offline knowledge",
};

/** How many of the five one-press steps are done: none before a first run, all after a finished one. */
export function flowAt(run: Run | null | undefined): number {
  if (!run) return 0;
  if (run.status === "done" || run.status === "partly") return FLOW.length;
  if (run.status === "failed") return 0;
  const total = run.steps.length || 1;
  const done = run.steps.filter((s) => s.status !== "waiting" && s.status !== "working").length;
  return run.tests.length ? 4 : 2 + Math.min(1, Math.floor((done / total) * 2));
}

type ModelIn = { id: string; label: string; bytes: number; parameters: string; quantization: string; instances: string[]; gpuBytes: number | null; modelType: string };

export interface ModelRow { id: string; name: string; where: string; job: string; speed: string; logic: string; loaded: boolean }

const gb = (n: number) => `${(n / 1024 ** 3).toFixed(1)} GB`;
const same = (a: string, b: string) => {
  const x = a.toLowerCase().replace(/[\s:_-]+/g, ""), y = b.toLowerCase().replace(/[\s:_-]+/g, "");
  return !!x && !!y && (x === y || x.includes(y) || y.includes(x));
};

/** The downloaded models with the job one-press gave each and its last speed and logic test. */
export function modelRows(models: ModelIn[], run: Run | null | undefined): ModelRow[] {
  return models.map((m) => {
    const jobs = (run?.steps ?? []).filter((s) => s.feature && (same(s.model, m.label) || same(s.model, m.id))).map((s) => FEATURE_LABEL[s.feature as FeatureKey]);
    const t = (run?.tests ?? []).find((x) => same(x.model, m.id) || same(x.model, m.label));
    const where = [m.bytes ? gb(m.bytes) : "", m.parameters, m.instances.length ? (m.gpuBytes ? "loaded on the GPU" : "loaded") : "on disk"].filter(Boolean).join(" · ");
    return {
      id: m.id, name: m.label, where, loaded: m.instances.length > 0,
      job: [...new Set(jobs)].join(", ") || (m.modelType === "llm" ? "—" : m.modelType === "embedding" ? "Memory search" : m.modelType),
      speed: t && !t.error ? `${t.tokS.toFixed(t.tokS < 20 ? 1 : 0)} tok/s` : "—",
      logic: t && !t.error && t.total ? `${t.logic}/${t.total}` : "—",
    };
  });
}

type UsageIn = { kind: string; tokensMonth: number };

/** Share of this month's tokens answered on this PC (null when nothing ran yet). */
export function localShare(meter: UsageIn[]): number | null {
  const total = meter.reduce((n, u) => n + u.tokensMonth, 0);
  if (!total) return null;
  return Math.round((meter.filter((u) => u.kind === "local").reduce((n, u) => n + u.tokensMonth, 0) / total) * 100);
}

type ProviderIn = { id: string; label: string; kind: string; available: boolean; detail: string; needsKey: boolean; hasKey: boolean };
type ProviderUse = { providerId: string; requestsMonth: number; tokensMonth: number };

export interface CloudRow { id: string; name: string; line: string; ready: boolean; pct: number }

/** The cloud AIs with their state and their share of this month's cloud tokens. */
export function cloudRows(providers: ProviderIn[], meter: ProviderUse[]): CloudRow[] {
  const cloud = providers.filter((p) => p.kind === "cloud");
  const use = (id: string) => meter.find((u) => u.providerId === id);
  const total = cloud.reduce((n, p) => n + (use(p.id)?.tokensMonth ?? 0), 0);
  return cloud
    .map((p) => {
      const u = use(p.id);
      const ready = p.available && (!p.needsKey || p.hasKey);
      return { id: p.id, name: p.label, ready, line: `${ready ? "Ready" : p.detail || "Not set up"}${u?.requestsMonth ? ` · ${u.requestsMonth} this month` : ""}`, pct: total ? Math.round(((u?.tokensMonth ?? 0) / total) * 100) : 0 };
    })
    .sort((a, b) => Number(b.ready) - Number(a.ready) || b.pct - a.pct);
}
