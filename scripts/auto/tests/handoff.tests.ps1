# Self-checks for handoff-check.ps1.
. (Join-Path $PSScriptRoot '_harness.ps1')
$root = New-TestRoot 'handoff'
. (Join-Path $script:AutoDir 'lib\auto-common.ps1')
$stop = Join-Path $env:OMNEX_AUTO_ROOT 'STOP'

$res = Invoke-AutoScript 'handoff-check.ps1' @()
Assert-Equal $res.Code 0 'no number: nothing to do'
Assert-True (-not (Test-Path -LiteralPath $stop)) 'no STOP without a number'

Write-AutoStatus -State 'building' -Task 'cargo x'
$res = Invoke-AutoScript 'handoff-check.ps1' @('-WeeklyPct', '94.9')
Assert-Equal $res.Code 0 'below 95: exit 0'
Assert-True (-not (Test-Path -LiteralPath $stop)) 'below 95: no STOP'
Assert-Equal (Get-Status).usageWeeklyPct 94.9 'usage saved in status.json'
Assert-Equal (Get-Status).state 'building' 'state unchanged below the limit'

$res = Invoke-AutoScript 'handoff-check.ps1' @('-WeeklyPct', '95')
Assert-Equal $res.Code 3 'at 95: exit 3'
Assert-True (Test-Path -LiteralPath $stop) 'STOP written'
Assert-Equal (Get-Content -LiteralPath $stop -Raw | ConvertFrom-Json).reason 'handoff' 'STOP reason is handoff'
Assert-Equal (Get-Status).state 'handoff' 'status handoff'
$h = @(Get-Reports 'handoff')
Assert-Equal $h.Count 1 'one handoff report'
Assert-True ($h[0].body -like '*HANDOFF_NOW.md*') 'report explains the handoff document'

$res = Invoke-AutoScript 'handoff-check.ps1' @('-WeeklyPct', '97')
Assert-Equal $res.Code 3 'still over: exit 3'
Assert-Equal @(Get-Reports 'handoff').Count 1 'no second handoff report'

Remove-Item -LiteralPath $stop
Write-AutoStatus -State 'idle' -UsageWeeklyPct 99
$res = Invoke-AutoScript 'handoff-check.ps1' @()
Assert-Equal $res.Code 3 'reads usageWeeklyPct from status.json'
Assert-Equal @(Get-Reports 'handoff').Count 2 'a new handoff after STOP was cleared'

Remove-Item -LiteralPath $stop
Set-Content -LiteralPath $stop -Value 'owner pressed stop' -Encoding ASCII
$res = Invoke-AutoScript 'handoff-check.ps1' @('-WeeklyPct', '96', '-Threshold', '95')
Assert-Equal $res.Code 3 'an owner STOP becomes a handoff STOP'
Assert-Equal (Get-Content -LiteralPath $stop -Raw | ConvertFrom-Json).reason 'handoff' 'reason now handoff'

Complete-Tests
