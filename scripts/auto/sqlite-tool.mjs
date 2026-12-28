// SQLite helper for the autonomy scripts (scripts/auto). Uses Node's built-in node:sqlite, so nothing is downloaded.
// Deterministic, no AI calls.
//
//   node sqlite-tool.mjs backup <src.db> <dest.db>     online backup API: a consistent copy even while Omnex writes
//   node sqlite-tool.mjs settings <omnex.db> <out.json> non-secret settings for Omnex Lab (see safeSettings)
//
// Prints one JSON line: { "ok": true, ... } or { "ok": false, "error": "..." } and exits 0 / 1.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Keys never copied into Lab: secrets, accounts, sync, paths and anything that grabs a device or starts by itself. */
export const DENY_KEY =
  /(key|token|secret|passw|phrase|auth|session|cookie|vault|credential|bearer|oauth|refresh|email|account|login|sync|cloud|supabase|url|webhook|ntfy|phone|mobile|tailscale|spotify|github|slack|wake|mic|listen|hotkey|shortcut|autostart|startup|chrome|extension|notif|engine|guardian|path|folder|dir|camera\.(on|enabled))/i;
/** Values that look like a secret, an email address, a file path or a big blob. */
export const DENY_VALUE = /^(sk-|sk_|ghp_|gho_|ghs_|ghu_|github_pat_|xox[abpr]-|AIza|eyJ|ya29\.|glpat-|hf_)|-----BEGIN|@|^[A-Za-z]:[\\/]|^\\\\/;
/** Lab starts past the intro, the tutorial and the sign-in screen. */
export const FORCED = { "intro.enabled": "0", "device.tutorialDone": "1", "auth.offline": "1" };

/** The settings Lab may copy from the main data: everything not matching DENY_KEY / DENY_VALUE, plus FORCED. */
export function safeSettings(rows) {
  const out = {};
  for (const { key, value } of rows) {
    const k = String(key ?? "");
    const v = String(value ?? "");
    if (!k || k.length > 200 || DENY_KEY.test(k)) continue;
    if (v.length > 4000 || DENY_VALUE.test(v.trim())) continue;
    out[k] = v;
  }
  return { ...out, ...FORCED };
}

async function main(argv) {
  const [cmd, a, b] = argv;
  const { DatabaseSync, backup } = await import("node:sqlite");
  if (cmd === "backup") {
    if (!a || !b) throw new Error("usage: backup <src> <dest>");
    if (!fs.existsSync(a)) throw new Error(`no database at ${a}`);
    fs.mkdirSync(path.dirname(b), { recursive: true });
    if (fs.existsSync(b)) fs.rmSync(b);
    const src = new DatabaseSync(a, { readOnly: true });
    try {
      const pages = await backup(src, b);
      // The copy keeps the source's WAL mode; switch it to a single self-contained file (Omnex turns WAL back on
      // when it opens the database), so a snapshot never holds -wal/-shm files.
      const dst = new DatabaseSync(b);
      try {
        dst.exec("PRAGMA journal_mode=DELETE");
        const check = dst.prepare("PRAGMA quick_check").get();
        const ok = Object.values(check ?? {})[0] === "ok";
        if (!ok) throw new Error(`quick_check failed: ${JSON.stringify(check)}`);
      } finally {
        dst.close();
      }
      return { ok: true, method: "sqlite-online-backup", pages, bytes: fs.statSync(b).size };
    } finally {
      src.close();
    }
  }
  if (cmd === "settings") {
    if (!a || !b) throw new Error("usage: settings <omnex.db> <out.json>");
    let rows = [];
    if (fs.existsSync(a)) {
      const db = new DatabaseSync(a, { readOnly: true });
      try {
        rows = db.prepare("SELECT key, value FROM settings").all();
      } finally {
        db.close();
      }
    }
    const safe = safeSettings(rows);
    fs.mkdirSync(path.dirname(b), { recursive: true });
    fs.writeFileSync(b, JSON.stringify(safe, null, 1), "utf8");
    return { ok: true, read: rows.length, kept: Object.keys(safe).length };
  }
  throw new Error(`unknown command ${cmd ?? ""}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (r) => { console.log(JSON.stringify(r)); process.exit(0); },
    (e) => { console.log(JSON.stringify({ ok: false, error: String(e?.message ?? e) })); process.exit(1); },
  );
}
