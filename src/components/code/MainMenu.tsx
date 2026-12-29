// 5.10 (N156): the Menu button's ten designs. Every page Omnex has, organized ten ways
// (docs/code-page-looks). The pages, their order and hidden pages come from the app's menu
// (Arrange menu), so all ten stay in step with the classic sidebar.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { arrangeHubs, NEWS_HUB, visibleHubs } from "../../lib/hubs";
import { PLACES, placeMenuEntries } from "../../lib/places";
import { useSettings } from "../../lib/settings";
import { NAVIGATE } from "../../lib/api";
import { useCodeCounts } from "../../lib/code";
import { NavGlyph } from "../NavGlyph";
import { useInboxUnread } from "../MenuExtras";
import { Ico } from "./Ico";
import type { Page } from "../Sidebar";

export const GROUPS = ["Work", "Create", "Automate", "Track", "Setup", "About"] as const;
const GROUP_OF: Record<string, (typeof GROUPS)[number]> = {
  overview: "Work", chat: "Work", code: "Work", browser: "Work", history: "Work", inbox: "Work", projects: "Work",
  documents: "Create", notes: "Create", voicecontrol: "Create", voice: "Create",
  automation: "Automate", usage: "Track",
  connections: "Setup", server: "Setup", installs: "Setup", studio: "Setup", accounts: "Setup", settings: "Setup", developer: "Setup",
  whatsnew: "About",
};
const DESC: Record<string, string> = {
  overview: "Your day at a glance", chat: "Talk to any AI", code: "Agents working in your projects", browser: "AI tasks in your own browser", history: "Every chat from every AI",
  inbox: "Approvals, alerts and Slack", projects: "Instructions, files and Drive", documents: "Write and edit with AI", notes: "Notes on every device",
  voicecontrol: "Voice commands, listening and voices", voice: "Voices, music and video", automation: "Queue, autopilot and workflows", usage: "Limits, spending, AI status", connections: "Connections and local models", server: "Docker, Tailscale, sync and backups",
  installs: "Apps, AI models and skills", studio: "Developer tools", accounts: "Claude, ChatGPT and GitHub", settings: "Look, phone and privacy",
  whatsnew: "What changed, and what's next",
};

/** N199: with seven places on, the groups are the places (Home … Settings) instead of GROUPS. */
export interface MenuPage { id: Page; label: string; glyph: string; group: string; desc: string; subs: { id: Page; label: string }[]; live?: string; state?: "need" | "run"; key?: number }

export const goPage = (p: string) => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: p }));

function readList(key: string, fallback: string[]): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? "null");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : fallback;
  } catch {
    return fallback;
  }
}
function writeList(key: string, v: string[]) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* storage unavailable */
  }
}

