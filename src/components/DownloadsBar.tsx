// Downloads bar (Concept 1 "Steam Strip"): always along the bottom of the window. Left: Get more in
// Installs. Middle (opens the Downloads page): what is downloading, %, a progress line, speed, time left
// and "+N more". Right: update checks and Pause all.
import "../downloadsBar.css";
import { NAVIGATE } from "../lib/api";
import { barView, DOWNLOADS_PAGE, initials } from "../lib/downloads";
import { useSettings } from "../lib/settings";
import { toast } from "../lib/shellEvents";
import { dlPauseAll, useDownloads } from "../lib/useDownloads";

const go = (page: string) => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: page }));

export function DownloadsBar() {
  const { snap } = useDownloads();
  const { settings, set } = useSettings();
  const v = barView(snap);
  const pausable = snap.active.filter((j) => j.pausable);
  const allPaused = pausable.length > 0 && pausable.every((j) => j.state === "paused");
  const pct = v.pct == null ? null : Math.round(v.pct);
  return (
    <footer className="dl-bar" aria-label="Downloads">
      <button className="dl-bar-side" onClick={() => go("installs")} title="Get more in Installs" aria-label="Get more in Installs">
        <span aria-hidden>⤓</span> <span className="dl-bar-t">Get more in Installs</span>
      </button>
      <button className={"dl-bar-mid" + (v.busy ? " busy" : "")} onClick={() => go(DOWNLOADS_PAGE)} title="Open Downloads">
        <span className="dl-bar-top">
          <span className="dl-bar-lab">Downloads</span>
          {v.busy ? (
            <>
              <span className={"dl-bar-ico k-" + (v.kind ?? "file")} aria-hidden>{v.kind === "update" ? "◆" : initials(v.name)}</span>
              <b className="dl-bar-name">{v.name}</b>
              {pct != null && <span className="dl-bar-pct">{pct}%</span>}
              <span className="dl-bar-sp" />
              <span className="dl-bar-dim">{[v.speed, v.left].filter(Boolean).join(" · ")}</span>
            </>
          ) : (
            <>
              <span className="dl-bar-dim dl-bar-name">{v.note}</span>
              <span className="dl-bar-sp" />
            </>
          )}
          {v.more > 0 && <span className="dl-bar-more">+{v.more} more</span>}
        </span>
        <span className="dl-bar-line" aria-hidden>
          <i className={pct == null && v.busy ? "unknown" : ""} style={{ width: `${pct ?? (v.busy ? 100 : 0)}%` }} />
        </span>
      </button>
      <span className="dl-bar-side r">
        <button className="dl-bar-plain" onClick={() => void set("updateAutoCheck", !settings.updateAutoCheck)} title="Check for Omnex updates by itself">
          Update checks {settings.updateAutoCheck ? "on" : "off"}
        </button>
        <button
          className="dl-bar-ib"
          disabled={!pausable.length}
          onClick={() => void dlPauseAll(!allPaused).catch((e) => toast("Downloads", String(e)))}
          title={allPaused ? "Resume all" : "Pause all"}
          aria-label={allPaused ? "Resume all" : "Pause all"}
        >
          {allPaused ? "▶" : "❚❚"}
        </button>
      </span>
    </footer>
  );
}
