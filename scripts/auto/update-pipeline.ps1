<#
.SYNOPSIS
  Build, check and install a commit of the local "auto" branch over this PC's main Omnex (N:\Omnex), only after
  every check passes and only while the owner is away. Nothing is published or pushed.

.DESCRIPTION
  Steps (each writes status.json, a change log line, and checks the STOP file first):
    prepare      resolve the commit; skip one already installed or already failed (unless -Force); disk space
    worktree     clean detached worktree G:\OmnexWork\omnex-build\auto-<sha7>, node_modules as a junction
    checks       tsc, the UI tests (flaky files re-run alone once), npm run build
    cargo        under the shared cargo lock (mkdir G:\OmnexWork\cargo-lock): cargo test -q, cargo clippy -q
                 --all-targets -- -D warnings, then the installer: tauri build with createUpdaterArtifacts=false
                 (no signing key). CARGO_TARGET_DIR=G:\OmnexWork\target-auto. The live check needs the built exe,
                 so the build runs before it.
    stage        copy omnex.exe + the installer to <auto>\builds\<sha7> (Omnex Lab runs the newest one)
    live-check   the built exe in a separate test copy (own data, own WebView2 folder, CDP 9345):
                 scripts/auto/scenarios/livecheck.json
    benchmark    scripts/understanding-score.mjs; lower than <auto>\bench\last.json by more than -BenchTolerance
                 points = problem, stop
    (worktree removed here, before the wait)
    wait         idle >= 20 min, or 03:00-06:00 with a few idle minutes; never with a full-screen app
    backup       backup-omnex.ps1 -Reason pre-install
    install      close the main Omnex gracefully, run the installer silently (/S), check the installed exe is the
                 built one, start Omnex through WMI
    health       after -HealthDelaySec: the process is alive and has its window. If not: a "problem" report with a
                 Rollback action. Never rolls back by itself.
    report       an "install" report, installed.json, the new benchmark bar
  Deterministic; no AI calls; no downloads; never pushes, publishes or touches the signing key.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\auto\update-pipeline.ps1
  powershell -ExecutionPolicy Bypass -File scripts\auto\update-pipeline.ps1 -Commit 1a2b3c4 -NoInstall
#>
param(
    [string]$Commit,
    [string]$Branch = 'auto',
    [string]$RepoPath = 'N:\CodingStuff\Omnex',
    [switch]$Force,
    [switch]$NoInstall,
    [string]$AppDir,
    [string]$DataDir,
    [string]$BuildRoot = 'G:\OmnexWork\omnex-build',
    [string]$TargetDir = 'G:\OmnexWork\target-auto',
    [string]$CargoLock = 'G:\OmnexWork\cargo-lock',
    [int]$LiveCheckPort = 9345,
    [double]$BenchTolerance = 0.5,
    [double]$AwayMinutes = 20,
    [double]$MaxWaitHours = 24,
    [double]$LockQuietMin = 15,
    [int]$HealthDelaySec = 60,
    [int]$MinFreeGB = 15
)
. (Join-Path $PSScriptRoot 'lib\auto-common.ps1')
. (Join-Path $PSScriptRoot 'lib\pipeline-lib.ps1')
$ErrorActionPreference = 'Stop'
$src = 'pipeline'
$code = 0
$root = Get-AutoRoot
$sha = $null; $sha7 = 'unknown'; $version = $null
$wt = $null; $cargoHeld = $false; $lockHeld = $false
$log = Join-Path $root ('logs\pipeline-{0}.log' -f (Get-Date -Format 'yyyyMMdd-HHmmss'))
$step = 'start'
$snapshot = $null
$stagedExe = $null
$liveExe = $null
if ($env:OMNEX_CARGO_LOCK) { $CargoLock = $env:OMNEX_CARGO_LOCK }
if (-not $AppDir) { $AppDir = Get-DefaultAppDir }
if (-not $DataDir) { $DataDir = Get-DefaultDataDir }
$mainExe = Join-Path $AppDir 'omnex.exe'
$pipelineLock = Join-Path $root 'pipeline.lock'

function Enter-Step([string]$Name, [string]$State) {
    $script:step = $Name
    Assert-NotStopped $src $Name
    Write-AutoStatus -State $State -Task ('{0} {1}' -f $Name, $script:sha7)
    Add-AutoChangelog $src ('{0}: {1}' -f $script:sha7, $Name)
}

