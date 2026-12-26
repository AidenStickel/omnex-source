// Redesign 2026-12, menu M2 "Sectioned sidebar" (owner's default, docs/redesign-concepts/shots/m2-*.png):
// Search, Pinned, the seven places as rows with hints, the open place's pages under it, and Recent pages.
// Drag the right edge to resize (useSideWidth); narrow enough and it becomes an icon rail.
import { useEffect, useState } from "react";
import { Ico } from "../code/Ico";
import { NavGlyph } from "../NavGlyph";
import { RefreshButton } from "../RefreshButton";
import { useInboxUnread } from "../MenuExtras";
import type { NavProps } from "../Sidebar";
import { placeHint, placeTarget, shellPlaceOf, shellPlaces, usePinned, useRecent } from "./shellData";
import { Brand, PageRow, SearchButton, ShellTools } from "./ShellParts";
import { useSideWidth } from "./useSideWidth";

export function ShellSide(props: NavProps & { rail: boolean; setRail: (on: boolean) => void }) {
  const places = shellPlaces(props.advanced, props.devMode);
  const here = shellPlaceOf(props.page);
  const [open, setOpen] = useState<string | null>(here?.key ?? null);
  // Opening a page from anywhere (Ctrl+K, a link, a notification) opens its place in the menu.
  useEffect(() => { if (here) setOpen(here.key); }, [here?.key]);
  const { pinned, toggle } = usePinned();
  const recent = useRecent(props.page);
  const unread = useInboxUnread();
  const { width, dragging, handle } = useSideWidth(props.rail, props.setRail);
  const rail = props.rail;
  const count = (id: string) => (id === "inbox" ? unread : 0);
  const row = (id: (typeof pinned)[number], sub = false) => (
    <PageRow key={id} id={id} current={props.page} onGo={props.onNavigate} count={count(id)} pinned={pinned.includes(id)} onPin={toggle} sub={sub} rail={rail} />
  );
  return (
    <nav className={"shell-side" + (rail ? " rail" : "") + (dragging ? " dragging" : "")} style={{ width }} aria-label="Main">
      <div className="sh-head">
        <Brand name={!rail} version={props.version} />
        {!rail && <span className="grow" />}
        {!rail && <RefreshButton className="sh-ib" size={15} />}
        <button className="sh-ib" onClick={() => props.setRail(!rail)} title={rail ? "Show the full menu (Ctrl+B)" : "Icons only (Ctrl+B)"} aria-label={rail ? "Expand menu" : "Collapse menu"}>
          <Ico n="panel" s={15} />
        </button>
      </div>
      <SearchButton compact={rail} />
      <div className="sh-scroll">
        {!rail && pinned.length > 0 && (
          <section aria-label="Pinned">
            <div className="sh-sec">Pinned</div>
            {pinned.map((id) => row(id))}
          </section>
        )}
        <section aria-label="Places">
          {!rail && <div className="sh-sec">Places</div>}
          {places.map((p, i) => {
            const isOpen = !rail && open === p.key;
            const cur = here?.key === p.key;
            const status = p.key === "home" && unread > 0 && !isOpen ? `${unread} new` : p.key === "settings" && props.hasUnreadNews ? "What's new" : "";
            return (
              <div key={p.key} className={"sh-place" + (isOpen ? " open" : "") + (cur ? " cur" : "")}>
                <button
                  className="sh-grp"
                  aria-expanded={rail ? undefined : isOpen}
                  aria-label={p.label}
                  title={`${p.label}: ${p.desc}${i < 9 ? ` (Ctrl+${i + 1})` : ""}`}
                  onClick={() => {
                    if (rail) return props.onNavigate(placeTarget(p));
                    if (isOpen && cur) return setOpen(null);
                    setOpen(p.key);
                    if (!cur) props.onNavigate(placeTarget(p));
                  }}
                >
                  <span className="sh-ic" aria-hidden><NavGlyph id={p.id} glyph={p.icon} /></span>
                  {!rail && (
                    <span className="sh-grp-t">
                      <b>{p.label}</b>
                      {!isOpen && <small>{placeHint(p)}</small>}
                    </span>
                  )}
                  {!rail && status && <span className="sh-st">{status}</span>}
                  {!rail && <span className="sh-chev" aria-hidden><Ico n={isOpen ? "chevD" : "chevR"} s={13} /></span>}
                  {rail && p.key === "home" && unread > 0 && <i className="sh-dot" aria-hidden />}
                </button>
                {isOpen && (
                  <div className="sh-pages" role="group" aria-label={`${p.label} pages`}>
                    {p.tabs.map((t) => row(t.id, true))}
                  </div>
                )}
              </div>
            );
          })}
        </section>
        {!rail && recent.length > 0 && (
          <section aria-label="Recent">
            <div className="sh-sec">Recent</div>
            {recent.map((id) => <PageRow key={id} id={id} current={props.page} onGo={props.onNavigate} rail={rail} />)}
          </section>
        )}
      </div>
      <ShellTools {...props} vertical={rail} />
      <div className="sh-edge" {...handle} />
    </nav>
  );
}
