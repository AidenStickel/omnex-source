# Omnex self-hosted sync server

Runs the open-source Supabase stack in Docker so Omnex accounts and cloud sync live on **your** machine. Omnex needs no changes: on the sign-in card, enter this server's address and public key instead of a supabase.com project.

## What runs
Supabase's official Docker setup (downloaded on first run), plus a small Omnex overlay:

| Service | Job for Omnex |
|---|---|
| API gateway: Envoy (port 8000) | Single front door; checks the public key |
| GoTrue (`/auth/v1`) | Sign-up, sign-in, password reset, Google |
| PostgREST (`/rest/v1`) | `omnex_rows`, `omnex_vault`, `omnex_push()` |
| Storage (`/storage/v1`) | Attachments and snapshots |
| PostgreSQL | All data, row-level security per user |
| Studio | Admin dashboard (password protected) |
| Caddy (public mode only, Supabase's `docker-compose.caddy.yml`) | Automatic HTTPS certificate |

## Test on this Windows PC
1. Install and open **Docker Desktop** once (accept its terms). Wait until it says "Engine running".
2. In PowerShell, from the repo folder:
   ```powershell
   powershell -ExecutionPolicy Bypass -File selfhost\setup-windows.ps1
   ```
3. The first start downloads about 2–3 GB. At the end it prints the **Project URL** (`http://localhost:8000`) and the **Public key**.
4. In Omnex, paste both on the sign-in card (or Server → Sync server → Change server), then create an account. Local mode confirms emails automatically, so no email server is needed.

Limits of local mode:
- Sync works only while this PC and Docker are running.
- Other computers can't reach `localhost`.
- Google sign-in needs a public HTTPS address (see below).

## Public server (always on)
1. Rent a small Linux server (2 CPU, 4 GB RAM, 20 GB disk or more) and install Docker:
   `curl -fsSL https://get.docker.com | sh`
2. Point a domain at it (DNS A record, e.g. `sync.example.com`). Open ports 80 and 443.
3. Copy this repo (or just `selfhost/` and `docs/cloud/`) to the server and run:
   `bash selfhost/setup.sh --domain sync.example.com`
4. Email: fill in `SMTP_*` in `selfhost/supabase/docker/.env`, then run `bash selfhost/setup.sh --domain sync.example.com` again.
5. Google (optional):
   - Create a Google OAuth web client with redirect URI `https://sync.example.com/auth/v1/callback`.
   - Put its ID and secret in `.env` (`GOOGLE_ENABLED=true`, `GOOGLE_CLIENT_ID`, `GOOGLE_SECRET`).
   - Re-run setup.
6. In Omnex, use `https://sync.example.com` and the printed public key.

Moving from this PC to a server: run setup on the server, then sign in from Omnex with a new account there. Omnex uploads everything from your PC. A PC whose data belongs to one account can't sign in to another account, so on a PC that already used the local server you'd need the same account on the new server. To carry accounts over, restore a backup instead (below).

## Everyday commands (run with bash)
| Command | What it does |
|---|---|
| `start.sh` / `stop.sh` | Start or stop the server (data is kept) |
| `logs.sh [service]` | Recent logs, e.g. `logs.sh auth` |
| `backup.sh` | Database dump + files + `.env` into `selfhost/backups` (keeps 14) |
| `update.sh` | Backup, pull newer images, restart, re-apply the Omnex schema |

Schedule `backup.sh` nightly (cron on Linux, Task Scheduler on Windows) and copy `selfhost/backups` somewhere else.

Restore on a fresh server:
1. Run setup.
2. `gunzip -c omnex-db-….sql.gz | docker compose exec -T db psql -U postgres`.
3. Extract the files archive into `supabase/docker/volumes/`.
4. Restore the matching `.env`.

## Security checklist
- `supabase/docker/.env` holds the database password and service key. Never share it or commit it (it is git-ignored).
- Use a long `DASHBOARD_PASSWORD` (generated for you). On a public server, consider limiting Studio to your IP or a VPN.
- Keep the OS and Docker updated; run `update.sh` monthly.
- API keys inside Omnex stay end-to-end encrypted with each user's sync passphrase, even on your own server.

## Notes
- Assumption: Supabase's compose service names (`auth`, `api-gw` or `kong`, `db`, `rest`, `storage`) and `.env` keys match its current `master`. `setup.sh` checks the service names and stops with a clear message if they changed. Pin a release with `SUPABASE_REF=<tag> bash setup.sh …`.
- The downloaded Supabase commit is recorded in `selfhost/supabase.ref`.
