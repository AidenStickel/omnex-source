<#
.SYNOPSIS
  Writes STATUS.md: a factual snapshot of where the Omnex project stands, so
  any new Claude account/session (or another AI tool) can resume instantly.

.DESCRIPTION
  Deterministic, read-only, no AI tokens. Collects:
  - git branch, HEAD, sync with origin, last commits, newest tags, uncommitted files
  - version in package.json vs. the version actually published (live updater feed)
  - whether a signed installer was built for the current version
  - sync server health (if CONNECT.txt exists), Docker container count, newest backup
  Run at the end of every session and before switching accounts:
    powershell -ExecutionPolicy Bypass -File scripts\handoff-status.ps1
#>
$ErrorActionPreference = "Continue"
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root
$env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [Environment]::GetEnvironmentVariable("Path", "User")

function Run([string]$exe, [string[]]$a) {
  try { (& $exe @a 2>$null | Out-String).Trim() } catch { "" }
}

$now = Get-Date -Format "yyyy-MM-dd HH:mm"
$branch = Run git @("rev-parse", "--abbrev-ref", "HEAD")
$head = Run git @("log", "-1", "--format=%h %s")
$sync = Run git @("status", "-sb")
$syncLine = (($sync -split "\r?\n")[0]).Trim()
$dirty = Run git @("status", "--short")
$log = Run git @("log", "-12", "--format=- %h %ad %s", "--date=short")
$tags = Run git @("tag", "--sort=-creatordate")
$tagList = (($tags -split "\r?\n") | ForEach-Object { $_.Trim() } | Where-Object { $_ } | Select-Object -First 6) -join ", "
$pkg = (Get-Content package.json -Raw | ConvertFrom-Json).version

$published = "unknown (offline?)"
try {
  $feed = Invoke-RestMethod -Uri "https://github.com/AidenStickel/Omnex/releases/latest/download/latest.json" -TimeoutSec 15
  $published = $feed.version + " (" + (($feed.platforms.PSObject.Properties.Name) -join ", ") + ")"
} catch {}

$installer = Join-Path (Split-Path $root -Parent) "omnex-build\$pkg\src-tauri\target\release\bundle\nsis\Omnex_${pkg}_x64-setup.exe"
$built = if (Test-Path $installer) { "yes ($installer)" } else { "no" }

$health = "not checked (selfhost\CONNECT.txt missing)"
$connect = Join-Path $root "selfhost\CONNECT.txt"
if (Test-Path $connect) {
  $lines = Get-Content $connect
  $url = $lines[0]; $key = $lines[1]
  try {
    $r = Invoke-WebRequest -Uri "$url/auth/v1/health" -Headers @{ apikey = $key } -TimeoutSec 8 -UseBasicParsing
    $health = "OK ($($r.StatusCode)) at $url"
  } catch { $health = "NOT reachable at $url (is this PC on, Docker running, Tailscale connected?)" }
}
$docker = Run docker @("ps", "--format", "{{.Names}}")
$dockerCount = if ($docker) { ($docker -split "\r?\n" | Where-Object { $_.Trim() }).Count } else { 0 }
$backup = Get-ChildItem (Join-Path $root "selfhost\backups") -Filter "omnex-db-*.sql.gz" -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
$backupLine = if ($backup) { "$($backup.Name) ($($backup.LastWriteTime.ToString('yyyy-MM-dd HH:mm')))" } else { "none found" }

$needsPublish = if ($published -notlike "$pkg *") { "**Version $pkg is NOT published yet** (live feed: $published)." } else { "Version $pkg is published." }

$out = @"
# STATUS (generated $now by scripts/handoff-status.ps1 - do not edit by hand)

$needsPublish

| Item | Value |
|---|---|
| Branch / HEAD | $branch / $head |
| Sync with origin | $syncLine |
| Source version (package.json) | $pkg |
| Published version (live feed) | $published |
| Signed Windows installer built for $pkg | $built |
| Newest tags | $tagList |
| Sync server | $health |
| Docker containers running | $dockerCount |
| Newest server backup | $backupLine |

## Uncommitted changes
$(if ($dirty) { "``````n$dirty`n``````" } else { "None." })

## Last commits
$log

## Resume
Read CLAUDE.md, PROJECT_CONTEXT.md (Resume here), the newest DEVELOPMENT_LOG.md entry and docs/roadmap.json.
Full guide: docs/Omnex_Account_Switch_Guide.pdf.
"@
[IO.File]::WriteAllText((Join-Path $root "STATUS.md"), $out, (New-Object Text.UTF8Encoding $false))
Write-Host "Wrote STATUS.md" -ForegroundColor Green
Write-Host $needsPublish
