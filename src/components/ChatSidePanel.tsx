// 5.5 (Advanced mode): the chat's right-hand panel. Usage limits and resets,
// today's usage per AI, and the automation queue, refreshed every 30 s.
import { useEffect, useState } from "react";
import { automation, center, formatTokens, NAVIGATE, type ProviderUsage, type Task } from "../lib/api";

const go = (page: string) => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: page }));

function until(ms: number): string {
  const d = ms - Date.now();
  if (d <= 0) return "any moment";
  const h = Math.floor(d / 3_600_000);
  const m = Math.ceil((d % 3_600_000) / 60_000);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export function ChatSidePanel() {
  const [usage, setUsage] = useState<ProviderUsage[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  useEffect(() => {
    const load = () => {
      void center.usageMeter().then(setUsage).catch(() => {});
      void automation.tasks().then(setTasks).catch(() => {});
    };
    load();
    const t = window.setInterval(load, 30_000);
    return () => window.clearInterval(t);
  }, []);
  const limited = usage.filter((u) => u.limit);
  const used = usage.filter((u) => u.requestsToday > 0).sort((a, b) => b.requestsToday - a.requestsToday);
  const queue = tasks.filter((t) => !["completed", "cancelled"].includes(t.state)).slice(0, 6);
  return (
    <aside className="chat-side" aria-label="Chat details">
      <section>
        <div className="chat-side-title">Usage limits</div>
        {limited.length === 0 ? (
          <p className="muted small">Every AI is available.</p>
        ) : (
          limited.map((u) => (
            <div key={u.providerId} className="chat-side-row">
              <span>{u.label}</span>
              <span className="warn-text small">back in {until(u.limit!.resetAt)}</span>
            </div>
          ))
        )}
      </section>
      <section>
        <div className="chat-side-title">Today</div>
        {used.length === 0 ? (
          <p className="muted small">No requests yet today.</p>
        ) : (
          used.slice(0, 6).map((u) => (
            <div key={u.providerId} className="chat-side-row">
              <span>{u.label}</span>
              <span className="muted small">
                {u.requestsToday} req · {formatTokens(u.tokensToday)}
              </span>
            </div>
          ))
        )}
        <button className="link-btn small" onClick={() => go("usage")}>
          Usage & Stats →
        </button>
      </section>
      <section>
        <div className="chat-side-title">Queue</div>
        {queue.length === 0 ? (
          <p className="muted small">No tasks waiting.</p>
        ) : (
          queue.map((t) => (
            <div key={t.id} className="chat-side-row">
              <span className="ellipsis">{t.title || t.prompt}</span>
              <span className="muted small">{t.state.replace("_", " ")}</span>
            </div>
          ))
        )}
        <button className="link-btn small" onClick={() => go("automation")}>
          Automation →
        </button>
      </section>
    </aside>
  );
}