/** The pages for the menu, in your menu order, with live badges. */
export function useMenuPages(): MenuPage[] {
  const { settings } = useSettings();
  const inbox = useInboxUnread();
  const counts = useCodeCounts();
  return useMemo(() => {
    // N199: seven places: every page is its own entry, grouped by its place, so the menu reaches each in one click.
    if (settings.navPlaces) {
      return placeMenuEntries(settings.advancedMode, settings.devMode).map((e) => {
        const p: MenuPage = { id: e.id, label: e.label, glyph: e.icon, group: e.group, desc: e.desc, subs: [] };
        // A place's first page carries its Ctrl+number.
        const at = PLACES.findIndex((x) => x.id === e.id);
        if (at >= 0) p.key = at + 1;
        if (e.id === "inbox" && inbox > 0) { p.live = `${inbox > 99 ? "99+" : inbox} new`; p.state = "need"; }
        if (e.id === "code" && (counts.need || counts.run)) { p.live = counts.need ? `${counts.need} waiting` : `${counts.run} running`; p.state = counts.need ? "need" : "run"; }
        return p;
      });
    }
    const hubs = [...arrangeHubs(visibleHubs(settings.advancedMode), settings.menuOrder, settings.menuHidden), NEWS_HUB];
    const pages = hubs.map((h, i) => {
      const p: MenuPage = {
        id: h.id,
        label: h.label === "AI Chat" ? "Chat" : h.label,
        glyph: h.icon,
        group: GROUP_OF[h.id] ?? "Work",
        desc: DESC[h.id] ?? "",
        subs: (h.tabs ?? []).map((t) => ({ id: t.id, label: t.label })),
        key: i < 9 ? i + 1 : undefined,
      };
      if (h.id === "chat") p.subs = [{ id: "chat", label: "Chat" }, { id: "multi", label: "Multi-AI" }, { id: "images", label: "Images" }];
      if (h.id === "inbox" && inbox > 0) { p.live = `${inbox > 99 ? "99+" : inbox} new`; p.state = "need"; }
      if (h.id === "code" && (counts.need || counts.run)) { p.live = counts.need ? `${counts.need} waiting` : `${counts.run} running`; p.state = counts.need ? "need" : "run"; }
      return p;
    });
    // 5.12: Developer tools, as in the classic sidebar (Chat and Code replace that sidebar).
    if (settings.devMode) pages.push({ id: "developer", label: "Developer tools", glyph: "⌘", group: "Setup", desc: "Diagnostics and test tools", subs: [] });
    return pages;
  }, [settings.advancedMode, settings.devMode, settings.menuOrder, settings.menuHidden, settings.navPlaces, inbox, counts.need, counts.run]);
}

const Live = ({ p }: { p: MenuPage }) => (p.live ? <span className={"cx-live" + (p.state ? " cx-" + p.state : "")}>{p.live}</span> : null);
const G = ({ p, s = 16 }: { p: MenuPage; s?: number }) => <span className="cx-g" aria-hidden><NavGlyph id={p.id} glyph={p.glyph} size={s} /></span>;

