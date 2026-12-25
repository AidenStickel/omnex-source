// Installs (Launcher look): one item's full page, opened over the category sheet. What it is, what it
// unlocks, how to install or get it (how-to items like Chatterbox), its models and the voice lab servers.
import { useState, type ReactNode } from "react";
import { ProviderIcon } from "../ProviderIcon";
import { VoiceLabPanel } from "../VoiceLabPanel";
import { badgesOf, fmtBytes, modelsFor, tileTitle, type Item, type Status } from "../../lib/installsLauncher";

const isMac = navigator.userAgent.includes("Mac");

export function ItemDetail(props: {
  item: Item;
  items: Item[];
  status?: Status;
  onClose: () => void;
  onOpenItem: (id: string) => void;
  onOpenSite: (id: string) => void;
  /** The item's own action buttons (Install, Open, Show folder…), drawn by the page. */
  actions: ReactNode;
}) {
  const { item: i, status: s } = props;
  const raw = i.raw;
  const [copied, setCopied] = useState<string | null>(null);
  const command = isMac ? raw.macCommand : raw.winCommand;
  const models = modelsFor(i.id, props.items);
  const tool = i.forTool ? props.items.find((x) => x.id === i.forTool) : undefined;
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(text);
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      setCopied(null);
    }
  };

  return (
    <div className="ins-detail" role="dialog" aria-modal="true" aria-labelledby="ins-detail-title">
      <div className="row">
        <button className="btn btn-sm" onClick={props.onClose}>← Back to {tileTitle(i.category)}</button>
        <span className="grow" />
        <button className="btn btn-sm" onClick={() => props.onOpenSite(i.id)}>Official page ↗</button>
      </div>
      <div className="ins-detail-head">
        <ProviderIcon id={i.icon} label={i.name} size={56} />
        <div className="grow">
          <h2 id="ins-detail-title">{i.name}</h2>
          <div className="row ins-badges">
            {badgesOf(i).map((b) => <span key={b.text} className={`ins-badge tone-${b.tone}`}>{b.text}</span>)}
            <span className="muted small">
              {[i.sizeBytes ? fmtBytes(i.sizeBytes) : "", i.license, s?.version ? `v${s.version}` : "", tool ? `runs in ${tool.name}` : ""].filter(Boolean).join(" · ")}
            </span>
          </div>
        </div>
      </div>
      <p className="muted">{i.tagline} {raw.about}</p>
      <div className="row ins-acts">{props.actions}</div>
      {raw.caution && <div className="alert alert-warn">{raw.caution}</div>}
      {i.id === "voicelab" && <VoiceLabPanel />}
      {models.length > 0 && (
        <section>
          <h3 className="ins-label">Models for this</h3>
          <div className="ins-models">
            {models.map((m) => (
              <button key={m.id} className="ins-model" onClick={() => props.onOpenItem(m.id)}>
                <span className="mono grow">{m.name}</span>
                <span className="muted small">{fmtBytes(m.sizeBytes)}</span>
              </button>
            ))}
          </div>
        </section>
      )}
      <div className="ins-cols">
        <section>
          <h3 className="ins-label">{raw.maker ? "What you use it for" : "What it unlocks in Omnex"}</h3>
          <ul className="ins-unlocks">{raw.unlocks.map((u) => <li key={u}>{u}</li>)}</ul>
        </section>
        <section>
          <h3 className="ins-label">{i.howTo ? "How to get it" : "How to install"}</h3>
          <ol className="ins-steps">{raw.steps.map((x) => <li key={x}>{x}</li>)}</ol>
          {command && (
            <div className="install-cmd">
              <span className="muted small">{isMac ? "Terminal" : "PowerShell"}</span>
              <code className="mono grow">{command}</code>
              <button className="btn btn-sm" onClick={() => void copy(command)}>{copied === command ? "Copied" : "Copy"}</button>
            </div>
          )}
          {s?.path && <p className="muted small mono wrap">Found at {s.path}</p>}
          {s?.detail && s.applies && <p className="muted small">{s.detail}</p>}
          {raw.tip && <p className="small"><strong>Tip</strong> <span className="muted">{raw.tip}</span></p>}
        </section>
      </div>
    </div>
  );
}
