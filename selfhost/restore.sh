#!/usr/bin/env bash
# Restores the Omnex sync server from a backup made by backup.sh.
#   bash restore.sh                 # lists available backups
#   bash restore.sh 20261128-002348 # restores that backup (asks to confirm)
# Replaces the server's current database and stored files with the backup.
# Afterwards press Resync this device (Server → Sync server) on every computer, so
# each one uploads what it has that the backup is missing.
set -euo pipefail
cd "$(dirname "$0")"
source ./lib.sh
[ -d backups ] || die "No backups folder yet. Run backup.sh first."
if [ $# -eq 0 ]; then
  say "Available backups (newest first):"
  ls -1t backups/omnex-db-*.sql.gz 2>/dev/null | sed -E 's/.*omnex-db-(.*)\.sql\.gz/  \1/' || true
  echo; echo "Restore one with: bash restore.sh <stamp>"
  exit 0
fi
STAMP="$1"
DB="backups/omnex-db-$STAMP.sql.gz"
FILES="backups/omnex-files-$STAMP.tar.gz"
[ -f "$DB" ] || die "No database backup $DB"
read -r -p "This replaces the server's data with backup $STAMP. Type RESTORE to continue: " ok
[ "$ok" = "RESTORE" ] || die "Cancelled."
# 5.12: keep the chosen backup aside first, and make the safety copy without rotation,
# so the safety copy can never delete the backup being restored.
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
cp "$DB" "$WORK/db.sql.gz"
[ -f "$FILES" ] && cp "$FILES" "$WORK/files.tar.gz"
OMNEX_BACKUP_NO_ROTATE=1 bash ./backup.sh   # safety copy of the current state first
LOG="$(pwd)/backups/restore-$STAMP.log"
cd supabase/docker
# 5.12 (SRV-04): remember the row sequence, so new changes keep numbers above what devices saw.
OLD_SEQ="$(omnex_compose exec -T db psql -U postgres -d postgres -tAc 'select last_value from public.omnex_rows_seq' 2>/dev/null | tr -d '[:space:]' || true)"
say "Stopping the API services"
omnex_compose stop auth rest storage realtime >/dev/null 2>&1 || true
say "Restoring the database"
gunzip -c "$WORK/db.sql.gz" | omnex_compose exec -T db psql -U postgres -d postgres -q -v ON_ERROR_STOP=0 >"$LOG" 2>&1 || true
# A pg_dumpall --clean script always meets roles and databases that already exist on a running
# server; those messages are expected. Anything else is a real failure.
ERRORS="$(grep 'ERROR:' "$LOG" | grep -Ev 'role ".*" (already exists|cannot be dropped)|current user cannot be dropped|database ".*" (already exists|is being accessed)|cannot drop the currently open database|cannot be dropped because some objects depend on it' || true)"
if [ -f "$WORK/files.tar.gz" ]; then
  say "Restoring stored files"
  tar -xzf "$WORK/files.tar.gz" -C volumes
fi
if [ -n "$OLD_SEQ" ] && [ "$OLD_SEQ" -gt 0 ] 2>/dev/null; then
  omnex_compose exec -T db psql -U postgres -d postgres -tAc "select setval('public.omnex_rows_seq', greatest($OLD_SEQ, (select coalesce(max(seq), 0) from public.omnex_rows)) + 1)" >/dev/null
fi
say "Starting services"
omnex_compose start auth rest storage realtime >/dev/null 2>&1 || omnex_compose restart auth rest storage >/dev/null
COUNT="$(omnex_compose exec -T db psql -U postgres -d postgres -tAc 'select count(*) from public.omnex_rows' 2>/dev/null | tr -d '[:space:]')"
USERS="$(omnex_compose exec -T db psql -U postgres -d postgres -tAc 'select count(*) from auth.users' 2>/dev/null | tr -d '[:space:]')"
if [ -n "$ERRORS" ]; then
  warn "The restore hit $(printf '%s\n' "$ERRORS" | wc -l | tr -d '[:space:]') error(s). The server may not match the backup. Details: backups/restore-$STAMP.log"
  printf '%s\n' "$ERRORS" | head -n 5 >&2
  die "Restore of $STAMP finished with errors ($USERS account(s), $COUNT synced rows)."
fi
say "Restored $STAMP: $USERS account(s), $COUNT synced rows."
say "Now press Resync this device (Server → Sync server) on each computer."
