import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useProviders } from "../lib/providers";
import { pickerHint } from "../lib/setupHints";
import { isRemovedKey, isSmartPick, SMART_PICK } from "../lib/smartPickKey";

/** 5.9: smart model picker. Speed, price and usage left next to each model (refreshed every minute). */
export interface ModelHint { key: string; tokensPerSec: number | null; avgLatencyMs: number | null; inputPerM: number | null; outputPerM: number | null; usageLeft: number | null; subscription: boolean; local: boolean; best: boolean }
let hintCache: { at: number; list: ModelHint[] } = { at: 0, list: [] };
function useHints(): Map<string, ModelHint> {
  const [list, setList] = useState(hintCache.list);
  useEffect(() => {
    const load = () => {
      if (Date.now() - hintCache.at < 55_000) return setList(hintCache.list);
      invoke<ModelHint[]>("model_hints").then((l) => { hintCache = { at: Date.now(), list: l }; setList(l); }).catch(() => {});
    };
    load();
    const t = window.setInterval(load, 60_000);
    return () => window.clearInterval(t);
  }, []);
  return new Map(list.map((h) => [h.key, h]));
}
const money = (n: number) => (n >= 10 ? n.toFixed(0) : n >= 1 ? n.toFixed(1) : n.toFixed(2));
/** " · 80 tok/s · $3/$15 · 40% left" (only the parts that are known). */
export function hintText(h?: ModelHint): string {
  if (!h) return "";
  const parts: string[] = [];
  if (h.tokensPerSec != null) parts.push(`${Math.round(h.tokensPerSec)} tok/s`);
  if (h.local) parts.push("free");
  else if (h.subscription) parts.push("plan");
  else if (h.inputPerM != null && h.outputPerM != null) parts.push(`${money(h.inputPerM)}/${money(h.outputPerM)}`);
  if (h.usageLeft != null) parts.push(`${Math.round(h.usageLeft)}% left`);
  return parts.length ? ` · ${parts.join(" · ")}` : "";
}

/** 5.8 (N58): quick choices on top: the first available model that fits, subscriptions first. */
const QUICK: { id: string; label: string; re: RegExp }[] = [
  { id: "fast", label: "Fast", re: /haiku|mini|flash|fast|small/i },
  { id: "thinking", label: "Thinking", re: /opus|\bo[34]\b|o[34]-|reason|think|gpt-5(?!.*(mini|nano))/i },
  { id: "code", label: "Best for code", re: /codex|sonnet|coder|code/i },
];
/** 5.9: AIs added in 5.9 show in the picker only once they are set up (key added, server running). */
const OPTIONAL = new Set(["gemini-cli", "groq", "xai", "llamacpp", "jan", "gpt4all", "local-openai"]);
const ORDER = ["claude-cli", "codex-cli", "anthropic", "openai", "gemini", "openrouter"];

/** Value format: "providerId::modelId". */
/** emptyLabel (5.6): adds a first option with an empty value, e.g. "Workflow default", so an unset value never looks like a real model. */
/** quick (5.8): Fast / Thinking / Best for code on top; onQuick tells the caller which one was picked. */
/** smart (2026-12-28): offers Smart pick (local) on top; quick offers it too. */
export function ModelPicker(props: { value: string; onChange: (v: string) => void; disabled?: boolean; emptyLabel?: string; quick?: boolean; smart?: boolean; onQuick?: (id: string) => void }) {
  const { statuses, models, errors } = useProviders();
  const hints = useHints();
  const best = [...hints.values()].find((h) => h.best);
  const [vp, vm] = props.value.split("::");
  const knownValue = statuses.some((p) => p.id === vp && (models.get(p.id) ?? []).some((m) => m.id === vm));
  const ready = [...statuses].filter((p) => p.available && !p.blockedByOffline).sort((a, b) => (ORDER.indexOf(a.id) + 1 || 99) - (ORDER.indexOf(b.id) + 1 || 99));
  const quick = props.quick
    ? QUICK.map((q) => {
        for (const p of ready) {
          const m = (models.get(p.id) ?? []).find((x) => q.re.test(x.id) || q.re.test(x.label));
          if (m) return { ...q, value: `${p.id}::${m.id}`, model: m.label };
        }
        return null;
      }).filter((x): x is NonNullable<typeof x> => !!x)
    : [];

  return (
    <select
      className="select model-picker"
      value={props.value}
      onChange={(e) => {
        const v = e.target.value;
        if (v.startsWith("quick:")) {
          const q = quick.find((x) => `quick:${x.id}` === v);
          if (q) { props.onChange(q.value); props.onQuick?.(q.id); }
          return;
        }
        props.onChange(v);
      }}
      disabled={props.disabled}
      aria-label="Model"
    >
      {props.emptyLabel !== undefined && <option value="">{props.emptyLabel}</option>}
      {/* Smart pick (2026-12-28, lib/smartPick.ts): the quick or the smart local model, picked per message. */}
      {(props.quick || props.smart) && <option value={SMART_PICK}>★ Smart pick (local)</option>}
      {quick.length > 0 && (
        <optgroup label="Quick picks">
          {best && <option value={best.key}>★ Best right now · {best.key.split("::")[1]}{hintText(best)}</option>}
          {quick.map((q) => <option key={q.id} value={`quick:${q.id}`}>{q.label} · {q.model}</option>)}
        </optgroup>
      )}
      {!knownValue && vp && !isSmartPick(props.value) && !isRemovedKey(props.value) && <option value={props.value}>{vm} ({vp})</option>}
      {statuses.filter((p) => p.available || !OPTIONAL.has(p.id) || p.id === vp).map((p) => {
        const list = models.get(p.id);
        const tag = p.kind === "cloud" ? "☁" : "⌂";
        if (!p.available || p.blockedByOffline) {
          return (
            <optgroup key={p.id} label={`${tag} ${p.label}`}>
              <option disabled value="">
                {p.blockedByOffline ? "Blocked: offline mode is on" : pickerHint(p)}
              </option>
            </optgroup>
          );
        }
        return (
          <optgroup key={p.id} label={`${tag} ${p.label}`}>
            {!list && !errors[p.id] && (
              <option disabled value="">
                Loading models…
              </option>
            )}
            {errors[p.id] && (
              <option disabled value="">
                {errors[p.id].slice(0, 80)}
              </option>
            )}
            {list?.length === 0 && (
              <option disabled value="">
                No models installed
              </option>
            )}
            {list?.map((m) => (
              <option key={m.id} value={`${p.id}::${m.id}`}>
                {m.label}
                {m.cloud ? " (cloud-hosted)" : ""}
                {hintText(hints.get(`${p.id}::${m.id}`))}
              </option>
            ))}
          </optgroup>
        );
      })}
    </select>
  );
}
