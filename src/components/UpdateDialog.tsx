// "Update available" → "Downloading update" dialog, matching NestEgg's flow.

import { useEffect } from "react";
import { formatMB, RELEASES_URL } from "../lib/updater";
import type { UpdaterState } from "../lib/useUpdater";

export function UpdateDialog({ u, currentVersion }: { u: UpdaterState; currentVersion: string }) {
  const working = u.phase === "downloading" || u.phase === "installing";

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && !working && u.later();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [u, working]);

  if (!u.dialogOpen || !u.update) return null;
  const up = u.update;
  const p = u.progress;
  const fraction = p && p.total ? Math.min(1, p.received / p.total) : null;
  const date = up.date ? new Date(up.date.replace(" ", "T")).toLocaleDateString() : null;

  return (
    <div className="modal-backdrop" onClick={() => !working && u.later()}>
      <div
        className="modal update-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="update-title"
        onClick={(e) => e.stopPropagation()}
      >
        {!working && u.phase !== "error" && (
          <>
            <h2 id="update-title">Update available</h2>
            <p className="update-versions">
              <span className="muted">{currentVersion}</span> → <strong>{up.version}</strong>
              {date && <span className="muted small"> · released {date}</span>}
            </p>
            <div className="overline">WHAT'S NEW</div>
            <div className="update-notes">{up.body?.trim() || "See What's New after updating."}</div>
            <p className="muted small">
              Downloads from GitHub ({RELEASES_URL.replace("https://", "")}). The file's signature is checked before it
              installs. Omnex closes and restarts during the install.
            </p>
            <div className="modal-actions">
              <button className="btn btn-ghost" onClick={u.later}>
                Later
              </button>
              <button className="btn" onClick={() => void u.skip()}>
                Skip this version
              </button>
              <button className="btn btn-primary" autoFocus onClick={() => void u.install()}>
                Download and install
              </button>
            </div>
          </>
        )}

        {working && (
          <>
            <h2 id="update-title">{u.phase === "installing" ? "Installing update" : "Downloading update"}</h2>
            <div
              className={"progress" + (fraction === null || u.phase === "installing" ? " indeterminate" : "")}
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={fraction !== null ? Math.round(fraction * 100) : undefined}
            >
              <div className="progress-fill" style={{ width: fraction !== null ? `${fraction * 100}%` : undefined }} />
            </div>
            <p className="muted small">
              {u.phase === "installing"
                ? "Verified. Running the installer; Omnex will restart…"
                : p && p.total
                  ? `${formatMB(p.received)} of ${formatMB(p.total)} (${Math.round((fraction ?? 0) * 100)}%)`
                  : p
                    ? `${formatMB(p.received)} downloaded`
                    : "Starting…"}
            </p>
          </>
        )}

        {u.phase === "error" && (
          <>
            <h2 id="update-title">Update failed</h2>
            <p className="error-text">{u.message}</p>
            <div className="modal-actions">
              <button className="btn" onClick={u.later}>
                Close
              </button>
              <button className="btn btn-primary" onClick={() => void u.install()}>
                Try again
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
