<#
.SYNOPSIS
  Adds in-app updates for Mac to an already-published Omnex release.

.DESCRIPTION
  1. Downloads the macOS build artifacts (.dmg + .app.tar.gz) from a GitHub
     Actions run on the private source repo.
  2. Signs each .app.tar.gz on THIS PC with the updater key
     (%USERPROFILE%\.tauri\omnex.key). The key never leaves this machine.
  3. Uploads the .dmg files, the .app.tar.gz files and a merged latest.json
     (Windows entry kept, darwin-aarch64 + darwin-x86_64 added) to the release.

  Deterministic; no AI calls. Needs Node, the GitHub CLI and npm packages
  (npx tauri signer).

.EXAMPLE
  .\scripts\publish-mac.ps1 -Version 4.6.1 -RunId 46110357753
#>
param(
  [Parameter(Mandatory)][string]$Version,
  [Parameter(Mandatory)][string]$RunId,
  [string]$Repo = "AidenStickel/Omnex",
  [string]$SourceRepo = "AidenStickel/omnex-source",
  [string]$KeyPath = "$env:USERPROFILE\.tauri\omnex.key"
)
$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root

function Invoke-Native([scriptblock]$Block, [string]$What) {
  $prev = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try { & $Block 2>&1 | ForEach-Object { "$_" } } finally { $ErrorActionPreference = $prev }
  if ($LASTEXITCODE -ne 0) { throw "$What failed (exit $LASTEXITCODE)" }
}

if (-not (Test-Path $KeyPath)) { throw "Signing key not found at $KeyPath" }

# 5.12 (SRV-26): only sign what the tag push for v$Version built (not a manual run from a branch).
$run = (gh run view $RunId --repo $SourceRepo --json headBranch,headSha,event,conclusion | Out-String) | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or -not $run) { throw "Couldn't read Actions run $RunId" }
$tagSha = try { (git rev-parse "v$Version^{commit}" 2>$null | Out-String).Trim() } catch { "" }
if (-not $tagSha) { throw "No local tag v$Version to compare the run with." }
if ($run.event -ne "push") { throw "Run $RunId was started by '$($run.event)', not by the tag push." }
if ($run.headBranch -ne "v$Version") { throw "Run $RunId built '$($run.headBranch)', not v$Version." }
if ($run.headSha -ne $tagSha) { throw "Run $RunId built $($run.headSha), but v$Version is $tagSha." }
if ($run.conclusion -ne "success") { throw "Run $RunId didn't succeed ($($run.conclusion))." }

$work = Join-Path $env:TEMP "omnex-mac-$Version"
if (Test-Path $work) { Remove-Item -Recurse -Force $work }
New-Item -ItemType Directory $work | Out-Null

Invoke-Native { gh run download $RunId --repo $SourceRepo --dir $work } "Download artifacts"
$tars = Get-ChildItem $work -Recurse -Filter "*_${Version}_*.app.tar.gz"
$dmgs = Get-ChildItem $work -Recurse -Filter "*_${Version}_*.dmg"
if ($tars.Count -lt 2) { throw "Expected 2 .app.tar.gz files for $Version, found $($tars.Count). Rebuild with the current macos.yml." }

$env:TAURI_SIGNING_PRIVATE_KEY = Get-Content $KeyPath -Raw
if (-not $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD) { $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = "" }
foreach ($t in $tars) {
  Invoke-Native { npx tauri signer sign $t.FullName } "Sign $($t.Name)"
  if (-not (Test-Path "$($t.FullName).sig")) { throw "No signature written for $($t.Name)" }
}

# Merge darwin entries into the release's latest.json.
$feed = Join-Path $work "latest.json"
Invoke-Native { gh release download "v$Version" --repo $Repo --pattern latest.json --dir $work --clobber } "Download latest.json"
$m = [IO.File]::ReadAllText($feed) | ConvertFrom-Json
if ($m.version -ne $Version) { throw "latest.json is for $($m.version), not $Version" }
foreach ($t in $tars) {
  $key = if ($t.Name -match "_aarch64_") { "darwin-aarch64" } else { "darwin-x86_64" }
  $entry = [ordered]@{
    signature = (Get-Content "$($t.FullName).sig" -Raw).Trim()
    url       = "https://github.com/$Repo/releases/download/v$Version/$($t.Name)"
  }
  $m.platforms | Add-Member -NotePropertyName $key -NotePropertyValue ([pscustomobject]$entry) -Force
}
# UTF-8 without BOM: the updater rejects a BOM.
[IO.File]::WriteAllText($feed, ($m | ConvertTo-Json -Depth 6), (New-Object Text.UTF8Encoding $false))

# 5.12 (SRV-25): the .sig files go up too; the version switcher checks the .app.tar.gz with them.
$files = @($tars.FullName) + @($tars | ForEach-Object { "$($_.FullName).sig" }) + @($dmgs.FullName) + @($feed)
Invoke-Native { gh release upload "v$Version" @files --repo $Repo --clobber } "Upload to release"
Write-Host "Mac updates added to v$Version ($($tars.Count) packages)." -ForegroundColor Green
