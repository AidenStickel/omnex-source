<#
.SYNOPSIS
  Snapshot the main Omnex (the app in N:\Omnex and the data in %APPDATA%\com.omnex.app) to G:\OmnexBackups.

.DESCRIPTION
  Writes G:\OmnexBackups\<YYYY-MM-DD_HHMM>_<version>_<reason>\ with app\, data\ and manifest.json, keeps the newest
  -Keep snapshots (only folders matching that name pattern are ever deleted), and reports a "backup" event.

  SQLite databases are copied with SQLite's online backup API through Node's built-in node:sqlite
  (scripts/auto/sqlite-tool.mjs). That copy is consistent even while Omnex is writing, and it folds the -wal file in,
  so the snapshot holds one self-contained .db per database. If Node is missing or the backup API fails, the .db is
  copied together with its -wal/-shm files, but only while Omnex is closed; with Omnex running the backup fails
  instead of saving a torn copy. A raw file copy of a live WAL database can be inconsistent, and VSS needs admin.

  Excluded from data\: WebView caches (EBWebView, Cache, Code Cache, GPUCache), temp folders, *.tmp files and the
  "search" index when it is larger than -SearchMaxMB (Omnex rebuilds it). -IgnoreStop is used by an owner-started
  rollback. Deterministic; no AI calls; no downloads.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\auto\backup-omnex.ps1 -Reason manual
#>
param(
    [ValidateSet('pre-install', 'daily', 'manual', 'pre-rollback')][string]$Reason = 'manual',
    [string]$AppDir,
    [string]$DataDir,
    [string]$BackupRoot,
    [string]$ExePath,
    [int]$Keep = 30,
    [int]$SearchMaxMB = 200,
    [string]$Commit,
    [switch]$IgnoreStop
)
. (Join-Path $PSScriptRoot 'lib\auto-common.ps1')
$ErrorActionPreference = 'Stop'
$src = 'backup'
$code = 0
$partial = $null
$final = $null

function Invoke-Robocopy([string]$From, [string]$To, [string[]]$Extra, [string]$Log) {
    $a = @($From, $To, '/E', '/COPY:DAT', '/DCOPY:T', '/R:1', '/W:1', '/XJ', '/NP', '/NFL', '/NDL', ('/LOG+:' + $Log)) + $Extra
    & robocopy.exe @a | Out-Null
    return $LASTEXITCODE
}

function Get-DirSizeMB([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path)) { return 0 }
    $s = (Get-ChildItem -LiteralPath $Path -Recurse -File -Force -ErrorAction SilentlyContinue | Measure-Object -Property Length -Sum).Sum
    if (-not $s) { return 0 }
    return [math]::Round($s / 1MB, 1)
}

