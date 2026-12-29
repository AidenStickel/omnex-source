// Profile (4.7.0): picture, name, password and account actions. Name and
// picture sync to your other computers; the password changes on the server
// (cloud accounts) or on this PC (local accounts).

import { useEffect, useRef, useState } from "react";
import { errorText, NAVIGATE } from "../lib/api";
import { account, imageToAvatar, PROFILE_CHANGED, type Profile } from "../lib/account";

export function ProfilePage() {
  const [p, setP] = useState<Profile | null>(null);
  const [name, setName] = useState("");
  const [avatar, setAvatar] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [cur, setCur] = useState("");
  const [n1, setN1] = useState("");
  const [n2, setN2] = useState("");
  const [pwMsg, setPwMsg] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const load = () =>
    account
      .profile()
      .then((x) => {
        setP(x);
        setName(x.name);
        setAvatar(x.avatar);
      })
      .catch(() => {});
  useEffect(() => {
    void load();
  }, []);

  async function save(nextAvatar: string | null = avatar) {
    try {
      await account.setProfile(name, nextAvatar ?? "");
      setMsg("Saved. Your name and picture sync to your other computers.");
      window.dispatchEvent(new Event(PROFILE_CHANGED));
    } catch (e) {
      setMsg(errorText(e));
    }
  }

  if (!p) return <div className="page" />;
  const signedIn = p.kind !== "none";

  return (
    <div className="page">
      <h1 className="ss-dup">Profile</h1>
      <div className="card profile-card">
        <div className="profile-head">
          <button className="profile-av" onClick={() => file.current?.click()} aria-label="Change profile picture" title="Change picture">
            {avatar ? <img src={avatar} alt="" /> : <span>{(name || p.email || "?").charAt(0).toUpperCase()}</span>}
            <i aria-hidden>✎</i>
          </button>
          <input
            ref={file}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              void imageToAvatar(f)
                .then((a) => {
                  setAvatar(a);
                  void save(a);
                })
                .catch((err) => setMsg(errorText(err)));
              e.target.value = "";
            }}
          />
          <div className="grow">
            <h2>{name || "Your name"}</h2>
            <p className="muted small">
              {p.email ?? "Not signed in"} ·{" "}
              {p.kind === "cloud" ? "Cloud account (syncs)" : p.kind === "local" ? "Local account (this PC only)" : "Offline"}
            </p>
          </div>
        </div>
        <label className="field">
          <span>Display name</span>
          <input className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="How Omnex greets you" />
        </label>
        <div className="row">
          <button className="btn btn-primary btn-sm" onClick={() => void save()}>
            Save
          </button>
          {avatar && (
            <button
              className="btn btn-sm btn-ghost"
              onClick={() => {
                setAvatar(null);
                void save("");
              }}
            >
              Remove picture
            </button>
          )}
        </div>
        {msg && <p className="muted small">{msg}</p>}
      </div>

      {signedIn && (
        <div className="card">
          <h3>Change password</h3>
          <div className="pw-grid">
            <label className="field">
              <span>Current password</span>
              <input className="input" type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} />
            </label>
            <label className="field">
              <span>New password</span>
              <input className="input" type="password" autoComplete="new-password" value={n1} onChange={(e) => setN1(e.target.value)} />
            </label>
            <label className="field">
              <span>New password again</span>
              <input className="input" type="password" autoComplete="new-password" value={n2} onChange={(e) => setN2(e.target.value)} />
            </label>
          </div>
          <div className="row">
            <button
              className="btn btn-sm"
              disabled={!cur || n1.length < 8}
              onClick={() => {
                if (n1 !== n2) return setPwMsg("The new passwords do not match.");
                void account
                  .changePassword(cur, n1)
                  .then(() => {
                    setPwMsg("Password changed.");
                    setCur("");
                    setN1("");
                    setN2("");
                  })
                  .catch((e) => setPwMsg(errorText(e)));
              }}
            >
              Change password
            </button>
          </div>
          {pwMsg && <p className="muted small">{pwMsg}</p>}
          <p className="muted small">Your sync passphrase (for API keys) is separate and stays the same.</p>
        </div>
      )}

      <div className="card">
        <h3>Account</h3>
        <div className="row">
          <button className="btn btn-sm" onClick={() => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "settings" }))}>
            Sync and server settings
          </button>
          {signedIn && (
            <button
              className="btn btn-sm btn-ghost"
              onClick={() =>
                void account.signOut().then(() => {
                  window.dispatchEvent(new Event("omnex:auth-changed"));
                  void load();
                })
              }
            >
              Sign out
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
