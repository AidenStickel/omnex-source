// 5.7 AI Chat makeover: the right-hand panel, like the Claude app's (owner-approved mockup):
// this chat's settings, how full the context is, usage for this AI, files in the chat and the queue.
// Shown in Simple and Advanced mode; ◧ in the chat header hides it.
import { useEffect, useState } from "react";
import { automation, center, formatTokens, formatUsd, NAVIGATE, type ProviderUsage, type Task } from "../lib/api";
import { usePaneInfo } from "../lib/chatShared";
import { PlanBars, usePlanUsage } from "./PlanUsage";
import { LiveBlock, liveKey, toolOf, useLiveUsage } from "./LiveUsage";

const go = (page: string) => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: page }));

function until(ms: number): string {
  const d = ms - Date.now();
  if (d <= 0) return "any moment";
  const h = Math.floor(Math.ceil(d / 60_000) / 60);
  const m = Math.ceil(d / 60_000) % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}
const kb = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

function Line(props: { k: string; v: React.ReactNode; tone?: string }) {
  return (
    <div className="cs-line">
      <span>{props.k}</span>
      <span className={props.tone ? `tone-${props.tone}` : "muted"}>{props.v}</span>
    </div>
  );
}

export function ChatSidePanel(props: { projectName?: string }) {
  const info = usePaneInfo();
  const [usage, setUsage] = useState<ProviderUsage[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  useEffect(() => {
    const load = () => {
      void center.usageMeter().then((u) => setUsage(Array.isArray(u) ? u : [])).catch(() => {});
      void automation.tasks().then(setTasks).catch(() => {});
    };
    load();
    const t = window.setInterval(load, 30_000);
    return () => window.clearInterval(t);
  }, []);

  const mine = info ? usage.find((u) => u.providerId === info.providerId) : undefined;
  const [plans] = usePlanUsage();
  const plan = info ? plans.find((p) => p.providerId === info.providerId && (p.windows.length || p.note)) : undefined;
  const limited = mine?.limit && mine.limit.resetAt > Date.now();
  const ctx = info?.ctx;
  const pct = ctx ? Math.min(100, Math.round((ctx.est / Math.max(1, ctx.window)) * 100)) : 0;
  // 5.6.11: live tokens and context from Claude Code / Codex for the account in use, every second.
  const live = useLiveUsage().filter((l) => l.available && l.active !== false && (info?.providerId === "claude-cli" || info?.providerId === "codex-cli" ? l.providerId === info.providerId : true));
  const queue = tasks.filter((t) => !["completed", "cancelled"].includes(t.state)).slice(0, 4);

  return (
    <aside className="chat-side cs-panel" aria-label="Chat details">
      <section>
        <div className="cs-title">This chat</div>
        <Line k="AI" v={info?.model || "Not picked yet"} />
        <Line k="Project" v={props.projectName ?? "General"} />
        <Line k="Web research" v={info?.webOn ? "On" : "Off"} tone={info?.webOn ? "ok" : undefined} />
        <Line k="Computer actions" v={info?.actionsOn ? "On" : "Off"} tone={info?.actionsOn ? "warn" : undefined} />
        {info && info.outputTokens > 0 && <Line k="Answers so far" v={`${formatTokens(info.outputTokens)} tokens${info.costUsd ? ` · ${formatUsd(info.costUsd)}` : ""}`} />}
      </section>

      <section>
        <div className="row cs-title-row"><span className="cs-title grow">Context</span><span className="muted small">{ctx ? `${pct}% used` : "after the first message"}</span></div>
        <div className="cs-bar" aria-hidden><i style={{ width: `${Math.max(ctx ? 2 : 0, pct)}%` }} className={pct >= 90 ? "bad" : pct >= 70 ? "warn" : ""} /></div>
        {ctx ? (
          <>
            <Line k="Sent this time" v={`~${formatTokens(ctx.est)} tokens`} />
            <Line k="Model window" v={`${formatTokens(ctx.window)} tokens`} />
            <Line k="Messages included" v={`${ctx.sent}${ctx.dropped ? ` (${ctx.dropped} older left out)` : ""}`} tone={ctx.dropped ? "warn" : undefined} />
            {ctx.summary && <Line k="Summary of older messages" v="included" />}
            {ctx.memories > 0 && <Line k="Project memories" v={String(ctx.memories)} />}
            {ctx.docChunks > 0 && <Line k="Document passages" v={String(ctx.docChunks)} />}
            <Line k="Runs" v={ctx.kind === "cloud" ? "☁ in the cloud" : ctx.kind === "local" ? "⌂ on this PC" : "⚙ test"} />
          </>
        ) : (
          <p className="muted small">Shows how much of the AI's memory this chat uses once you send a message.</p>
        )}
      </section>

      {live.length > 0 && (
        <section className="cs-live">
          <div className="row cs-title-row"><span className="cs-title grow">Live</span><span className="muted small">every second</span></div>
          {live.map((l) => (
            <div key={liveKey(l)}>
              {live.length > 1 && <div className="small muted">{toolOf(l.providerId)}</div>}
              <LiveBlock live={l} />
            </div>
          ))}
        </section>
      )}

      <section>
        <div className="cs-title">Usage</div>
        {plan && <PlanBars usage={plan} compact />}
        {mine ? (
          <>
            <div className="row cs-usage-row"><span className="grow">{mine.label}</span><span className={limited ? "tone-warn" : "tone-ok"}>{limited ? `back in ${until(mine.limit!.resetAt)}` : "available"}</span></div>
            <div className="cs-bar" aria-hidden><i className={limited ? "warn" : ""} style={{ width: limited ? "100%" : `${Math.min(100, Math.max(3, mine.requestsToday * 2))}%` }} /></div>
            <p className="muted small">{mine.requestsToday} requests and {formatTokens(mine.tokensToday)} tokens today{mine.costMonth ? ` · ${formatUsd(mine.costMonth)} this month` : ""}.{limited ? " Automation waits for the reset, or switch AI below the message box." : ""}</p>
          </>
        ) : (
          <p className="muted small">Usage for this AI shows here once you've used it.</p>
        )}
        <button className="link-btn small" onClick={() => go("usage")}>All limits & resets →</button>
      </section>

      <section>
        <div className="cs-title">Files in this chat</div>
        {info?.files.length ? info.files.map((f, i) => <Line key={`${f.name}${i}`} k={`${f.kind === "image" ? "🖼" : "📄"} ${f.name}`} v={kb(f.bytes)} />) : <p className="muted small">Files you attach with ＋ appear here.</p>}
      </section>

      {queue.length > 0 && (
        <section>
          <div className="cs-title">Queue</div>
          {queue.map((t) => <Line key={t.id} k={t.title || t.prompt.slice(0, 40)} v={t.state.replace("_", " ")} />)}
          <button className="link-btn small" onClick={() => go("automation")}>Automation →</button>
        </section>
      )}
    </aside>
  );
}
