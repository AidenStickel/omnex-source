// 4.7.0 account tools (Settings): local → cloud, recovery key, start fresh (switch account).
// 5.11: the server health checks and live-sync status moved to Server → Sync server.

import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { errorText } from "../lib/api";
import { openServer } from "../lib/server";
import { account, SYNC_CHANGED, type AuthStatus } from "../lib/account";

export function AccountTools() {
  const [s, setS] = useState<AuthStatus | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [pw, setPw] = useState("");
  const [code, setCode] = useState<string | null>(null);
  const [recovery, setRecovery] = useState("");
  const [fresh, setFresh] = useState("");
  // 5.12 (SRV-38): on by default; the old account's keys would go into the new account's vault.
  const [dropKeys, setDropKeys] = useState(true);

  const load = () => account.status().then(setS).catch(() => {});
  useEffect(() => {
    void load();
    const un = listen(SYNC_CHANGED, () => void load());
    return () => {
      void un.then((f) => f());
    };
  }, []);
  if (!s) return null;
  const authChanged = () => window.dispatchEvent(new Event("omnex:auth-changed"));

  return (
    <div className="card">
      <h3>Account tools</h3>
      <p className="muted small">
        Sync server <span className="mono">{s.url || "not set up"}</span>: checks and Change server are on the{" "}
        <button className="link-btn" onClick={() => openServer("sync")}>
          Server page
        </button>
        .
      </p>

      {s.localAccount && (
        <>
          <h4>Move this local account to the cloud</h4>
          <p className="muted small">Creates the cloud account with the same email and password, then uploads everything on this PC.</p>
          <div className="row">
            <input className="input grow" type="password" placeholder="Your password" value={pw} onChange={(e) => setPw(e.target.value)} />
            <button
              className="btn btn-sm btn-primary"
              disabled={pw.length < 8}
              onClick={() =>
                void invoke<string>("auth_upgrade_local", { password: pw })
                  .then((r) => {
                    setPw("");
                    setMsg(r === "confirm_email" ? "Check your email to confirm, then sign in." : "Done. This account now syncs.");
                    authChanged();
                    void load();
                  })
                  .catch((e) => setMsg(errorText(e)))
              }
            >
              Move to cloud
            </button>
          </div>
        </>
      )}

      {s.signedIn && !s.localAccount && (
        <>
          <h4>Recovery key</h4>
          {s.sync.vaultUnlocked ? (
            <>
              <p className="muted small">Unlocks your synced API keys if you forget your sync passphrase. Print it or store it in a password manager.</p>
              {code ? (
                <div className="row">
                  <code className="grow mono recovery-code">{code}</code>
                  <button className="btn btn-sm" onClick={() => void navigator.clipboard.writeText(code).then(() => setMsg("Copied."))}>
                    Copy
                  </button>
                  <button className="btn btn-sm btn-ghost" onClick={() => setCode(null)}>
                    Hide
                  </button>
                </div>
              ) : (
                <button className="btn btn-sm" onClick={() => void invoke<string>("vault_recovery_key").then(setCode).catch((e) => setMsg(errorText(e)))}>
                  Show recovery key
                </button>
              )}
            </>
          ) : s.sync.hasVault ? (
            <div className="row">
              <input className="input grow mono" placeholder="Recovery key (XXXX-XXXX-…)" value={recovery} onChange={(e) => setRecovery(e.target.value)} />
              <button
                className="btn btn-sm"
                disabled={recovery.length < 20}
                onClick={() =>
                  void invoke<number>("vault_unlock_recovery", { code: recovery })
                    .then((n) => {
                      setRecovery("");
                      setMsg(`Restored ${n} key${n === 1 ? "" : "s"}.`);
                      void load();
                    })
                    .catch((e) => setMsg(errorText(e)))
                }
              >
                Unlock with recovery key
              </button>
            </div>
          ) : (
            <p className="muted small">Set a sync passphrase first (above).</p>
          )}
        </>
      )}

      <h4>Switch to a different account</h4>
      <p className="muted small">
        Keeps everything on this PC as a backup file, then restarts Omnex empty so another account can sign in. Type <strong>START FRESH</strong> to
        confirm.
      </p>
      <label className="row small">
        <input type="checkbox" checked={dropKeys} onChange={(e) => setDropKeys(e.target.checked)} /> Also remove the saved API keys, so the next account doesn't get them
      </label>
      <div className="row">
        <input className="input grow" placeholder="START FRESH" value={fresh} onChange={(e) => setFresh(e.target.value)} />
        <button className="btn btn-sm btn-danger" disabled={fresh.trim() !== "START FRESH"} onClick={() => void invoke("auth_start_fresh", { confirm: fresh, removeKeys: dropKeys }).catch((e) => setMsg(errorText(e)))}>
          Start fresh
        </button>
      </div>
      {msg && <p className="muted small">{msg}</p>}
    </div>
  );
}
