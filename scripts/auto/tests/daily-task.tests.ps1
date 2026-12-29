# Self-checks for daily-backup-task.ps1 (dry runs only: no scheduled task is registered or removed).
. (Join-Path $PSScriptRoot '_harness.ps1')
$root = New-TestRoot 'daily'

$res = Invoke-AutoScript 'daily-backup-task.ps1' @('-Install', '-DryRun')
Assert-Equal $res.Code 0 'dry run exit 0'
$plan = $res.Out | ConvertFrom-Json
Assert-Equal $plan.at '04:30' 'runs at 04:30'
Assert-True ($plan.arguments -like '*-Reason daily*') 'runs the daily backup'
Assert-True ($plan.arguments -like ('*' + (Join-Path $env:OMNEX_AUTO_ROOT 'bin\backup-omnex.ps1') + '*')) 'points at the stable bin copy'
Assert-True ($plan.program -like '*WindowsPowerShell*powershell.exe') 'uses Windows PowerShell'
Assert-True ($plan.user -like '*\*') 'current user'
Assert-True (-not (Test-Path -LiteralPath (Join-Path $env:OMNEX_AUTO_ROOT 'bin'))) 'dry run copies nothing'

$res = Invoke-AutoScript 'daily-backup-task.ps1' @('-Install', '-DryRun', '-At', '05:15')
Assert-Equal ($res.Out | ConvertFrom-Json).at '05:15' 'time can change'
$res = Invoke-AutoScript 'daily-backup-task.ps1' @('-Remove', '-DryRun')
Assert-Equal $res.Code 0 'remove dry run exit 0'
$res = Invoke-AutoScript 'daily-backup-task.ps1' @('-DryRun')
Assert-Equal $res.Code 2 'needs -Install or -Remove'
$res = Invoke-AutoScript 'daily-backup-task.ps1' @('-Install', '-DryRun', '-At', '4.30')
Assert-Equal $res.Code 2 'a bad time is refused'

Complete-Tests
