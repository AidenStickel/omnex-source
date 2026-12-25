// The Launcher look (owner's pick for Installs and the Voice page): a search-first centered column of
// tiles, and a sheet that slides up over it with Back and Esc. Shared by InstallsPage and VoicePage;
// styles in src/launcher.css (class names keep the ins- prefix they started with on Installs).
import type { ReactNode } from "react";

/** A tile: icon, name and a count line. A badge (like "3") sits in its corner. */
export function LauncherTile(props: { icon: ReactNode; title: string; sub: string; active?: boolean; badge?: string; onOpen: () => void }) {
  return (
    <button className={`ins-tile ${props.active ? "on" : ""}`} onClick={props.onOpen} aria-label={`${props.title}: ${props.sub}`}>
      <span className="ins-tile-ico" aria-hidden>{props.icon}</span>
      <strong>{props.title}</strong>
      <span className="muted small">{props.sub}</span>
      {props.badge && <span className="ins-tile-badge">{props.badge}</span>}
    </button>
  );
}

/**
 * The sheet over the column: Back, the Esc hint, the icon, title and a line under it, then `tools` on the
 * right of the head. `children` follow the head (bars, the scrolling body). The page closes it on Esc.
 */
export function LauncherSheet(props: { id: string; icon: ReactNode; title: string; sub?: ReactNode; onBack: () => void; tools?: ReactNode; children: ReactNode }) {
  return (
    <div className="ins-sheet-wrap">
      <div className="ins-sheet" role="dialog" aria-modal="true" aria-labelledby={props.id}>
        <div className="ins-sheet-head">
          <button className="btn" onClick={props.onBack}>← Back</button>
          <kbd>Esc</kbd>
          <span className="ins-ti big" aria-hidden>{props.icon}</span>
          <div className="ins-sheet-title">
            <h2 id={props.id}>{props.title}</h2>
            {props.sub !== undefined && <span className="muted small">{props.sub}</span>}
          </div>
          <span className="grow" />
          {props.tools}
        </div>
        {props.children}
      </div>
    </div>
  );
}
