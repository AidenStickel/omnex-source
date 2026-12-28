// Home's ask box (owner, 2026-12-28): the answer streams right under the box, with "Continue in Chat" to go on in
// the same chat. The model chip says "Smart pick" (the quick or the smart local model per message, lib/smartPick.ts)
// or the local model picked for the next message; after a send it goes back to Smart pick. The chip's list, the
// answer card and the send load on first use (HomeAnswer.tsx, homeAskRun.ts), so start-up stays small.
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { Page } from "../Sidebar";
import { errorText, requestOpenConversation } from "../../lib/api";
import { chipLabel, isSmartPick, SMART_PICK } from "../../lib/smartPickKey";
import { VOICE_LISTEN } from "../../lib/voice/events";
import { PillIcon } from "../pills/PillIcon";
import type { Answer } from "./HomeAnswer";

const HomeMenu = lazy(() => import("./HomeAnswer").then((m) => ({ default: m.HomeMenu })));
const HomeAnswerCard = lazy(() => import("./HomeAnswer").then((m) => ({ default: m.HomeAnswerCard })));

export function HomeAsk(props: { onNavigate: (p: Page) => void }) {
  const [text, setText] = useState("");
  const [key, setKey] = useState(SMART_PICK);
  const [menu, setMenu] = useState(false);
  const [ans, setAns] = useState<Answer | null>(null);
  const chip = useRef<HTMLSpanElement>(null);
  const go = props.onNavigate;
  const busy = !!ans && !ans.done;
  useEffect(() => {
    if (!menu) return;
    const down = (e: MouseEvent) => !chip.current?.contains(e.target as Node) && setMenu(false);
    document.addEventListener("mousedown", down);
    return () => document.removeEventListener("mousedown", down);
  }, [menu]);
  const ask = () => {
    const q = text.trim();
    if (!q || busy) return;
    setText("");
    const use = key;
    setKey(SMART_PICK);
    setAns({ q, text: "", conv: null, choice: null, done: false, error: null });
    const patch = (f: (a: Answer) => Partial<Answer>) => setAns((a) => (a && a.q === q ? { ...a, ...f(a) } : a));
    void import("./homeAskRun")
      .then((m) => m.askOnHome(use, q, {
        start: (conv, choice) => patch(() => ({ conv, choice })),
        delta: (t) => patch((a) => ({ text: a.text + t })),
        done: (error) => patch(() => ({ done: true, error })),
      }))
      .catch((e) => patch(() => ({ done: true, error: errorText(e) })));
  };
  const toChat = () => {
    const id = ans?.conv ?? null;
    go("chat");
    window.setTimeout(() => requestOpenConversation(id), 150);
  };
  return (
    <>
      <form className="px-ask" onSubmit={(e) => { e.preventDefault(); ask(); }}>
        <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask anything, or say “Hey Argus”" aria-label="Ask anything" rows={1}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); ask(); } }} />
        <div className="px-ask-row">
          <button type="button" className="px-ib" onClick={() => go("chat")} title="Open Chat to attach files" aria-label="Attach files in Chat"><PillIcon n="attach" /></button>
          <button type="button" className="px-ib" onClick={() => window.dispatchEvent(new Event(VOICE_LISTEN))} title="Talk instead (voice control)" aria-label="Talk instead"><PillIcon n="mic" /></button>
          <span className="hc-chipw" ref={chip}>
            <button type="button" className="hc-chip" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((m) => !m)} title="The AI for your next message. Smart pick sends quick questions to the quick local model and harder ones to the smart one.">
              {isSmartPick(key) && <PillIcon n="ai" s={13} />}{chipLabel(key)}<PillIcon n="chevD" s={12} />
            </button>
            {menu && <Suspense fallback={null}><HomeMenu value={key} smart={SMART_PICK} onNavigate={go} onPick={(k) => { setKey(k); setMenu(false); }} /></Suspense>}
          </span>
          <span className="grow" />
          <small className="px-hint">Local first</small>
          <button type="submit" className="px-send" disabled={!text.trim() || busy} aria-label="Send"><PillIcon n="send" /></button>
        </div>
      </form>
      {ans && <Suspense fallback={null}><HomeAnswerCard a={ans} onNavigate={go} onChat={toChat} onClose={() => setAns(null)} /></Suspense>}
    </>
  );
}
