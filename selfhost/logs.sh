#!/usr/bin/env bash
# Shows recent server logs. Example: bash logs.sh auth
set -euo pipefail
cd "$(dirname "$0")/supabase/docker"
source ../../lib.sh
omnex_compose logs --tail 100 "$@"
