// Companion page, Home: the one-line "Ask <name> anything…" box under the live preview. It sends into the
// companion chat's one thread (the same agent as its chat page), whose tab opens to show the answer. Also the
// state of that Chat tab.
import { useEffect, useState } from "react";
import { charName } from "../../../lib/companion/characters";
// The same names as lib/companion/chat/hub.ts (not imported, so the Companion page's file list stays the same).
const OPEN_CHAT = "omnex:companion-chat-open";
const CHAT_TAB_KEY = "omnex.companion.chatTab";
import type { CompanionCharacter } from "../../../lib/companion/settings";

export function AskLine(props: { character: CompanionCharacter; name: string }) {
  const [text, setText] = useState("");
  const name = props.name || charName(props.character);
  const send = () => {
    if (!text.trim()) return;
    void import("../../../lib/companion/chat/hub").then((m) => m.hub.typed(text, "home"));
    setText("");
  };
  return (
    <form className="cp-ask" onSubmit={(e) => (e.preventDefault(), send())}>
      <input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder={`Ask ${name} anything…`} aria-label={`Ask ${name} anything`} />
      <button className="btn btn-primary btn-sm" disabled={!text.trim()}>Ask</button>
    </form>
  );
}

/** Whether the Companion page shows its Chat tab: opened by a click, or by a request from elsewhere (hub.ts). */
export function useChatTab(): [boolean, (on: boolean) => void] {
  const [chat, setChat] = useState(() => {
    try {
      const v = sessionStorage.getItem(CHAT_TAB_KEY) === "1";
      sessionStorage.removeItem(CHAT_TAB_KEY);
      return v;
    } catch {
      return false;
    }
  });
  useEffect(() => {
    const open = () => {
      setChat(true);
      try {
        sessionStorage.removeItem(CHAT_TAB_KEY);
      } catch {
        // nothing to clear
      }
    };
    window.addEventListener(OPEN_CHAT, open);
    return () => window.removeEventListener(OPEN_CHAT, open);
  }, []);
  return [chat, setChat];
}
