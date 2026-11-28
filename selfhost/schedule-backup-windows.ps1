# Schedules a nightly backup of the Omnex sync server on this Windows PC.
# Creates the Task Scheduler task "Omnex sync server backup": every day at
# 02:30, runs selfhost/backup.sh with Git Bash and appends to
# selfhost/backups/backup.log. If the PC was off, it runs at the next start.
#   powershell -ExecutionPolicy Bypass -File selfhost\schedule-backup-windows.ps1
#   powershell -ExecutionPolicy Bypass -File selfhost\schedule-backup-windows.ps1 -Remove
param([string]$At = "02:30", [switch]$Remove)
$ErrorActionPreference = "Stop"
$name = "Omnex sync server backup"
if ($Remove) {
  Unregister-ScheduledTask -TaskName $name -Confirm:$false
  "Removed scheduled task '$name'."
  return
}
$bash = "C:\Program Files\Git\bin\bash.exe"
if (-not (Test-Path $bash)) { throw "Git Bash not found at $bash" }
$here = (Split-Path $MyInvocation.MyCommand.Path) -replace '\\', '/'
$posix = "/" + $here.Substring(0, 1).ToLower() + $here.Substring(2)
New-Item -ItemType Directory -Force (Join-Path (Split-Path $MyInvocation.MyCommand.Path) "backups") | Out-Null
$cmd = "export PATH=`"/c/Program Files/Docker/Docker/resources/bin:`$PATH`"; bash '$posix/backup.sh' >> '$posix/backups/backup.log' 2>&1"
$action = New-ScheduledTaskAction -Execute $bash -Argument "-c `"$($cmd -replace '"', '\"')`""
$trigger = New-ScheduledTaskTrigger -Daily -At $At
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 1)
Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings -Description "Nightly pg_dump + files backup of the Omnex self-hosted sync server (keeps 14)." -Force | Out-Null
"Scheduled '$name' daily at $At. Log: $posix/backups/backup.log"
