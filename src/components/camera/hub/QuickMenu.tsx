// Gestures hub quick menu (owner: change gestures any time without opening the Camera page): a small popup from the
// companion's Gestures button, Ctrl+Alt+G or "open the gesture menu". It lists gestures with their action ticks,
// the profile picker and what's happening now. Same settings as the Camera page.
import { useEffect, useMemo, useState } from "react";
import { itemOf, setOn } from "../../../lib/camera/gestureCfg";
import { filterGestures, doesText } from "../../../lib/camera/gestureList";
import { GROUPS, hubCatalog, inGroup, type Group } from "../../../lib/camera/hub/guide";
import { CTX_LABEL, resolveContext } from "../../../lib/camera/hub/context";
import { listProfiles, profileCtx } from "../../../lib/camera/hub/profiles";
import { lastCtxSignals } from "../../../lib/camera/hub/ctxNow";
import { ActList } from "./ActList";
import { useHub } from "./useHub";
import "./hub.css";

export function QuickMenu(props: { onClose: () => void }) {
  const hub = useHub();
  const { cfg, prof, customs, save } = hub;
  const [q, setQ] = useState("");
  const [group, setGroup] = useState<Group | "">("");
  const [all, setAll] = useState(false);
  const defs = useMemo(() => hubCatalog(customs), [customs]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && props.onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [props]);
  const item = (id: string) => itemOf(cfg, id);
  const cmdOf = (id: string) => customs.find((c) => `sign:custom:${c.id}` === id)?.cmd ?? "";
  let shown = defs.filter((d) => !item(d.id).hidden && (all || q || item(d.id).on));
  if (group) shown = inGroup(shown, group, item);
  shown = filterGestures(shown, q, (d) => doesText(cfg, d.id, cmdOf(d.id)));
  const now = resolveContext({ ...lastCtxSignals(), force: prof.force, hint: profileCtx(prof) });
  return (
    <div className="hub-quick-back" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className="hub-quick" role="dialog" aria-label="Gesture quick menu">
        <div className="cam-row">
          <b className="grow">Gestures</b>
          <button className="link-btn" onClick={props.onClose} aria-label="Close the gesture menu">✕</button>
        </div>
        <div className="cam-row">
          <select className="cam-sel" value={prof.active} onChange={(e) => hub.switchTo(e.target.value)} aria-label="Gesture profile">
            {listProfiles(prof).map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
          <span className="cam-muted grow">Now: {CTX_LABEL[now]}{prof.force ? " (locked)" : ""}</span>
        </div>
        <div className="cam-row">
          <input className="input grow" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a gesture" aria-label="Find a gesture" autoFocus />
          <select className="cam-sel" value={group} onChange={(e) => setGroup(e.target.value as Group | "")} aria-label="Activity">
            <option value="">Everything</option>
            {GROUPS.map(([g, t]) => (
              <option key={g} value={g}>{t}</option>
            ))}
          </select>
        </div>
        <label className="cam-check">
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Show turned-off gestures too
        </label>
        <div className="hub-quick-list" role="list" aria-label="Gestures">
          {shown.map((d) => (
            <div key={d.id} className={"hub-qrow" + (item(d.id).on ? "" : " off")} aria-label={d.label}>
              <label className="cam-check">
                <input type="checkbox" checked={item(d.id).on} onChange={(e) => save(setOn(cfg, d.id, e.target.checked))} aria-label={`${d.label}: on`} /> <b>{d.label}</b>
              </label>
              {item(d.id).on && <ActList id={d.id} label={d.label} item={item(d.id)} cfg={cfg} save={save} cmd={cmdOf(d.id)} compact />}
            </div>
          ))}
          {!shown.length && <p className="cam-muted">No gesture matches.</p>}
        </div>
        <div className="cam-row">
          <button
            className="link-btn"
            onClick={() => {
              props.onClose();
              void import("../../../lib/camera/hub/voiceRun").then((m) => m.openHub("guide"));
            }}
          >
            Open the full guide on the Camera page
          </button>
        </div>
      </div>
    </div>
  );
}
