<#
.SYNOPSIS
  Pause all autonomous work at the weekly usage limit (owner: 70%) so the other Claude account can take over.

.DESCRIPTION
  No Claude call. Reads the weekly usage percent from -WeeklyPct, or from usageWeeklyPct in status.json. At or above
  -Threshold (default 70) it writes the STOP file with reason "handoff", sets the status to "handoff" and reports one
  "handoff" event (once: a STOP that already says handoff is left alone). The worker then finishes its current step and
  writes the real handoff (HANDOFF_NOW.md, the PDF in Omnex Stuff, the Inbox note).
  For handing over to the other account only: the worker's own weekly pause writes no STOP, so it resumes by itself
  after the reset.
  Exit codes: 0 = below the limit or no number, 3 = handoff triggered (or already on).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\auto\handoff-check.ps1 -WeeklyPct 96
#>
param(
    [Nullable[double]]$WeeklyPct = $null,
    [double]$Threshold = 70
)
. (Join-Path $PSScriptRoot 'lib\auto-common.ps1')
$ErrorActionPreference = 'Stop'
$src = 'handoff-check'
$root = Get-AutoRoot
$statusPath = Join-Path $root 'status.json'
$status = Read-JsonFile $statusPath

$pct = $WeeklyPct
if ($null -eq $pct -and $status -and ($status.PSObject.Properties.Name -contains 'usageWeeklyPct') -and $null -ne $status.usageWeeklyPct) {
    $pct = [double]$status.usageWeeklyPct
}
if ($null -eq $pct) {
    Write-Output 'No weekly usage number (pass -WeeklyPct or set usageWeeklyPct in status.json); nothing to do.'
    exit 0
}

if ($pct -lt $Threshold) {
    if ($null -ne $WeeklyPct -and $status) {
        # Keep the number current without changing the state.
        $task = $null; if ($status.PSObject.Properties.Name -contains 'task') { $task = [string]$status.task }
        $next = $null; if ($status.PSObject.Properties.Name -contains 'next') { $next = [string]$status.next }
        Write-AutoStatus -State ([string]$status.state) -Task $task -Next $next -UsageWeeklyPct $pct
    }
    Write-Output ('Weekly usage {0}% is below {1}%.' -f $pct, $Threshold)
    exit 0
}

$stop = Get-StopInfo
if ($stop -and $stop.reason -eq 'handoff') {
    Write-AutoStatus -State 'handoff' -Task 'paused at the weekly usage limit' -UsageWeeklyPct $pct
    Write-Output ('Handoff already on ({0}%).' -f $pct)
    exit 3
}

$stopFile = Join-Path $root 'STOP'
Write-JsonAtomic $stopFile ([ordered]@{ reason = 'handoff'; at = (Get-IsoNow); weeklyPct = $pct; by = $src })
Write-AutoStatus -State 'handoff' -Task 'paused at the weekly usage limit' -UsageWeeklyPct $pct
$body = @(
    ('Weekly Claude usage reached **{0}%** (limit set at {1}%). All autonomous work is paused: the STOP switch is on with reason "handoff".' -f $pct, $Threshold),
    '',
    'Next:',
    '- The worker finishes its current step, then writes `HANDOFF_NOW.md` in the project, the handoff PDF in Omnex Stuff and an Inbox note.',
    '- Open Claude Code on your other account in the same project and say "continue where my other account left off" (or `/handoff resume`).',
    '- To resume here later, delete the STOP file (or press Resume in Omnex).'
) -join "`n"
[void](Write-AutoReport -Kind 'handoff' -Title ('Weekly usage at {0}%: work paused for the handoff' -f $pct) -Body $body -Source $src `
        -Actions @((New-AutoAction 'open' 'Open the handoff' 'HANDOFF_NOW.md')))
Write-Output ('Handoff triggered at {0}%.' -f $pct)
exit 3
