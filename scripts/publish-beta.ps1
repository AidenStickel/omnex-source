<#
.SYNOPSIS
  5.8.4 (N108): offers an already-published build to the Beta channel.

  Copies latest.json from the release v<Version> into a pre-release tagged
  "beta" (created if missing). Omnex on the Beta channel compares it with the
  Stable release and installs whichever is newer. The installers and their
  signatures stay in the v<Version> release, so nothing new is signed here.

  To ship a beta: build and publish v<Version> as a pre-release (so Stable
  users don't get it), then run this script. Owner approval is required before
  publishing, as for every release.

.EXAMPLE
  .\scripts\publish-beta.ps1 -Version 5.8.5
#>
param(
  [Parameter(Mandatory)][string]$Version,
  [string]$Repo = "AidenStickel/Omnex"
)
$ErrorActionPreference = "Stop"

$tmp = Join-Path $env:TEMP "omnex-beta-$Version"
if (Test-Path $tmp) { Remove-Item -Recurse -Force $tmp }
New-Item -ItemType Directory -Force $tmp | Out-Null

gh release download "v$Version" -R $Repo -p latest.json -D $tmp
$latest = Join-Path $tmp "latest.json"
if (-not (Test-Path $latest)) { throw "v$Version has no latest.json" }
$m = [IO.File]::ReadAllText($latest) | ConvertFrom-Json
if ($m.version -ne $Version) { throw "latest.json says version $($m.version)" }

$exists = $true
try { gh release view beta -R $Repo | Out-Null } catch { $exists = $false }
if ($LASTEXITCODE -ne 0) { $exists = $false }
if (-not $exists) {
  gh release create beta -R $Repo --prerelease --title "Omnex Beta channel" --notes "Points the Beta channel at the newest beta build. Installers live in their own vX.Y.Z releases."
}
gh release upload beta $latest -R $Repo --clobber
Write-Host "Beta channel now offers $Version."
