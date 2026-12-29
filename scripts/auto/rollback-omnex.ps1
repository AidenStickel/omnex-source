<#
.SYNOPSIS
  Roll the main Omnex back to one G:\OmnexBackups snapshot. Started by the owner from the Omnex Inbox (never automatic).

.DESCRIPTION
  1. Checks the snapshot: inside the backup folder, a snapshot name, manifest.json, app\omnex.exe and data\.
  2. Closes Omnex gracefully (quit request, then WM_CLOSE, then waits); after the timeout it kills only processes
     started from N:\Omnex\omnex.exe.
  3. Takes a "pre-rollback" backup first (with pruning off, so the snapshot being restored can't be pruned away).
  4. Restores the app and the data with robocopy /MIR. Folders the snapshot left out (caches, a large search index)
     stay as they are. The database comes back as one .db file; stale -wal/-shm files are removed.
  5. Starts Omnex again through WMI Win32_Process.Create (Start-Process from a sandboxed shell sees a stale virtual
     AppData) and reports an "install" event.
  Deterministic; no AI calls. -IgnoreStop lets an owner-clicked rollback run while the STOP switch is on.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\auto\rollback-omnex.ps1 -Snapshot 2026-12-28_0412_5.12.0_pre-install
#>
param(
    [Parameter(Mandatory = $true)][string]$Snapshot,
    [string]$AppDir,
    [string]$DataDir,
    [string]$BackupRoot,
    [string]$ExePath,
    [int]$CloseTimeoutSec = 30,
    [switch]$NoRestart,
    [switch]$IgnoreStop
)
. (Join-Path $PSScriptRoot 'lib\auto-common.ps1')
$ErrorActionPreference = 'Stop'
$src = 'rollback'
$code = 0
$appRestored = $false
$preBackup = $null

function Test-Step([string]$Step) { if (-not $IgnoreStop) { Assert-NotStopped $src $Step } }

try {
    Test-Step 'start'
    if (-not $AppDir) { $AppDir = Get-DefaultAppDir }
    if (-not $DataDir) { $DataDir = Get-DefaultDataDir }
    $BackupRoot = Get-BackupRoot $BackupRoot
    if (-not $ExePath) { $ExePath = Join-Path $AppDir 'omnex.exe' }

    # 1. The snapshot.
    $snap = $Snapshot
    if (-not [IO.Path]::IsPathRooted($snap)) { $snap = Join-Path $BackupRoot $snap }
    $snap = [IO.Path]::GetFullPath($snap).TrimEnd('\')
    if (-not (Test-PathInside $snap $BackupRoot) -or ($snap -ieq $BackupRoot.TrimEnd('\'))) { throw "The snapshot must be a folder inside $BackupRoot." }
    $snapName = Split-Path -Leaf $snap
    if ($snapName -notmatch $script:SnapshotPattern -and $snapName -notmatch $script:BaselinePattern) { throw "'$snapName' is not a snapshot folder name." }
    $manifest = Read-JsonFile (Join-Path $snap 'manifest.json')
    if (-not $manifest) { throw "The snapshot has no readable manifest.json." }
    $snapExe = Join-Path $snap ('app\' + (Split-Path -Leaf $ExePath))
    if (-not (Test-Path -LiteralPath $snapExe)) { throw "The snapshot has no app\$(Split-Path -Leaf $ExePath)." }
    if (-not (Test-Path -LiteralPath (Join-Path $snap 'data'))) { throw "The snapshot has no data folder." }

    Write-AutoStatus -State 'rolling-back' -Task $snapName
    Add-AutoChangelog $src "Rollback to $snapName started"

    # 2. Close Omnex.
    Test-Step 'close Omnex'
    $closed = Close-ExeGracefully -ExePath $ExePath -TimeoutSec $CloseTimeoutSec -Source $src -QuitRequest
    Add-AutoChangelog $src "Omnex: $closed"

    # 3. Pre-rollback backup (pruning off).
    Test-Step 'pre-rollback backup'
    $bk = Join-Path $PSScriptRoot 'backup-omnex.ps1'
    $out = & $bk -Reason 'pre-rollback' -AppDir $AppDir -DataDir $DataDir -BackupRoot $BackupRoot -ExePath $ExePath -Keep 100000 -IgnoreStop
    if ($LASTEXITCODE -ne 0) { throw "The pre-rollback backup failed, so nothing was restored." }
    $preBackup = @($out | Where-Object { $_ -is [string] -and $_ })[-1]
    if (-not $preBackup -or -not (Test-Path -LiteralPath $preBackup)) { throw "The pre-rollback backup did not report its folder, so nothing was restored." }

    # 4. Restore.
    Test-Step 'restore'
    $log = Join-Path (Get-AutoRoot) ('logs\rollback-{0}.log' -f (Get-Date -Format 'yyyyMMdd-HHmmss'))
    & robocopy.exe (Join-Path $snap 'app') $AppDir /MIR /COPY:DAT /DCOPY:T /R:2 /W:2 /XJ /NP /NFL /NDL ('/LOG+:' + $log) | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "Restoring the app failed (robocopy $LASTEXITCODE). Log: $log" }
    $appRestored = $true
    $xd = @()
    foreach ($e in @($manifest.excluded)) { if ($e) { $xd += (Join-Path $DataDir ([string]$e)) } }
    $roboArgs = @((Join-Path $snap 'data'), $DataDir, '/MIR', '/COPY:DAT', '/DCOPY:T', '/R:2', '/W:2', '/XJ', '/NP', '/NFL', '/NDL', ('/LOG+:' + $log))
    if ($xd.Count) { $roboArgs += @('/XD') + $xd }
    & robocopy.exe @roboArgs | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "Restoring the data failed (robocopy $LASTEXITCODE). Log: $log" }
    foreach ($db in @($manifest.databases)) {
        if (-not $db -or -not $db.path) { continue }
        foreach ($sfx in @('-wal', '-shm', '-journal')) {
            $side = Join-Path $DataDir ([string]$db.path + $sfx)
            $snapSide = Join-Path (Join-Path $snap 'data') ([string]$db.path + $sfx)
            if ((Test-Path -LiteralPath $side) -and -not (Test-Path -LiteralPath $snapSide)) { Remove-Item -LiteralPath $side -Force }
        }
    }

    # 5. Start Omnex again and report.
    $restarted = 'not started (-NoRestart)'
    if (-not $NoRestart) {
        [void](Start-ViaWmi -CommandLine ('"{0}"' -f $ExePath) -WorkDir $AppDir)
        $restarted = 'started again'
    }
    $info = [ordered]@{ commit = [string]$manifest.commit; version = [string]$manifest.version; at = (Get-IsoNow); via = 'rollback'; snapshot = $snap; preRollback = $preBackup }
    Write-JsonAtomic (Join-Path (Get-AutoRoot) 'installed.json') $info
    $body = @(
        "Omnex is back to **$($manifest.version)** from ``$snapName`` (saved $($manifest.at), reason $($manifest.reason)).",
        '',
        "- Before restoring, everything was saved to ``$preBackup``; roll back to it to undo this.",
        "- Omnex was $closed, then $restarted."
    ) -join "`n"
    [void](Write-AutoReport -Kind 'install' -Title ("Rolled back to {0}" -f $manifest.version) -Body $body -Version ([string]$manifest.version) -Commit ([string]$manifest.commit) -Source $src `
            -Actions @((New-AutoAction 'rollback' 'Undo this rollback' $preBackup), (New-AutoAction 'open' 'Open the backup' $snap)))
    Write-AutoStatus -State 'idle' -Task ("rolled back to $snapName")
} catch {
    if (Test-IsStopError $_) { $code = 0 }
    else {
        $code = 1
        $msg = $_.Exception.Message
        $acts = @()
        if ($preBackup) { $acts += (New-AutoAction 'rollback' 'Restore the pre-rollback backup' $preBackup) }
        try {
            [void](Write-AutoReport -Kind 'problem' -Title 'Rollback failed' -Body ("Rollback to ``{0}`` did not finish.`n`n``{1}``" -f $Snapshot, $msg) -Source $src -Actions $acts)
            Write-AutoStatus -State 'failed' -Task ("rollback: $msg")
        } catch { }
        # The Inbox (and its Rollback button) needs Omnex running, so start it again when the app files are whole.
        if (-not $NoRestart -and $ExePath -and (Test-Path -LiteralPath $ExePath) -and @(Get-ExeProcesses $ExePath).Count -eq 0 -and ($appRestored -or $preBackup -eq $null)) {
            try { [void](Start-ViaWmi -CommandLine ('"{0}"' -f $ExePath) -WorkDir (Split-Path -Parent $ExePath)) } catch { }
        }
        Write-Error $msg -ErrorAction Continue
    }
}
exit $code
