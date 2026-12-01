<#
.SYNOPSIS
  Publishes already-built, signed installers (from release.ps1 -NoPublish in
  per-tag worktrees) to GitHub Releases, oldest first, after verifying each.

.EXAMPLE
  .\scripts\publish-staged.ps1 -Versions 4.1.0,4.2.0 -BuildRoot N:\CodingStuff\omnex-build
#>
param(
  [Parameter(Mandatory)][string[]]$Versions,
  [string]$BuildRoot = "N:\CodingStuff\omnex-build",
  [string]$Repo = "AidenStickel/Omnex"
)
$ErrorActionPreference = "Stop"

foreach ($v in $Versions) {
  $dir = Join-Path $BuildRoot "$v\src-tauri\target\release\bundle\nsis"
  $setup = Join-Path $dir "Omnex_${v}_x64-setup.exe"
  $sig = "$setup.sig"
  $latest = Join-Path $dir "latest.json"
  foreach ($f in $setup, $sig, $latest) { if (-not (Test-Path $f)) { throw "Missing $f" } }

  $bytes = [IO.File]::ReadAllBytes($latest)
  if ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF) {
    # Strip a BOM written by older release.ps1 runs; the updater rejects it.
    [IO.File]::WriteAllBytes($latest, $bytes[3..($bytes.Length - 1)])
  }
  $m = [IO.File]::ReadAllText($latest) | ConvertFrom-Json
  if ($m.version -ne $v) { throw "${v}: latest.json says version $($m.version)" }
  if ($m.platforms.'windows-x86_64'.signature -ne (Get-Content $sig -Raw).Trim()) { throw "${v}: signature mismatch" }
  $expectUrl = "https://github.com/$Repo/releases/download/v$v/Omnex_${v}_x64-setup.exe"
  if ($m.platforms.'windows-x86_64'.url -ne $expectUrl) { throw "${v}: unexpected URL $($m.platforms.'windows-x86_64'.url)" }

  # 5.7 (N124): also ship the plain build as a portable exe, so the in-app version switcher can
  # download any release and run it without installing.
  $assets = @($setup, $sig, $latest)
  $raw = Join-Path $BuildRoot "$v\src-tauri\target\release\omnex.exe"
  if (Test-Path $raw) {
    $portable = Join-Path $dir "Omnex_${v}_x64-portable.exe"
    Copy-Item $raw $portable -Force
    $assets += $portable
  }

  $notesFile = Join-Path $env:TEMP "omnex-notes-$v.md"
  [IO.File]::WriteAllText($notesFile, $m.notes, (New-Object Text.UTF8Encoding $false))
  $prev = $ErrorActionPreference; $ErrorActionPreference = "Continue"
  gh release create "v$v" @assets --repo $Repo --title "Omnex $v" --notes-file $notesFile 2>&1 | ForEach-Object { "$_" }
  $code = $LASTEXITCODE; $ErrorActionPreference = $prev
  if ($code -ne 0) { throw "gh release create v$v failed ($code)" }
  Write-Host "Published v$v" -ForegroundColor Green
}
