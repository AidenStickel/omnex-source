<#
.SYNOPSIS
  Start Claude Code in this project with a second (or third) Claude account,
  sharing this project's memory and session history with your main account.

.DESCRIPTION
  Claude Code keeps logins, memory and transcripts in a config folder
  (default %USERPROFILE%\.claude). Setting CLAUDE_CONFIG_DIR gives another
  account its own login. This script:
    1. creates %USERPROFILE%\.claude-<Name> for the other account;
    2. links that profile's Omnex project folder (memory + transcripts) to the
       main one with a directory junction, so both accounts see the same
       memory and can resume the same sessions;
    3. opens Claude Code in N:\CodingStuff\Omnex with that profile.
  First run: type /login in Claude Code and sign in with the other account.
  Deterministic; no AI tokens. Don't run two sessions on the same project at
  the same time (they would edit the same files).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\claude-profile.ps1               # profile "second"
  powershell -ExecutionPolicy Bypass -File scripts\claude-profile.ps1 -Name third
  powershell -ExecutionPolicy Bypass -File scripts\claude-profile.ps1 -Continue     # resume the newest session
#>
param(
  [string]$Name = "second",
  [switch]$Continue,
  [switch]$SetupOnly
)
$ErrorActionPreference = "Stop"
if ($Name -notmatch '^[A-Za-z0-9_-]{1,20}$') { throw "Use a short profile name (letters, numbers, - or _)." }
$repo = Split-Path $PSScriptRoot -Parent
$projectKey = ($repo -replace '[:\\/]', '-')            # N:\CodingStuff\Omnex -> N--CodingStuff-Omnex
$mainProject = Join-Path $env:USERPROFILE ".claude\projects\$projectKey"
$profileDir = Join-Path $env:USERPROFILE ".claude-$Name"
$profileProject = Join-Path $profileDir "projects\$projectKey"

New-Item -ItemType Directory -Force $mainProject | Out-Null
New-Item -ItemType Directory -Force (Join-Path $profileDir "projects") | Out-Null

if (Test-Path $profileProject) {
  $item = Get-Item $profileProject -Force
  if ($item.LinkType -ne "Junction") {
    throw "$profileProject already exists as a normal folder. Move its contents into $mainProject, delete it, then run again."
  }
} else {
  New-Item -ItemType Junction -Path $profileProject -Target $mainProject | Out-Null
  Write-Host "Linked $profileProject -> $mainProject (shared memory + sessions)" -ForegroundColor Green
}

# Share the user-level CLAUDE.md (personal instructions) too, if present.
$mainUserMd = Join-Path $env:USERPROFILE ".claude\CLAUDE.md"
$profileUserMd = Join-Path $profileDir "CLAUDE.md"
if ((Test-Path $mainUserMd) -and -not (Test-Path $profileUserMd)) {
  Copy-Item $mainUserMd $profileUserMd
}

if ($SetupOnly) { Write-Host "Profile '$Name' is ready at $profileDir."; return }

$claude = (Get-Command claude -ErrorAction SilentlyContinue).Source
if (-not $claude) { throw "Claude Code CLI not found. Install it (winget install Anthropic.ClaudeCode) or use the desktop app." }
$env:CLAUDE_CONFIG_DIR = $profileDir
Set-Location $repo
Write-Host "Starting Claude Code with profile '$Name' (first time: type /login)." -ForegroundColor Cyan
if ($Continue) { & $claude --continue } else { & $claude }
