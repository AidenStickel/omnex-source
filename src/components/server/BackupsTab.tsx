// 5.11 Server page → Backups: backups of the sync server (selfhost/backup.sh), the nightly schedule, a
// second copy folder and how to restore. This computer's own Omnex data backups stay in Settings → Data.
import { useEffect, useState } from "react";
import { ConfirmDialog } from "../ConfirmDialog";
import { NAVIGATE } from "../../lib/api";
import { ago, fmtBytes, server, type BackupsInfo } from "../../lib/server";
import { Card, Line, Prop, StreamLog, Switch, Tag, useAction, useServerLoad } from "./common";
import { SIcon } from "./icons";
import type { SetPrimary } from "../../pages/ServerPage";

export function BackupsTab({ setPrimary }: { setPrimary: SetPrimary }) {
  const [b, setB] = useState<BackupsInfo | null>(null);
  const [lines, setLines] = useState<string[]>([]);
  const [confirmOff, setConfirmOff] = useState(false);
  const act = useAction();
  const load = () => void server.backups().then(setB).catch(() => {});
  useServerLoad(load);
  const backupNow = () => {
    setLines([]);
    void act.run("backup", () => server.backupNow((l) => setLines((x) => [...x, l])).then(load), "Backup finished.");
  };
  useEffect(() => {
    setPrimary(
      <button className="btn btn-sm btn-primary" disabled={!b?.dir || !b.canRun || act.busy === "backup"} onClick={backupNow}>
        <SIcon n="backup" s={14} /> {act.busy === "backup" ? "Backing up…" : "Back up now"}
      </button>,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [b?.dir, b?.canRun, act.busy]);

  if (!b) return <div className="sv-empty muted">Looking for server backups…</div>;
  const age = b.lastAt ? Date.now() - b.lastAt : null;
  const tone = !b.dir ? "off" : age == null || age > 48 * 3_600_000 ? "warn" : "ok";

  return (
    <div className="sv-tab">
      {act.note}
      <div className="sv-r2">
        <Card title="Server backups" icon="backup" badge={<Tag tone={tone}>{!b.dir ? "Not found" : b.lastAt ? (tone === "ok" ? "Up to date" : "Old") : "None yet"}</Tag>}>
          {!b.dir ? (
            <>
              <p className="small">Server backups run on the computer that hosts the sync server. Omnex looks for the selfhost folder of the server kit (where backup.sh is).</p>
              <button className="btn btn-sm sv-ghost" onClick={() => void act.run("pick", () => server.selfhostPick().then(load))}>
                <SIcon n="folder" s={14} /> Choose the selfhost folder
              </button>
            </>
          ) : (
            <>
              <Prop k="Last backup">{b.lastAt ? `${new Date(b.lastAt).toLocaleString()} (${ago(b.lastAt)})` : "None yet"}</Prop>
              {b.lastFailed && <p className="small c-warn">The last backup run ({b.lastFailed}) failed. Check the log below and that the server stack is running.</p>}
              <Prop k="Kept">
                {b.items.length} backups · {fmtBytes(b.totalBytes)} (newest 14 are kept)
              </Prop>
              <Prop k="Folder">
                <span className="mono">{b.dir}\backups</span>
              </Prop>
              <Prop k="What's in one">Database dump + stored files</Prop>
              <div className="sv-subh">Backups</div>
              {b.items.slice(0, 8).map((i) => (
                <Line key={i.stamp} icon="database" label={new Date(i.at).toLocaleString()} right={`${fmtBytes(i.dbBytes)} database${i.filesBytes != null ? ` · ${fmtBytes(i.filesBytes)} files` : ""}`} />
              ))}
              {b.items.length === 0 && <p className="muted small">No backups yet. Press Back up now.</p>}
              <div className="row sv-cfoot">
                <button className="btn btn-sm sv-ghost" onClick={() => void act.run("open", () => server.backupOpen())}>
                  <SIcon n="folder" s={14} /> Open folder
                </button>
                <button className="btn btn-sm sv-ghost" onClick={() => void act.run("pick", () => server.selfhostPick().then(load))}>
                  Change folder
                </button>
              </div>
            </>
          )}
          {!b.canRun && <p className="small c-warn">Backups need Git Bash on Windows: winget install Git.Git</p>}
          {lines.length > 0 && <StreamLog title="Backup" lines={lines} onClose={() => setLines([])} />}
        </Card>
        <Card title="Schedule and copies" icon="clock">
          <Switch
            on={b.schedule.on}
            disabled={!b.dir || !!act.busy}
            onChange={(on) => (on ? void act.run("schedule", () => server.backupSchedule(true).then(load), "Nightly backups are on (02:30).") : setConfirmOff(true))}
            label="Nightly backup at 02:30 (runs at the next start if the PC was off)"
          />
          <Prop k="Next run">{b.schedule.nextRun ?? "—"}</Prop>
          <Prop k="Last run">{b.schedule.lastRun ? `${b.schedule.lastRun}${b.schedule.lastResult ? ` · ${b.schedule.lastResult}` : ""}` : "—"}</Prop>
          <div className="sv-subh">Second copy</div>
          <p className="muted small">A dead disk takes its backups with it. Pick a folder on another drive or a synced folder (OneDrive, a NAS); every backup is copied there.</p>
          <Prop k="Copy to">{b.copyTo ? <span className="mono">{b.copyTo}</span> : "Not set"}</Prop>
          <div className="row">
            <button className="btn btn-sm sv-ghost" disabled={!!act.busy} onClick={() => void act.run("copy", () => server.copyPick().then(load), "Every backup is copied there too, nightly ones included.")}>
              <SIcon n="folder" s={14} /> {b.copyTo ? "Change" : "Choose a folder"}
            </button>
            {b.copyTo && (
              <button className="btn btn-sm sv-ghost" onClick={() => void act.run("copy", () => server.copyPick(true).then(load))}>
                Stop copying
              </button>
            )}
          </div>
          {b.log.length > 0 && (
            <>
              <div className="sv-subh">Last scheduled run</div>
              <div className="sv-logs flat">
                {b.log.map((l, i) => (
                  <div key={i}>
                    <span className="lm">{l}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </Card>
      </div>
      <Card title="Restore" icon="restart">
        <p className="small">Restoring replaces everything on the sync server with a backup, so Omnex leaves it to a deliberate step on the server computer:</p>
        <ol className="small sv-steps">
          <li>Keep the server stack running (the restore writes into its database).</li>
          <li>
            In Git Bash in the selfhost folder: <code className="mono">bash restore.sh {b.items[0]?.stamp ?? "<stamp>"}</code> (the stamp of the backup; <code className="mono">bash restore.sh</code> lists them). Type
            RESTORE when it asks; it backs up the current state first, and stops if the restore hits errors.
          </li>
          <li>Press Check server in the Sync server tab.</li>
          <li>On every computer, press Resync this device in the Sync server tab, so each one uploads what the backup is missing.</li>
        </ol>
        <p className="muted small">
          This computer's own Omnex data (chats, settings) is backed up separately every day:{" "}
          <button className="link-btn" onClick={() => window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "settings" }))}>
            Settings → Data
          </button>
          .
        </p>
      </Card>
      {confirmOff && (
        <ConfirmDialog
          title="Turn nightly backups off?"
          body="The server stops backing itself up. Existing backups stay in the folder."
          confirmLabel="Turn off"
          onCancel={() => setConfirmOff(false)}
          onConfirm={() => {
            setConfirmOff(false);
            void act.run("schedule", () => server.backupSchedule(false).then(load), "Nightly backups are off.");
          }}
        />
      )}
    </div>
  );
}
