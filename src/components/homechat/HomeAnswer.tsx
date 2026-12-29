// Home ask box, the parts drawn only after a click (lazy, with their own styles): the model chip's list (Smart pick
// plus this PC's local models) and the answer card under the box with "Continue in Chat".
import { useEffect, useState } from "react";
import type { Page } from "../Sidebar";
import { chipLabel } from "../../lib/smartPickKey";
import { localModels, type SmartChoice } from "../../lib/smartPickRt";
import { ChatMarkdown } from "../ChatExtras";
import "./homeAnswer.css";

export interface Answer { q: string; text: string; conv: string | null; choice: SmartChoice | null; done: boolean; error: string | null }

export function HomeMenu(props: { value: string; smart: string; onPick: (key: string) => void; onNavigate: (p: Page) => void }) {
  const [list, setList] = useState<string[] | null>(null);
  useEffect(() => void localModels().then(setList).catch(() => setList([])), []);
  const item = (key: string, b: string, s: string) => (
    <button type="button" key={key} role="menuitemradio" aria-checked={props.value === key} onClick={() => props.onPick(key)}><b>{b}</b><small>{s}</small></button>
  );
  return (
    <span className="hc-menu" role="menu">
      {item(props.smart, "Smart pick", "Quick or smart local model, picked per message")}
      {list?.map((m) => item(m, chipLabel(m), `${m.split("::")[0]} · this PC`))}
      {list === null && <small className="hc-pad">Looking for local models…</small>}
      {list?.length === 0 && <button type="button" role="menuitem" onClick={() => props.onNavigate("models")}><b>No local models found</b><small>AI → Best models for this PC</small></button>}
    </span>
  );
}

export function HomeAnswerCard(props: { a: Answer; onNavigate: (p: Page) => void; onChat: () => void; onClose: () => void }) {
  const { a } = props;
  return (
    <section className="px-soft hc-ans" aria-live="polite">
      <p className="hc-q">{a.q}</p>
      {a.text ? <ChatMarkdown text={a.text} messageId={a.conv ?? "home"} /> : !a.error && <p className="px-empty-t">Thinking…</p>}
      {a.error && <p className="hc-err">{a.error}</p>}
      <div className="hc-foot">
        <small>{a.choice ? `${a.choice.model}${a.choice.local ? ` · this PC · ${a.choice.reason}` : ""}` : ""}</small>
        {a.choice && !a.choice.local && <button type="button" className="link-btn" onClick={() => props.onNavigate("models")}>No local model yet: Best models for this PC</button>}
        <span className="grow" />
        {a.conv && <button type="button" className="link-btn" onClick={props.onChat}>Continue in Chat →</button>}
        {a.done && <button type="button" className="px-ib" onClick={props.onClose} title="Close the answer" aria-label="Close the answer">✕</button>}
      </div>
    </section>
  );
}
