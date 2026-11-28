// Sign up / sign in (4.6), "Halo Card" design (#1 in docs/Omnex_Login_Designs.pdf).
// Shown after the intro until the user signs in or picks "Use offline on this PC".

import { useEffect, useState } from "react";
import { HexMark } from "../components/HexMark";
import { api, errorText } from "../lib/api";
import { account, passphraseStrength, type AuthStatus, type SavedAccount } from "../lib/account";

function GoogleG() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

function Brand() {
  return (
    <div className="halo-brand">
      <HexMark size={64} className="halo-mark" />
      <div className="halo-word">OMNEX</div>
      <div className="halo-tag">Every AI. One destination.</div>
    </div>
  );
}

/** Cloud server not set up yet: Supabase URL + public key (hosted or self-hosted). */
function CloudSetup(props: { onDone: () => void; onOffline: () => void }) {
  const [url, setUrl] = useState("");
  const [key, setKey] = useState("");
  const [err, setErr] = useState<string | null>(null);
  return (
    <>
      <p className="halo-note">
        Connect Omnex to your Supabase project to turn on accounts and cloud sync. You only do this once. The setup guide is
        in <code>docs/cloud/SETUP.md</code>.
      </p>
      <label className="halo-label" htmlFor="cl-url">Project URL</label>
      <input id="cl-url" className="halo-input" placeholder="https://xxxx.supabase.co" value={url} onChange={(e) => setUrl(e.target.value)} />
      <label className="halo-label" htmlFor="cl-key">Public (anon) key</label>
      <input id="cl-key" className="halo-input mono" placeholder="eyJhbGciOi…" value={key} onChange={(e) => setKey(e.target.value)} />
      {err && <div className="halo-error" role="alert">{err}</div>}
      <button
        className="halo-btn halo-primary"
        onClick={() =>
          void account
            .configure(url, key)
            .then(props.onDone)
            .catch((e) => setErr(errorText(e)))
        }
      >
        Connect
      </button>
      <div className="halo-offline">
        <button className="link-btn" onClick={props.onOffline}>Use offline on this PC</button>
      </div>
    </>
  );
}

