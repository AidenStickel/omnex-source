#!/usr/bin/env bash
# Shared helpers for the Omnex self-host scripts. Sourced, not run.

say()  { printf '\n\033[1;35m▸ %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m! %s\033[0m\n' "$*" >&2; }
die()  { printf '\033[1;31m✗ %s\033[0m\n' "$*" >&2; exit 1; }
need() { command -v "$1" >/dev/null 2>&1 || die "Missing '$1'. Install it and try again."; }

rand_hex() { openssl rand -hex "$1"; }

b64url() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }

# make_jwt ROLE SECRET IAT EXP → HS256 token Supabase accepts as anon/service key.
make_jwt() {
  local header payload unsigned sig
  header="$(printf '{"alg":"HS256","typ":"JWT"}' | b64url)"
  payload="$(printf '{"role":"%s","iss":"supabase","iat":%s,"exp":%s}' "$1" "$3" "$4" | b64url)"
  unsigned="$header.$payload"
  sig="$(printf '%s' "$unsigned" | openssl dgst -binary -sha256 -hmac "$2" | b64url)"
  printf '%s.%s' "$unsigned" "$sig"
}

# set_env KEY VALUE in ./.env (replace or append). Values must not contain newlines.
set_env() {
  local key="$1" val="$2" tmp
  tmp="$(mktemp)"
  if grep -q "^$key=" .env; then
    awk -v k="$key" -v v="$val" 'BEGIN{FS=OFS="="} $1==k {print k "=" v; next} {print}' .env > "$tmp"
  else
    cat .env > "$tmp"; printf '%s=%s\n' "$key" "$val" >> "$tmp"
  fi
  cat "$tmp" > .env; rm -f "$tmp"
}

get_env() { grep "^$1=" .env | head -1 | cut -d= -f2-; }

# docker compose with Supabase's file plus the Omnex overlay (Caddy, Google).
# Run from selfhost/supabase/docker.
omnex_compose() {
  local files=(-f docker-compose.yml -f ../../docker-compose.omnex.yml)
  if [ -f .env ] && [ "$(get_env OMNEX_DOMAIN)" != "localhost" ] && [ -n "$(get_env OMNEX_DOMAIN)" ]; then
    files+=(-f docker-compose.caddy.yml)   # Supabase's HTTPS proxy (public mode)
  fi
  docker compose "${files[@]}" "$@"
}
