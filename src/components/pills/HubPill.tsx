// Pill Tabs: one hub pill and its hover dropdown (docs/superpowers/specs/2026-12-27-pill-tabs-app.md, "Hover menu").
// Mouse: pointing opens the menu after OPEN_MS, leaving closes it after CLOSE_MS; clicking the pill opens the hub's
// first page. Keyboard: focus, Enter, Space or ArrowDown open it; arrows move, Home/End jump, Esc closes. Touch: the
// first tap opens the menu, a second tap on the pill opens the first page.
import { useEffect, useRef, type FocusEvent, type KeyboardEvent } from "react";
import type { Page } from "../Sidebar";
import { NavGlyph } from "../NavGlyph";
import { isCurrent, pillHubOf, pillPages, type PillHub } from "../../lib/pillHubs";
import { PillIcon } from "./PillIcon";
import { openPillPage, type useHoverMenu } from "./useHoverMenu";

const SUB_ICON: Record<string, string> = { live: "cam", gestures: "hand", face: "ring", games: "ai", media: "attach", call: "chat" };

export interface HubPillProps {
  hub: PillHub;
  page: Page;
  advanced: boolean;
  devMode: boolean;
  menu: ReturnType<typeof useHoverMenu>;
  onNavigate: (p: Page) => void;
  /** The gear at the top right (Settings): an icon, no label. */
  iconOnly?: boolean;
  /** Small dot on the pill (unread Inbox, What's New). */
  dot?: boolean;
  /** Counts beside pages in the menu (Inbox). */
  counts?: Partial<Record<Page, number>>;
}

const focusVisible = (el: Element) => {
  try {
    return el.matches(":focus-visible");
  } catch {
    return false;
  }
};

export function HubPill(props: HubPillProps) {
  const { hub, menu } = props;
  const open = menu.open === hub.key;
  const here = pillHubOf(props.page)?.key === hub.key;
  const pages = pillPages(hub, props.advanced, props.devMode, props.page);
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const touch = useRef(false);
  const focusAt = useRef<number | null>(null);
  const items = () => [...(list.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])];
  const focusItem = (i: number) => {
    const all = items();
    if (all.length) all[((i % all.length) + all.length) % all.length].focus();
  };
  useEffect(() => {
    if (open && focusAt.current !== null) {
      focusItem(focusAt.current);
      focusAt.current = null;
    }
  }, [open]);
  const openAt = (i: number) => {
    if (open) return focusItem(i);
    focusAt.current = i;
    menu.now(hub.key);
  };
  const go = (p = pages[0] ?? hub.pages[0]) => {
    menu.now(null);
    openPillPage(p, props.onNavigate);
  };
  const pillKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openAt(0);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      openAt(-1);
    } else if (e.key === "Escape") {
      menu.now(null);
    } else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      const pills = [...(btn.current?.closest(".px-top")?.querySelectorAll<HTMLButtonElement>(".px-pill") ?? [])];
      const i = pills.indexOf(e.currentTarget);
      const next = pills[(i + (e.key === "ArrowRight" ? 1 : -1) + pills.length) % pills.length];
      if (next) {
        e.preventDefault();
        menu.now(null);
        next.focus();
      }
    }
  };
  const menuKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const all = items();
    const i = all.indexOf(document.activeElement as HTMLButtonElement);
    const moves: Record<string, number> = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: -1 };
    if (e.key in moves) {
      e.preventDefault();
      focusItem(moves[e.key]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      menu.now(null);
      btn.current?.focus();
    } else if (e.key === "Tab") {
      menu.now(null);
    }
  };
  const blur = (e: FocusEvent<HTMLDivElement>) => {
    if (open && !e.currentTarget.contains(e.relatedTarget as Node | null)) menu.leave();
  };
  const label = hub.label;
  return (
    <div className={"px-hub" + (open ? " open" : "")} onMouseEnter={() => menu.enter(hub.key)} onMouseLeave={() => menu.leave()} onBlur={blur}>
      <button
        ref={btn}
        className={(props.iconOnly ? "px-gearbtn px-pill icon" : "px-pill") + (here ? " on" : "")}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? `px-menu-${hub.key}` : undefined}
        aria-current={here ? "true" : undefined}
        aria-label={props.iconOnly ? label : undefined}
        title={props.iconOnly ? `${label} (Ctrl+9)` : hub.desc}
        data-hub={hub.key}
        onPointerDown={(e) => (touch.current = e.pointerType === "touch")}
        onFocus={(e) => focusVisible(e.currentTarget) && menu.enter(hub.key)}
        onKeyDown={pillKey}
        onClick={() => {
          if (touch.current && !open) return menu.now(hub.key);
          go();
        }}
      >
        <PillIcon n={hub.icon} s={props.iconOnly ? 17 : 15} />
        {!props.iconOnly && <span>{hub.label}</span>}
        {props.dot && <i className="px-dot" aria-hidden />}
      </button>
      {open && (
        <div className="px-menu" id={`px-menu-${hub.key}`} role="menu" aria-label={`${hub.label} pages`} ref={list} onKeyDown={menuKey}>
          {pages.map((p) => {
            const cur = isCurrent(p, hub, props.page);
            const n = props.counts?.[p.id];
            return (
              <button key={p.label} role="menuitem" tabIndex={-1} data-page={p.id} className={"px-mi" + (cur ? " on" : "")} aria-current={cur ? "page" : undefined} onClick={() => go(p)}>
                <span className="px-mi-ic">{p.sub ? <PillIcon n={SUB_ICON[p.sub] ?? hub.icon} /> : <NavGlyph id={p.id} glyph="•" />}</span>
                <span className="px-mi-l">{p.label}</span>
                {!!n && <em className="px-n">{n > 99 ? "99+" : n}</em>}
                {p.advanced && <em className="px-adv" title="Advanced">A</em>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
