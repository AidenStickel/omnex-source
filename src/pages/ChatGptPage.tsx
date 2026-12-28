// 5.9: ChatGPT inside Omnex, for its image generator on your plan. Sign in once; a picture request from a
// chat opens it with the prompt filled in; you press Send in ChatGPT; "Save picture to Omnex" copies the
// newest picture into that chat (and the Images library).
import { useCallback, useEffect, useRef, useState } from "react";
import { HubActions } from "../components/pills/PillShell";
import { invoke } from "@tauri-apps/api/core";
import { errorText, NAVIGATE, requestOpenConversation } from "../lib/api";
import { useNativeViewTracking } from "../lib/nativeView";

const hideGpt = () => void invoke("gptweb_hide").catch(() => {});

/** Opens the ChatGPT page with a prompt, to save the picture into `conversationId` afterwards. */
export const OPEN_CHATGPT = "omnex:open-chatgpt";
export interface ChatGptRequest { prompt: string; conversationId: string | null }
let pending: ChatGptRequest | null = null;
export function openChatGpt(r: ChatGptRequest) {
  pending = r;
  window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "chatgpt" }));
  window.dispatchEvent(new CustomEvent(OPEN_CHATGPT, { detail: r }));
}

export function ChatGptPage() {
  const view = useRef<HTMLDivElement>(null);
  const [req, setReq] = useState<ChatGptRequest | null>(() => pending);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const place = useCallback((prompt: string | null) => {
    const r = view.current?.getBoundingClientRect();
    if (!r || r.width < 20 || r.height < 20 || !view.current?.offsetParent) { void invoke("gptweb_hide").catch(() => {}); return; }
    void invoke("gptweb_show", { prompt, x: r.left, y: r.top, w: r.width, h: r.height }).catch((e) => setMsg(errorText(e)));
  }, []);
  useEffect(() => {
    place(pending?.prompt ?? null);
    pending = null;
    const ro = new ResizeObserver(() => place(null));
    if (view.current) ro.observe(view.current);
    const onWin = () => place(null);
    window.addEventListener("resize", onWin);
    const onOpen = (e: Event) => { const d = (e as CustomEvent<ChatGptRequest>).detail; setReq(d); setSaved(null); pending = null; place(d.prompt); };
    window.addEventListener(OPEN_CHATGPT, onOpen);
    return () => { ro.disconnect(); window.removeEventListener("resize", onWin); window.removeEventListener(OPEN_CHATGPT, onOpen); void invoke("gptweb_hide").catch(() => {}); };
  }, [place]);
  const replace = useCallback(() => place(null), [place]);
  useNativeViewTracking(view, replace, hideGpt);
  const nav = (action: string) => void invoke("gptweb_nav", { action }).catch((e) => setMsg(errorText(e)));
  const save = () => {
    setBusy(true);
    setMsg(null);
    invoke<{ path: string }>("gptweb_save_latest", { conversationId: req?.conversationId ?? null, prompt: req?.prompt ?? null })
      .then((r) => { setSaved(r.path); setMsg(req?.conversationId ? "Saved into your chat and the Images library." : "Saved to the Images library."); })
      .catch((e) => setMsg(errorText(e)))
      .finally(() => setBusy(false));
  };
  const back = () => {
    if (!req?.conversationId) return;
    window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "chat" }));
    window.setTimeout(() => requestOpenConversation(req.conversationId), 150);
  };
  return (
    <div className="page slack-page gpt-page">
      <div className="row wrap slack-web-bar">
        <h1 className="grow pg-dup">ChatGPT</h1>
        <HubActions>
        <button className="btn btn-sm btn-ghost" onClick={() => nav("back")} aria-label="Back">‹</button>
        <button className="btn btn-sm btn-ghost" onClick={() => nav("reload")} aria-label="Reload">↻</button>
        <button className="btn btn-sm btn-ghost" onClick={() => nav("home")}>New chat</button>
        <button className="btn btn-sm btn-primary" disabled={busy} onClick={save} title="Copies the newest picture in this ChatGPT chat into Omnex">{busy ? "Saving…" : "⤓ Save picture to Omnex"}</button>
        {saved && req?.conversationId && <button className="btn btn-sm" onClick={back}>Back to my chat</button>}
        </HubActions>
      </div>
      <p className="muted small">
        {req?.prompt ? <>Your prompt went to ChatGPT (press Send if it is still waiting). When the picture is done, click Save picture to Omnex. </> : <>Sign in once; ChatGPT makes pictures on your own plan. </>}
        "Continue with Google" doesn't work inside apps: use your email, Microsoft or Apple.
      </p>
      {msg && <p className="small" role="status">{msg}</p>}
      <div className="slack-web-view" ref={view}><p className="muted small">Opening ChatGPT…</p></div>
    </div>
  );
}
