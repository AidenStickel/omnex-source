# Omnex

Every AI. One destination. A Windows desktop command center for cloud and local AI models, built with Tauri 2, React, TypeScript and Rust.

**Current release:** 4.0.0, Windows foundation. The full plan is in [docs/Omnex_Build_Roadmap.pdf](docs/Omnex_Build_Roadmap.pdf).

## Run it

Prerequisites: Node.js LTS, Rust (rustup, MSVC toolchain), Visual Studio C++ build tools and the WebView2 runtime.

```powershell
npm install
npm run tauri dev
```

## Checks

```powershell
npm run build                       # TypeScript type check + Vite build
cd src-tauri; cargo test; cargo clippy --all-targets
```

## Release an update

1. Add an entry to `src/lib/changelog.ts`. Bump the version in `package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`.
2. `.\scripts\release.ps1 -Notes "What changed"`

This builds a signed NSIS installer and publishes a GitHub Release with `latest.json` on `AidenStickel/Omnex`. Installed copies check on startup and every hour, then show an "Update available" dialog with the notes, a Download and install button and a progress bar. Release notes default to the What's New highlights for that version.

The signing key is `%USERPROFILE%\.tauri\omnex.key`. Back it up somewhere safe. Without it, existing installs cannot accept future updates.

## Regenerate the roadmap PDF

```powershell
node docs/build-roadmap-pdf.mjs
```

The app's "Coming in release" cards and this PDF both read `docs/roadmap.json`.

## Project docs

[PROJECT_CONTEXT.md](PROJECT_CONTEXT.md) · [ARCHITECTURE.md](ARCHITECTURE.md) · [DEVELOPMENT_LOG.md](DEVELOPMENT_LOG.md) · [TESTING.md](TESTING.md) · [KNOWN_BUGS.md](KNOWN_BUGS.md) · [CHANGELOG.md](CHANGELOG.md) · [ROADMAP.md](ROADMAP.md)
