<#
.SYNOPSIS
  Start Omnex Lab: the newest "auto" build in its own data folder, then run the Lab scenario suite. Only when the
  owner starts it (owner answer 7).

.DESCRIPTION
  1. Picks the newest staged build in <auto>\builds (made by update-pipeline.ps1) and copies it to <auto>\lab\bin.
  2. Lab data starts empty (<auto>\lab\data, own WebView2 folder <auto>\lab\webview). Only non-secret settings are
     copied from the main data (sqlite-tool.mjs settings: no keys, tokens, accounts, sync, paths, mic or start-up
     switches), and the app is asked not to copy API keys into its credential store (OMNEX_NO_KEY_SEED=1).
  3. Starts it on CDP port 9346 and writes <auto>\lab\running.json.
  4. Runs scripts/auto/scenarios/lab-scenarios.json (every hub, typed voice commands, an Argus line rendered to a
     file only, the camera page) and reports the results. Lab keeps running until lab-stop.ps1 (or -StopAfter).
  Deterministic; no AI calls; no downloads.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\auto\lab-start.ps1
#>
param(
    [switch]$KeepData,
    [switch]$StopAfter,
    [int]$Port = 9346,
    [string]$MainDataDir,
    [string]$Scenario
)
. (Join-Path $PSScriptRoot 'lib\auto-common.ps1')
. (Join-Path $PSScriptRoot 'lib\pipeline-lib.ps1')
$ErrorActionPreference = 'Stop'
$src = 'lab'
$code = 0
$root = Get-AutoRoot
$lab = Join-Path $root 'lab'
$running = Join-Path $lab 'running.json'
$bin = Join-Path $lab 'bin'
$labExe = Join-Path $bin 'omnex.exe'
if (-not $MainDataDir) { $MainDataDir = Get-DefaultDataDir }
if (-not $Scenario) { $Scenario = Join-Path $PSScriptRoot 'scenarios\lab-scenarios.json' }

function Write-Running([hashtable]$Extra) {
    $cur = [ordered]@{}
    $old = Read-JsonFile $running
    if ($old) { foreach ($p in $old.PSObject.Properties) { $cur[$p.Name] = $p.Value } }
    foreach ($k in $Extra.Keys) { $cur[$k] = $Extra[$k] }
    $cur['updatedAt'] = Get-IsoNow
    Write-JsonAtomic $running $cur
}

