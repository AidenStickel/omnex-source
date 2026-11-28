#!/usr/bin/env bash
# Stops the Omnex sync server. Data stays; start again with: bash start.sh
set -euo pipefail
cd "$(dirname "$0")/supabase/docker"
source ../../lib.sh
omnex_compose --profile public down
