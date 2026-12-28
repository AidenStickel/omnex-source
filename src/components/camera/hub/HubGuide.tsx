// Gestures hub: the "what can I do" guide, grouped by what you're doing (Music, Windows & PC, Companion & Argus,
// Lessons & quizzes, Games, Mouse; a gesture can be in several). Each row: name, how to do it, what it does now,
// a reliability badge, and full editing. A search box filters every group. Pill Tabs: the groups are chips (one
// open at a time, like the example); a search shows every group that matches.
import { useMemo, useState } from "react";
import { itemOf } from "../../../lib/camera/gestureCfg";
import { doesText, filterGestures, type GDef } from "../../../lib/camera/gestureList";
import { GROUPS, hubCatalog, inGroup, MOUSE_ROWS, type Group } from "../../../lib/camera/hub/guide";
import { score } from "../../../lib/camera/hub/reliability";
import type { Hub } from "./useHub";
import { HubRow } from "./HubRow";
import { LineIco } from "../../argus/LineIco";

const GICON: Record<Group, string> = { music: "music", pc: "monitor", companion: "ring", lessons: "cap", games: "game", mouse: "mouse" };

export function HubGuide(props: { hub: Hub; onPractice: (id: string) => void }) {
  const { cfg, customs, stats, save } = props.hub;
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Group | "">("music");
  const defs = useMemo(() => hubCatalog(customs), [customs]);
  const cmdOf = (id: string) => customs.find((c) => `sign:custom:${c.id}` === id)?.cmd ?? "";
  const does = (d: GDef) => doesText(cfg, d.id, cmdOf(d.id));
  const item = (id: string) => itemOf(cfg, id);
  const shown = filterGestures(defs, q, (d) => `${does(d)} ${d.kind}`);
  const weak = defs.filter((d) => item(d.id).on && score(stats[d.id]).badge === "weak");
  const row = (d: GDef) => <HubRow key={d.id} def={d} item={item(d.id)} does={does(d)} cmd={cmdOf(d.id)} cfg={cfg} save={save} stat={stats[d.id]} lit={null} onPractice={props.onPractice} />;
  const mouseOf = (g: Group) => (g === "mouse" ? MOUSE_ROWS.filter((m) => !q || `${m.label} ${m.how} mouse`.toLowerCase().includes(q.toLowerCase())) : []);
  return (
    <div className="hub-guide">
      <div className="hub-grps" role="group" aria-label="Gesture groups">
        {GROUPS.map(([g, title, blurb]) => (
          <button key={g} className={"hub-grp" + (!q && open === g ? " on" : "")} aria-pressed={!q && open === g} aria-label={title} title={blurb} onClick={() => (setQ(""), setOpen(open === g ? "" : g))}>
            <LineIco n={GICON[g]} s={14} />
            {title}
            <span className="k">{inGroup(defs, g, item).length + mouseOf(g).length}</span>
          </button>
        ))}
      </div>
      <div className="cam-row">
        <input className="input grow" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find: “music”, “slide”, “nod”, “thumbs”…" aria-label="Search the gesture guide" />
      </div>
      {weak.length > 0 && (
        <p className="hub-note" role="note">
          Needs work: {weak.map((d) => d.label).join(", ")}. Practice them, or calibrate.
        </p>
      )}
      {GROUPS.map(([g, title, blurb]) => {
        const rows = inGroup(shown, g, item);
        const mouse = mouseOf(g);
        if (q && !rows.length && !mouse.length) return null;
        const isOpen = q ? true : open === g;
        if (!isOpen) return null;
        return (
          <section key={g} className="hub-group" aria-label={title}>
            {q && (
              <div className="hub-gh">
                <b>{title}</b> <span className="cam-muted">{blurb}</span> <span className="k">{rows.length + mouse.length}</span>
              </div>
            )}
            {(
              <div className="cam-glist" role="list" aria-label={`${title} gestures`}>
                {g === "games" && <p className="cam-muted">In a camera game your hands do what the game says; outside games these do what's listed.</p>}
                {mouse.map((m) => (
                  <div key={m.id} className="cam-g hub-row" aria-label={m.label}>
                    <div className="cam-row">
                      <b>{m.label}</b>
                      <span className="k">Mouse</span>
                      <span className="grow" />
                      <button className="btn btn-sm" onClick={() => void import("../../../lib/camera/mouse/control").then((c) => c.startMouse(m.id, "button"))}>Start</button>
                    </div>
                    <div className="hub-how">
                      <span className="cam-muted">{m.how}</span>
                      <span className="hub-does">{m.does}</span>
                    </div>
                  </div>
                ))}
                {rows.length ? rows.map(row) : !mouse.length && <p className="cam-muted">Nothing here yet: give a gesture one of these actions.</p>}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
