# Self-checks for lib/auto-common.ps1: reports, status, change log, STOP, install window, path guards.
. (Join-Path $PSScriptRoot '_harness.ps1')
$root = New-TestRoot 'common'
. (Join-Path $script:AutoDir 'lib\auto-common.ps1')

Write-Host '## reports'
$id = Write-AutoReport -Kind 'install' -Title 'Omnex updated' -Body "line 1`n**bold**" -Commit 'abc1234' -Version '5.12.0' -Actions @((New-AutoAction 'rollback' 'Roll back' 'G:\x'))
$file = Join-Path $env:OMNEX_AUTO_ROOT "reports\$id.json"
Assert-True (Test-Path -LiteralPath $file) 'report file exists'
$bytes = [IO.File]::ReadAllBytes($file)
Assert-True ($bytes[0] -ne 0xEF) 'report has no UTF-8 BOM'
$r = Get-Content -LiteralPath $file -Raw -Encoding UTF8 | ConvertFrom-Json
Assert-Equal $r.id $id 'id matches the file name'
Assert-Equal $r.kind 'install' 'kind'
Assert-Equal $r.title 'Omnex updated' 'title'
Assert-True ($r.body -like '*bold*') 'body kept'
Assert-Equal $r.commit 'abc1234' 'commit'
Assert-Equal $r.version '5.12.0' 'version'
Assert-True ($r.at -match '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}') 'at is ISO 8601'
Assert-True ($r.actions -is [array]) 'actions is an array even with one action'
Assert-Equal $r.actions[0].id 'rollback' 'action id'
Assert-Equal $r.actions[0].arg 'G:\x' 'action arg'
Assert-Equal @(Get-ChildItem -LiteralPath (Join-Path $env:OMNEX_AUTO_ROOT 'reports') -Filter '*.tmp').Count 0 'no temp files left'
$id2 = Write-AutoReport -Kind 'info' -Title 'No actions'
$r2 = Get-Content -LiteralPath (Join-Path $env:OMNEX_AUTO_ROOT "reports\$id2.json") -Raw | ConvertFrom-Json
Assert-True (-not ($r2.PSObject.Properties.Name -contains 'actions')) 'no actions key when there are none'
Assert-True (-not ($r2.PSObject.Properties.Name -contains 'commit')) 'no commit key when not given'
$bad = $false; try { [void](Write-AutoReport -Kind 'nonsense' -Title 'x') } catch { $bad = $true }
Assert-True $bad 'unknown kind is refused'
$bad = $false; try { [void](New-AutoAction 'explode' 'x') } catch { $bad = $true }
Assert-True $bad 'unknown action id is refused'

Write-Host '## status'
Write-AutoStatus -State 'building' -Task 'cargo abc' -UsageWeeklyPct 50
$s1 = Get-Status
Assert-Equal $s1.state 'building' 'state'
Assert-Equal $s1.usageWeeklyPct 50 'usage kept'
Start-Sleep -Milliseconds 30
Write-AutoStatus -State 'building' -Task 'cargo abc'
$s2 = Get-Status
Assert-Equal $s2.since $s1.since 'since unchanged while state and task stay'
Assert-Equal $s2.usageWeeklyPct 50 'usage carried over when not given'
Write-AutoStatus -State 'idle' -Next 'nothing'
$s3 = Get-Status
Assert-True ($s3.since -ne $s1.since -or $s3.state -eq 'idle') 'new state written'
Assert-Equal $s3.next 'nothing' 'next'
Assert-True (-not ($s3.PSObject.Properties.Name -contains 'task')) 'no task key when not given'

Write-Host '## change log'
Add-AutoChangelog 'test' "two`nlines"
$log = Get-Content -LiteralPath (Join-Path $env:OMNEX_AUTO_ROOT 'changelog.md') -Raw
Assert-True ($log -match '\| test \| two lines') 'change log line written on one line'
Assert-True ($log -match '\[install\] Omnex updated') 'reports are in the change log'

Write-Host '## STOP'
Assert-True ($null -eq (Get-StopInfo)) 'no STOP at first'
Set-Content -LiteralPath (Join-Path $env:OMNEX_AUTO_ROOT 'STOP') -Value '{"reason":"handoff"}' -Encoding ASCII
$stopped = $false
try { Assert-NotStopped 'test' 'step one' } catch { $stopped = Test-IsStopError $_ }
Assert-True $stopped 'Assert-NotStopped throws the stop token'
Assert-Equal (Get-Status).state 'stopped' 'status says stopped'
Assert-Equal (Get-Status).task 'handoff' 'status task is the STOP reason'
Set-Content -LiteralPath (Join-Path $env:OMNEX_AUTO_ROOT 'STOP') -Value 'owner pressed stop' -Encoding ASCII
Assert-Equal (Get-StopInfo).reason 'owner pressed stop' 'plain-text STOP reason'
Remove-Item -LiteralPath (Join-Path $env:OMNEX_AUTO_ROOT 'STOP')

