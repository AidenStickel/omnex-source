// 5.10: Settings → Appearance (the Chat / Code look and the Menu design, each part changeable) and
// Settings → General → Code sessions (notifications, how many run at once, auto-import).
import { useEffect, useState } from "react";
import { useSettings } from "../../lib/settings";
import { DIALOG_STYLES, ENV_STYLES, LOOKS, MENUS, PICKER_PLACES, resolveLook, SWITCH_STYLES, type LookParts } from "../../lib/looks";
import { codeCall, type Snapshot } from "../../lib/code";
import { errorText } from "../../lib/api";
import "../../code.css";
import "../../code2.css";

const thumbs = import.meta.glob("../../assets/looks/*.jpg", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const thumb = (kind: "look" | "menu", n: number) => thumbs[`../../assets/looks/${kind}-${String(n).padStart(2, "0")}.jpg`];

export function LookSettings() {
  const { settings, set } = useSettings();
  const cur = resolveLook(settings.codeLook, settings.menuStyle, settings.codeParts);
  const over = (() => { try { return JSON.parse(settings.codeParts || "{}") as Partial<LookParts>; } catch { return {}; } })();
  const setPart = <K extends keyof LookParts>(k: K, v: LookParts[K]) => {
    const base = LOOKS.find((l) => l.id === cur.look)!.parts;
    const next = { ...over, [k]: v } as Partial<LookParts>;
    if (base[k] === v) delete next[k];
    void set("codeParts", Object.keys(next).length ? JSON.stringify(next) : "");
  };
  const isDefault = settings.codeLook === 7 && settings.menuStyle === 10 && !settings.codeParts;
  return (
    <div className="card">
      <h3>Chat and Code layout</h3>
      <p className="muted small">How the side panel on the Chat and Code pages looks, and how the big Menu button lists every page. The default for everyone is 7. Split Panel with menu 10. Icon launcher.</p>
      <div className="theme-group-title">Look</div>
      <div className="look-grid" role="radiogroup" aria-label="Look">
        {LOOKS.map((l) => (
          <button key={l.id} role="radio" aria-checked={cur.look === l.id} className={"look-card" + (cur.look === l.id ? " active" : "")} onClick={() => { void set("codeLook", l.id); void set("codeParts", ""); }}>
            {thumb("look", l.id) && <img src={thumb("look", l.id)} alt="" loading="lazy" />}
            <b>{l.id}. {l.name}{l.id === 7 ? " (default)" : ""}</b>
            <small>{l.blurb}</small>
          </button>
        ))}
      </div>
      <div className="theme-group-title">Menu</div>
      <div className="look-grid" role="radiogroup" aria-label="Menu design">
        {MENUS.map((m) => (
          <button key={m.id} role="radio" aria-checked={cur.menu === m.id} className={"look-card menu-card" + (cur.menu === m.id ? " active" : "")} onClick={() => void set("menuStyle", m.id)}>
            {thumb("menu", m.id) && <img src={thumb("menu", m.id)} alt="" loading="lazy" />}
            <b>{m.id}. {m.name}{m.id === 10 ? " (default)" : ""}</b>
            <small>{m.how}</small>
          </button>
        ))}
      </div>
      <div className="theme-group-title">Change parts of this look</div>
      <div className="look-parts">
        <label>Chat / Code switch
          <select className="input" value={cur.switch} onChange={(e) => setPart("switch", e.target.value as LookParts["switch"])}>{SWITCH_STYLES.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select>
        </label>
        <label>Environments in the sidebar
          <select className="input" value={cur.env} onChange={(e) => setPart("env", e.target.value as LookParts["env"])}>{ENV_STYLES.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select>
        </label>
        <label>Choose environment sits in the
          <select className="input" value={cur.picker} onChange={(e) => setPart("picker", e.target.value as LookParts["picker"])}>{PICKER_PLACES.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select>
        </label>
        <label>New environment opens as
          <select className="input" value={cur.dialog} onChange={(e) => setPart("dialog", e.target.value as LookParts["dialog"])}>{DIALOG_STYLES.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select>
        </label>
      </div>
      <label className="row toggle"><input type="checkbox" checked={!!cur.dense} onChange={(e) => setPart("dense", e.target.checked)} /> Dense rows (fits more on screen)</label>
      <label className="row toggle"><input type="checkbox" checked={!!cur.quiet} onChange={(e) => setPart("quiet", e.target.checked)} /> Quiet colors (darker, fewer lines)</label>
      <div className="row">
        <button className="btn btn-ghost" disabled={isDefault} onClick={() => { void set("codeLook", 7); void set("menuStyle", 10); void set("codeParts", ""); }}>Back to the default (7 with menu 10)</button>
      </div>
    </div>
  );
}

export function CodeSessionSettings() {
  const [s, setS] = useState<Snapshot["settings"] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [acp, setAcp] = useState<Snapshot["acp"]>(undefined);
  useEffect(() => { void codeCall<Snapshot>({ type: "state" }).then((x) => { setS(x.settings); setAcp(x.acp); }).catch((e) => setErr(errorText(e))); }, []);
  const save = (patch: Partial<Snapshot["settings"]>) => void codeCall<Snapshot["settings"]>({ type: "settings", ...patch }).then(setS).catch((e) => setErr(errorText(e)));
  return (
    <div className="card">
      <h3>Code sessions</h3>
      <p className="muted small">Claude Code and Codex sessions on the Code page. These settings are for this computer.</p>
      {err && <p className="tone-warn small">{err}</p>}
      {s && (
        <>
          <label className="row">Notify me
            <select className="input" value={s.notify} onChange={(e) => save({ notify: e.target.value as Snapshot["settings"]["notify"] })}>
              <option value="status">When a session waits, finishes or fails</option>
              <option value="needs">Only when a session needs me</option>
              <option value="every">At every step (steps go to the Inbox)</option>
              <option value="off">Never</option>
            </select>
          </label>
          <label className="row">Sessions running at once
            <select className="input" value={String(s.maxParallel)} onChange={(e) => save({ maxParallel: Number(e.target.value) })}>
              <option value="3">3 (others wait in line)</option>
              <option value="5">5</option>
              <option value="0">No limit</option>
            </select>
          </label>
          <label className="row toggle"><input type="checkbox" checked={s.autoAdd} onChange={(e) => save({ autoAdd: e.target.checked })} /> Add folders Claude Code and Codex used in the last two weeks as environments, and keep them in sync</label>
          {/* N182: other coding agents (Agent Client Protocol). */}
          {acp && acp.agents.length > 0 && (
            <p className="muted small">
              Other agents: {acp.agents.map((a) => `${a.name}${a.installed ? "" : " (not installed)"}`).join(", ")}.
              {acp.file ? <> Add or change agents (name, command and arguments) in <code>{acp.file}</code>.</> : null}
            </p>
          )}
        </>
      )}
    </div>
  );
}
