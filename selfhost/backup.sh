#!/usr/bin/env bash
# Nightly backup of the Omnex sync server: database dump + stored files.
# Keeps the newest 14 backups in selfhost/backups. Copy that folder off the
# machine (another drive, cloud storage) for real safety.
#
# Schedule on Linux (2:30 every night):  crontab -e  →
#   30 2 * * * bash /path/to/selfhost/backup.sh >> /path/to/selfhost/backups/backup.log 2>&1
# Schedule on Windows: Task Scheduler → run "bash.exe" with this file as the argument.
set -euo pipefail
cd "$(dirname "$0")"
source ./lib.sh
mkdir -p backups
STAMP="$(date +%Y%m%d-%H%M%S)"
cd supabase/docker
say "Dumping the database"
omnex_compose exec -T db pg_dumpall -U postgres --clean | gzip > "../../backups/omnex-db-$STAMP.sql.gz"
say "Archiving stored files"
tar -czf "../../backups/omnex-files-$STAMP.tar.gz" -C volumes storage 2>/dev/null || warn "No stored files yet."
cp .env "../../backups/env-$STAMP" && chmod 600 "../../backups/env-$STAMP" 2>/dev/null || true
cd ../../backups
ls -1t omnex-db-*.sql.gz 2>/dev/null | tail -n +15 | xargs -r rm -f
ls -1t omnex-files-*.tar.gz 2>/dev/null | tail -n +15 | xargs -r rm -f
ls -1t env-* 2>/dev/null | tail -n +15 | xargs -r rm -f
# Optional second copy (another drive / synced folder): OMNEX_BACKUP_COPY_TO=/path
if [ -n "${OMNEX_BACKUP_COPY_TO:-}" ]; then
  mkdir -p "$OMNEX_BACKUP_COPY_TO"
  cp "omnex-db-$STAMP.sql.gz" "env-$STAMP" "$OMNEX_BACKUP_COPY_TO"/ && cp "omnex-files-$STAMP.tar.gz" "$OMNEX_BACKUP_COPY_TO"/ 2>/dev/null || true
  say "Copied to $OMNEX_BACKUP_COPY_TO"
fi
say "Backup done: backups/omnex-db-$STAMP.sql.gz"
