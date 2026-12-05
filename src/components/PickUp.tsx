// 5.8.4 (N129): pick up where you left off.
// - SessionKeeper saves what is open every few seconds (device-only setting).
// - ResumeCard: after a crash, restart or update, lists what was open and the
//   interrupted tasks, with Restore all.
// - SinceLastVisit: what finished, failed, arrived or changed on other devices.
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { api, automation, NAVIGATE, requestOpenConversation } from "../lib/api";
import { useChatShared } from "../lib/chatShared";
import type { Page } from "./Sidebar";

interface Snapshot { at?: number; page?: string; conversations?: { id: string; title: string }[] }
interface ResumeInfo { offer: boolean; snapshot: Snapshot | null; interrupted: { id: string; title: string; state: string }[] }
interface Change { kind: string; count: number; title: string; detail?: string; page: Page }

const go = (p: Page) => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: p }));

/** Saves the open page and chats (title included, for the card) every 5 seconds when they change. */
export function SessionKeeper({ page }: { page: Page }) {
  const shared = useChatShared();
  const last = useRef("");
  const titles = useRef<Record<string, string>>({});
  useEffect(() => {
    const t = window.setInterval(() => {
      const ids = [...new Set([shared.activeConversationId, ...shared.openTabs].filter((x): x is string => !!x))].slice(0, 6);
      const missing = ids.filter((id) => !titles.current[id]);
      const save = () => {
        const snap = { page, conversations: ids.map((id) => ({ id, title: titles.current[id] ?? "Chat" })) };
        const text = JSON.stringify(snap);
        if (text === last.current) return;
        last.current = text;
        void invoke("session_save", { snapshot: snap }).catch(() => {});
      };
      if (missing.length) {
        void api.conversations().then((cs) => {
          for (const c of cs) titles.current[c.id] = c.title;
          save();
        }).catch(save);
      } else save();
    }, 5000);
    return () => window.clearInterval(t);
  }, [page, shared.activeConversationId, shared.openTabs]);
  return null;
}

export function ResumeCard() {
  const [info, setInfo] = useState<ResumeInfo | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  useEffect(() => {
    const t = window.setTimeout(() => void invoke<ResumeInfo>("session_resume_info").then((i) => i.offer && setInfo(i)).catch(() => {}), 1500);
    return () => window.clearTimeout(t);
  }, []);
  if (!info) return null;
  const snap = info.snapshot;
  const chats = snap?.conversations ?? [];
  const close = () => {
    void invoke("session_resume_dismiss").catch(() => {});
    setInfo(null);
  };
  // 5.12: Restore all brings back pages and chats only. An interrupted task may already have sent or
  // submitted something, so each one runs again only after you checked it and confirmed.
  const restoreAll = async () => {
    if (chats.length) {
      go("chat");
      window.setTimeout(() => requestOpenConversation(chats[0].id), 150);
    } else if (snap?.page) go(snap.page as Page);
    if (info.interrupted.length) {
      setMsg(`Restored. Check the ${info.interrupted.length} interrupted task${info.interrupted.length === 1 ? "" : "s"} above before running ${info.interrupted.length === 1 ? "it" : "them"} again.`);
    } else {
      setMsg("Restored.");
      window.setTimeout(close, 1800);
    }
  };
  return (
    <div className="card resume-card" role="dialog" aria-label="Pick up where you left off">
      <div className="row"><strong className="grow">Pick up where you left off</strong><button className="nc-btn" onClick={close} aria-label="Dismiss">✕</button></div>
      <p className="muted small">Omnex didn't close normally last time{snap?.at ? ` (${new Date(snap.at).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })})` : ""}. This was open:</p>
      <ul className="resume-list">
        {snap?.page && <li>Page: {snap.page}</li>}
        {chats.map((c) => (
          <li key={c.id}><button className="link-btn" onClick={() => { go("chat"); window.setTimeout(() => requestOpenConversation(c.id), 150); }}>{c.title}</button></li>
        ))}
        {info.interrupted.map((t) => (
          <li key={t.id}>Interrupted task: {t.title} <span className="muted small">(it may have finished part of its work)</span>{" "}
            {confirmId === t.id ? (
              <>
                <button className="link-btn small" onClick={() => { setConfirmId(null); void automation.action(t.id, "retry").then(() => setMsg(`"${t.title}" queued again.`)).catch((e) => setMsg(String(e))); }}>Yes, run it again</button>{" "}
                <button className="link-btn small" onClick={() => setConfirmId(null)}>Cancel</button>
              </>
            ) : (
              <button className="link-btn small" onClick={() => setConfirmId(t.id)} title="Check first whether it already sent or submitted something">Check and run again…</button>
            )}
          </li>
        ))}
      </ul>
      {msg && <p className="small">{msg}</p>}
      <div className="row"><span className="grow" /><button className="btn btn-sm" onClick={close}>Not now</button><button className="btn btn-sm btn-primary" onClick={() => void restoreAll()}>Restore all</button></div>
    </div>
  );
}

export function SinceLastVisit() {
  const [items, setItems] = useState<Change[] | null>(null);
  const [since, setSince] = useState<number | null>(null);
  useEffect(() => {
    void invoke<{ since: number | null; items: Change[] }>("since_last_visit").then((r) => { setSince(r.since); setItems(r.items); }).catch(() => {});
  }, []);
  if (!items || items.length === 0 || !since) return null;
  const seen = () => {
    void invoke("since_last_visit_seen").catch(() => {});
    setItems(null);
  };
  const when = new Date(since).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" });
  return (
    <div className="card since-card" aria-label="Since your last visit">
      <div className="row"><strong className="grow">Since your last visit <span className="muted small">({when})</span></strong><button className="link-btn small" onClick={seen}>Got it</button></div>
      <div className="since-items">
        {items.map((i) => (
          <button key={i.kind} className={"since-item k-" + i.kind} onClick={() => { go(i.page); seen(); }} title={i.detail ?? i.title}>
            <span>{i.title}</span>
            {i.detail && <span className="muted small since-detail">{i.detail}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}