Write-Host '## lock folders'
$lk = Join-Path $root 'some-lock'
Assert-True (Enter-DirLock -Path $lk -TimeoutMin 1) 'a free lock is taken'
Assert-True (-not (Enter-DirLock -Path $lk -TimeoutMin 0.05 -PollSec 1)) 'a held lock times out'
Assert-True (Test-Path -LiteralPath $lk) 'without -StaleQuietMin a held lock is never removed'
# Abandoned: none of the watched programs run for the whole quiet time.
$got = Enter-DirLock -Path $lk -TimeoutMin 0.5 -PollSec 1 -StaleQuietMin 0.05 -BusyProcesses @('omnex-no-such-program')
Assert-True $got 'an abandoned lock is taken over'
Assert-True (Test-Path -LiteralPath $lk) 'the taken-over lock is held again'
Assert-True ((Get-Content -LiteralPath (Join-Path $env:OMNEX_AUTO_ROOT 'changelog.md') -Raw) -like '*abandoned lock*') 'the takeover is in the change log'
# In use: a watched program runs (this PowerShell).
$got = Enter-DirLock -Path $lk -TimeoutMin 0.1 -PollSec 1 -StaleQuietMin 0.03 -BusyProcesses @('powershell')
Assert-True (-not $got) 'a lock is left alone while a build program runs'
# A lock that changes hands restarts the quiet time.
$w = New-LockWatch
$now = Get-Date
Assert-True (-not (Test-LockAbandoned -Watch $w -Stamp 1 -Busy $false -Now $now -QuietMin 15)) 'first look: not abandoned'
Assert-True (-not (Test-LockAbandoned -Watch $w -Stamp 1 -Busy $false -Now $now.AddMinutes(14) -QuietMin 15)) 'quiet 14 min: not yet'
Assert-True (Test-LockAbandoned -Watch $w -Stamp 1 -Busy $false -Now $now.AddMinutes(15) -QuietMin 15) 'quiet 15 min: abandoned'
Assert-True (-not (Test-LockAbandoned -Watch $w -Stamp 2 -Busy $false -Now $now.AddMinutes(16) -QuietMin 15)) 'a new holder restarts the quiet time'
Assert-True (-not (Test-LockAbandoned -Watch $w -Stamp 2 -Busy $true -Now $now.AddMinutes(40) -QuietMin 15)) 'a running build restarts the quiet time'
Assert-True (-not (Test-LockAbandoned -Watch $w -Stamp 2 -Busy $false -Now $now.AddMinutes(41) -QuietMin 15)) 'and it counts from the end of that build'
# A folder with something in it is not a plain lock: never deleted.
Set-Content -LiteralPath (Join-Path $lk 'notes.txt') -Value 'x' -Encoding ASCII
$got = Enter-DirLock -Path $lk -TimeoutMin 0.1 -PollSec 1 -StaleQuietMin 0.03 -BusyProcesses @('omnex-no-such-program')
Assert-True ((-not $got) -and (Test-Path -LiteralPath (Join-Path $lk 'notes.txt'))) 'a lock folder with files in it is left alone'
Remove-Item -LiteralPath (Join-Path $lk 'notes.txt')
Exit-DirLock $lk
Assert-True (-not (Test-Path -LiteralPath $lk)) 'the lock is released'

Write-Host '## log blocks in reports'
$block = Format-LogBlock "line 1`nline 2"
Assert-Equal $block ('```' + "`nline 1`nline 2`n" + '```') 'the fence has nothing after its backticks'

Write-Host '## install window'
Assert-True (Test-InstallWindow -IdleMinutes 25 -Hour 14 -Fullscreen $false).ok 'away 25 min at 2 PM: install'
Assert-True (-not (Test-InstallWindow -IdleMinutes 5 -Hour 14 -Fullscreen $false).ok) 'idle 5 min at 2 PM: wait'
Assert-True (Test-InstallWindow -IdleMinutes 6 -Hour 4 -Fullscreen $false).ok 'night, idle 6 min: install'
Assert-True (-not (Test-InstallWindow -IdleMinutes 1 -Hour 4 -Fullscreen $false).ok) 'night but in use: wait'
Assert-True (-not (Test-InstallWindow -IdleMinutes 6 -Hour 6 -Fullscreen $false).ok) '6 AM is outside the night window'
Assert-True (-not (Test-InstallWindow -IdleMinutes 90 -Hour 4 -Fullscreen $true).ok) 'never with a full-screen app'
$idle = Get-IdleMinutes
Assert-True ($idle -ge 0) "idle minutes read from Windows ($idle)"
$fsi = Get-FullscreenInfo
Assert-True ($null -ne $fsi.fullscreen) "full-screen check runs (state $($fsi.notificationState))"

Write-Host '## paths'
Assert-True (Test-PathInside 'G:\a\b' 'G:\a') 'inside'
Assert-True (-not (Test-PathInside 'G:\ab' 'G:\a')) 'a sibling with the same prefix is not inside'
$keep = Join-Path $root 'keep'
New-Item -ItemType Directory -Path $keep | Out-Null
$refused = $false; try { Remove-SafeDir $keep (Join-Path $root 'other') } catch { $refused = $true }
Assert-True ($refused -and (Test-Path -LiteralPath $keep)) 'Remove-SafeDir refuses a folder outside its root'
$refused = $false; try { Remove-SafeDir $root $root } catch { $refused = $true }
Assert-True $refused 'Remove-SafeDir refuses the root itself'

Write-Host '## snapshot names'
Assert-True ('2026-12-28_0430_5.12.0_daily' -match $script:SnapshotPattern) 'daily name matches'
Assert-True ('2026-12-28_0430_5.12.0-beta.1_pre-install-2' -match $script:SnapshotPattern) 'pre-install with -2 matches'
Assert-True (-not ('2026-12-28_0430_5.12.0_other' -match $script:SnapshotPattern)) 'unknown reason does not match'
Assert-True (-not ('.partial-2026-12-28_0430_5.12.0_daily' -match $script:SnapshotPattern)) 'a half-done backup does not match'
Assert-True (-not ('Photos' -match $script:SnapshotPattern)) 'other folders do not match'

Complete-Tests
