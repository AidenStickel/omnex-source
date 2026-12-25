// Settings → Voice control → "Omnex makes commands by itself": how often, which AI, and from what.
import { useEffect, useState } from "react";
import { api, errorText } from "../../lib/api";
import { AUTO_KEY, DEFAULT_AUTO, parseAutoPrefs, type AutoPrefs } from "../../lib/voice/autoCommands";

const SOURCES: [keyof AutoPrefs["sources"], string][] = [
  ["installs", "New apps and projects"],
  ["repeats", "Things I say again and again"],
  ["failures", "Things I asked for that didn't work"],
  ["chats", "Requests I repeat in my Omnex chats"],
];

export function AutoCommandsSettings() {
  const [p, setP] = useState<AutoPrefs | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void api.settingsAll().then((raw) => setP(parseAutoPrefs(raw[AUTO_KEY]))).catch(() => setP(DEFAULT_AUTO));
  }, []);
  if (!p) return null;
  const put = (next: AutoPrefs) => {
    setP(next);
    void api.settingsSet(AUTO_KEY, JSON.stringify(next)).catch((e) => setMsg(errorText(e)));
  };
  const now = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await (await import("./autoRunner")).runAuto("asked");
      const waiting = r.made.filter((c) => !c.on).length;
      setMsg(r.skipped ?? `${r.added} new: ${r.made.length} routine${r.made.length === 1 ? "" : "s"} (${waiting} waiting for your OK) and ${r.added - r.made.length} for new apps and projects.${r.fixed ? ` Fixed ${r.fixed}.` : ""}${r.off ? ` Switched off ${r.off} whose app or folder is gone.` : ""}`);
    } catch (e) {
      setMsg(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <details>
      <summary className="small">Omnex makes commands by itself</summary>
      <div className="stack small" style={{ gap: 6 }}>
        <label>
          How often
          <select className="input" value={p.when} onChange={(e) => put({ ...p, when: e.target.value as AutoPrefs["when"] })} aria-label="How often">
            <option value="idle">In the background when the PC is idle (never in Game mode; right away after an install)</option>
            <option value="daily">Once a day</option>
            <option value="asked">Only when I say “update voice commands”</option>
          </select>
        </label>
        {p.when === "daily" && <input className="input" type="time" value={p.time} onChange={(e) => put({ ...p, time: e.target.value || "09:00" })} aria-label="Time of day" style={{ width: 120 }} />}
        <label>
          Which AI thinks them up
          <select className="input" value={p.brain} onChange={(e) => put({ ...p, brain: e.target.value as AutoPrefs["brain"] })} aria-label="Which AI">
            <option value="local">Home AI only (free, private)</option>
            <option value="cloud">Home AI, then my cloud AI for hard ones (uses my plan)</option>
          </select>
        </label>
        <div role="group" aria-label="Make commands from">
          {SOURCES.map(([k, label]) => (
            <label key={k} className="row toggle">
              <input type="checkbox" checked={p.sources[k]} onChange={(e) => put({ ...p, sources: { ...p.sources, [k]: e.target.checked } })} /> <span>{label}</span>
            </label>
          ))}
        </div>
        <p className="muted">Safe ones (open, show, play, search) turn on at once and you get a note; ones that close, delete, send or type wait under “Suggested by Omnex”.</p>
        <div className="row" style={{ gap: 8, alignItems: "center" }}>
          <button className="btn btn-sm" disabled={busy} onClick={() => void now()}>{busy ? "Looking…" : "Make commands now"}</button>
          {msg && <span>{msg}</span>}
        </div>
      </div>
    </details>
  );
}
