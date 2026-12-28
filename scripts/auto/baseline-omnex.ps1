<#
.SYNOPSIS
  Golden baseline: a pinned, never-pruned backup of Omnex + the code + the local AI and voice setup.

.DESCRIPTION
  Owner, 2026-12-28: before automation starts, take one baseline right after the current fixes install and pass
  their checks. It holds the app and data (via backup-omnex.ps1), the code at that commit (a git bundle of every
  branch), and the local AI + voice setup (Ollama scripts, Modelfiles and model list; voice lab scripts, server,
  voices and reference clips; speech server script; a listing of the dictionaries and Library). Big model files and
  Wikipedia are NOT copied (listed only). The folder name ends in "_baseline", which the keep-newest-30 rotation
  never matches, so it is kept forever; rollback-omnex.ps1 accepts it. When done it removes
  G:\OmnexWork\auto\WAIT-BASELINE, which the autonomy worker waits for. Deterministic, no AI, no network.
#>
param(
    [string]$RepoPath = 'N:\CodingStuff\Omnex',
    [switch]$KeepWaitFlag
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib\auto-common.ps1')

$root = Get-AutoRoot
Write-AutoStatus -State 'backing-up' -Task 'golden baseline'

# 1. App + data through the normal backup (consistent SQLite copies), then rename it to a pinned baseline.
$out = & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'backup-omnex.ps1') -Reason manual
$snap = ($out | Where-Object { $_ -match '^[A-Za-z]:\\' } | Select-Object -Last 1)
if (-not $snap -or -not (Test-Path -LiteralPath $snap)) { throw "backup-omnex.ps1 did not report a snapshot folder: $out" }
$name = (Split-Path $snap -Leaf) -replace '_manual(-\d+)?$', '_baseline'
$dst = Join-Path (Split-Path $snap -Parent) $name
Rename-Item -LiteralPath $snap -NewName $name

# 2. The code at this commit: every branch in one git bundle, plus the commit and a status note.
$code = Join-Path $dst 'code'
New-Item -ItemType Directory -Force $code | Out-Null
# The commit of the Omnex that is installed (and copied in step 1). The repo may already be ahead of it.
$head = ''
$inst = Get-InstalledInfo
if ($inst -and $inst.commit) {
    $full = & git -C $RepoPath rev-parse --verify --quiet ("{0}^{{commit}}" -f [string]$inst.commit)
    if ($LASTEXITCODE -eq 0 -and $full) { $head = ([string]$full).Trim() }
}
if (-not $head) { $head = (& git -C $RepoPath rev-parse HEAD).Trim() }
& git -C $RepoPath bundle create (Join-Path $code 'omnex.bundle') --all 2>$null | Out-Null
Set-Content -Encoding utf8 (Join-Path $code 'HEAD.txt') "$head`n$((& git -C $RepoPath log -1 --oneline $head))`nRestore: git clone omnex.bundle omnex; cd omnex; git checkout $head"

# 3. Local AI + voice setup (configs, scripts, voices; not the big model files).
$setup = Join-Path $dst 'setup'
New-Item -ItemType Directory -Force $setup | Out-Null
function Copy-Part([string]$from, [string]$to, [string[]]$extra) {
    if (Test-Path -LiteralPath $from) { robocopy $from $to /E /R:1 /W:1 /NFL /NDL /NJH /NJS /NP @extra | Out-Null }
}
Copy-Part 'G:\Apps\Ollama' (Join-Path $setup 'ollama') @('/XD', 'models', 'lib', '/XF', '*.gguf', '*.exe', '*.dll')
Copy-Part 'G:\OmnexWork\voicelab' (Join-Path $setup 'voicelab') @('/XD', 'node_modules', 'logs', 'tmp', 'dl', 'bootstrap-venv', 'convert-venv', 'chatterbox', 'bench', 'inbox')
if (Test-Path 'G:\OmnexWork\tools\start-speech-server.cmd') { Copy-Item 'G:\OmnexWork\tools\start-speech-server.cmd' $setup }
$ollama = 'G:\Apps\Ollama\ollama.exe'
if (Test-Path $ollama) { (& $ollama list 2>$null) | Set-Content -Encoding utf8 (Join-Path $setup 'ollama-models.txt') }
$lists = foreach ($d in 'G:\Apps\dictionaries', 'G:\Apps\library', 'G:\Apps\voices') {
    if (Test-Path $d) { "== $d"; Get-ChildItem -LiteralPath $d -Recurse -File | ForEach-Object { "{0,14:N0}  {1}" -f $_.Length, $_.FullName } }
}
$lists | Set-Content -Encoding utf8 (Join-Path $setup 'big-files-not-copied.txt')

# 4. Manifest: mark it pinned and record what's inside.
$mpath = Join-Path $dst 'manifest.json'
$m = Get-Content -LiteralPath $mpath -Raw | ConvertFrom-Json
$size = (Get-ChildItem -LiteralPath $dst -Recurse -File | Measure-Object Length -Sum).Sum
$m.reason = 'baseline'; $m.sizeBytes = $size
$m | Add-Member -Force NoteProperty pinned $true
$m | Add-Member -Force NoteProperty commit $head
$m | Add-Member -Force NoteProperty files @('app', 'data', 'code', 'setup')
Write-JsonAtomic $mpath $m

# 5. Report, and release the worker.
$mb = [math]::Round($size / 1MB, 1)
Write-AutoReport -Kind 'backup' -Title "Golden baseline saved: $name" -Body "Pinned baseline (**never deleted**): app + data, the code at ``$($head.Substring(0,7))`` (git bundle), and the local AI + voice setup. $mb MB. Big model files and Wikipedia are listed, not copied." -Commit $head
if (-not $KeepWaitFlag) { Remove-Item -LiteralPath (Join-Path $root 'WAIT-BASELINE') -Force -ErrorAction SilentlyContinue }
Write-AutoStatus -State 'idle' -Task "baseline saved: $name"
$dst
