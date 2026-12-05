// Privacy Firewall dialog (109): shown before sensitive data goes to a cloud model.

import { useEffect, useRef } from "react";
import { formatUsd, type Preflight } from "../lib/api";

export function PrivacyDialog(props: {
  preflight: Preflight;
  onCancel: () => void;
  /** Absent for Retry (5.12, CHAT-02): Redact changes only a new message, and Retry has none. */
  onRedact?: () => void;
  onAllow: () => void;
  /** 5.9 (N91): send it to a local model on this PC instead. */
  onLocal?: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const p = props.preflight;
  useEffect(() => {
    cancelRef.current?.focus();
    const key = (e: KeyboardEvent) => e.key === "Escape" && props.onCancel();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [props]);

  return (
    <div className="modal-backdrop" onClick={props.onCancel}>
      <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="pf-title" onClick={(e) => e.stopPropagation()}>
        <h2 id="pf-title">🛡 Sensitive data detected</h2>
        <p>
          This request goes to <strong>{p.providerLabel}</strong> ({p.model}), a cloud service. Omnex found:
        </p>
        <ul className="list bullets">
          {p.findings.map((f) => (
            <li key={f.kind}>
              <strong>{f.label}</strong> × {f.count} <span className="muted mono small">e.g. {f.sample}</span>
            </li>
          ))}
        </ul>
        <p className="muted small">
          Leaving this computer: {p.context.messagesSent} message(s)
          {p.context.textAttachments > 0 && `, ${p.context.textAttachments} text file(s)`}
          {p.context.images > 0 && `, ${p.context.images} image(s)`} · ~{p.estInputTokens.toLocaleString()} tokens ·{" "}
          {p.priceKnown ? `~${formatUsd(p.estCostUsd)}` : "price unknown"}.
          <br />
          {props.onRedact
            ? '"Redact" replaces matches in your new message with placeholders like [EMAIL]. Earlier messages are not changed.'
            : "Retry sends the conversation as it is; there is no new message to redact."}
        </p>
        <div className="modal-actions">
          <button ref={cancelRef} className="btn" onClick={props.onCancel}>
            Cancel
          </button>
          {props.onLocal && (
            <button className="btn btn-primary" onClick={props.onLocal}>
              Use a local model
            </button>
          )}
          {props.onRedact && (
            <button className="btn" onClick={props.onRedact}>
              Redact and send
            </button>
          )}
          <button className="btn btn-danger" onClick={props.onAllow}>
            Send anyway
          </button>
        </div>
      </div>
    </div>
  );
}
