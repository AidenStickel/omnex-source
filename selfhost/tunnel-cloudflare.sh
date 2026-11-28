#!/usr/bin/env bash
# Temporary public HTTPS address for the sync server via a Cloudflare quick
# tunnel (no account, no domain, no router changes). The address changes every
# time and lasts only while this runs — use it to sync a device outside your
# Tailscale network for a while. For a permanent address use Tailscale (what
# Omnex uses by default) or a named Cloudflare tunnel with your own domain.
#   bash tunnel-cloudflare.sh     # prints https://<random>.trycloudflare.com; Ctrl+C stops it
set -euo pipefail
cd "$(dirname "$0")"
source ./lib.sh
need docker
say "Starting a Cloudflare quick tunnel to http://localhost:8000 (Ctrl+C to stop)"
echo "In Omnex on the other device: Settings → Account → Change server → paste the https address below (key: leave blank)."
docker run --rm --add-host=host.docker.internal:host-gateway cloudflare/cloudflared:latest tunnel --no-autoupdate --url http://host.docker.internal:8000
