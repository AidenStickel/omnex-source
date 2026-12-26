// Redesign 2026-12, menu M3's mega-menu (docs/redesign-concepts/shots/m3-*.png): find a page, Pinned and Recent
// on the left, then every page in seven columns, one per place. Esc or a click outside closes it. M3 has no
// width to drag, so its bottom edge drags the panel's height instead (remembered on this device).
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Ico } from "../code/Ico";
import { NavGlyph } from "../NavGlyph";
import type { Page } from "../Sidebar";
import { pageLabel, shellPlaceOf, type usePinned } from "./shellData";
import type { Place } from "../../lib/places";
import { openFeedback, openTour, PageRow } from "./ShellParts";

const H_KEY = "omnex.device.megaHeight";
const H_MIN = 260;
const H_MAX = 760;

export function MegaMenu(props: { onNews: () => void; news: boolean; places: Place[]; page: Page; recent: Page[]; pins: ReturnType<typeof usePinned>; unread: number; onGo: (p: Page) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const box = useRef<HTMLInputElement>(null);
  const [height, setHeight] = useState<number | null>(() => {
    const n = Number(localStorage.getItem(H_KEY));
    return n >= H_MIN && n <= H_MAX ? n : null;
  });
  useEffect(() => { box.current?.focus(); }, []);
  useEffect(() => {
    const k = (e: globalThis.KeyboardEvent) => { if (e.key === "Escape") props.onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [props.onClose]);
  const setH = (h: number) => {
    const v = Math.round(Math.min(H_MAX, Math.max(H_MIN, h)));
    setHeight(v);
    try { localStorage.setItem(H_KEY, String(v)); } catch { /* storage unavailable */ }
  };
  const drag = (e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const top = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect().top;
    const move = (ev: globalThis.PointerEvent) => setH(ev.clientY - top);
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    const now = height ?? (e.currentTarget.parentElement as HTMLElement).offsetHeight;
    if (e.key === "ArrowUp") setH(now - 24);
    else if (e.key === "ArrowDown") setH(now + 24);
    else return;
    e.preventDefault();
  };
  const go = (p: Page) => { props.onGo(p); props.onClose(); };
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (label: string, place: string) => words.every((w) => `${label} ${place}`.toLowerCase().includes(w));
  const here = shellPlaceOf(props.page)?.key;
  const total = props.places.reduce((n, p) => n + p.tabs.length, 0);
  const first = words.length ? props.places.flatMap((p) => p.tabs.filter((t) => hit(t.label, p.label)))[0] : undefined;
  return (
    <>
      <div className="sh-veil" onClick={props.onClose} />
      <div className="sh-mega" role="dialog" aria-label="Every page" style={height ? { height } : undefined}>
        <div className="sh-mg-l">
          <label className="sh-mg-s">
            <Ico n="search" s={14} />
            <input ref={box} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && first) go(first.id); }} placeholder="Find a page" aria-label="Find a page" />
          </label>
          {props.pins.pinned.length > 0 && <div className="sh-sec">Pinned</div>}
          {props.pins.pinned.map((id) => <PageRow key={id} id={id} current={props.page} onGo={go} pinned onPin={props.pins.toggle} count={id === "inbox" ? props.unread : 0} />)}
          {props.recent.length > 0 && <div className="sh-sec">Recent</div>}
          {props.recent.map((id) => <PageRow key={id} id={id} current={props.page} onGo={go} />)}
        </div>
        <div className="sh-mg-c">
          {props.places.map((p) => {
            const tabs = p.tabs.filter((t) => hit(t.label, p.label));
            if (words.length && tabs.length === 0) return null;
            return (
              <div key={p.key} className={"sh-mg-col" + (here === p.key ? " cur" : "")}>
                <button className="sh-mg-t" onClick={() => go(p.id)}><span className="sh-ic" aria-hidden><NavGlyph id={p.id} glyph={p.icon} /></span><b>{p.label}</b></button>
                <small>{p.desc}</small>
                {tabs.map((t) => (
                  <button key={t.id} className={"sh-mg-it" + (props.page === t.id ? " on" : "")} aria-current={props.page === t.id ? "page" : undefined} onClick={() => go(t.id)}>
                    <span className="sh-lb">{pageLabel(t.id)}</span>
                    {t.advanced && <span className="sh-adv">Adv.</span>}
                    {t.id === "inbox" && props.unread > 0 && <em className="sh-n">{props.unread}</em>}
                  </button>
                ))}
              </div>
            );
          })}
        </div>
        <div className="sh-mg-f">
          <Ico n="menu" s={13} />
          <span>All {total} pages in {props.places.length} places. Type to find one, Enter opens it, Esc closes. Drag the bottom edge to resize.</span>
          <span className="grow" />
          <button className="sh-mg-a" onClick={() => { props.onNews(); props.onClose(); }}>What's New{props.news ? " ·  new" : ""}</button>
          <button className="sh-mg-a" onClick={() => { openTour(); props.onClose(); }}>Tutorial (F1)</button>
          <button className="sh-mg-a" onClick={() => { openFeedback(); props.onClose(); }}>Feedback</button>
        </div>
        <div className="sh-mg-edge" role="separator" aria-orientation="horizontal" aria-label="Resize the menu panel" aria-valuenow={height ?? undefined} aria-valuemin={H_MIN} aria-valuemax={H_MAX} tabIndex={0} onPointerDown={drag} onKeyDown={keys} onDoubleClick={() => { setHeight(null); try { localStorage.removeItem(H_KEY); } catch { /* storage unavailable */ } }} title="Drag to resize · double-click to reset" />
      </div>
    </>
  );
}
