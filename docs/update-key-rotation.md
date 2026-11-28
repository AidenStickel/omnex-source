# Updater signing key: password and rotation

Purpose: protect the key that signs Omnex updates, and replace it safely if it is ever exposed.

## Where the key lives
- Private key: `%USERPROFILE%\.tauri\omnex.key` on the release PC only. It is never committed and never uploaded to GitHub. Mac update packages are signed on this PC by `scripts/publish-mac.ps1`.
- Public key: `plugins.updater.pubkey` in `src-tauri/tauri.conf.json`. It is built into every installed copy.

## Add a password (recommended)
The current key has no password. Tauri can't add a password to an existing key, so adding one is a rotation (below). After rotating:
- Set `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` in your session before running `scripts/release.ps1` and `scripts/publish-mac.ps1`. Both scripts already read it.
- Store the password in your password manager.

## Rotation procedure (two releases)
Installed copies only trust the public key they were built with, so a new key must be introduced by an update signed with the **old** key.
1. Generate a new key pair with a password:
   `npx tauri signer generate -w %USERPROFILE%\.tauri\omnex-2.key`
2. **Bridge release (N):** put the **new** public key in `tauri.conf.json`, but sign the release with the **old** key. Installed copies verify N with the old key they trust. After updating, they trust the new key.
3. Wait until your computers have installed release N (check Settings → Updates on each one).
4. **Next release (N+1):** sign with the new key (`-KeyPath %USERPROFILE%\.tauri\omnex-2.key`). Copies still on releases older than N won't be able to update; install N on them by hand from GitHub first.
5. Keep the old private key until you're sure nothing older than N remains, then delete it securely.

## If the key is exposed
Rotate immediately as above, and check the GitHub releases for any upload you didn't make.
