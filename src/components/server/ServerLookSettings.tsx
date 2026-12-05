// 5.11: Settings → Appearance → Server page: pick one of the five Server page looks.
import { useSettings } from "../../lib/settings";
import { DEFAULT_SERVER_LOOK, SERVER_LOOKS } from "../../lib/serverLooks";

const thumbs = import.meta.glob("../../assets/looks/server-*.jpg", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const thumb = (n: number) => thumbs[`../../assets/looks/server-${String(n).padStart(2, "0")}.jpg`];

export function ServerLookSettings() {
  const { settings, set } = useSettings();
  return (
    <div className="card">
      <h3>Server page</h3>
      <p className="muted small">How the Server page is organized. Every look has the same information and buttons. The default for everyone is 1. Tabbed Console.</p>
      <div className="look-grid" role="radiogroup" aria-label="Server page look">
        {SERVER_LOOKS.map((l) => (
          <button key={l.id} role="radio" aria-checked={settings.serverLook === l.id} className={"look-card" + (settings.serverLook === l.id ? " active" : "")} onClick={() => void set("serverLook", l.id)}>
            {thumb(l.id) && <img src={thumb(l.id)} alt="" loading="lazy" />}
            <b>
              {l.id}. {l.name}
              {l.id === DEFAULT_SERVER_LOOK ? " (default)" : ""}
            </b>
            <small>{l.blurb}</small>
          </button>
        ))}
      </div>
      <div className="row">
        <button className="btn btn-ghost" disabled={settings.serverLook === DEFAULT_SERVER_LOOK} onClick={() => void set("serverLook", DEFAULT_SERVER_LOOK)}>
          Back to the default (1. Tabbed Console)
        </button>
      </div>
    </div>
  );
}
