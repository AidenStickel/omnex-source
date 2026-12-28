// 5.9: Slack in Omnex (owner: "everything you have in Slack, usable in Omnex").
// - Slack tab: Slack's own web app inside Omnex, restyled to Carbon Pro / Light. Sign in once; huddles,
//   calls, threads, files and everything else work as in Slack.
// - AI tools tab: catch me up, summarize, draft a reply and search across your Slack, with any AI.
//   They use the Slack you signed in to on the Slack tab: no app, API or token needed (slackweb.rs runs
//   the calls inside that window). A Slack app token still works for those who prefer it.
import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { errorText } from "../lib/api";
import { consentFindings, slack, type SlackConversation, type SlackStatus } from "../lib/messaging";
import { ModelPicker } from "../components/ModelPicker";
import { useChatShared } from "../lib/chatShared";
import { useNativeViewTracking } from "../lib/nativeView";
import { askYes } from "../lib/ask";

const theme = () => (document.documentElement.dataset.theme === "light" ? "light" : "carbon");
const hideView = () => void invoke("slackweb_hide").catch(() => {});

function SlackWeb() {
  const view = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const place = useCallback(() => {
    const r = view.current?.getBoundingClientRect();
    if (!r || r.width < 20 || r.height < 20 || !view.current?.offsetParent) { void invoke("slackweb_hide").catch(() => {}); return; }
    void invoke("slackweb_show", { theme: theme(), x: r.left, y: r.top, w: r.width, h: r.height }).then(() => setError(null)).catch((e) => setError(errorText(e)));
  }, []);
  useEffect(() => {
    place();
    const ro = new ResizeObserver(place);
    if (view.current) ro.observe(view.current);
    window.addEventListener("resize", place);
    // Carbon Pro / Light: Slack follows the Omnex theme live.
    const mo = new MutationObserver(() => void invoke("slackweb_theme", { theme: theme() }).catch(() => {}));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => { ro.disconnect(); mo.disconnect(); window.removeEventListener("resize", place); void invoke("slackweb_hide").catch(() => {}); };
  }, [place]);
  useNativeViewTracking(view, place, hideView);
  const nav = (action: string) => void invoke("slackweb_nav", { action }).catch((e) => setError(errorText(e)));
  return (
    <div className="slack-web">
      <div className="row slack-web-bar">
        <button className="btn btn-sm btn-ghost" onClick={() => nav("back")} aria-label="Back">‹</button>
        <button className="btn btn-sm btn-ghost" onClick={() => nav("reload")} aria-label="Reload">↻</button>
        <button className="btn btn-sm btn-ghost" onClick={() => nav("home")}>Home</button>
        <span className="muted small grow">Sign in once here. Huddles and calls work in this window. "Sign in with Google" doesn't work inside apps: use the email code.</span>
      </div>
      {error && <p className="tone-warn small">{error}</p>}
      <div className="slack-web-view" ref={view}><p className="muted small">Opening Slack…</p></div>
    </div>
  );
}

