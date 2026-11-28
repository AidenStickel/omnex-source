#!/usr/bin/env bash
# Restores the Omnex sync server from a backup made by backup.sh.
#   bash restore.sh                 # lists available backups
#   bash restore.sh 20261128-002348 # restores that backup (asks to confirm)
# Replaces the server's current database and stored files with the backup.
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
bash ./backup.sh   # safety copy of the current state first
cd supabase/docker
say "Restoring the database"
gunzip -c "../../$DB" | omnex_compose exec -T db psql -U postgres -d postgres -q -v ON_ERROR_STOP=0 >/dev/null
if [ -f "../../$FILES" ]; then
  say "Restoring stored files"
  tar -xzf "../../$FILES" -C volumes
fi
say "Restarting services"
omnex_compose restart auth rest storage >/dev/null
COUNT="$(omnex_compose exec -T db psql -U postgres -d postgres -tAc 'select count(*) from public.omnex_rows' 2>/dev/null | tr -d '[:space:]')"
USERS="$(omnex_compose exec -T db psql -U postgres -d postgres -tAc 'select count(*) from auth.users' 2>/dev/null | tr -d '[:space:]')"
say "Restored $STAMP: $USERS account(s), $COUNT synced rows."
