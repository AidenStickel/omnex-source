// Clean Slate Settings (Pill Tabs phase 2, P2-E): the example's left list (search, the categories, a footer)
// and the open category on the right (docs/overhaul-looks/preview/r2-cs-a.js, "settings"). The cards inside are
// the same ones the classic folding list shows. While searching, every matching category shows, one under another.
import { useEffect, useState, type ReactNode, type RefObject } from "react";
import { NAVIGATE } from "../../lib/api";
import { groupMatches, readCategory, saveCategory, type GroupId, type SettingsGroupDef } from "./settingsGroups";
import { SsIcon } from "./icons";

export function SettingsList(props: {
  groups: SettingsGroupDef[];
  query: string;
  setQuery: (q: string) => void;
  searchRef: RefObject<HTMLInputElement | null>;
  boxRef: RefObject<HTMLDivElement | null>;
  body: (id: GroupId) => ReactNode;
  top?: ReactNode;
}) {
  const { groups, query, setQuery } = props;
  const ids = groups.map((g) => g.id as string);
  const idsKey = ids.join(",");
  const [cur, setCur] = useState<string>(() => readCategory(ids));
  // A voice command (gloves) can pick a category while Settings is open: it asks to open Settings again.
  useEffect(() => {
    const again = (e: Event) => (e as CustomEvent).detail === "settings" && setCur(readCategory(idsKey.split(",")));
    window.addEventListener(NAVIGATE, again);
    return () => window.removeEventListener(NAVIGATE, again);
  }, [idsKey]);
  const shown = groups.find((g) => g.id === cur) ?? groups[0];
  useEffect(() => {
    if (shown) saveCategory(shown.id);
  }, [shown]);
  const q = query.trim().toLowerCase();
  const hits = q ? groups.filter((g) => groupMatches(g, q)) : groups;
  const pick = (id: string) => {
    setQuery("");
    setCur(id);
  };
  const block = (g: SettingsGroupDef, sum: boolean) => (
    <div key={g.id} className="ss-grp">
      <h2>{g.title}</h2>
      {sum && <p className="ss-sum">{g.summary}</p>}
      <div className="ss-gb">{props.body(g.id)}</div>
    </div>
  );
  return (
    <div className="ss-set">
      <aside className="ss-side">
        <label className="ss-find">
          <SsIcon n="search" s={14} />
          <input ref={props.searchRef} type="text" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a setting" aria-label="Search settings" />
          {query ? <button className="ss-x" onClick={() => setQuery("")} aria-label="Clear search">✕</button> : <kbd>Ctrl F</kbd>}
        </label>
        <nav className="ss-cats" aria-label="Settings categories">
          {hits.map((g) => {
            const on = !q && g.id === shown?.id;
            return (
              <button key={g.id} className={on ? "on" : ""} aria-current={on ? "page" : undefined} onClick={() => pick(g.id)} title={g.summary}>
                <SsIcon n={g.ico} />
                <span>{g.title}</span>
              </button>
            );
          })}
        </nav>
        <small className="ss-tip">
          <SsIcon n="gear" s={12} /> Each hub's gear opens its own category here.
        </small>
      </aside>
      <section className="ss-main" ref={props.boxRef}>
        {props.top}
        {q ? (hits.length ? hits.map((g) => block(g, false)) : <p className="muted set-none">No settings match “{query}”.</p>) : shown && block(shown, true)}
      </section>
    </div>
  );
}