/** After sign-in: create the sync passphrase (first computer) or unlock with it. */
function PassphraseStep(props: { status: AuthStatus; onDone: () => void }) {
  const unlock = props.status.sync.hasVault;
  const [p1, setP1] = useState("");
  const [p2, setP2] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const strength = passphraseStrength(p1);
  async function go() {
    setErr(null);
    if (!unlock && p1 !== p2) return setErr("The two passphrases do not match.");
    setBusy(true);
    try {
      if (unlock) await account.vaultUnlock(p1);
      else await account.vaultCreate(p1);
      props.onDone();
    } catch (e) {
      setErr(errorText(e));
    }
    setBusy(false);
  }
  return (
    <>
      <h2 className="halo-title">{unlock ? "Unlock your keys" : "Choose a sync passphrase"}</h2>
      <p className="halo-note">
        {unlock
          ? "Enter your sync passphrase to restore your API keys and tokens on this computer."
          : "Your API keys and tokens are encrypted with this passphrase before they leave this PC. The cloud can't read them. You'll need it on each new computer. It is separate from your password."}
      </p>
      <label className="halo-label" htmlFor="pp1">Sync passphrase</label>
      <input id="pp1" type="password" className="halo-input" value={p1} onChange={(e) => setP1(e.target.value)} autoFocus />
      {!unlock && (
        <>
          <div className={`halo-strength s${strength}`} aria-label="Passphrase strength">
            <i /><i /><i />
            <span>{["Too short", "Weak", "Good", "Strong"][strength]}</span>
          </div>
          <label className="halo-label" htmlFor="pp2">Type it again</label>
          <input id="pp2" type="password" className="halo-input" value={p2} onChange={(e) => setP2(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void go()} />
          <p className="halo-note small">If you forget it, your keys can't be recovered; you'd enter them again. Your chats and settings are not affected.</p>
        </>
      )}
      {err && <div className="halo-error" role="alert">{err}</div>}
      <button className="halo-btn halo-primary" disabled={busy || p1.length < 8} onClick={() => void go()}>
        {busy ? "Working…" : unlock ? "Unlock" : "Save passphrase"}
      </button>
      <div className="halo-offline">
        <button className="link-btn" onClick={props.onDone}>Skip for now</button>
      </div>
    </>
  );
}

export function LoginPage(props: { status: AuthStatus; onChanged: () => void }) {
  const [mode, setMode] = useState<"signin" | "signup" | "reset">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [keep, setKeep] = useState(true);
  // 4.7.0: accounts used on this computer appear as tiles; pick one and type only the password.
  const [saved, setSaved] = useState<SavedAccount[]>([]);
  const [picked, setPicked] = useState<SavedAccount | null>(null);
  const [remember, setRemember] = useState(false);
  useEffect(() => {
    account
      .accounts()
      .then((l) => {
        setSaved(l);
        if (l[0]) {
          setPicked(l[0]);
          setEmail(l[0].email);
        }
      })
      .catch(() => {});
  }, []);
  const [showPw, setShowPw] = useState(false);
  const [capsOn, setCapsOn] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const s = props.status;

  const offline = () => void account.useOffline(true).then(props.onChanged);

  async function run(label: string, f: () => Promise<unknown>) {
    setBusy(label);
    setErr(null);
    setInfo(null);
    try {
      await api.settingsSet("auth.keep", keep ? "1" : "0");
      await f();
    } catch (e) {
      setErr(errorText(e));
    }
    setBusy(null);
  }

  async function submit() {
    if (mode === "reset") {
      return run("reset", async () => {
        await account.resetPassword(email);
        setInfo("If that email has an account, a reset link is on its way.");
      });
    }
    if (mode === "signup") {
      if (password !== confirm) return setErr("The two passwords do not match.");
      return run("submit", async () => {
        const r = await account.signUp(email, password);
        if (r === "confirm_email") {
          setInfo("Check your email to confirm your account, then sign in here.");
          setMode("signin");
        } else props.onChanged();
      });
    }
    return run("submit", async () => {
      await account.signIn(email, password, remember);
      props.onChanged();
    });
  }

  const needsPassphraseStep = s.signedIn && !s.localAccount && !s.sync.vaultUnlocked;

  return (
    <div className="halo-screen">
      <div className="halo-card" role="dialog" aria-label="Sign in to Omnex">
        <Brand />
        {!s.configured ? (
          <CloudSetup onDone={props.onChanged} onOffline={offline} />
        ) : needsPassphraseStep ? (
          <PassphraseStep status={s} onDone={() => void account.useOffline(false).then(props.onChanged)} />
        ) : (
          <>
            {mode !== "reset" && (
              <div className="halo-seg" role="tablist">
                <button role="tab" aria-selected={mode === "signin"} className={mode === "signin" ? "on" : ""} onClick={() => setMode("signin")}>
                  Sign in
                </button>
                <button role="tab" aria-selected={mode === "signup"} className={mode === "signup" ? "on" : ""} onClick={() => setMode("signup")}>
                  Create account
                </button>
              </div>
            )}
            {mode === "reset" && <h2 className="halo-title">Reset your password</h2>}
            {mode === "signin" && saved.length > 0 && (
              <div className="halo-accounts" role="list" aria-label="Accounts on this computer">
                {saved.map((a) => (
                  <div key={a.email} role="listitem" className={"halo-acct" + (picked?.email === a.email ? " on" : "")}>
                    <button
                      type="button"
                      className="halo-acct-main"
                      onClick={() => {
                        setPicked(a);
                        setEmail(a.email);
                        setPassword("");
                        setErr(null);
                      }}
                    >
                      <span className="halo-acct-av" aria-hidden>
                        {(a.name || a.email).charAt(0).toUpperCase()}
                      </span>
                      <span className="halo-acct-text">
                        <strong>{a.name || a.email.split("@")[0]}</strong>
                        <span>
                          {a.email}
                          {a.kind === "local" ? " · this PC only" : ""}
                        </span>
                      </span>
                    </button>
                    {a.hasPassword && (
                      <button
                        type="button"
                        className="halo-acct-go"
                        disabled={!!busy}
                        onClick={() =>
                          void run("submit", async () => {
                            await account.signInSaved(a.email);
                            props.onChanged();
                          })
                        }
                      >
                        Sign in
                      </button>
                    )}
                    <button
                      type="button"
                      className="halo-acct-x"
                      aria-label={`Remove ${a.email} from this computer`}
                      title="Remove from this computer"
                      onClick={() =>
                        void account.forgetAccount(a.email).then(() => {
                          setSaved((l) => l.filter((x) => x.email !== a.email));
                          if (picked?.email === a.email) {
                            setPicked(null);
                            setEmail("");
                          }
                        })
                      }
                    >
                      ×
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className="link-btn halo-link"
                  onClick={() => {
                    setPicked(null);
                    setEmail("");
                    setPassword("");
                  }}
                >
                  Use another account
                </button>
              </div>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
            >
              {!(mode === "signin" && picked) && (
                <>
                  <label className="halo-label" htmlFor="li-email">Email</label>
                  <input id="li-email" className="halo-input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
                </>
              )}
              {mode !== "reset" && (
                <>
                  <label className="halo-label" htmlFor="li-pw">Password</label>
                  <div className="halo-pw">
                    <input
                      id="li-pw"
                      className="halo-input"
                      type={showPw ? "text" : "password"}
                      autoComplete={mode === "signup" ? "new-password" : "current-password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      onKeyUp={(e) => setCapsOn(e.getModifierState("CapsLock"))}
                    />
                    <button type="button" className="halo-eye" onClick={() => setShowPw(!showPw)} aria-label={showPw ? "Hide password" : "Show password"}>
                      {showPw ? "Hide" : "Show"}
                    </button>
                  </div>
                  {capsOn && <div className="halo-hint">Caps Lock is on.</div>}
                </>
              )}
              {mode === "signup" && (
                <>
                  <label className="halo-label" htmlFor="li-pw2">Confirm password</label>
                  <input id="li-pw2" className="halo-input" type={showPw ? "text" : "password"} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
                </>
              )}
              {mode === "signin" && (
                <div className="halo-row">
                  <label className="halo-check">
                    <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /> Keep me signed in
                  </label>
                  <label className="halo-check" title="Saved in Windows Credential Manager / macOS Keychain on this computer only">
                    <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Remember password
                  </label>
                  <button type="button" className="link-btn halo-link" onClick={() => setMode("reset")}>
                    Forgot password?
                  </button>
                </div>
              )}
              {err && <div className="halo-error" role="alert">{err}</div>}
              {info && <div className="halo-info" role="status">{info}</div>}
              <button type="submit" className="halo-btn halo-primary" disabled={!!busy}>
                {busy === "submit" || busy === "reset" ? "Working…" : mode === "signup" ? "Create account" : mode === "reset" ? "Send reset link" : "Sign in"}
              </button>
            </form>
            {mode === "reset" ? (
              <div className="halo-offline">
                <button className="link-btn" onClick={() => setMode("signin")}>Back to sign in</button>
              </div>
            ) : (
              <>
                <div className="halo-or">or</div>
                <button
                  className="halo-btn halo-google"
                  disabled={!!busy}
                  onClick={() =>
                    void run("google", async () => {
                      setInfo("Finish signing in with Google in your browser…");
                      await account.google();
                      props.onChanged();
                    })
                  }
                >
                  <GoogleG /> {busy === "google" ? "Waiting for Google…" : "Continue with Google"}
                </button>
              </>
            )}
            <div className="halo-offline">
              <button className="link-btn" onClick={offline} title="Your data stays on this PC only. You can sign in later from Settings → Account.">
                Use offline on this PC
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
