// Argus mind card, Memory tab (answer 9): search every remembered turn (words, plus meaning when embeddings are on),
// browse by day, delete one turn, a whole day, or everything (asks first). All of it lives on this PC.
import { useCallback, useEffect, useState } from "react";
import { mindApi } from "../../../lib/argus/mind/api";
import { parseRecall, type Turn } from "../../../lib/argus/mind/recall";
import type { MindSettings } from "../../../lib/argus/mind/settings";
import { askYes } from "../../../lib/ask";
import { Row, Toggle } from "../../companion/HomeParts";
import type { MindSet } from "./MindCard";

const errText = (e: unknown) => (typeof e === "string" ? e : e instanceof Error ? e.message : "Something went wrong.");
const clock = (t: number) => new Date(t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
const dayLabel = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

export function MindMemory({ s, set }: { s: MindSettings; set: MindSet }) {
  const [days, setDays] = useState<{ day: string; count: number }[]>([]);
  const [day, setDay] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Turn[]>([]);
  const [msg, setMsg] = useState("");

  const reload = useCallback(async () => {
    try {
      const ds = await mindApi.memDays();
      setDays(ds);
      const d = day ?? ds[0]?.day ?? null;
      if (!day && d) setDay(d);
      if (q.trim()) {
        const r = parseRecall(q);
        setRows(await mindApi.memSearch(r.query || q, r.window?.since ?? 0, r.window?.until ?? 0, 50));
      } else setRows(d ? await mindApi.memList(d, 300) : []);
    } catch (e) {
      setMsg(errText(e));
    }
  }, [day, q]);
  useEffect(() => void reload(), [reload]);

  const delOne = async (id: number) => (await mindApi.memDelete([id]).catch(() => 0), void reload());
  const delDay = async () => {
    if (!day || !(await askYes(`Delete everything Argus remembers from ${dayLabel(day)}?`))) return;
    const n = await mindApi.memDeleteDay(day).catch(() => 0);
    setMsg(`Deleted ${n} from ${dayLabel(day)}.`);
    setDay(null);
  };
  const delAll = async () => {
    if (!(await askYes("Delete every conversation Argus remembers? This can't be undone."))) return;
    const n = await mindApi.memClear().catch(() => 0);
    setMsg(`Deleted ${n}. Argus starts fresh.`);
    setDay(null);
  };
  const total = days.reduce((a, d) => a + d.count, 0);

  return (
    <div className="mind-mem">
      <Row label="Remember conversations" sub={`${total} turns over ${days.length} days, on this PC`}><Toggle on={s.memory} onChange={(v) => set("memory", v)} label="Remember conversations" /></Row>
      <input className="input" aria-label="Search memory" placeholder="Search: “the GPU last week”" value={q} onChange={(e) => setQ(e.target.value)} />
      {!q.trim() && (
        <div className="mind-days" role="list" aria-label="Days">
          {days.slice(0, 30).map((d) => <button key={d.day} role="listitem" className={"btn btn-sm" + (d.day === day ? " btn-primary" : "")} onClick={() => setDay(d.day)}>{dayLabel(d.day)} · {d.count}</button>)}
        </div>
      )}
      <ul className="mind-turns">
        {rows.map((t) => (
          <li key={t.id}>
            <span className="muted small">{q.trim() ? `${dayLabel(t.day)} ` : ""}{clock(t.at)} · {t.role === "you" ? "You" : "Argus"} · {t.source}</span>
            <span>{t.text}</span>
            <button className="btn btn-sm btn-ghost" aria-label="Delete this" title="Delete this" onClick={() => void delOne(t.id)}>✕</button>
          </li>
        ))}
        {!rows.length && <li className="muted small">{q.trim() ? "Nothing found." : "Nothing remembered yet. Talk to Argus by voice or in the chat."}</li>}
      </ul>
      <div className="mind-actions">
        {day && !q.trim() && <button className="btn btn-sm" onClick={() => void delDay()}>Delete this day</button>}
        <button className="btn btn-sm btn-danger" onClick={() => void delAll()} disabled={!total}>Delete all</button>
      </div>
      {msg && <p className="muted small" role="status">{msg}</p>}
      <p className="muted small">Ask by voice: “what did I say about the GPU last week?”, “forget what we talked about today”, “stop remembering our conversations”.</p>
    </div>
  );
}