try {
    Assert-NotStopped $src 'start'
    if (-not (Test-Path -LiteralPath $lab)) { New-Item -ItemType Directory -Path $lab -Force | Out-Null }
    if ((Test-Path -LiteralPath $running) -and @(Get-ExeProcesses $labExe).Count -gt 0) {
        Write-Output 'Omnex Lab is already running.'
        exit 0
    }
    $build = Get-NewestBuild (Join-Path $root 'builds')
    if (-not $build) {
        [void](Write-AutoReport -Kind 'problem' -Title 'Omnex Lab has no build yet' -Body 'The update pipeline has not staged a build in `builds\` yet. Lab runs the newest one once it exists.' -Source $src)
        exit 1
    }

    Write-AutoStatus -State 'lab-starting' -Task ("Lab {0}" -f $build.commit.Substring(0, 7))
    Add-AutoChangelog $src ("Lab starting with build {0}" -f $build.commit.Substring(0, 7))
    if (@(Get-ExeProcesses $labExe).Count -gt 0) { [void](Close-ExeGracefully -ExePath $labExe -TimeoutSec 10 -Source $src) }
    if (Test-Path -LiteralPath $bin) { Remove-SafeDir $bin $lab }
    New-Item -ItemType Directory -Path $bin -Force | Out-Null
    Copy-Item -LiteralPath (Join-Path $build.dir 'omnex.exe') -Destination $bin
    if (Test-Path -LiteralPath (Join-Path $build.dir 'extension')) { Copy-Item -LiteralPath (Join-Path $build.dir 'extension') -Destination $bin -Recurse }

    $data = Join-Path $lab 'data'
    $web = Join-Path $lab 'webview'
    if (-not $KeepData) { foreach ($d in @($data, $web)) { if (Test-Path -LiteralPath $d) { Remove-SafeDir $d $lab } } }
    $seed = Join-Path $lab 'seed-settings.json'
    $seedOut = & node.exe (Join-Path $PSScriptRoot 'sqlite-tool.mjs') settings (Join-Path $MainDataDir 'omnex.db') $seed
    if ($LASTEXITCODE -ne 0) { throw "Could not read the non-secret settings: $seedOut" }

    if (Test-PortListening $Port) { throw "Port $Port is already in use." }
    Start-TestCopy -ExePath $labExe -DataDir $data -WebViewDir $web -CdpPort $Port -Label 'lab' -LauncherPath (Join-Path $lab 'lab-launch.cmd')
    $procId = 0
    for ($i = 0; $i -lt 30 -and $procId -eq 0; $i++) {
        Start-Sleep -Seconds 1
        $p = @(Get-ExeProcesses $labExe)
        if ($p.Count -gt 0) { $procId = [int]$p[0].ProcessId }
    }
    if ($procId -eq 0) { throw 'Omnex Lab did not start.' }
    Write-Running @{ state = 'scenarios'; pid = $procId; exe = $labExe; commit = [string]$build.commit; version = [string]$build.version; startedAt = (Get-IsoNow); cdpPort = $Port; dataDir = $data }
    Write-AutoStatus -State 'lab-running' -Task ("Lab scenarios {0}" -f $build.commit.Substring(0, 7))

    $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
    $resDir = Join-Path $lab 'results'
    $resFile = Join-Path $resDir "$stamp.json"
    $files = Join-Path $resDir $stamp
    $log = Join-Path $root "logs\lab-$stamp.log"
    $rc = Invoke-Logged -CommandLine ('node "{0}" --port {1} --scenario "{2}" --out "{3}" --seed "{4}" --files "{5}"' -f (Join-Path $PSScriptRoot 'cdp-check.mjs'), $Port, $Scenario, $resFile, $seed, $files) -WorkDir $PSScriptRoot -LogPath $log -TimeoutMin 20
    $res = Read-JsonFile $resFile
    $steps = @()
    if ($res -and $res.steps) { $steps = @($res.steps) }
    $passed = @($steps | Where-Object { $_.ok }).Count
    $hardFail = @($steps | Where-Object { -not $_.ok -and -not $_.soft })
    $softFail = @($steps | Where-Object { -not $_.ok -and $_.soft })
    $rows = @('| Step | Result | Detail |', '|---|---|---|')
    foreach ($s in $steps) {
        $r = 'pass'; if (-not $s.ok) { if ($s.soft) { $r = 'warn' } else { $r = 'FAIL' } }
        $rows += ('| {0} | {1} | {2} |' -f $s.name, $r, (([string]$s.detail) -replace '\|', '/' -replace "[`r`n]+", ' '))
    }
    if ($res -and $res.error) { $rows += ('| (could not run) | FAIL | {0} |' -f $res.error) }
    $summary = '{0} of {1} steps passed, {2} failed, {3} warnings.' -f $passed, $steps.Count, $hardFail.Count, $softFail.Count
    $kind = 'info'
    if ($rc -ne 0 -or $hardFail.Count -gt 0 -or -not $res -or -not $res.ok) { $kind = 'problem' }
    $body = (@("Omnex Lab ran build **$($build.commit.Substring(0, 7))** ($($build.version)). $summary", '') + $rows + @('', "Results: ``$resFile``")) -join "`n"
    [void](Write-AutoReport -Kind $kind -Title ("Omnex Lab: {0}" -f $summary) -Body $body -Commit ([string]$build.commit) -Version ([string]$build.version) -Source $src `
            -Actions @((New-AutoAction 'open' 'Open results' $resDir)))
    Write-Running @{ state = 'running'; lastResults = $resFile; passed = $passed; failed = $hardFail.Count }

    if ($StopAfter) {
        & (Join-Path $PSScriptRoot 'lab-stop.ps1') | Out-Null
    } else {
        Write-AutoStatus -State 'lab-running' -Task ("Lab running {0}" -f $build.commit.Substring(0, 7))
    }
    if ($kind -eq 'problem') { $code = 1 }
} catch {
    if (Test-IsStopError $_) {
        # STOP means stop all work: Lab closes too.
        $code = 0
        if (@(Get-ExeProcesses $labExe).Count -gt 0) { & (Join-Path $PSScriptRoot 'lab-stop.ps1') | Out-Null }
    } else {
        $code = 1
        $msg = $_.Exception.Message
        try {
            [void](Write-AutoReport -Kind 'problem' -Title 'Omnex Lab could not start' -Body ("``{0}``" -f $msg) -Source $src)
            Write-AutoStatus -State 'failed' -Task ("lab: $msg")
        } catch { }
        if (@(Get-ExeProcesses $labExe).Count -gt 0) { try { [void](Close-ExeGracefully -ExePath $labExe -TimeoutSec 10 -Source $src) } catch { } }
        Remove-Item -LiteralPath $running -Force -ErrorAction SilentlyContinue
        Write-Error $msg -ErrorAction Continue
    }
}
exit $code
