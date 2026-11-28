# Omnex accounts and cloud sync: setup

Omnex 4.6 signs you in with **email + password** or **Google** and syncs everything to a **Supabase** project you own: chats, messages, projects, memories, knowledge, tasks, templates, settings, attachments and snapshots. API keys and tokens are synced **end-to-end encrypted** with your sync passphrase.

Setup takes about 15 minutes, once. Omnex never needs your Supabase password or service key. It only uses the project URL and the **public (anon) key**, which are safe to embed because row-level security protects every row.

## 1. Create the Supabase project
1. Go to supabase.com, sign up (free plan is fine) and click **New project**.
2. Pick a name (for example `omnex`), a database password (keep it in your password manager) and the region closest to you.
3. Wait about a minute for the project to start.

## 2. Create the tables
1. In the project, open **SQL Editor → New query**.
2. Paste the whole of `docs/cloud/supabase-schema.sql` and click **Run**. It should say "Success. No rows returned."

## 3. Email sign-in
1. **Authentication → Sign In / Providers → Email**: leave it on.
2. Keep **Confirm email** on (recommended). New accounts get a confirmation email before the first sign-in.
3. Optional: **Authentication → Emails → SMTP** to send from your own address. The built-in sender is rate-limited.

## 4. Google sign-in
1. In Google Cloud Console, create an **OAuth client ID** of type **Web application**.
2. Under **Authorized redirect URIs**, add `https://<your-project>.supabase.co/auth/v1/callback`.
3. Copy the client ID and secret into **Supabase → Authentication → Sign In / Providers → Google** and enable it.
4. **Supabase → Authentication → URL Configuration → Redirect URLs**: add `http://127.0.0.1:53682/callback`. Omnex listens there for a moment to finish Google sign-in in your browser.

## 5. Connect Omnex
1. **Supabase → Project Settings → API**: copy the **Project URL** and the **anon public** key.
2. Open Omnex. After the intro, the sign-in card asks for these two values the first time. Paste them and click **Connect**.
3. Create your account, sign in, and choose a **sync passphrase** for your keys.

To skip step 5 on every new computer, I can build these two values into the installer so the sign-in card appears directly.

## What happens on a second computer
- Install Omnex and sign in with the same account.
- Everything downloads automatically within about 30 seconds.
- Enter your sync passphrase once to restore your API keys.
- Automation tasks run only on the computer that created them, so two PCs never send the same task twice.

## Self-hosting instead of supabase.com
Supabase is open source. You can run the same stack on your own server or PC with Docker, and Omnex works with it unchanged. You only enter your server's address instead of `*.supabase.co`.

| | Supabase hosted | Self-hosted Supabase |
|---|---|---|
| Setup | 15 minutes | 1–3 hours (Docker, domain, HTTPS) |
| Cost | Free tier, then about $25/month | Your server (a $5–20/month VPS, or a home PC) |
| Upkeep | None | Updates, backups and security are yours |
| Data location | Supabase's cloud region | Wherever you run it |
| Works with Omnex | Yes | Yes (same code; `https://` required, `http://localhost` allowed for testing) |

Outline for self-hosting:
1. On a Linux server with Docker, follow Supabase's "Self-Hosting with Docker" guide. It means cloning `supabase/supabase`, copying `docker/.env.example` to `.env`, setting new secrets and running `docker compose up -d`.
2. Put it behind HTTPS with a domain (for example Caddy or Nginx with Let's Encrypt).
3. Run `supabase-schema.sql` in its SQL editor (Studio), then set up email and Google as above, using your domain in the redirect URIs.
4. In Omnex, enter `https://your-domain` and that server's anon key.

You can start on hosted Supabase and move later. Sign in on the new server with a fresh account, and Omnex uploads everything from your PC.

## Privacy notes
- Chats and settings are protected by row-level security and Supabase's encryption at rest, but they are **not** end-to-end encrypted. The project owner (you) can read them in the dashboard.
- API keys and tokens **are** end-to-end encrypted. If you forget the sync passphrase, they can't be recovered. Re-enter the keys and set a new passphrase.
- The offline switch pauses sync. "Use offline on this PC" keeps all data local.
