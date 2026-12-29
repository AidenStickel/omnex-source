// Full HUD editing (owner, 2026-12-28): in edit mode every piece can be dragged and resized and has a ×; an "Add to
// HUD" picker adds widgets from the catalog (lib/argus/hud/edit.ts); "Reset" puts the default back; "Done" (or voice
// "done") sends the HUD behind the app windows again. Used by HudWindow.tsx. Screen test: tests/ui/hudEdit.test.mjs.
import { useRef, useState, type ReactNode } from "react";
import { CATALOG, clampPos, type Pos, type Widget } from "../../../lib/argus/hud/edit";

/** One HUD piece: in its column, or where the owner put it; in edit mode it drags, resizes and closes. */
export function Piece(props: { id: string; label: string; edit: boolean; pos?: Pos; screen: { w: number; h: number }; onMove: (p: Pos) => void; onRemove: () => void; className?: string; children: ReactNode }) {
  const el = useRef<HTMLDivElement | null>(null);
  const [live, setLive] = useState<Pos | null>(null);
  const op = useRef<{ kind: "move" | "size"; sx: number; sy: number; start: Pos } | null>(null);
  const at = live ?? props.pos;
  const startOf = (): Pos => {
    const r = el.current?.getBoundingClientRect();
    const p = (el.current?.closest(".ah-screen") as HTMLElement | null)?.getBoundingClientRect();
    return r && p ? { x: r.left - p.left, y: r.top - p.top, w: r.width, h: r.height } : { x: 0, y: 0, w: 240, h: 120 };
  };
  const down = (kind: "move" | "size") => (e: React.PointerEvent) => {
    if (!props.edit || (kind === "move" && (e.target as HTMLElement).closest("button"))) return;
    e.stopPropagation();
    op.current = { kind, sx: e.clientX, sy: e.clientY, start: props.pos ? { ...startOf(), ...props.pos } : startOf() };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    const o = op.current;
    if (!o) return;
    const dx = e.clientX - o.sx, dy = e.clientY - o.sy;
    setLive(clampPos(o.kind === "move" ? { ...o.start, x: o.start.x + dx, y: o.start.y + dy } : { ...o.start, w: (o.start.w ?? 240) + dx, h: (o.start.h ?? 120) + dy }, props.screen));
  };
  const up = () => {
    if (!op.current) return;
    op.current = null;
    if (live) props.onMove(live);
    setLive(null);
  };
  const style = at ? { position: "absolute" as const, left: at.x, top: at.y, width: at.w, height: at.h } : undefined;
  return (
    <div ref={el} className={`ah-piece${props.edit ? " ah-editing" : ""}${props.className ? ` ${props.className}` : ""}`} style={style} data-piece={props.id} data-hit={props.edit ? "" : undefined} onPointerDown={down("move")} onPointerMove={move} onPointerUp={up} aria-label={props.edit ? `${props.label} (drag to move)` : undefined}>
      {props.children}
      {props.edit && (
        <>
          <button type="button" className="ah-ed-x" data-hit aria-label={`Remove ${props.label}`} onClick={props.onRemove}>×</button>
          <i className="ah-ed-size" data-hit aria-label={`Resize ${props.label}`} onPointerDown={down("size")} onPointerMove={move} onPointerUp={up} />
        </>
      )}
    </div>
  );
}

/** A web page or a folder/app to pin: typed in edit mode only (the HUD takes the keyboard just then; Argus brain
 *  part 2, Task 10). Enter or Pin adds it. */
function PinInput(props: { kind: Widget["kind"]; arg: "url" | "path"; title: string; onAdd: (kind: Widget["kind"], arg: string) => void }) {
  const [v, setV] = useState("");
  const go = () => v.trim() && (props.onAdd(props.kind, v.trim()), setV(""));
  const label = props.arg === "url" ? "Website to pin" : "Folder or app to pin";
  return (
    <div className="ah-pin" data-hit>
      <span>{props.title}</span>
      <input data-hit value={v} placeholder={props.arg === "url" ? "reddit.com" : "C:\\Users\\you\\Downloads"} aria-label={label} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === "Enter" && go()} />
      <button type="button" data-hit disabled={!v.trim()} onClick={go}>Pin</button>
    </div>
  );
}

/** The edit bar on the main monitor: Add to HUD (the catalog), Reset, Done. */
export function EditBar(props: { onAdd: (kind: Widget["kind"], arg?: string) => void; onReset: () => void; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="ah-editbar" data-hit role="toolbar" aria-label="Edit the HUD">
      <b>Editing the HUD</b>
      <button type="button" data-hit onClick={() => setOpen(!open)} aria-expanded={open}>Add to HUD</button>
      <button type="button" data-hit onClick={props.onReset}>Reset</button>
      <button type="button" data-hit onClick={props.onDone}>Done</button>
      {open && (
        <div className="ah-picker" role="menu" aria-label="Add to HUD">
          {CATALOG.map((c) =>
            c.arg ? (
              <PinInput key={c.kind} kind={c.kind} arg={c.arg} title={c.title} onAdd={(k, a) => (props.onAdd(k, a), setOpen(false))} />
            ) : (
              <button key={c.kind} type="button" role="menuitem" data-hit onClick={() => (props.onAdd(c.kind), setOpen(false))}>{c.title}</button>
            ),
          )}
        </div>
      )}
    </div>
  );
}

/** What an added widget shows when Omnex has no live data for it in the HUD: a button that does the thing. */
export const WIDGET_ACTION: Partial<Record<Widget["kind"], (w: Widget) => { label: string; action: string }>> = {
  reminders: () => ({ label: "Show my reminders", action: "do:show my reminders" }),
  messages: () => ({ label: "Show messages", action: "do:show messages" }),
  whatsnew: () => ({ label: "What's new?", action: "do:whats new" }),
  camera: () => ({ label: "Camera on", action: "do:turn on the camera" }),
  notes: () => ({ label: "Open Notes", action: "open:notes" }),
  web: (w) => ({ label: `Open ${String(w.arg ?? "").replace(/^https?:\/\//, "").slice(0, 40)}`, action: `do:open ${w.arg ?? ""}` }),
  shortcut: (w) => ({ label: `Open ${String(w.arg ?? "").slice(0, 40)}`, action: `do:open ${w.arg ?? ""}` }),
};