function Invoke-Check([string]$Label, [string]$CommandLine, [string]$WorkDir, [hashtable]$EnvVars, [int]$TimeoutMin) {
    Assert-NotStopped $src $Label
    $rc = Invoke-Logged -CommandLine $CommandLine -WorkDir $WorkDir -LogPath $script:log -EnvVars $EnvVars -TimeoutMin $TimeoutMin
    if ($rc -eq -1) { throw "$Label timed out after $TimeoutMin min" }
    if ($rc -ne 0) { throw "$Label failed (exit $rc)" }
    Add-AutoChangelog $src ('{0}: {1} passed' -f $script:sha7, $Label)
}

function Enter-PipelineLock {
    if (Test-Path -LiteralPath $pipelineLock) {
        $owner = ''
        try { $owner = Get-Content -LiteralPath (Join-Path $pipelineLock 'owner.txt') -Raw -ErrorAction Stop } catch { }
        $opid = 0
        if ($owner -match 'pid (\d+)') { $opid = [int]$Matches[1] }
        if ($opid -gt 0 -and -not (Get-Process -Id $opid -ErrorAction SilentlyContinue)) {
            Add-AutoChangelog $src "Removing a stale pipeline lock (pid $opid is gone)"
            Exit-DirLock $pipelineLock
        }
    }
    try {
        New-Item -ItemType Directory -Path $pipelineLock -ErrorAction Stop | Out-Null
        Write-TextNoBom (Join-Path $pipelineLock 'owner.txt') ("pipeline pid {0} {1}" -f $PID, (Get-IsoNow))
        return $true
    } catch { return $false }
}

function Stop-LiveCopy {
    if ($script:liveExe) { try { [void](Close-ExeGracefully -ExePath $script:liveExe -TimeoutSec 10 -Source $src) } catch { } }
}

