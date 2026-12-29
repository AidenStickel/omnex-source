// Gestures hub: a gesture's action list (owner: "Thumbs up: [Like song ✓] [Confirm ✗] [Next lesson step ✗]"). Tick
// one or more; each can apply any time or only in some contexts (music, lessons, presenting, games, desktop);
// suggested actions show unticked; Add puts in any built-in action, a voice command or keys. The Camera home guide,
// the Gestures tab's Edit and the quick menu all use it (same settings).
import { useState } from "react";
import { ACTION_LABEL, ACTIONS, CTXS, slotKey, validAction, type GCtx, type GestureCfg, type Item } from "../../../lib/camera/gestureCfg";
import { actionText, capital, defaultText } from "../../../lib/camera/gestureList";
import { listOf, offers, removeAct, setWhen, toggleAct } from "../../../lib/camera/hub/acts";
import { CTX_SHORT } from "../../../lib/camera/hub/context";

/** Actions typed in: a voice command, keys, an app to open, or a macro (steps joined by ";"). */
const TYPED = ["say", "key", "app", "macro"];
const HINT: Record<string, string> = {
  say: "A command, as you'd say it (“open music”)",
  key: "Keys, like ctrl+s or alt+tab",
  app: "An app's name, like Spotify",
  macro: "Steps with ; between, like key:ctrl+a; key:ctrl+c; wait:300; app:notepad; key:ctrl+v",
};

const nameOf = (id: string, a: string, cmd: string) => (a === "" ? `Default: ${defaultText(id, cmd) || "nothing"}` : capital(actionText(a)));

export function ActList(props: { id: string; label: string; item: Item; cfg: GestureCfg; save: (c: GestureCfg) => void; cmd?: string; compact?: boolean }) {
  const { id, label, item, cfg, save } = props;
  const [adding, setAdding] = useState("");
  const [text, setText] = useState("");
  const [ctx, setCtx] = useState<GCtx | "">("");
  const list = listOf(item);
  const add = (a: string) => {
    if (!validAction(a)) return;
    save(toggleAct(cfg, id, a, true, ctx ? [ctx] : undefined));
    setAdding("");
    setText("");
  };
  return (
    <div className="hub-acts" role="group" aria-label={`${label}: actions`}>
      {list.map((s) => {
        const k = slotKey(s);
        return (
          <div key={k} className={"hub-act" + (s.on ? " on" : "")}>
            <label className="cam-check">
              <input type="checkbox" checked={s.on} onChange={(e) => save(toggleAct(cfg, id, s.a, e.target.checked, s.when))} aria-label={`${label}: ${nameOf(id, s.a, props.cmd ?? "")}`} /> {nameOf(id, s.a, props.cmd ?? "")}
            </label>
            {!props.compact && (
              <select className="cam-sel hub-when" value={s.when?.[0] ?? ""} onChange={(e) => save(setWhen(cfg, id, k, e.target.value ? [e.target.value as GCtx] : []))} aria-label={`${label}: when`}>
                <option value="">Any time</option>
                {CTXS.map((c) => (
                  <option key={c} value={c}>Only: {CTX_SHORT[c]}</option>
                ))}
              </select>
            )}
            {props.compact && s.when?.length ? <span className="k">{s.when.map((c) => CTX_SHORT[c]).join(", ")}</span> : null}
            {!props.compact && list.length > 1 && (
              <button className="link-btn" onClick={() => save(removeAct(cfg, id, s.a, s.when))} aria-label={`${label}: remove ${nameOf(id, s.a, props.cmd ?? "")}`} title="Remove from the list">
                ×
              </button>
            )}
          </div>
        );
      })}
      {offers(id, item).map((a) => (
        <div key={`offer-${a}`} className="hub-act offer">
          <label className="cam-check">
            <input type="checkbox" checked={false} onChange={() => save(toggleAct(cfg, id, a, true))} aria-label={`${label}: ${nameOf(id, a, props.cmd ?? "")}`} /> {nameOf(id, a, props.cmd ?? "")}
          </label>
        </div>
      ))}
      {!props.compact && (
        <div className="cam-row hub-add">
          <select className="cam-sel" value={adding} onChange={(e) => (TYPED.includes(e.target.value) ? setAdding(e.target.value) : add(e.target.value))} aria-label={`${label}: add an action`}>
            <option value="">Add an action…</option>
            {ACTIONS.filter((a) => a !== "none").map((a) => (
              <option key={a} value={a}>{ACTION_LABEL[a]}</option>
            ))}
            <option value="none">Nothing (turn it off here)</option>
            <option value="say">Voice command…</option>
            <option value="key">Press keys…</option>
            <option value="app">Open an app…</option>
            <option value="macro">Macro (several steps)…</option>
          </select>
          <select className="cam-sel" value={ctx} onChange={(e) => setCtx(e.target.value as GCtx | "")} aria-label={`${label}: add for`}>
            <option value="">any time</option>
            {CTXS.map((c) => (
              <option key={c} value={c}>only: {CTX_SHORT[c]}</option>
            ))}
          </select>
          {TYPED.includes(adding) && (
            <>
              <input
                className="input grow"
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && add(`${adding}:${adding === "key" ? text.trim().toLowerCase() : text.trim()}`)}
                placeholder={HINT[adding]}
                aria-label={`${label}: ${adding === "say" ? "voice command" : adding} to add`}
              />
              <button className="btn btn-sm" disabled={!validAction(`${adding}:${text.trim()}`)} onClick={() => add(`${adding}:${adding === "key" ? text.trim().toLowerCase() : text.trim()}`)}>
                Add
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
