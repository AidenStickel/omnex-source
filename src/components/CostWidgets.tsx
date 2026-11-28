// 4.9 cost widgets: per-conversation cost (94), live pre-send preview (F52)
// and per-task cost cap (F53).

import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { usage, usd } from "../lib/usage";

/** "$0.42 · 12 requests" for a conversation; refreshes after each reply. */
export function ConversationCost({ conversationId, busy }: { conversationId: string | null; busy: boolean }) {
  const [c, setC] = useState<{ costUsd: number; requests: number } | null>(null);
  useEffect(() => {
    if (!conversationId || busy) return;
    usage.conversationCost(conversationId).then(setC).catch(() => setC(null));
  }, [conversationId, busy]);
  if (!c || c.requests === 0) return null;
  return (
    <span className="cost-chip" title={`This chat has cost ${usd(c.costUsd)} over ${c.requests} requests (API prices; subscription chats count toward your plan instead).`}>
      {usd(c.costUsd)}
    </span>
  );
}

/** Estimate before sending a long prompt to a cloud model, with a cheaper suggestion. */
export function CostPreview({ providerId, model, chars }: { providerId: string; model: string; chars: number }) {
  const [p, setP] = useState<{ costUsd: number | null; cheaper: [string, string, number] | null } | null>(null);
  useEffect(() => {
    if (chars < 2000 || !providerId || !model) return setP(null);
    const t = window.setTimeout(() => {
      usage.costPreview(providerId, model, chars).then(setP).catch(() => setP(null));
    }, 400);
    return () => window.clearTimeout(t);
  }, [providerId, model, chars]);
  if (!p || p.costUsd === null || p.costUsd < 0.005) return null;
  return (
    <div className="cost-preview" role="status">
      This message will cost about <strong>{usd(p.costUsd)}</strong>
      {p.cheaper && (
        <>
          {" "}
          · <span title="Same provider, same length">{p.cheaper[1]} would cost about {usd(p.cheaper[2])}</span>
        </>
      )}
    </div>
  );
}

/** Max spend for an automation task; it pauses for approval when a send would exceed it. */
export function TaskCostCap({ taskId }: { taskId: string }) {
  const [spent, setSpent] = useState(0);
  const [cap, setCap] = useState<string>("");
  const [msg, setMsg] = useState<string | null>(null);
  const load = () =>
    usage
      .taskCost(taskId)
      .then(([s, c]) => {
        setSpent(s);
        setCap(c === null ? "" : String(c));
      })
      .catch(() => {});
  useEffect(() => {
    void load();
    const un = listen("omnex://automation-changed", () => void load());
    return () => {
      void un.then((f) => f());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskId]);
  return (
    <div className="row small task-cap">
      <span>
        Spent so far: <strong>{usd(spent)}</strong>
      </span>
      <label className="row">
        Cost cap $
        <input
          className="input narrow"
          type="number"
          min={0}
          step="0.10"
          placeholder="none"
          value={cap}
          onChange={(e) => setCap(e.target.value)}
          onBlur={() => {
            const v = cap.trim() === "" ? null : Number(cap);
            if (v !== null && !Number.isFinite(v)) return;
            void usage
              .setTaskCap(taskId, v)
              .then(() => setMsg(v === null ? "No cap." : `Pauses for your approval before going over ${usd(v)}.`))
              .catch((e) => setMsg(String(e)));
          }}
        />
      </label>
      {msg && <span className="muted">{msg}</span>}
    </div>
  );
}
