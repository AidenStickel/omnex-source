# Tiny test harness for the scripts/auto self-checks (Pester is not installed and nothing is downloaded).
# Every test file dot-sources this, calls New-TestRoot first, and ends with Complete-Tests.
# Everything happens in a temp folder: OMNEX_AUTO_ROOT and OMNEX_BACKUP_ROOT point inside it, fake app and data folders
# are made there, and no test closes Omnex, installs anything or registers a scheduled task.
$ErrorActionPreference = 'Stop'
$script:Pass = 0
$script:Fail = 0
$script:Failures = @()
$script:AutoDir = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))

function Assert-True($Cond, [string]$Msg) {
    if ($Cond) { $script:Pass++; Write-Host "  ok   $Msg" }
    else { $script:Fail++; $script:Failures += $Msg; Write-Host "  FAIL $Msg" -ForegroundColor Red }
}

function Assert-Equal($Actual, $Expected, [string]$Msg) {
    Assert-True ($Actual -eq $Expected) ("{0} (expected '{1}', got '{2}')" -f $Msg, $Expected, $Actual)
}

function New-TestRoot([string]$Name) {
    $base = $env:OMNEX_TEST_TMP
    if ([string]::IsNullOrWhiteSpace($base)) {
        if (Test-Path -LiteralPath 'G:\OmnexWork\tmp') { $base = 'G:\OmnexWork\tmp' } else { $base = $env:TEMP }
    }
    $r = Join-Path $base ('omnex-auto-test-{0}-{1}' -f $Name, [guid]::NewGuid().ToString('N').Substring(0, 8))
    New-Item -ItemType Directory -Path $r -Force | Out-Null
    $env:OMNEX_AUTO_ROOT = Join-Path $r 'auto'
    New-Item -ItemType Directory -Path $env:OMNEX_AUTO_ROOT -Force | Out-Null
    $env:OMNEX_BACKUP_ROOT = Join-Path $r 'backups'
    $env:OMNEX_CARGO_LOCK = Join-Path $r 'cargo-lock'
    $env:OMNEX_APP_DIR = Join-Path $r 'fake-app'
    $env:OMNEX_MAIN_DATA_DIR = Join-Path $r 'fake-data'
    $script:TestRoot = $r
    Write-Host "# $Name in $r"
    return $r
}

# A fake installed app and data folder. The exe is NOT named omnex.exe, so no real Omnex process can ever match it.
function New-FakeOmnex([string]$Root) {
    $app = Join-Path $Root 'fake-app'
    $data = Join-Path $Root 'fake-data'
    New-Item -ItemType Directory -Path $app, $data, (Join-Path $data 'notes'), (Join-Path $data 'search'), (Join-Path $data 'EBWebView\Default'), (Join-Path $data 'temp'), (Join-Path $data 'backups') -Force | Out-Null
    [IO.File]::WriteAllText((Join-Path $app 'omnex-test.exe'), 'fake exe v1')
    [IO.File]::WriteAllText((Join-Path $app 'uninstall.exe'), 'fake uninstaller')
    [IO.File]::WriteAllText((Join-Path $data 'notes\a.md'), 'note A')
    [IO.File]::WriteAllText((Join-Path $data 'notes\b.md'), 'note B')
    [IO.File]::WriteAllText((Join-Path $data 'search\index.bin'), ('x' * 300000))
    [IO.File]::WriteAllText((Join-Path $data 'EBWebView\Default\cache.bin'), 'cache')
    [IO.File]::WriteAllText((Join-Path $data 'temp\t.bin'), 'temp')
    [IO.File]::WriteAllText((Join-Path $data 'half.tmp'), 'tmp')
    [IO.File]::WriteAllText((Join-Path $data 'telemetry.json'), '{}')
    Invoke-Node "const {DatabaseSync}=require('node:sqlite'); for (const f of process.argv.slice(1)) { const d=new DatabaseSync(f); d.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS t (n INTEGER)'); d.close(); }" @((Join-Path $data 'omnex.db'), (Join-Path $data 'backups\old.db'))
    return [pscustomobject]@{ App = $app; Data = $data; Exe = (Join-Path $app 'omnex-test.exe') }
}

function Invoke-Node([string]$Code, [string[]]$NodeArgs) {
    $out = & node.exe -e $Code @NodeArgs
    if ($LASTEXITCODE -ne 0) { throw "node failed: $out" }
    return $out
}

# Runs a scripts/auto script in a child PowerShell (like the app or Task Scheduler would). Returns exit code + output.
function Invoke-AutoScript([string]$Script, [string[]]$ScriptArgs) {
    $path = Join-Path $script:AutoDir $Script
    $out = & powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File $path @ScriptArgs
    return [pscustomobject]@{ Code = $LASTEXITCODE; Out = (@($out) -join "`n") }
}

function Get-Reports([string]$Kind) {
    $dir = Join-Path $env:OMNEX_AUTO_ROOT 'reports'
    if (-not (Test-Path -LiteralPath $dir)) { return @() }
    $all = @(Get-ChildItem -LiteralPath $dir -Filter '*.json' | ForEach-Object { Get-Content -LiteralPath $_.FullName -Raw -Encoding UTF8 | ConvertFrom-Json })
    if ($Kind) { return @($all | Where-Object { $_.kind -eq $Kind }) }
    return $all
}

function Get-Status { return (Get-Content -LiteralPath (Join-Path $env:OMNEX_AUTO_ROOT 'status.json') -Raw -Encoding UTF8 | ConvertFrom-Json) }

function Complete-Tests {
    if ($script:TestRoot -and (Test-Path -LiteralPath $script:TestRoot) -and -not $env:OMNEX_TEST_KEEP) {
        # Child processes may hold a file for a moment after they exit.
        for ($i = 0; $i -lt 5 -and (Test-Path -LiteralPath $script:TestRoot); $i++) {
            Remove-Item -LiteralPath $script:TestRoot -Recurse -Force -ErrorAction SilentlyContinue
            if (Test-Path -LiteralPath $script:TestRoot) { Start-Sleep -Seconds 1 }
        }
    }
    Write-Host ("# {0} passed, {1} failed" -f $script:Pass, $script:Fail)
    if ($script:Fail -gt 0) { exit 1 }
    exit 0
}
