// Argus mind card, Inbox tab (answer 10): email (address + app password, kept in Windows Credential Manager),
// summaries and reply drafts that wait for your Send; Discord and phone texts from Windows notifications (a reply
// is copied and the app opened, you press Enter); the calendar feed, events Argus added and reminder time.
import { useEffect, useState } from "react";
import { mindApi } from "../../../lib/argus/mind/api";
import { MAIL_PRESETS, presetFor } from "../../../lib/argus/mind/mail";
import type { MindSettings } from "../../../lib/argus/mind/settings";
import { changed } from "../../../lib/argus/mind/state";
import { Row, Toggle } from "../../companion/HomeParts";
import { Sel } from "../../companion/p2/P2Parts";
import { useMindState, type MindSet } from "./MindCard";

const errText = (e: unknown) => (typeof e === "string" ? e : e instanceof Error ? e.message : "Something went wrong.");
const when = (t: number) => new Date(t).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" });

type Status = Awaited<ReturnType<typeof mindApi.mailStatus>>;

function MailSetup({ st, onSaved }: { st: Status | null; onSaved: () => void }) {
  const [user, setUser] = useState(st?.user ?? "");
  const [imap, setImap] = useState(st?.imapHost ?? "");
  const [smtp, setSmtp] = useState(st?.smtpHost ?? "");
  const [pass, setPass] = useState("");
  const [msg, setMsg] = useState("");
  const preset = MAIL_PRESETS[presetFor(user)];
  const fill = () => preset && (setImap(preset.imap), setSmtp(preset.smtp));
  const save = async () => {
    try {
      await mindApi.mailSave({ user, imapHost: imap, imapPort: 993, smtpHost: smtp, smtpPort: 465, password: pass || null });
      setPass("");
      setMsg("Saved. The password is in Windows Credential Manager, not in Omnex's files.");
      onSaved();
    } catch (e) {
      setMsg(errText(e));
    }
  };
  return (
    <div className="mind-form">
      <Row label="Email address"><input className="input cp-in p2-sel" aria-label="Email address" value={user} onChange={(e) => setUser(e.target.value)} onBlur={() => !imap && fill()} /></Row>
      <Row label="Incoming (IMAP)"><input className="input cp-in p2-sel" aria-label="IMAP server" value={imap} placeholder="imap.gmail.com" onChange={(e) => setImap(e.target.value)} /></Row>
      <Row label="Sending (SMTP)"><input className="input cp-in p2-sel" aria-label="SMTP server" value={smtp} placeholder="smtp.gmail.com" onChange={(e) => setSmtp(e.target.value)} /></Row>
      <Row label="App password" sub={st?.hasPassword ? "Saved; type to replace" : "Not your normal password"}><input className="input cp-in p2-sel" type="password" autoComplete="off" aria-label="App password" value={pass} onChange={(e) => setPass(e.target.value)} /></Row>
      {preset && <p className="muted small">{preset.note}</p>}
      <div className="mind-actions">
        <button className="btn btn-sm btn-primary" onClick={() => void save()} disabled={!user || !imap}>Save</button>
        {st?.configured && <button className="btn btn-sm" onClick={() => void mindApi.mailForget().then(onSaved)}>Forget my email</button>}
      </div>
      {msg && <p className="muted small" role="status">{msg}</p>}
    </div>
  );
}