try {
    # ---------- prepare ----------
    Assert-NotStopped $src 'start'
    if (-not (Enter-PipelineLock)) {
        Add-AutoChangelog $src 'Another pipeline run is going; this one exits.'
        exit 0
    }
    $lockHeld = $true
    Enter-Step 'prepare' 'checking'
    if (-not (Test-Path -LiteralPath (Join-Path $RepoPath '.git'))) { throw "No git repo at $RepoPath" }
    $ref = $Commit
    if (-not $ref) { $ref = $Branch }
    if ($ref -notmatch '^[0-9A-Za-z._/-]+$') { throw "'$ref' is not a valid commit or branch name" }
    $sha = "$(& git.exe -C $RepoPath rev-parse --verify --quiet ($ref + '^{commit}'))".Trim()
    if ($sha -notmatch '^[0-9a-f]{40}$') { throw "'$ref' is not a commit or branch in $RepoPath" }
    $sha7 = $sha.Substring(0, 7)
    $installed = Get-InstalledInfo
    if (-not $Force -and $installed -and [string]$installed.commit -eq $sha) {
        Add-AutoChangelog $src "$sha7 is already installed; nothing to do"
        Write-AutoStatus -State 'idle' -Task "up to date ($sha7)"
        exit 0
    }
    # Never downgrade (2026-12-28): the build must contain what is installed now (installed by hand or by an earlier run).
    if (-not $Force -and $installed -and [string]$installed.commit) {
        & git.exe -C $RepoPath merge-base --is-ancestor ([string]$installed.commit) $sha 2>$null
        if ($LASTEXITCODE -ne 0) {
            $msg = "Skipped $sha7 because it doesn't contain the installed $([string]$installed.commit) (it would undo newer work). Bring the branch up to date first."
            Add-AutoChangelog $src $msg
            [void](Write-AutoReport -Kind 'info' -Title "Update $sha7 skipped: older than what's installed" -Body $msg -Commit $sha)
            Write-AutoStatus -State 'idle' -Task "skipped $sha7 (older than installed)"
            exit 0
        }
    }
    $failed = Read-JsonFile (Join-Path $root 'failed.json')
    if (-not $Force -and $failed -and [string]$failed.commit -eq $sha) {
        Add-AutoChangelog $src "$sha7 failed before at '$($failed.step)'; waiting for a new commit (or -Force)"
        Write-AutoStatus -State 'idle' -Task "waiting for a fix ($sha7 failed at $($failed.step))"
        exit 0
    }
    $drive = (Split-Path -Qualifier ([IO.Path]::GetFullPath($TargetDir))).TrimEnd(':')
    $free = (Get-PSDrive -Name $drive -ErrorAction SilentlyContinue).Free
    if ($free -and ($free / 1GB) -lt $MinFreeGB) { throw ("Only {0:N1} GB free on {1}: (need {2} GB)" -f ($free / 1GB), $drive, $MinFreeGB) }

    # ---------- worktree ----------
    Enter-Step 'worktree' 'building'
    $wt = Join-Path $BuildRoot ('auto-' + $sha7)
    New-BuildWorktree -Repo $RepoPath -Sha $sha -Path $wt -Log $log
    $conf = Read-JsonFile (Join-Path $wt 'src-tauri\tauri.conf.json')
    $version = 'unknown'
    if ($conf -and $conf.version) { $version = [string]$conf.version }

    # ---------- checks ----------
    Enter-Step 'checks' 'checking'
    Invoke-Check 'tsc' 'npx --no-install tsc' $wt $null 20
    Invoke-Check 'UI tests' ('node "{0}" --summary "{1}"' -f (Join-Path $PSScriptRoot 'run-ui-tests.mjs'), (Join-Path $root "logs\ui-$sha7.json")) $wt $null 45
    Invoke-Check 'npm run build' 'npm run build' $wt $null 30

    # ---------- cargo (shared lock) ----------
    Enter-Step 'cargo' 'building'
    Write-AutoStatus -State 'building' -Task "waiting for the cargo lock ($sha7)"
    if (-not (Enter-DirLock -Path $CargoLock -TimeoutMin 240 -Source $src -StaleQuietMin $LockQuietMin)) { throw "The cargo lock $CargoLock stayed busy for 4 hours" }
    $cargoHeld = $true
    Write-AutoStatus -State 'building' -Task "cargo $sha7"
    $cargoEnv = @{ CARGO_TARGET_DIR = $TargetDir; CARGO_BUILD_JOBS = '3' }
    $tauriDir = Join-Path $wt 'src-tauri'
    Invoke-Check 'cargo test' 'cargo test -q' $tauriDir $cargoEnv 120
    Invoke-Check 'cargo clippy' 'cargo clippy -q --all-targets -- -D warnings' $tauriDir $cargoEnv 90
    $cfg = Join-Path $root 'tauri-auto.json'
    Write-TextNoBom $cfg '{"bundle":{"createUpdaterArtifacts":false}}'
    $buildStart = Get-Date
    Invoke-Check 'tauri build' ('npx --no-install tauri build --config "{0}"' -f $cfg) $wt $cargoEnv 120
    Exit-DirLock $CargoLock
    $cargoHeld = $false

    # ---------- stage ----------
    Enter-Step 'stage' 'building'
    $rel = Join-Path $TargetDir 'release'
    $exe = Join-Path $rel 'omnex.exe'
    $installer = @(Get-ChildItem -LiteralPath (Join-Path $rel 'bundle\nsis') -Filter '*-setup.exe' -ErrorAction SilentlyContinue |
        Where-Object { $_.LastWriteTime -ge $buildStart.AddMinutes(-1) } | Sort-Object LastWriteTime -Descending)
    if (-not (Test-Path -LiteralPath $exe)) { throw "The build made no omnex.exe at $exe" }
    if ($installer.Count -eq 0) { throw "The build made no NSIS installer in $rel\bundle\nsis" }
    $builds = Join-Path $root 'builds'
    $stage = Join-Path $builds $sha7
    if (Test-Path -LiteralPath $stage) { Remove-SafeDir $stage $builds }
    New-Item -ItemType Directory -Path $stage -Force | Out-Null
    Copy-Item -LiteralPath $exe -Destination $stage
    Copy-Item -LiteralPath $installer[0].FullName -Destination $stage
    if (Test-Path -LiteralPath (Join-Path $rel 'extension')) { Copy-Item -LiteralPath (Join-Path $rel 'extension') -Destination $stage -Recurse }
    $stagedExe = Join-Path $stage 'omnex.exe'
    $stagedInstaller = Join-Path $stage $installer[0].Name
    $exeHash = Get-FileSha256 $stagedExe
    Write-JsonAtomic (Join-Path $stage 'build.json') ([ordered]@{ commit = $sha; version = $version; builtAt = (Get-IsoNow); installer = $installer[0].Name; exeSha256 = $exeHash })
    Remove-OldBuilds $builds 5
    # Owner, 2026-12-28: every new test version also goes to Desktop\Omnex Stuff\Versions with a "what changed" PDF.
    try { & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'version-drop.ps1') -Stage $stage | Out-Null } catch { }

    # ---------- live check ----------
    Enter-Step 'live-check' 'live-check'
    if (Test-PortListening $LiveCheckPort) { throw "Port $LiveCheckPort is already in use; the live check needs it." }
    $lc = Join-Path $root 'livecheck'
    $lcData = Join-Path $root 'livecheck-data'
    $lcWeb = Join-Path $root 'livecheck-webview'
    foreach ($d in @($lcData, $lcWeb)) { if (Test-Path -LiteralPath $d) { Remove-SafeDir $d $root } }
    $liveExe = $stagedExe
    Start-TestCopy -ExePath $stagedExe -DataDir $lcData -WebViewDir $lcWeb -CdpPort $LiveCheckPort -Label 'livecheck' -LauncherPath (Join-Path $root 'livecheck-launch.cmd')
    $lcOut = Join-Path $lc ("$sha7.json")
    $rc = Invoke-Logged -CommandLine ('node "{0}" --port {1} --scenario "{2}" --out "{3}"' -f (Join-Path $PSScriptRoot 'cdp-check.mjs'), $LiveCheckPort, (Join-Path $PSScriptRoot 'scenarios\livecheck.json'), $lcOut) -WorkDir $PSScriptRoot -LogPath $log -TimeoutMin 10
    Stop-LiveCopy
    $liveExe = $null
    $lcRes = Read-JsonFile $lcOut
    if ($rc -ne 0 -or -not $lcRes -or -not $lcRes.ok) {
        $bad = @()
        if ($lcRes -and $lcRes.steps) { $bad = @($lcRes.steps | Where-Object { -not $_.ok -and -not $_.soft } | ForEach-Object { '- {0}: {1}' -f $_.name, $_.detail }) }
        elseif ($lcRes -and $lcRes.error) { $bad = @('- ' + $lcRes.error) }
        throw ("The live check failed:`n" + ($bad -join "`n"))
    }
    Add-AutoChangelog $src "${sha7}: live check passed ($(@($lcRes.steps).Count) steps)"

    # ---------- benchmark ----------
    Enter-Step 'benchmark' 'benchmark'
    $benchDir = Join-Path $root 'bench'
    $benchLines = @('Benchmark: not present in this commit.')
    $benchNow = $null
    if (Test-Path -LiteralPath (Join-Path $wt 'scripts\understanding-score.mjs')) {
        Invoke-Check 'understanding benchmark' 'node scripts/understanding-score.mjs' $wt $null 30
        $benchNow = Get-BenchScores (Join-Path $wt 'docs\understanding-score.json')
        $last = Read-JsonFile (Join-Path $benchDir 'last.json')
        $cmp = Compare-Bench -Last $last -Now $benchNow -Tolerance $BenchTolerance
        $benchLines = @('Understanding benchmark:') + @($cmp.lines | ForEach-Object { "- $_" })
        if (-not $cmp.ok) { throw ("Benchmark scores went down:`n" + (($cmp.lines | ForEach-Object { "- $_" }) -join "`n")) }
        if ($benchNow) {
            $cand = [ordered]@{ commit = $sha; at = (Get-IsoNow) }
            foreach ($k in $benchNow.Keys) { $cand[$k] = $benchNow[$k] }
            Write-JsonAtomic (Join-Path $benchDir 'candidate.json') $cand
        }
    }

    # The worktree is not needed any more; free the disk before the wait.
    Remove-BuildWorktree -Repo $RepoPath -Path $wt -Log $log
    $wt = $null

    if ($NoInstall) {
        $body = (@("Build **$sha7** ($version) passed every check. Not installed (-NoInstall).", '', "- Staged at ``$stage``") + $benchLines) -join "`n"
        [void](Write-AutoReport -Kind 'change' -Title ("Build {0} passed every check" -f $sha7) -Body $body -Commit $sha -Version $version -Source $src)
        Write-AutoStatus -State 'idle' -Task "built $sha7 (not installed)"
        exit 0
    }

    # ---------- wait for the install window, then back up and install ----------
    $deadline = (Get-Date).AddHours($MaxWaitHours)
    $installedOk = $false
    while (-not $installedOk) {
        Enter-Step 'wait' 'waiting-install'
        while ($true) {
            Assert-NotStopped $src 'wait'
            $fs = Get-FullscreenInfo
            $win = Test-InstallWindow -IdleMinutes (Get-IdleMinutes) -Hour (Get-Date).Hour -Fullscreen $fs.fullscreen -AwayMinutes $AwayMinutes
            if ($win.ok) { break }
            if ((Get-Date) -gt $deadline) { throw "No install window within $MaxWaitHours hours (last: $($win.why))" }
            Write-AutoStatus -State 'waiting-install' -Task "install $sha7 when you're away" -Next ('waiting: ' + $win.why)
            Start-Sleep -Seconds 60
        }
        Add-AutoChangelog $src "${sha7}: install window open ($($win.why))"

        Enter-Step 'backup' 'backing-up'
        $bk = Join-Path $PSScriptRoot 'backup-omnex.ps1'
        $out = & $bk -Reason 'pre-install' -AppDir $AppDir -DataDir $DataDir -Commit ($(if ($installed -and $installed.commit) { [string]$installed.commit } else { '' }))
        if ($LASTEXITCODE -ne 0) { throw 'The pre-install backup failed, so nothing was installed.' }
        $snapshot = @($out | Where-Object { $_ -is [string] -and $_ })[-1]
        if (-not $snapshot -or -not (Test-Path -LiteralPath $snapshot)) { throw 'The pre-install backup did not report its folder.' }

        # The owner may have come back during the backup.
        $fs = Get-FullscreenInfo
        $win = Test-InstallWindow -IdleMinutes (Get-IdleMinutes) -Hour (Get-Date).Hour -Fullscreen $fs.fullscreen -AwayMinutes $AwayMinutes
        if (-not $win.ok) { Add-AutoChangelog $src "${sha7}: you came back ($($win.why)); waiting again"; continue }

        Enter-Step 'install' 'installing'
        $closed = Close-ExeGracefully -ExePath $mainExe -TimeoutSec 30 -Source $src -QuitRequest
        Add-AutoChangelog $src "${sha7}: main Omnex $closed"
        $ipid = Start-ViaWmi -CommandLine ('"{0}" /S /D={1}' -f $stagedInstaller, $AppDir) -WorkDir $stage
        $until = (Get-Date).AddMinutes(10)
        while ((Get-Process -Id $ipid -ErrorAction SilentlyContinue) -and (Get-Date) -lt $until) { Start-Sleep -Seconds 2 }
        if (Get-Process -Id $ipid -ErrorAction SilentlyContinue) { throw 'The installer did not finish within 10 minutes.' }
        Start-Sleep -Seconds 2
        $nowHash = Get-FileSha256 $mainExe
        # The NSIS bundle stamps a bundle-type marker into the exe, so the installed exe differs from the raw build
        # by a few bytes (measured 2026-12-28: same size, different hash). Check it changed and matches in size instead.
        $mainItem = Get-Item -LiteralPath $mainExe; $builtItem = Get-Item -LiteralPath $stagedExe
        if ($nowHash -ne $exeHash -and ($mainItem.Length -ne $builtItem.Length -or $mainItem.LastWriteTime -lt $builtItem.LastWriteTime.AddMinutes(-30))) { throw "After the installer ran, $mainExe is not the new build (size or time differs)." }
        [void](Start-ViaWmi -CommandLine ('"{0}"' -f $mainExe) -WorkDir $AppDir)
        $installedOk = $true
    }

    # ---------- health ----------
    Enter-Step 'health' 'health-check'
    Start-Sleep -Seconds $HealthDelaySec
    $procs = @(Get-ExeProcesses $mainExe)
    $wins = @()
    foreach ($p in $procs) { $wins += @(Get-ProcessWindows ([uint32]$p.ProcessId) | Where-Object { $_.Title -like 'Omnex*' }) }
    if ($procs.Count -eq 0 -or $wins.Count -eq 0) {
        $why = 'Omnex is not running'
        if ($procs.Count -gt 0) { $why = 'Omnex runs but has no window' }
        $body = @(
            "Build **$sha7** ($version) was installed, but the health check failed after $HealthDelaySec s: $why.",
            '',
            "- Your data and the old app were saved first: ``$snapshot``.",
            '- Nothing was rolled back. Press Rollback to restore that backup, or open the log.'
        ) -join "`n"
        [void](Write-AutoReport -Kind 'problem' -Title ("Omnex {0} failed its health check" -f $sha7) -Body $body -Commit $sha -Version $version -Source $src `
                -Actions @((New-AutoAction 'rollback' 'Roll back' $snapshot), (New-AutoAction 'open' 'Open log' $log)))
        Write-JsonAtomic (Join-Path $root 'failed.json') ([ordered]@{ commit = $sha; step = 'health'; at = (Get-IsoNow); snapshot = $snapshot })
        Write-AutoStatus -State 'failed' -Task "health check failed for $sha7; waiting for you"
        exit 1
    }

    # ---------- report ----------
    Enter-Step 'report' 'done'
    Write-JsonAtomic (Join-Path $root 'installed.json') ([ordered]@{ commit = $sha; version = $version; at = (Get-IsoNow); via = 'pipeline'; snapshot = $snapshot; exeSha256 = $exeHash })
    $cand = Join-Path $root 'bench\candidate.json'
    if (Test-Path -LiteralPath $cand) { Copy-Item -LiteralPath $cand -Destination (Join-Path $root 'bench\last.json') -Force }
    Remove-Item -LiteralPath (Join-Path $root 'failed.json') -Force -ErrorAction SilentlyContinue
    $body = (@(
            "Installed **$sha7** ($version) on this PC. Every check passed: tsc, UI tests, build, cargo test, clippy, the live check.",
            '',
            "- Backup first: ``$snapshot``",
            "- Install window: $($win.why)"
        ) + $benchLines) -join "`n"
    [void](Write-AutoReport -Kind 'install' -Title ("Omnex updated to {0}" -f $sha7) -Body $body -Commit $sha -Version $version -Source $src `
            -Actions @((New-AutoAction 'rollback' 'Roll back' $snapshot)))
    Write-AutoStatus -State 'idle' -Task "installed $sha7"
    # Golden baseline (owner, 2026-12-28): the first install after WAIT-BASELINE was set takes the pinned baseline,
    # which also releases the autonomy worker.
    if (Test-Path -LiteralPath (Join-Path $root 'WAIT-BASELINE')) {
        try { & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'baseline-omnex.ps1') | Out-Null }
        catch { [void](Write-AutoReport -Kind 'problem' -Title 'Golden baseline failed' -Body "$($_.Exception.Message)" -Source $src) }
    }
} catch {
    if (Test-IsStopError $_) { $code = 0 }
    else {
        $code = 1
        $msg = $_.Exception.Message
        try {
            $acts = @((New-AutoAction 'open' 'Open log' $log))
            if ($snapshot -and $step -in @('install', 'health')) { $acts += (New-AutoAction 'rollback' 'Roll back' $snapshot) }
            $body = ("The update pipeline stopped at **{0}** for {1}.`n`n{2}`n`nLast lines of the log:`n{3}" -f $step, $sha7, $msg, (Format-LogBlock (Get-LogTail $log 25)))
            [void](Write-AutoReport -Kind 'problem' -Title ("Update {0} stopped at {1}" -f $sha7, $step) -Body $body -Commit $sha -Version $version -Source $src -Actions $acts)
            if ($sha) { Write-JsonAtomic (Join-Path $root 'failed.json') ([ordered]@{ commit = $sha; step = $step; at = (Get-IsoNow); error = $msg }) }
            Write-AutoStatus -State 'failed' -Task ("{0} failed at {1}" -f $sha7, $step)
        } catch { }
        # If the main Omnex was closed for the install and is not back, start it so the Inbox (and Rollback) work.
        if ($step -eq 'install' -and (Test-Path -LiteralPath $mainExe) -and @(Get-ExeProcesses $mainExe).Count -eq 0) {
            try { [void](Start-ViaWmi -CommandLine ('"{0}"' -f $mainExe) -WorkDir $AppDir) } catch { }
        }
        Write-Error $msg -ErrorAction Continue
    }
} finally {
    Stop-LiveCopy
    if ($cargoHeld) { Exit-DirLock $CargoLock }
    if ($wt) { try { Remove-BuildWorktree -Repo $RepoPath -Path $wt -Log $log } catch { Add-AutoChangelog $src "Could not remove the worktree ${wt}: $($_.Exception.Message)" } }
    if ($lockHeld) { Exit-DirLock $pipelineLock }
}
exit $code