function SlackTools(props: { onOpenSlack: () => void }) {
  const shared = useChatShared();
  const [status, setStatus] = useState<SlackStatus | null>(null);
  const [token, setToken] = useState("");
  const [convs, setConvs] = useState<SlackConversation[]>([]);
  const [conv, setConv] = useState("");
  const [modelKey, setModelKey] = useState(shared.modelKey || "claude-cli::sonnet");
  const [instruction, setInstruction] = useState("");
  const [out, setOut] = useState<{ op: string; text: string } | null>(null);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<{ channel: string; channelId: string; user: string; text: string; permalink: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const load = () => {
    slack.status().then((s) => { setStatus(s); if (s.connected) slack.conversations().then((c) => setConvs(c.filter((x) => x.isMember || x.kind === "im" || x.kind === "mpim"))).catch(() => {}); }).catch((e) => setMsg(errorText(e)));
  };
  useEffect(load, []);
  const [provider, model] = modelKey.split("::");
  const run = (op: string) => {
    if (!conv) return;
    setBusy(true); setMsg(null);
    invoke<string>("slack_ai", { op, channelId: conv, instruction: instruction || null, providerId: provider, model })
      .then((text) => setOut({ op, text }))
      .catch((e) => setMsg(errorText(e)))
      .finally(() => setBusy(false));
  };
  const send = async (allow = false) => {
    if (!out) return;
    try {
      await slack.send(conv, out.text, allow);
      setMsg("Sent to Slack.");
      setOut(null);
    } catch (e) {
      const f = consentFindings(errorText(e));
      if (f && (await askYes(`This draft contains ${f.join(", ")}. Send it anyway?`))) return send(true);
      setMsg(errorText(e));
    }
  };
  if (!status) return <p className="muted">Loading…</p>;
  if (!status.connected) {
    return (
      <div className="card slack-signin">
        <h3>Sign in to Slack</h3>
        <p>Sign in to your Slack once, right here in Omnex. That's all: no app, API or token. Then any AI can catch you up, summarize channels, draft replies and search your Slack.</p>
        <div className="row">
          <button className="btn btn-primary" onClick={props.onOpenSlack}>Sign in to Slack</button>
          <button className="btn" disabled={checking} onClick={() => { setChecking(true); slack.status().then((s) => { setStatus(s); if (!s.connected) setMsg("Not signed in yet. Sign in on the Slack tab, then try again."); else load(); }).catch((e) => setMsg(errorText(e))).finally(() => setChecking(false)); }}>{checking ? "Checking…" : "I've signed in"}</button>
        </div>
        <p className="muted small">Your Slack sign-in stays inside Omnex's Slack window. "Sign in with Google" doesn't work inside apps: use your email and the code Slack sends.</p>
        {msg && <p className="small tone-warn">{msg}</p>}
        <details className="small">
          <summary>Advanced: use a Slack app token instead</summary>
        <ol className="small">
          <li><button className="link-btn" onClick={() => void invoke<string>("slack_setup_url").then((u) => openUrl(u))}>Create the Omnex Slack app</button> (everything is filled in: pick your workspace, then Create).</li>
          <li>Click <b>Install to workspace</b> and Allow.</li>
          <li>Under <b>OAuth &amp; Permissions</b>, copy the <b>User OAuth Token</b> (starts with xoxp-) and paste it here.</li>
        </ol>
        <div className="row">
          <input className="input grow" type="password" placeholder="xoxp-…" value={token} onChange={(e) => setToken(e.target.value)} />
          <button className="btn btn-primary btn-sm" disabled={!token.trim()} onClick={() => void slack.connect(token.trim()).then(() => { setToken(""); load(); }).catch((e) => setMsg(errorText(e)))}>Connect</button>
        </div>
        <p className="muted small">The token stays in this computer's secure vault and never leaves Omnex.</p>
        </details>
      </div>
    );
  }
  return (
    <div className="slack-tools">
      <div className="card">
        <div className="row wrap">
          <span className="grow small">Signed in to <b>{status.team}</b> as {status.user}{status.tokenType === "session" ? " (your Slack sign-in in Omnex)" : ""}.</span>
          {status.tokenType === "session" ? (
            <button className="btn btn-sm btn-ghost" onClick={props.onOpenSlack} title="Sign out from Slack's own menu on the Slack tab">Manage on the Slack tab</button>
          ) : (
            <button className="btn btn-sm btn-ghost" onClick={() => void slack.disconnect().then(load)}>Disconnect</button>
          )}
        </div>
        <div className="row wrap">
          <select className="select" value={conv} onChange={(e) => { setConv(e.target.value); setOut(null); }} aria-label="Conversation">
            <option value="">Pick a channel or DM</option>
            {convs.map((c) => <option key={c.id} value={c.id}>{c.kind === "channel" ? "#" : c.kind === "private" ? "🔒 " : "@ "}{c.name}</option>)}
          </select>
          <ModelPicker value={modelKey} onChange={setModelKey} />
        </div>
        <div className="row wrap">
          <button className="btn btn-sm" disabled={!conv || busy} onClick={() => run("catchup")}>Catch me up</button>
          <button className="btn btn-sm" disabled={!conv || busy} onClick={() => run("summarize")}>Summarize</button>
          <input className="input grow" placeholder="Draft a reply: what should it say? (optional)" value={instruction} onChange={(e) => setInstruction(e.target.value)} />
          <button className="btn btn-sm btn-primary" disabled={!conv || busy} onClick={() => run("draft")}>Draft reply</button>
        </div>
        {busy && <p className="muted small">Reading the conversation and asking {model}…</p>}
        {out && (
          <div className="slack-out">
            {out.op === "draft" ? (
              <>
                <textarea className="input" rows={4} value={out.text} onChange={(e) => setOut({ ...out, text: e.target.value })} aria-label="Draft" />
                <div className="row"><button className="btn btn-sm" onClick={() => setOut(null)}>Discard</button><button className="btn btn-sm btn-primary" onClick={() => void send()}>Send to Slack</button></div>
              </>
            ) : (
              <pre className="slack-summary">{out.text}</pre>
            )}
          </div>
        )}
      </div>
      <div className="card">
        <h3>Search your Slack</h3>
        <div className="row">
          <input className="input grow" placeholder="Search messages in every channel and DM" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && q.trim() && void invoke<typeof hits>("slack_search", { query: q }).then(setHits).catch((x) => setMsg(errorText(x)))} />
        </div>
        {hits && (
          <ul className="slack-hits">
            {hits.length === 0 && <li className="muted small">Nothing found.</li>}
            {hits.map((h, i) => (
              <li key={i}>
                <span className="muted small">#{h.channel} · {h.user}</span>
                <div>{h.text}</div>
                {h.permalink && <button className="link-btn small" onClick={() => void openUrl(h.permalink)}>Open in Slack ↗</button>}
              </li>
            ))}
          </ul>
        )}
      </div>
      {msg && <p className="small muted">{msg}</p>}
    </div>
  );
}

export function SlackPage() {
  const [tab, setTab] = useState<"web" | "tools">(() => { try { return (localStorage.getItem("omnex.slackTab") as "web" | "tools") || "web"; } catch { return "web"; } });
  const pick = (t: "web" | "tools") => { setTab(t); try { localStorage.setItem("omnex.slackTab", t); } catch { /* ignore */ } };
  return (
    <div className="page slack-page">
      <div className="row">
        <h1 className="grow pg-dup">Slack</h1>
        <div className="seg" role="tablist">
          <button className={tab === "web" ? "on" : ""} onClick={() => pick("web")}>Slack</button>
          <button className={tab === "tools" ? "on" : ""} onClick={() => pick("tools")}>AI tools</button>
        </div>
      </div>
      {tab === "web" ? <SlackWeb /> : <SlackTools onOpenSlack={() => pick("web")} />}
    </div>
  );
}
