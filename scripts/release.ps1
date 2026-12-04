<#
.SYNOPSIS
  Builds a signed Omnex installer and publishes it as a GitHub Release that
  installed copies pick up through the in-app updater.

.DESCRIPTION
  1. Reads the version from src-tauri/tauri.conf.json.
  2. Builds the NSIS installer and its updater signature (tauri build).
  3. Writes latest.json (the manifest the updater downloads).
  4. Unless -NoPublish, creates GitHub Release v<version> with the GitHub CLI
     and uploads the installer, signature and latest.json.

  Deterministic and local: no AI calls. Requires Node, Rust, and (to publish)
  the GitHub CLI signed in with access to the releases repository.

.EXAMPLE
  .\scripts\release.ps1 -NoPublish          # build and sign only
  .\scripts\release.ps1 -Notes "Bug fixes"  # build, sign and publish
#>
param(
  [string]$Notes = "",
  [string]$Repo = "AidenStickel/Omnex",
  [string]$KeyPath = "$env:USERPROFILE\.tauri\omnex.key",
  [switch]$NoPublish
)
$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root

$conf = Get-Content "src-tauri\tauri.conf.json" -Raw | ConvertFrom-Json
$version = $conf.version
$product = $conf.productName
Write-Host "Omnex release $version" -ForegroundColor Magenta

# Versions must agree everywhere or the updater compares the wrong numbers.
$pkgVersion = (Get-Content "package.json" -Raw | ConvertFrom-Json).version
$cargoVersion = (Select-String -Path "src-tauri\Cargo.toml" -Pattern '^version = "(.+)"').Matches[0].Groups[1].Value
if ($pkgVersion -ne $version -or $cargoVersion -ne $version) {
  throw "Version mismatch: tauri.conf.json=$version package.json=$pkgVersion Cargo.toml=$cargoVersion"
}
if (-not (Select-String -Path "src\lib\changelog.ts" -Pattern "version: `"$version`"" -Quiet)) {
  throw "Add a What's New entry for $version in src\lib\changelog.ts first."
}
# Default release notes = this version's What's New highlights (shown in the
# app's "Update available" dialog and on the GitHub release page).
if (-not $Notes) {
  # -Encoding UTF8: Windows PowerShell 5.1 otherwise reads the file as ANSI and arrows, stars and
  # curly quotes come out garbled ("â†’") in the update dialog and on the release page.
  $changelog = Get-Content "src\lib\changelog.ts" -Raw -Encoding UTF8
  $m = [regex]::Match($changelog, "version:\s*`"$([regex]::Escape($version))`"[\s\S]*?highlights:\s*\[([\s\S]*?)\]")
  $items = [regex]::Matches($m.Groups[1].Value, '"((?:[^"\\]|\\.)*)"') | ForEach-Object { "- " + ($_.Groups[1].Value -replace '\\"', '"' -replace "\\'", "'") }
  $Notes = ($items -join "`n")
}
if (-not (Test-Path $KeyPath)) { throw "Signing key not found at $KeyPath" }

# The private key never leaves this machine and is never committed.
$env:TAURI_SIGNING_PRIVATE_KEY = Get-Content $KeyPath -Raw
if (-not $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD) { $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = "" }

# Windows PowerShell 5.1 turns native stderr (npm/cargo progress) into
# terminating errors under "Stop"; judge native tools by exit code instead.
function Invoke-Native([scriptblock]$Block, [string]$What) {
  $prev = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try { & $Block 2>&1 | ForEach-Object { "$_" } } finally { $ErrorActionPreference = $prev }
  if ($LASTEXITCODE -ne 0) { throw "$What failed (exit $LASTEXITCODE)" }
}

Invoke-Native { npm run tauri build } "tauri build"

$bundle = "src-tauri\target\release\bundle\nsis"
$setup = Get-ChildItem $bundle -Filter "*_${version}_x64-setup.exe" | Select-Object -First 1
if (-not $setup) { throw "Installer for $version not found in $bundle" }
$sigFile = "$($setup.FullName).sig"
if (-not (Test-Path $sigFile)) { throw "Updater signature missing: $sigFile" }

# GitHub replaces spaces in asset names with dots.
$assetName = $setup.Name -replace ' ', '.'
$manifest = [ordered]@{
  version   = $version
  notes     = $(if ($Notes) { $Notes } else { "See What's New in Omnex." })
  pub_date  = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
  platforms = [ordered]@{
    "windows-x86_64" = [ordered]@{
      signature = (Get-Content $sigFile -Raw).Trim()
      url       = "https://github.com/$Repo/releases/download/v$version/$assetName"
    }
  }
}
$latest = Join-Path $bundle "latest.json"
# UTF-8 without BOM: Windows PowerShell's "-Encoding utf8" adds a BOM, which
# the updater's JSON parser rejects.
[IO.File]::WriteAllText((Resolve-Path $bundle).Path + "\latest.json", ($manifest | ConvertTo-Json -Depth 5), (New-Object Text.UTF8Encoding $false))
Write-Host "Built $($setup.FullName)" -ForegroundColor Green
Write-Host "Wrote $latest" -ForegroundColor Green

if ($NoPublish) { Write-Host "Skipped publishing (-NoPublish)."; return }

Invoke-Native {
  gh release create "v$version" $setup.FullName $sigFile $latest `
    --repo $Repo --title "$product $version" --notes $manifest.notes
} "gh release create"
Write-Host "Published https://github.com/$Repo/releases/tag/v$version" -ForegroundColor Green
