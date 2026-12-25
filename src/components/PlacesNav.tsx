// N199 Seven places: the main menu's list when Settings → General → "Seven places" is on. Each place opens to
// show its pages (one place open at a time), so any page is two clicks away: the place, then the page. The
// icon rail has no room for the pages, so a place there opens its first page and the page tabs do the rest.
// The places and their pages live in lib/places.ts.
import { useEffect, useState } from "react";
import { PLACES, placeOf, placeTabs } from "../lib/places";
import type { Page } from "./Sidebar";
import { NavGlyph } from "./NavGlyph";
import "../places.css";

export function PlacesNav(props: { page: Page; advanced: boolean; rail?: boolean; onNavigate: (p: Page) => void; inboxUnread?: number }) {
  const current = placeOf(props.page);
  const [open, setOpen] = useState<string | null>(current?.key ?? null);
  // Opening a page from elsewhere (Ctrl+K, a link, a notification) opens its place in the menu.
  useEffect(() => {
    if (current) setOpen(current.key);
  }, [current?.key]);
  const unread = props.inboxUnread ?? 0;
  return (
    <div className="places-nav">
      {PLACES.map((p, i) => {
        const isOpen = !props.rail && open === p.key;
        const here = current?.key === p.key;
        return (
          <div key={p.key} className={"place" + (isOpen ? " open" : "")}>
            <button
              className={"nav-item place-row" + (here ? " active" : "")}
              aria-label={p.label}
              aria-expanded={isOpen}
              aria-controls={props.rail ? undefined : `place-${p.key}`}
              onClick={() => (props.rail ? props.onNavigate(p.id) : setOpen(isOpen ? null : p.key))}
              title={`${p.label}: ${p.desc}${i < 9 ? ` (Ctrl+${i + 1})` : ""}`}
            >
              <span className="nav-icon" aria-hidden>
                <NavGlyph id={p.id} glyph={p.icon} />
              </span>
              {!props.rail && <span className="grow">{p.label}</span>}
              {!props.rail && p.key === "home" && unread > 0 && !isOpen && <span className="nav-count" aria-hidden>{unread > 99 ? "99+" : unread}</span>}
              {!props.rail && <span className="place-chev" aria-hidden>›</span>}
            </button>
            {isOpen && (
              <div className="place-pages" id={`place-${p.key}`} role="group" aria-label={`${p.label} pages`}>
                {placeTabs(p, props.advanced).map((t) => (
                  <button
                    key={t.id}
                    data-page={t.id}
                    className={"nav-item nav-sub" + (props.page === t.id ? " active" : "")}
                    aria-current={props.page === t.id ? "page" : undefined}
                    aria-label={t.label + (t.id === "inbox" && unread > 0 ? `, ${unread} unread` : "")}
                    onClick={() => props.onNavigate(t.id)}
                  >
                    {t.label}
                    {t.id === "inbox" && unread > 0 && <span className="nav-count" aria-hidden>{unread > 99 ? "99+" : unread}</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
