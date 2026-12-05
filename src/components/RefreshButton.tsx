// 5.11: the app-wide Refresh button (also F5). Asks the backend to fetch everything again (sync, plan
// usage, AI status, account health, Code sessions, installs, the phone link, the browser extension and
// its Claude/ChatGPT chat sync), then App remounts the pages so each one reloads its data.
import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorText, notifyConversationsChanged } from "../lib/api";

export const REFRESH_ALL = "omnex:refresh-all";
export const REFRESH_DONE = "omnex:refresh-done";

let running = false;

export async function refreshEverything(): Promise<string> {
  if (running) return "Already refreshing…";
  running = true;
  window.dispatchEvent(new CustomEvent(REFRESH_ALL));
  try {
    const r = await invoke<{ ok: number; total: number }>("refresh_all");
    return r.ok === r.total ? "Everything is up to date." : `Refreshed ${r.ok} of ${r.total}.`;
  } catch (e) {
    return errorText(e);
  } finally {
    running = false;
    notifyConversationsChanged();
    window.dispatchEvent(new CustomEvent(REFRESH_DONE));
  }
}

export function RefreshButton(props: { className?: string; size?: number }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const run = useCallback(() => {
    if (busy) return;
    setBusy(true);
    void refreshEverything().then((m) => {
      setNote(m);
      setBusy(false);
      window.setTimeout(() => setNote(""), 4000);
    });
  }, [busy]);
  useEffect(() => {
    const start = () => setBusy(true);
    const done = () => setBusy(false);
    window.addEventListener(REFRESH_ALL, start);
    window.addEventListener(REFRESH_DONE, done);
    return () => { window.removeEventListener(REFRESH_ALL, start); window.removeEventListener(REFRESH_DONE, done); };
  }, []);
  const s = props.size ?? 16;
  return (
    <button className={"refresh-all" + (busy ? " spinning" : "") + (props.className ? " " + props.className : "")} onClick={run} title={note || "Refresh everything (F5)"} aria-label="Refresh everything" aria-busy={busy}>
      <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M21 12a9 9 0 1 1-2.64-6.36" />
        <path d="M21 4v5h-5" />
      </svg>
    </button>
  );
}
