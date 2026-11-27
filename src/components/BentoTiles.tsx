// Bento Board (#10): live tiles around the chat — active model, tokens over
// 7 days, local runtimes and automation.

import { useEffect, useState } from "react";
import { automation, formatTokens, onAutomationChanged, onConversationsChanged, type AutomationStatus, type Conversation } from "../lib/api";
import { KIND_LABEL, useProviders } from "../lib/providers";
import { ModelPicker } from "./ModelPicker";

export function BentoTiles(props: {
  modelKey: string;
  onModelKey: (k: string) => void;
  conversations: Conversation[];
  activeId: string | null;
  onOpen: (id: string | null) => void;
}) {
  const { statuses, models } = useProviders();
  const [days, setDays] = useState<{ day: string; tokens: number }[]>([]);
  const [auto, setAuto] = useState<AutomationStatus | null>(null);

  useEffect(() => {
    const load = () => {
      automation.usageDaily(14).then(setDays).catch(() => {});
      automation.status().then(setAuto).catch(() => {});
    };
    load();
    const a = onConversationsChanged(load);
    const b = onAutomationChanged(load);
    return () => {
      void a.then((f) => f());
      void b.then((f) => f());
    };
  }, []);

  const [pid, mid] = props.modelKey.split("::");
  const provider = statuses.find((s) => s.id === pid);
  const info = models.get(pid)?.find((m) => m.id === mid);
  const ctx = info?.contextTokens ? (info.contextTokens >= 1_000_000 ? `${info.contextTokens / 1_000_000}M` : `${Math.round(info.contextTokens / 1000)}K`) : null;

  const last7 = days.slice(-7);
  const prev7 = days.slice(0, 7);
  const total = last7.reduce((a, d) => a + d.tokens, 0);
  const prevTotal = prev7.reduce((a, d) => a + d.tokens, 0);
  const delta = prevTotal > 0 ? Math.round(((total - prevTotal) / prevTotal) * 100) : null;
  const max = Math.max(1, ...last7.map((d) => d.tokens));

  const local = statuses.filter((s) => s.kind === "local" || s.id === "ollama" || s.id === "lmstudio");
  const keys = statuses.filter((s) => s.needsKey && s.hasKey).length;
  const queued = auto ? (auto.counts.queued ?? 0) + (auto.counts.ready ?? 0) + (auto.counts.waiting_limit ?? 0) : 0;

  return (
    <>
      <section className="tile tile-model" aria-label="Active model">
        <div className="tile-head">
          <span>Active model</span>
          <span>{provider ? KIND_LABEL[provider.kind] : ""}</span>
        </div>
        <div className="tile-big">{info?.label ?? mid}</div>
        <div className="tile-sub">
          {provider?.label ?? pid}
          {ctx && ` · ${ctx} context`}
        </div>
        <ModelPicker value={props.modelKey} onChange={props.onModelKey} />
      </section>

      <section className="tile tile-tokens" aria-label="Tokens, last 7 days">
        <div className="tile-head">
          <span>Tokens · 7 days</span>
          {delta !== null && <span className={delta >= 0 ? "up" : "down"}>{delta >= 0 ? `+${delta}%` : `${delta}%`}</span>}
        </div>
        <div className="tile-big">{formatTokens(total)}</div>
        <div className="bento-bars" role="img" aria-label={last7.map((d) => `${d.day}: ${d.tokens} tokens`).join(", ")}>
          {last7.map((d, i) => (
            <span
              key={d.day}
              className={i === last7.length - 1 ? "today" : ""}
              style={{ height: `${Math.max(8, (d.tokens / max) * 100)}%` }}
              title={`${d.day}: ${d.tokens.toLocaleString()} tokens`}
            />
          ))}
        </div>
      </section>

      <section className="tile tile-runtimes" aria-label="Local runtimes">
        <div className="tile-head">
          <span>Local runtimes</span>
          <span className="up">● {local.filter((s) => s.available).length} up</span>
        </div>
        {local.map((s) => (
          <div key={s.id} className="tile-row">
            <span>{s.label}</span>
            <span className={s.available ? "up" : "muted"}>{s.available ? `${models.get(s.id)?.length ?? 0} models` : "off"}</span>
          </div>
        ))}
        <div className="tile-row">
          <span>Cloud keys</span>
          <span>{keys} saved</span>
        </div>
      </section>

      <section className="tile tile-auto" aria-label="Automation">
        <div className="tile-head">
          <span>Automation</span>
          <span>{auto?.enabled ? (auto.dryRun ? "dry run" : "on") : "off"}</span>
        </div>
        <div className="tile-big accent-cobalt">{queued}</div>
        <div className="tile-sub">
          task{queued === 1 ? "" : "s"} waiting
          {auto?.counts.running ? ` · ${auto.counts.running} running` : ""}
          {auto?.counts.completed ? ` · ${auto.counts.completed} done` : ""}
        </div>
      </section>
    </>
  );
}
