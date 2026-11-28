#!/usr/bin/env bash
# Omnex self-hosted sync server: one-time setup and start.
#
#   bash setup.sh --local                       # test on this computer: http://localhost:8000
#   bash setup.sh --domain sync.example.com     # public server with automatic HTTPS (Caddy)
#
# Downloads Supabase's official Docker setup into ./supabase, generates every
# secret, writes .env, starts the stack, loads the Omnex schema
# (../docs/cloud/supabase-schema.sql) and prints the two values Omnex needs.
# Deterministic shell only; no AI calls. Safe to re-run: it keeps an existing .env.
set -euo pipefail
cd "$(dirname "$0")"
HERE="$(pwd)"
source ./lib.sh

MODE=""
DOMAIN=""
while [ $# -gt 0 ]; do
  case "$1" in
    --local) MODE=local ;;
    --domain) MODE=public; DOMAIN="${2:-}"; shift ;;
    *) die "Unknown option: $1 (use --local or --domain NAME)" ;;
  esac
  shift
done
[ -n "$MODE" ] || die "Choose --local (test on this PC) or --domain sync.example.com (public server)."
[ "$MODE" = local ] || [[ "$DOMAIN" =~ ^[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]] || die "That domain does not look right: $DOMAIN"

need docker; need git; need openssl
docker info >/dev/null 2>&1 || die "Docker is installed but not running. Start Docker Desktop (or 'sudo systemctl start docker') and try again."
docker compose version >/dev/null 2>&1 || die "Docker Compose v2 is required ('docker compose')."

# 1. Official Supabase Docker files (only the docker/ folder).
if [ ! -f supabase/docker/docker-compose.yml ]; then
  say "Downloading Supabase's Docker setup (ref: ${SUPABASE_REF:-master})"
  rm -rf supabase
  git clone --depth 1 --filter=blob:none --sparse --branch "${SUPABASE_REF:-master}" https://github.com/supabase/supabase.git supabase
  git -C supabase sparse-checkout set docker
fi
git -C supabase rev-parse HEAD > supabase.ref
cd supabase/docker
SERVICES="$(docker compose config --services 2>/dev/null || true)"
for svc in auth db rest storage; do
  echo "$SERVICES" | grep -qx "$svc" || die "Supabase's compose file has no '$svc' service; set SUPABASE_REF to a release tag and re-run."
done
echo "$SERVICES" | grep -qxE "api-gw|kong" || die "Supabase's compose file has no API gateway (api-gw/kong); set SUPABASE_REF to a release tag and re-run."
[ "$MODE" = local ] || [ -f docker-compose.caddy.yml ] || die "This Supabase version has no docker-compose.caddy.yml for HTTPS."

# 2. Secrets and settings (.env), generated once.
if [ ! -f .env ]; then
  say "Generating secrets"
  cp .env.example .env
  # Supabase's own generators: secrets + legacy keys, then asymmetric/opaque keys.
  if [ -f utils/generate-keys.sh ]; then
    sh utils/generate-keys.sh --update-env > /dev/null
    [ -f utils/add-new-auth-keys.sh ] && sh utils/add-new-auth-keys.sh --update-env > /dev/null
  else
    JWT_SECRET="$(rand_hex 32)"; NOW="$(date +%s)"; EXP=$((NOW + 10*365*24*3600))
    set_env POSTGRES_PASSWORD "$(rand_hex 24)"
    set_env JWT_SECRET "$JWT_SECRET"
    set_env ANON_KEY "$(make_jwt anon "$JWT_SECRET" "$NOW" "$EXP")"
    set_env SERVICE_ROLE_KEY "$(make_jwt service_role "$JWT_SECRET" "$NOW" "$EXP")"
    set_env DASHBOARD_PASSWORD "$(rand_hex 16)"
  fi
  rm -f .env.old
  set_env DASHBOARD_USERNAME "omnex-admin"
fi

# Mode-dependent settings are applied on every run.
if [ "$MODE" = local ]; then
  PUBLIC_URL="http://localhost:8000"
  set_env ENABLE_EMAIL_AUTOCONFIRM "true"   # no email server needed for local testing
else
  PUBLIC_URL="https://$DOMAIN"
  set_env ENABLE_EMAIL_AUTOCONFIRM "false"  # real servers confirm emails (set SMTP_* in .env)
fi
set_env API_EXTERNAL_URL "$PUBLIC_URL/auth/v1"
set_env SUPABASE_PUBLIC_URL "$PUBLIC_URL"
set_env SITE_URL "$PUBLIC_URL"
set_env ADDITIONAL_REDIRECT_URLS "http://127.0.0.1:53682/callback"
set_env ENABLE_EMAIL_SIGNUP "true"
set_env OMNEX_DOMAIN "${DOMAIN:-localhost}"
if [ "$MODE" = public ]; then
  set_env PROXY_DOMAIN "$DOMAIN"
  set_env CERTBOT_EMAIL "admin@$DOMAIN"
fi
grep -q "^GOOGLE_ENABLED=" .env || {
  echo "" >> .env
  echo "# Google sign-in (Omnex): fill in, set GOOGLE_ENABLED=true, then run: bash setup.sh again" >> .env
  echo "GOOGLE_ENABLED=false" >> .env
  echo "GOOGLE_CLIENT_ID=" >> .env
  echo "GOOGLE_SECRET=" >> .env
}
grep -q "your-super-secret" .env && warn ".env still contains placeholder secrets; check it before going public."
chmod 600 .env 2>/dev/null || true

# 3. Start.
say "Starting the server (first start downloads about 2-3 GB of images)"
omnex_compose up -d

# 4. Wait for auth + storage to create their tables, then load the Omnex schema.
say "Waiting for the database, sign-in and storage services"
for i in $(seq 1 90); do
  ready="$(omnex_compose exec -T db psql -U postgres -d postgres -tAc \
    "select (to_regclass('auth.users') is not null and to_regclass('storage.buckets') is not null)::int" 2>/dev/null || true)"
  [ "$(echo "$ready" | tr -d '[:space:]')" = "1" ] && break
  [ "$i" = 90 ] && die "Services did not become ready in 3 minutes. See: bash logs.sh"
  sleep 2
done
say "Loading the Omnex schema"
# Storage may still be migrating its own tables; the schema is idempotent, so retry.
for i in 1 2 3 4 5; do
  if omnex_compose exec -T db psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q < "$HERE/../docs/cloud/supabase-schema.sql"; then break; fi
  [ "$i" = 5 ] && die "Could not load the Omnex schema. See: bash logs.sh storage"
  warn "Schema load failed (attempt $i); retrying in 10 seconds"
  sleep 10
done

ANON="$(get_env ANON_KEY)"
cat <<EOF

============================================================
 Omnex sync server is running.

 In Omnex, on the sign-in card (or Settings → Account):
   Project URL : $PUBLIC_URL
   Public key  : $ANON

 Admin dashboard (Supabase Studio): $PUBLIC_URL
   user: $(get_env DASHBOARD_USERNAME)   password: in supabase/docker/.env (DASHBOARD_PASSWORD)

 Keep supabase/docker/.env private. It holds the database
 password and the service key. Back up with: bash backup.sh
============================================================
EOF
