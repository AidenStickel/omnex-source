<#
.SYNOPSIS
  Register or remove the daily Omnex backup as a Windows Scheduled Task (current user, no admin).

.DESCRIPTION
  -Install copies scripts\auto into <auto root>\bin (a stable place: worktrees come and go) and registers the task
  "Omnex Auto - Daily Backup" that runs bin\backup-omnex.ps1 -Reason daily every day at -At (default 04:30), only while
  the owner is signed in (no password stored, no admin). StartWhenAvailable runs a missed backup after the PC wakes.
  -Remove unregisters it. -DryRun prints what would be registered and changes nothing (used by the tests).
  Deterministic; no AI calls.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\auto\daily-backup-task.ps1 -Install
#>
param(
    [switch]$Install,
    [switch]$Remove,
    [switch]$DryRun,
    [string]$At = '04:30',
    [string]$TaskName = 'Omnex Auto - Daily Backup'
)
. (Join-Path $PSScriptRoot 'lib\auto-common.ps1')
$ErrorActionPreference = 'Stop'
$src = 'daily-backup-task'

if ($Install -eq $Remove) { Write-Error 'Pass -Install or -Remove.' -ErrorAction Continue; exit 2 }
if ($At -notmatch '^\d{2}:\d{2}$') { Write-Error 'Use -At HH:mm.' -ErrorAction Continue; exit 2 }

$root = Get-AutoRoot
$bin = Join-Path $root 'bin'
$script = Join-Path $bin 'backup-omnex.ps1'
$psExe = Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'
$arguments = '-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File "{0}" -Reason daily' -f $script
$user = [Security.Principal.WindowsIdentity]::GetCurrent().Name

if ($Remove) {
    if ($DryRun) { Write-Output ("Would remove task '{0}'." -f $TaskName); exit 0 }
    $t = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    if ($t) {
        Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
        Add-AutoChangelog $src "Removed the scheduled task '$TaskName'"
        [void](Write-AutoReport -Kind 'change' -Title 'Daily backup task removed' -Body ("The scheduled task ``{0}`` no longer runs." -f $TaskName) -Source $src)
    }
    Write-Output 'Removed.'
    exit 0
}

$plan = [ordered]@{ task = $TaskName; at = $At; user = $user; program = $psExe; arguments = $arguments; copyTo = $bin }
if ($DryRun) { Write-Output (ConvertTo-Json -InputObject $plan); exit 0 }

# Copy the scripts (without their tests) to the stable bin folder, replacing the old copy.
if (Test-Path -LiteralPath $bin) { Remove-SafeDir $bin $root }
New-Item -ItemType Directory -Path $bin -Force | Out-Null
Copy-Item -Path (Join-Path $PSScriptRoot '*') -Destination $bin -Recurse -Force -Exclude 'tests'

$action = New-ScheduledTaskAction -Execute $psExe -Argument $arguments -WorkingDirectory $bin
$trigger = New-ScheduledTaskTrigger -Daily -At ([datetime]::ParseExact($At, 'HH:mm', $null))
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 2) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings `
    -Description 'Omnex autonomy: daily backup of the main Omnex to G:\OmnexBackups (keeps the newest 30). Made by scripts\auto\daily-backup-task.ps1.' -Force | Out-Null
Add-AutoChangelog $src "Registered '$TaskName' daily at $At"
[void](Write-AutoReport -Kind 'change' -Title ("Daily backup scheduled at {0}" -f $At) -Body ("Task ``{0}`` runs ``{1}`` every day at {2} while you are signed in." -f $TaskName, $script, $At) -Source $src)
Write-Output ("Registered '{0}' at {1}." -f $TaskName, $At)
exit 0
