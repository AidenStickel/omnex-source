// Redesign 2026-12, menu M3 "Top bar + mega-menu" (docs/redesign-concepts/shots/m3-*.png): a big Menu button,
// the seven places as tabs, the open place's pages as tabs under them, and the mega-menu with every page.
import { useCallback, useEffect, useState } from "react";
import { Ico } from "../code/Ico";
import { NavGlyph } from "../NavGlyph";
import { useInboxUnread } from "../MenuExtras";
import type { NavProps } from "../Sidebar";
import { MegaMenu } from "./MegaMenu";
import { pageGlyph, pageLabel, placeTarget, shellPlaceOf, shellPlaces, usePinned, useRecent } from "./shellData";
import { Brand, SearchButton, ShellTools } from "./ShellParts";

export function ShellTop(props: NavProps) {
  const places = shellPlaces(props.advanced, props.devMode);
  const here = shellPlaceOf(props.page);
  const tabs = places.find((p) => p.key === here?.key)?.tabs ?? [];
  // Development preview only: ?mega=1 opens the mega-menu (screenshots).
  const [open, setOpen] = useState(() => import.meta.env.DEV && location.search.includes("mega=1"));
  const pins = usePinned();
  const recent = useRecent(props.page);
  const unread = useInboxUnread();
  const close = useCallback(() => setOpen(false), []);
  // Ctrl+M opens and closes the mega-menu (the same key as the Chat and Code Menu button).
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "m") { e.preventDefault(); setOpen((o) => !o); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  return (
    <header className="shell-top">
      <div className="sh-bar">
        <Brand version={props.version} />
        <button className={"sh-menu" + (open ? " on" : "")} onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="dialog" title="Every page (Ctrl+M)">
          <Ico n="menu" s={15} /> Menu <Ico n={open ? "chevU" : "chevD"} s={13} />
        </button>
        <nav className="sh-places" aria-label="Places">
          {places.map((p, i) => (
            <button key={p.key} className={here?.key === p.key ? "on" : ""} aria-current={here?.key === p.key ? "true" : undefined} onClick={() => { setOpen(false); props.onNavigate(placeTarget(p)); }} title={`${p.desc}${i < 9 ? ` (Ctrl+${i + 1})` : ""}`}>
              {p.label}
              {p.key === "home" && unread > 0 && <i className="sh-dot" aria-label={`${unread} new`} />}
            </button>
          ))}
        </nav>
        <span className="grow" />
        <SearchButton className="sh-q" label="Search pages, chats, settings" />
        <ShellTools {...props} compact />
      </div>
      <div className="sh-sub" role="tablist" aria-label={here ? `${here.label} pages` : "Pages"}>
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={props.page === t.id} className={props.page === t.id ? "on" : ""} onClick={() => props.onNavigate(t.id)}>
            <span className="sh-ic" aria-hidden><NavGlyph id={t.id} glyph={pageGlyph(t.id)} /></span>
            {pageLabel(t.id)}
            {t.id === "inbox" && unread > 0 && <em className="sh-n">{unread}</em>}
          </button>
        ))}
        <span className="grow" />
        {here && <small>{here.label} · {tabs.length} pages</small>}
      </div>
      {open && <MegaMenu onNews={() => props.onNavigate("whatsnew")} news={props.hasUnreadNews} places={places} page={props.page} recent={recent} pins={pins} unread={unread} onGo={props.onNavigate} onClose={close} />}
    </header>
  );
}