try {
    if (-not $IgnoreStop) { Assert-NotStopped $src 'start' }
    if (-not $AppDir) { $AppDir = Get-DefaultAppDir }
    if (-not $DataDir) { $DataDir = Get-DefaultDataDir }
    $BackupRoot = Get-BackupRoot $BackupRoot
    if (-not $ExePath) { $ExePath = Join-Path $AppDir 'omnex.exe' }
    if (-not (Test-Path -LiteralPath $AppDir)) { throw "The app folder $AppDir does not exist." }
    if (-not (Test-Path -LiteralPath $DataDir)) { throw "The data folder $DataDir does not exist." }
    if ((Test-PathInside $BackupRoot $AppDir) -or (Test-PathInside $BackupRoot $DataDir)) { throw "The backup folder must not be inside the folders it copies." }

    Write-AutoStatus -State 'backing-up' -Task $Reason
    Add-AutoChangelog $src "Backup started ($Reason)"
    $version = Get-ExeVersion $ExePath
    if (-not $Commit) {
        $inst = Get-InstalledInfo
        if ($inst -and $inst.commit) { $Commit = [string]$inst.commit } else { $Commit = 'unknown' }
    }
    $stamp = Get-Date -Format 'yyyy-MM-dd_HHmm'
    $name = '{0}_{1}_{2}' -f $stamp, $version, $Reason
    $n = 2
    while (Test-Path -LiteralPath (Join-Path $BackupRoot $name)) { $name = '{0}_{1}_{2}-{3}' -f $stamp, $version, $Reason, $n; $n++ }
    $partial = Join-Path $BackupRoot ('.partial-' + $name)
    $final = Join-Path $BackupRoot $name
    New-Item -ItemType Directory -Path $partial -Force | Out-Null
    $log = Join-Path (Get-AutoRoot) ('logs\backup-{0}.log' -f (Get-Date -Format 'yyyyMMdd-HHmmss'))
    $notes = @()

    # 1. The app.
    if (-not $IgnoreStop) { Assert-NotStopped $src 'copy app' }
    $rc = Invoke-Robocopy $AppDir (Join-Path $partial 'app') @() $log
    if ($rc -ge 8) { throw "Copying the app failed (robocopy $rc). Log: $log" }

    # 2. The data, minus caches and the databases (those come next).
    if (-not $IgnoreStop) { Assert-NotStopped $src 'copy data' }
    $xd = @('EBWebView', 'Cache', 'Code Cache', 'GPUCache', 'temp', 'tmp')
    $searchMB = Get-DirSizeMB (Join-Path $DataDir 'search')
    if ($searchMB -gt $SearchMaxMB) { $xd += 'search'; $notes += "Left out the search index ($searchMB MB; Omnex rebuilds it)." }
    $xdFull = @($xd | ForEach-Object { Join-Path $DataDir $_ })
    $dbPatterns = @('*.db', '*.sqlite', '*.sqlite3', '*.db-wal', '*.db-shm', '*.sqlite-wal', '*.sqlite-shm', '*.db-journal', '*.sqlite-journal', '*.tmp')
    $rc = Invoke-Robocopy $DataDir (Join-Path $partial 'data') (@('/XD') + $xdFull + @('/XF') + $dbPatterns) $log
    if ($rc -ge 16) { throw "Copying the data failed (robocopy $rc). Log: $log" }
    if ($rc -ge 8) { $notes += "Some data files were in use and were skipped (robocopy $rc); see $log." }

    # 3. Databases, consistently.
    if (-not $IgnoreStop) { Assert-NotStopped $src 'copy databases' }
    $node = Get-Command node.exe -ErrorAction SilentlyContinue
    $tool = Join-Path $PSScriptRoot 'sqlite-tool.mjs'
    $running = (@(Get-ExeProcesses $ExePath).Count -gt 0)
    # (-Include is ignored together with -LiteralPath in PowerShell 5.1, so the extension is filtered here.)
    $dbs = @(Get-ChildItem -LiteralPath $DataDir -Recurse -File -Force -ErrorAction SilentlyContinue |
        Where-Object { @('.db', '.sqlite', '.sqlite3') -contains $_.Extension.ToLowerInvariant() } |
        Where-Object { $f = $_.FullName; -not (@($xdFull | Where-Object { Test-PathInside $f $_ }).Count) })
    $dbList = @()
    foreach ($db in $dbs) {
        $rel = $db.FullName.Substring($DataDir.TrimEnd('\').Length).TrimStart('\')
        $dest = Join-Path (Join-Path $partial 'data') $rel
        $method = $null
        if ($node) {
            $out = & $node.Source $tool backup $db.FullName $dest
            if ($LASTEXITCODE -eq 0) { $method = 'sqlite-online-backup' } else { $notes += "Online backup failed for ${rel}: $out" }
        }
        if (-not $method) {
            if ($running) { throw "Could not copy $rel safely: Omnex is running and the SQLite online backup did not work." }
            New-Item -ItemType Directory -Path (Split-Path -Parent $dest) -Force | Out-Null
            Copy-Item -LiteralPath $db.FullName -Destination $dest -Force
            foreach ($sfx in @('-wal', '-shm', '-journal')) {
                $side = $db.FullName + $sfx
                if (Test-Path -LiteralPath $side) { Copy-Item -LiteralPath $side -Destination ($dest + $sfx) -Force }
            }
            $method = 'file-copy-while-closed'
        }
        $dbList += , ([ordered]@{ path = $rel; method = $method })
    }

    # 4. Manifest, then the folder gets its real name (a half-done backup never matches the snapshot pattern).
    $files = @(Get-ChildItem -LiteralPath $partial -Recurse -File -Force)
    $size = ($files | Measure-Object -Property Length -Sum).Sum
    if (-not $size) { $size = 0 }
    $manifest = [ordered]@{
        version   = $version
        commit    = $Commit
        at        = (Get-IsoNow)
        reason    = $Reason
        sizeBytes = [long]$size
        files     = @('app', 'data')
        fileCount = $files.Count
        app       = $AppDir
        data      = $DataDir
        excluded  = $xd
        databases = $dbList
        notes     = $notes
    }
    Write-JsonAtomic (Join-Path $partial 'manifest.json') $manifest
    Rename-Item -LiteralPath $partial -NewName $name
    $partial = $null

    # 5. Keep the newest $Keep snapshots. Only folders whose names match the snapshot pattern are touched.
    $snaps = @(Get-ChildItem -LiteralPath $BackupRoot -Directory | Where-Object { $_.Name -match $script:SnapshotPattern } | Sort-Object Name -Descending)
    $removed = @()
    if ($snaps.Count -gt $Keep) {
        foreach ($old in ($snaps | Select-Object -Skip $Keep)) {
            if ($old.FullName -ne $final) { Remove-SafeDir $old.FullName $BackupRoot; $removed += $old.Name }
        }
    }
    foreach ($stale in @(Get-ChildItem -LiteralPath $BackupRoot -Directory -Filter '.partial-*' | Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-1) })) {
        Remove-SafeDir $stale.FullName $BackupRoot
    }

    $mb = [math]::Round($size / 1MB, 1)
    $body = @(
        "Saved **$name** ($mb MB, $($files.Count) files).",
        '',
        "- App: ``$AppDir``",
        "- Data: ``$DataDir``",
        ('- Databases: ' + (($dbList | ForEach-Object { '{0} ({1})' -f $_.path, $_.method }) -join ', ')),
        "- Kept the newest $Keep backups" + $(if ($removed.Count) { "; removed $($removed.Count) older" } else { '' }) + '.'
    ) + @($notes | ForEach-Object { "- $_" })
    [void](Write-AutoReport -Kind 'backup' -Title ("Backup saved ({0})" -f $Reason) -Body ($body -join "`n") -Version $version -Commit $Commit -Source $src `
            -Actions @((New-AutoAction 'open' 'Open folder' $final)))
    Write-AutoStatus -State 'idle' -Task ("backup done: $name")
    Write-Output $final
} catch {
    if (Test-IsStopError $_) { $code = 0 }
    else {
        $code = 1
        $msg = $_.Exception.Message
        try {
            [void](Write-AutoReport -Kind 'problem' -Title 'Backup failed' -Body ("The {0} backup did not finish.`n`n``{1}``" -f $Reason, $msg) -Source $src)
            Write-AutoStatus -State 'failed' -Task ("backup: $msg")
        } catch { }
        Write-Error $msg -ErrorAction Continue
    }
} finally {
    if ($partial -and (Test-Path -LiteralPath $partial)) {
        try { Remove-SafeDir $partial (Get-BackupRoot $BackupRoot) } catch { }
    }
}
exit $code
