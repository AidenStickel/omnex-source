import { CHANGELOG } from "../lib/changelog";
import { HubActions } from "../components/pills/PillShell";
import { OPEN_WHATS_NEW_TOUR } from "../components/Tour";
import { cmpVersion, isBuilt, RELEASES } from "../lib/roadmap";

const SHIPPED = CHANGELOG.map((r) => r.version);

export function WhatsNewPage({ version }: { version: string }) {
  // 5.12: numeric compare ("5.7" < "5.11") and shipped releases never show as coming next.
  const next = RELEASES.filter((r) => !isBuilt(r, SHIPPED) && cmpVersion(r.id, version.split(".").slice(0, 2).join(".")) > 0).slice(0, 2);
  return (
    <div className="page">
      <div className="row whatsnew-head">
        <h1 className="grow pg-dup">What's New</h1>
        <HubActions>
        <button className="btn btn-primary" onClick={() => window.dispatchEvent(new Event(OPEN_WHATS_NEW_TOUR))} title="A guided tour of the new features on the real screens">
          ▶ Show me what's new
        </button>
        </HubActions>
      </div>
      {CHANGELOG.map((r) => (
        <article key={r.version} className="card release">
          <header className="release-head">
            <h2>
              {r.version} · {r.title}
            </h2>
            {r.version === version && <span className="badge badge-live">installed</span>}
            <span className="muted small">{new Date(r.date + "T12:00:00").toLocaleDateString()}</span>
          </header>
          <ul className="list bullets">
            {r.highlights.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
          {r.fixes && r.fixes.length > 0 && (
            <>
              <h4>Fixes</h4>
              <ul className="list bullets">
                {r.fixes.map((h) => (
                  <li key={h}>{h}</li>
                ))}
              </ul>
            </>
          )}
        </article>
      ))}
      {next.length > 0 && (
        <div className="card">
          <h3>Coming next</h3>
          <ul className="list">
            {next.map((r) => (
              <li key={r.id}>
                <strong>
                  {r.id} · {r.name}
                </strong>{" "}
                <span className="muted">— {r.goal}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