export function MenuBody(props: { design: number; page: string; onGo: (p: Page) => void; onClose: () => void }) {
  const pages = useMenuPages();
  const { settings } = useSettings();
  const [q, setQ] = useState("");
  const [folded, setFolded] = useState<string[]>(() => readList("omnex.menuFolded", []));
  const [mega, setMega] = useState<string>("Work");
  const [favs, setFavs] = useState<string[]>(() => readList("omnex.menuFavs", ["chat", "code", "usage"]));
  const recent = readList("omnex.recentPages", ["usage", "inbox", "settings"]);
  const go = (id: Page) => {
    writeList("omnex.recentPages", [id, ...recent.filter((r) => r !== id)].slice(0, 5));
    props.onGo(id);
  };
  const inG = (g: string) => pages.filter((p) => p.group === g);
  const groups: string[] = (settings.navPlaces ? PLACES.map((p) => p.label) : [...GROUPS]).filter((g) => inG(g).length);
  const on = (p: MenuPage) => (props.page === p.id ? " cx-on" : "");
  const row = (p: MenuPage, extra?: ReactNode) => (
    <button key={p.id} className={"cx-mi" + on(p)} onClick={() => go(p.id)} title={p.desc}>
      <G p={p} />
      <span className="cx-ml">{p.label}</span>
      {extra ?? <Live p={p} />}
    </button>
  );
  const f = q.trim().toLowerCase();
  const match = (p: MenuPage) => !f || (p.label + " " + p.desc + " " + p.subs.map((s) => s.label).join(" ")).toLowerCase().includes(f);

  switch (props.design) {
    case 1:
      return (
        <div className="cx-mn cx-mn1">
          {groups.map((g) => {
            const closed = folded.includes(g);
            return (
              <div className="cx-mg" key={g}>
                <button className="cx-mg-h" onClick={() => { const n = closed ? folded.filter((x) => x !== g) : [...folded, g]; setFolded(n); writeList("omnex.menuFolded", n); }}>
                  {g}<Ico n={closed ? "chevR" : "chevD"} s={13} />
                </button>
                {!closed && inG(g).map((p) => row(p))}
              </div>
            );
          })}
        </div>
      );
    case 2:
      return (
        <div className="cx-mn cx-mn2">
          <div className="cx-mn-top"><b>All pages</b><span className="cx-m">{pages.length} pages in {groups.length} groups</span></div>
          <div className="cx-cols">
            {(settings.navPlaces ? [groups.slice(0, 2), groups.slice(2, 5), groups.slice(5)] : [["Work"], ["Create", "Automate"], ["Track", "Setup", "About"]]).map((col, i) => (
              <div key={i}>
                {col.filter((g) => inG(g).length).map((g) => (
                  <div className="cx-cg" key={g}>
                    <div className="cx-cap">{g}</div>
                    {inG(g).map((p) => (
                      <button key={p.id} className="cx-mi2" onClick={() => go(p.id)}>
                        <G p={p} />
                        <span><b>{p.label}</b><small>{p.desc}</small></span>
                        <Live p={p} />
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      );
    case 3:
      return (
        <div className="cx-mn cx-mn3">
          {groups.map((g) => (
            <div key={g}>
              <div className="cx-cap">{g}</div>
              <div className="cx-tiles">
                {inG(g).map((p) => (
                  <button key={p.id} className={"cx-tile" + on(p)} onClick={() => go(p.id)} title={p.desc}>
                    <G p={p} s={18} />
                    <span>{p.label}</span>
                    {p.live && <em className={p.state ? "cx-" + p.state : ""}>{p.live}</em>}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      );
    case 4: {
      const need = pages.filter((p) => p.state === "need");
      const run = pages.filter((p) => p.state === "run");
      const rest = pages.filter((p) => !p.state);
      const st = (p: MenuPage, cls: string) => (
        <button key={p.id} className={"cx-st-row cx-" + cls} onClick={() => go(p.id)}>
          <i className={"cx-dot cx-" + cls} />
          <span><b>{p.label}</b><small>{p.live}</small></span>
          <Ico n="chevR" s={14} />
        </button>
      );
      return (
        <div className="cx-mn cx-mn4">
          <div className="cx-cap">Needs you</div>
          {need.length ? need.map((p) => st(p, "need")) : <p className="cx-empty">Nothing is waiting for you.</p>}
          <div className="cx-cap">Running</div>
          {run.length ? run.map((p) => st(p, "run")) : <p className="cx-empty">Nothing is running.</p>}
          <div className="cx-cap">Everything else</div>
          <div className="cx-rest">{rest.map((p) => row(p, <></>))}</div>
        </div>
      );
    }
    case 5:
      return (
        <div className="cx-mn cx-mn5">
          <div className="cx-grab" />
          <div className="cx-mn-top"><b>Menu</b><button className="cx-ib" onClick={props.onClose} aria-label="Close the menu"><Ico n="x" s={15} /></button></div>
          {groups.map((g) => (
            <div key={g}>
              <div className="cx-cap">{g}</div>
              <div className="cx-grid4">
                {inG(g).map((p) => (
                  <button key={p.id} className={"cx-ic" + on(p)} onClick={() => go(p.id)} title={p.desc}>
                    <span className="cx-icb"><G p={p} s={18} />{p.live && <i className={"cx-pip" + (p.state ? " cx-" + p.state : "")} />}</span>
                    <span>{p.label}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      );
    case 6: {
      const rec = recent.map((id) => pages.find((p) => p.id === id)).filter((p): p is MenuPage => !!p).slice(0, 3);
      const list = pages.filter(match);
      const cm = (p: MenuPage, hl: boolean) => (
        <button key={p.id} className={"cx-cm" + (hl ? " cx-hl" : "")} onClick={() => go(p.id)}>
          <G p={p} />
          <span className="cx-ml">{p.label}</span>
          <Live p={p} />
          {p.key && <kbd>Ctrl {p.key}</kbd>}
        </button>
      );
      return (
        <div className="cx-mn cx-mn6">
          <label className="cx-cmd">
            <Ico n="search" s={15} />
            <input autoFocus placeholder="Go to a page or tab…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && list[0]) go(list[0].id); }} aria-label="Go to a page" />
            <kbd>Enter</kbd>
          </label>
          {!f && <><div className="cx-cap">Recent</div>{rec.map((p) => cm(p, false))}<div className="cx-cap">All pages</div></>}
          {list.map((p, i) => cm(p, !!f && i === 0))}
          {!list.length && <p className="cx-m cx-pad">No page matches.</p>}
        </div>
      );
    }
    case 7: {
      const g = groups.includes(mega) ? mega : groups[0];
      return (
        <div className="cx-mn cx-mn7">
          <div className="cx-mg-l">
            {groups.map((x) => (
              <button key={x} className={x === g ? "cx-on" : ""} onClick={() => setMega(x)} onMouseEnter={() => setMega(x)}>
                {x}<span className="cx-m">{inG(x).length}</span><Ico n="chevR" s={13} />
              </button>
            ))}
            <button className="cx-mg-foot" onClick={() => go("settings")}><Ico n="edit" s={14} /> Change the look</button>
          </div>
          <div className="cx-mg-r">
            <div className="cx-cap">{g}</div>
            {inG(g).map((p) => (
              <div className="cx-mp" key={p.id}>
                <button className="cx-mp-h" onClick={() => go(p.id)}><G p={p} /><b>{p.label}</b><Live p={p} /></button>
                <small>{p.desc}</small>
                {p.subs.length > 1 && <div className="cx-subs">{p.subs.map((s) => <button key={s.id} onClick={() => go(s.id)}>{s.label}</button>)}</div>}
              </div>
            ))}
          </div>
        </div>
      );
    }
    case 8:
      return (
        <div className="cx-mn cx-mn8">
          {groups.map((g) => (
            <div className="cx-dg" key={g}>
              <div className="cx-cap">{g}</div>
              {inG(g).map((p) => (
                <button key={p.id} className={"cx-dr" + on(p)} onClick={() => go(p.id)}>
                  <span>{p.label}</span>
                  {p.key ? <kbd>Ctrl {p.key}</kbd> : p.live ? <small>{p.live}</small> : null}
                </button>
              ))}
            </div>
          ))}
        </div>
      );
    case 9: {
      const card = (p: MenuPage) => (
        <div className={"cx-fc" + on(p)} key={p.id}>
          <button className="cx-fc-b" onClick={() => go(p.id)}><G p={p} s={18} /><span><b>{p.label}</b><small>{p.desc}</small></span><Live p={p} /></button>
          <button className={"cx-star" + (favs.includes(p.id) ? " cx-on" : "")} onClick={() => { const n = favs.includes(p.id) ? favs.filter((x) => x !== p.id) : [...favs, p.id]; setFavs(n); writeList("omnex.menuFavs", n); }} title={favs.includes(p.id) ? "Remove from favorites" : "Add to favorites"} aria-pressed={favs.includes(p.id)}>
            <Ico n="star" s={14} />
          </button>
        </div>
      );
      const fav = pages.filter((p) => favs.includes(p.id));
      return (
        <div className="cx-mn cx-mn9">
          <div className="cx-cap">Favorites</div>
          {fav.length ? fav.map(card) : <p className="cx-m cx-pad">Star a page to keep it here.</p>}
          <div className="cx-cap">Everything</div>
          {pages.filter((p) => !favs.includes(p.id)).map(card)}
        </div>
      );
    }
    default: {
      const vis = groups.map((g) => inG(g).filter(match)).filter((ps) => ps.length);
      // N199: with seven places, each row of icons is named after its place.
      return (
        <div className="cx-mn cx-mn10">
          <label className="cx-cmd">
            <Ico n="search" s={15} />
            <input autoFocus placeholder="Find a page" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { const first = vis[0]?.[0]; if (e.key === "Enter" && first) go(first.id); }} aria-label="Find a page" />
          </label>
          {vis.map((ps, i) => (
            <div key={i}>
              {i > 0 && <hr />}
              {settings.navPlaces && <div className="cx-cap">{ps[0].group}</div>}
              <div className="cx-grid5">
                {ps.map((p) => (
                  <button key={p.id} className={"cx-lc" + on(p)} onClick={() => go(p.id)} title={`${p.label}: ${p.desc}`}>
                    <span className="cx-icb"><G p={p} s={19} />{p.live && <i className={"cx-pip" + (p.state ? " cx-" + p.state : "")} />}</span>
                    <span>{p.label}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
          {!vis.length && <p className="cx-m cx-pad">No page matches.</p>}
        </div>
      );
    }
  }
}

/** The big Menu button (owner: much bigger, easy to see). */
export function MenuButton(props: { open: boolean; onToggle: () => void; small?: boolean; btnRef?: React.Ref<HTMLButtonElement> }) {
  const counts = useCodeCounts();
  const inbox = useInboxUnread();
  const need = counts.need + inbox;
  return (
    <button ref={props.btnRef} className={"cx-menubtn" + (props.small ? " cx-small" : " cx-big") + (props.open ? " cx-open" : "")} onClick={props.onToggle} aria-expanded={props.open} title="All pages (Ctrl+M)">
      <Ico n="menu" s={props.small ? 16 : 22} />
      <span>Menu</span>
      {need > 0 && !props.open && <em className="cx-mb-need" title={`${need} need${need === 1 ? "s" : ""} you`}>{need > 99 ? "99+" : need}</em>}
      <Ico n={props.open ? "chevU" : "chevD"} s={props.small ? 14 : 16} />
    </button>
  );
}

/** Opens a floating menu next to its button; closes on Escape or a click outside. */
export function FloatingMenu(props: { anchor: HTMLElement | null; children: ReactNode; onClose: () => void; wide?: boolean }) {
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  const close = useRef(props.onClose);
  close.current = props.onClose;
  const anchor = props.anchor;
  useEffect(() => {
    const place = () => {
      const side = anchor?.closest(".cx-shellside") as HTMLElement | null;
      const r = (side ?? anchor)?.getBoundingClientRect();
      const b = anchor?.getBoundingClientRect();
      if (!r || !b) return;
      // A button low on the screen (the rail's Menu) opens the menu upward from it.
      const low = b.top > window.innerHeight / 2;
      const n = low ? { left: r.right + 8, bottom: Math.max(8, window.innerHeight - b.bottom) } : { left: r.right + 8, top: Math.max(8, b.top) };
      setPos((p) => (p && p.left === n.left && p.top === n.top && p.bottom === n.bottom ? p : n));
    };
    place();
    window.addEventListener("resize", place);
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") close.current(); };
    window.addEventListener("keydown", k);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("keydown", k); };
  }, [anchor]);
  // 5.12: move focus into the menu when it opens (unless a design already focused its search box).
  const box = useRef<HTMLDivElement>(null);
  const placed = !!pos;
  useEffect(() => {
    if (!placed || !box.current || box.current.contains(document.activeElement)) return;
    box.current.querySelector<HTMLElement>("input, button, [tabindex]")?.focus();
  }, [placed]);
  if (!pos) return null;
  return (
    <>
      <div className="cx-float-scrim" onClick={props.onClose} />
      <div ref={box} className="cx-float-menu" style={pos.bottom !== undefined ? { left: pos.left, bottom: pos.bottom, top: "auto", maxHeight: `calc(100vh - ${pos.bottom + 12}px)` } : { left: pos.left, top: pos.top, maxHeight: `calc(100vh - ${(pos.top ?? 0) + 12}px)` }} role="dialog" aria-label="All pages">
        {props.children}
      </div>
    </>
  );
}
