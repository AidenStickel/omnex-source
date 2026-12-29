// 5.6.7: Report a bug / send feedback. First name, email and a message are required; Send opens a
// filled-in email to the Omnex owner in the user's own email app (address fixed in desktop.rs).
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { errorText } from "../lib/api";
import { account } from "../lib/account";
import { useSettings } from "../lib/settings";
import { useChangelog } from "../lib/useChangelog";

export const OPEN_FEEDBACK = "omnex:open-feedback";
type Kind = "bug" | "feedback" | "idea";
const okEmail = (e: string) => /^[^\s@<>()]+@[^\s@.<>()]+(\.[^\s@.<>()]+)+$/.test(e.trim());

export function FeedbackDialog(props: { onClose: () => void }) {
  const CHANGELOG = useChangelog();
  const { settings } = useSettings();
  const [kind, setKind] = useState<Kind>("bug");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [info, setInfo] = useState(true);
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    void account.profile().then((p) => {
      if (p?.name) setName((n) => n || p.name.trim().split(/\s+/)[0]);
      if (p?.email) setEmail((e) => e || p.email!);
    }).catch(() => {});
    const esc = (e: KeyboardEvent) => e.key === "Escape" && props.onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const problems = {
    name: !name.trim() ? "Enter your first name." : null,
    email: !okEmail(email) ? "Enter a valid email so a reply can reach you." : null,
    message: message.trim().length < 10 ? "Write at least a sentence (10+ characters)." : null,
  };
  const valid = !problems.name && !problems.email && !problems.message;
  const appInfo = `Omnex ${CHANGELOG[0]?.version ?? ""} · ${navigator.userAgent.includes("Mac") ? "macOS" : "Windows"} · theme ${settings.theme} · ${settings.advancedMode ? "Advanced" : "Simple"} mode`;

  const send = () => {
    setTried(true);
    setError(null);
    if (!valid) return;
    invoke("feedback_send", { email: email.trim(), firstName: name.trim(), kind, message: message.trim(), appInfo: info ? appInfo : null })
      .then(() => setSent(true))
      .catch((e) => setError(errorText(e)));
  };

  return (
    <div className="modal-backdrop ho-backdrop" role="dialog" aria-modal="true" aria-label="Report a bug or send feedback" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className="ho-dialog fb-dialog">
        <div className="row ho-head">
          <div className="grow">
            <h2>✉ Report a bug or send feedback</h2>
            <p className="muted small">Goes straight to the person who makes Omnex. Send opens your email app with everything filled in; press Send there.</p>
          </div>
          <button className="btn btn-ghost" onClick={props.onClose} aria-label="Close">✕</button>
        </div>
        {sent ? (
          <div className="fb-done">
            <div className="fb-done-title">Thanks{name.trim() ? `, ${name.trim().split(/\s+/)[0]}` : ""}! 💜</div>
            <p className="muted">Your email app should be open with the message ready. Press Send there to deliver it. If nothing opened, copy your message and email it to aidenstickelbusiness5@gmail.com.</p>
            <div className="row"><button className="btn btn-primary" onClick={props.onClose}>Done</button><button className="btn" onClick={() => setSent(false)}>Edit message</button></div>
          </div>
        ) : (
          <>
            <div className="seg fb-kind" role="radiogroup" aria-label="Type">
              {([["bug", "🐞 Bug report"], ["feedback", "💬 Feedback"], ["idea", "💡 Idea"]] as [Kind, string][]).map(([k, l]) => (
                <button key={k} role="radio" aria-checked={kind === k} className={kind === k ? "on" : ""} onClick={() => setKind(k)}>{l}</button>
              ))}
            </div>
            <div className="fb-grid">
              <label className="fb-field">
                <span>First name <b aria-hidden>*</b></span>
                <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="given-name" aria-invalid={tried && !!problems.name} />
                {tried && problems.name && <span className="fb-err">{problems.name}</span>}
              </label>
              <label className="fb-field">
                <span>Your email <b aria-hidden>*</b></span>
                <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} autoComplete="email" aria-invalid={tried && !!problems.email} />
                {tried && problems.email && <span className="fb-err">{problems.email}</span>}
              </label>
            </div>
            <label className="fb-field">
              <span>{kind === "bug" ? "What happened? What did you expect?" : kind === "idea" ? "Your idea" : "Your feedback"} <b aria-hidden>*</b></span>
              <textarea className="input" rows={7} value={message} onChange={(e) => setMessage(e.target.value)} maxLength={4000}
                placeholder={kind === "bug" ? "Steps: 1. Open AI Chat 2. Click … 3. Then … happens" : "Tell me anything: what you like, what's missing, what's confusing."} aria-invalid={tried && !!problems.message} />
              <span className="row small"><span className="grow">{tried && problems.message ? <span className="fb-err">{problems.message}</span> : null}</span><span className="muted">{message.length} / 1600 sent in full</span></span>
            </label>
            <label className="row toggle small">
              <input type="checkbox" checked={info} onChange={(e) => setInfo(e.target.checked)} />
              Include app info ({appInfo}). No chats, keys or files are included.
            </label>
            {error && <div className="alert alert-error" role="alert">{error}</div>}
            <div className="row">
              <span className="grow muted small">Fields marked * are required.</span>
              <button className="btn" onClick={props.onClose}>Cancel</button>
              <button className="btn btn-primary" onClick={send} disabled={tried && !valid}>Send</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
