#!/usr/bin/env bash
# Updates the Omnex sync server: backup first, then newer Supabase images.
# Run monthly. Your data and .env are kept.
set -euo pipefail
cd "$(dirname "$0")"
source ./lib.sh
bash ./backup.sh
cd supabase/docker
say "Pulling newer images"
omnex_compose pull
PROFILE=()
[ "$(get_env OMNEX_DOMAIN)" != "localhost" ] && PROFILE=(--profile public)
omnex_compose "${PROFILE[@]}" up -d
say "Re-applying the Omnex schema (safe to repeat)"
for i in $(seq 1 60); do
  omnex_compose exec -T db pg_isready -U postgres >/dev/null 2>&1 && break
  sleep 2
done
omnex_compose exec -T db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q < ../../../docs/cloud/supabase-schema.sql
say "Updated."