export function MindInbox({ s, set }: { s: MindSettings; set: MindSet }) {
  const m = useMindState();
  const [st, setSt] = useState<Status | null>(null);
  const [setup, setSetup] = useState(false);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [ics, setIcs] = useState(s.icsUrl);
  const refreshStatus = () => void mindApi.mailStatus().then(setSt).catch(() => {});
  useEffect(refreshStatus, []);
  useEffect(() => setIcs(s.icsUrl), [s.icsUrl]);

  const run = async (label: string, f: () => Promise<{ say: string } | void>) => {
    setBusy(label);
    setMsg("");
    try {
      const r = await f();
      if (r?.say) setMsg(r.say);
    } catch (e) {
      setMsg(errText(e));
    }
    setBusy("");
  };
  const ops = () => import("../../../lib/argus/mind/inboxOps");
  const d = m.draft;

  return (
    <div className="mind-inbox">
      <h4>Email</h4>
      {st?.configured && !setup ? (
        <>
          <p className="muted small">{st.user} · {st.imapHost}</p>
          <div className="mind-actions">
            <button className="btn btn-sm" disabled={!!busy} onClick={() => void run("mail", async () => (await ops()).readMail(false))}>Check email</button>
            <button className="btn btn-sm" disabled={!!busy} onClick={() => void run("sum", async () => (await ops()).readMail(true))}>Summarize new</button>
            <button className="btn btn-sm btn-ghost" onClick={() => setSetup(true)}>Settings</button>
          </div>
          <ul className="mind-turns">
            {m.mails.slice(0, 10).map((x) => (
              <li key={x.uid}>
                <span className={x.seen ? "muted small" : "small"}>{x.from}</span>
                <span>{x.subject}</span>
                <button className="btn btn-sm" disabled={!!busy} onClick={() => void run("draft", async () => (await ops()).draftMail(x.fromAddr, ""))}>Draft reply</button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <MailSetup st={st} onSaved={() => (refreshStatus(), setSetup(false))} />
      )}

      {d && (
        <div className="mind-draft" aria-label="Reply waiting for your OK">
          <h4>{d.kind === "mail" ? `Reply to ${d.toName}` : `Reply to ${d.who} (${d.app === "discord" ? "Discord" : "text"})`}</h4>
          {d.kind === "mail" && <p className="muted small">{d.subject}</p>}
          <textarea className="input" rows={5} aria-label="Reply text" value={d.body} onChange={(e) => ((d.body = e.target.value), changed())} />
          <div className="mind-actions">
            <button className="btn btn-sm btn-primary" disabled={!!busy || !d.body.trim()} onClick={() => void run("send", async () => (await ops()).sendDraft(true))}>{d.kind === "mail" ? "Send" : "Copy and open the app"}</button>
            <button className="btn btn-sm" onClick={() => void run("drop", async () => (await ops()).dropDraft())}>Throw away</button>
          </div>
        </div>
      )}

      <h4>Discord and texts</h4>
      <Row label="Read their notifications" sub="Texts need Phone Link"><Toggle on={s.toasts} onChange={(v) => set("toasts", v)} label="Read Discord and text notifications" /></Row>
      {s.toasts && (
        <>
          <button className="btn btn-sm" disabled={!!busy} onClick={() => void run("msgs", async () => (await ops()).readMsgs("all"))}>Check messages</button>
          <ul className="mind-turns">
            {m.msgs.slice(0, 8).map((x) => (
              <li key={x.id}>
                <span className="muted small">{when(x.at)} · {x.app === "discord" ? "Discord" : "Text"} · {x.who}</span>
                <span>{x.text}</span>
                <button className="btn btn-sm" disabled={!!busy} onClick={() => void run("mdraft", async () => (await ops()).draftMsg(x.who, ""))}>Draft reply</button>
              </li>
            ))}
          </ul>
          <p className="muted small">Argus reads what Windows shows. It never sends for you on Discord (their rules forbid automating a personal account) or Phone Link (no way to send from other apps): it copies your approved reply and opens the app.</p>
        </>
      )}

      <h4>Calendar</h4>
      <Row label="Calendar address (.ics)" sub="Google: Settings → Secret address in iCal format"><input className="input cp-in p2-sel" aria-label="Calendar address" value={ics} placeholder="https://…/basic.ics" onChange={(e) => setIcs(e.target.value)} onBlur={() => ics !== s.icsUrl && set("icsUrl", ics.trim())} /></Row>
      <Row label="Remind me"><Sel label="Remind me" value={s.remindMin} onChange={(v) => set("remindMin", v)} options={[[0, "Off"], [5, "5 min before"], [10, "10 min before"], [15, "15 min before"], [30, "30 min before"], [60, "1 hour before"]]} /></Row>
      <button className="btn btn-sm" disabled={!!busy} onClick={() => void run("week", async () => (await ops()).agenda("this week"))}>This week</button>
      <ul className="mind-turns">
        {m.events.slice(0, 12).map((e) => <li key={e.id}><span className="muted small">{e.allDay ? new Date(e.start).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) : when(e.start)}</span><span>{e.title}{e.local ? " (on this PC)" : ""}</span></li>)}
      </ul>
      <p className="muted small">Say “add dentist tomorrow at 3 pm to my calendar”. Events you add by voice stay on this PC; the feed is read only.</p>
      {busy && <p className="muted small" role="status">Working…</p>}
      {msg && <p className="small" role="status">{msg}</p>}
    </div>
  );
}
