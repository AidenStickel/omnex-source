// 5.9 (N95): the weekly report. Last week on one page: usage, value, top projects and models, limits
// hit, time lost waiting and suggestions. Save it as a PDF; the phone gets the Monday notice too.
import { useEffect, useState } from "react";
import { HubActions } from "../components/pills/PillShell";
import { invoke } from "@tauri-apps/api/core";
import { errorText } from "../lib/api";

interface Report {
  from: number; to: number; chats: number; messages: number; tokens: number; costUsd: number;
  topModels: [string, number][]; topProjects: [string, number][]; limitsHit: number; minutesWaiting: number;
  activeMinutes: number; errors: number; suggestions: string[];
}

const fmt = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n));
const mins = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} m` : `${m} m`);

function toBase64(bytes: Uint8Array) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function ReportPage() {
  const [ago, setAgo] = useState(0);
  const [r, setR] = useState<Report | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { invoke<Report>("weekly_report", { weeksAgo: ago }).then(setR).catch((e) => setMsg(errorText(e))); }, [ago]);
  const range = r ? `${new Date(r.from).toLocaleDateString()} – ${new Date(r.to - 1).toLocaleDateString()}` : "";
  const pdf = async () => {
    if (!r) return;
    const { jsPDF } = await import("jspdf");
    const d = new jsPDF({ unit: "pt", format: "a4" });
    let y = 56;
    const line = (t: string, size = 11, bold = false) => { d.setFont("helvetica", bold ? "bold" : "normal"); d.setFontSize(size); for (const l of d.splitTextToSize(t, 480) as string[]) { d.text(l, 56, y); y += size * 1.4; } };
    line("Omnex weekly report", 18, true);
    line(range, 10);
    y += 8;
    line(`${r.messages} messages in ${r.chats} chats · ${fmt(r.tokens)} tokens · $${r.costUsd.toFixed(2)} API spending`);
    line(`Active in Omnex: ${mins(r.activeMinutes)} · Usage limits hit: ${r.limitsHit} · Time waiting for resets: ${mins(r.minutesWaiting)} · Failed answers: ${r.errors}`);
    y += 8;
    line("Top models", 12, true);
    r.topModels.forEach(([m, n]) => line(`• ${m}: ${n} answers`));
    y += 6;
    line("Top projects", 12, true);
    r.topProjects.forEach(([p, n]) => line(`• ${p}: ${n} messages`));
    if (r.suggestions.length) { y += 6; line("Suggestions", 12, true); r.suggestions.forEach((s) => line(`• ${s}`)); }
    const path = await invoke<string | null>("file_save_as", { name: `Omnex report ${new Date(r.from).toISOString().slice(0, 10)}.pdf`, base64: toBase64(new Uint8Array(d.output("arraybuffer"))) });
    if (path) setMsg(`Saved to ${path}`);
  };
  return (
    <div className="page report-page">
      <div className="row">
        <h1 className="grow pg-dup">Weekly report</h1>
        <HubActions>
        <button className="btn btn-sm btn-ghost" onClick={() => setAgo((a) => a + 1)}>‹ Earlier</button>
        <button className="btn btn-sm btn-ghost" disabled={ago === 0} onClick={() => setAgo((a) => Math.max(0, a - 1))}>Later ›</button>
        <button className="btn btn-sm" disabled={!r} onClick={() => void pdf()}>Save as PDF</button>
        </HubActions>
      </div>
      <p className="muted">{range}. A new report is ready every Monday.</p>
      {msg && <p className="small muted">{msg}</p>}
      {r && (
        <>
          <div className="report-grid">
            <div className="card"><div className="muted small">Messages</div><div className="dw-big">{r.messages}</div><div className="muted small">in {r.chats} chats</div></div>
            <div className="card"><div className="muted small">Tokens</div><div className="dw-big">{fmt(r.tokens)}</div><div className="muted small">${r.costUsd.toFixed(2)} API spending</div></div>
            <div className="card"><div className="muted small">Time in Omnex</div><div className="dw-big">{mins(r.activeMinutes)}</div><div className="muted small">active</div></div>
            <div className="card"><div className="muted small">Limits hit</div><div className="dw-big">{r.limitsHit}</div><div className="muted small">{mins(r.minutesWaiting)} waiting for resets</div></div>
          </div>
          <div className="report-grid two">
            <div className="card"><h3>Top models</h3>{r.topModels.length ? <ol>{r.topModels.map(([m, n]) => <li key={m}>{m} <span className="muted">({n})</span></li>)}</ol> : <p className="muted small">No answers that week.</p>}</div>
            <div className="card"><h3>Top projects</h3>{r.topProjects.length ? <ol>{r.topProjects.map(([p, n]) => <li key={p}>{p} <span className="muted">({n})</span></li>)}</ol> : <p className="muted small">No project chats that week.</p>}</div>
          </div>
          <div className="card"><h3>Suggestions</h3>{r.suggestions.length ? <ul>{r.suggestions.map((s) => <li key={s}>{s}</li>)}</ul> : <p className="muted small">Nothing to change: a good week.</p>}{r.errors > 0 && <p className="muted small">{r.errors} answers failed.</p>}</div>
        </>
      )}
    </div>
  );
}
