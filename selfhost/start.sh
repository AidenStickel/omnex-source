#!/usr/bin/env bash
# Starts the Omnex sync server after setup (for example after a reboot).
set -euo pipefail
cd "$(dirname "$0")/supabase/docker"
source ../../lib.sh
[ -f .env ] || die "Run setup.sh first."
omnex_compose up -d
say "Started. Logs: bash logs.sh"
