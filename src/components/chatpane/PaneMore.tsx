// Pill Tabs (P2-A): the chat header's extra buttons (Remember, About you, Summary, Share, On phone, Export, Actions)
// in one "More" menu, so Clean Slate's thread header stays the example's title, model and a few buttons. Other looks
// keep the buttons in the row as before.
import { useEffect, useRef, useState, type ReactNode } from "react";

export function PaneMore(props: { on: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  if (!props.on) return <>{props.children}</>;
  return (
    <span className="tt-wrap pane-more" ref={ref}>
      <button className={"btn btn-ghost" + (open ? " btn-active" : "")} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)} title="More for this chat: remember, summary, share, export, phone and actions">
        ⋯ More
      </button>
      {open && (
        // A click on a button closes the menu, except one that opens its own menu (Export).
        <span className="tt-menu down" role="menu" onClick={(e) => { const b = (e.target as HTMLElement).closest("button"); if (b && !b.hasAttribute("aria-haspopup")) setOpen(false); }}>
          {props.children}
        </span>
      )}
    </span>
  );
}
