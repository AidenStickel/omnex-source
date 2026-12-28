# Shared helpers for the Omnex autonomy scripts in scripts/auto (spec: docs/superpowers/specs/2026-12-28-autonomy-scripts.md).
# Deterministic PowerShell 5.1 code. No AI calls, no downloads, no network access.
# Dot-source it:  . (Join-Path $PSScriptRoot 'lib\auto-common.ps1')
# Keep this file ASCII only: Windows PowerShell 5.1 reads BOM-less files with the ANSI code page.

$script:Utf8NoBom = New-Object System.Text.UTF8Encoding $false
$script:StopToken = 'OMNEX_AUTO_STOP'
$script:ReportKinds = @('change', 'approval', 'problem', 'install', 'backup', 'handoff', 'info')
$script:ActionIds = @('approve', 'decline', 'rollback', 'open')
$script:BackupReasons = @('pre-install', 'daily', 'manual', 'pre-rollback')
# <YYYY-MM-DD_HHMM>_<version>_<reason>, with an optional -N when two snapshots land in the same minute.
$script:SnapshotPattern = '^\d{4}-\d{2}-\d{2}_\d{4}_[0-9A-Za-z.+-]+_(pre-install|daily|manual|pre-rollback)(-\d+)?$'
# Golden baselines (baseline-omnex.ps1): never matched by the keep-newest rotation, so never pruned; rollback accepts them.
$script:BaselinePattern = '^\d{4}-\d{2}-\d{2}_\d{4}_[0-9A-Za-z.+-]+_baseline$'
# The same flags the app passes to WebView2 (src-tauri/tauri.conf.json additionalBrowserArgs). The env var replaces them,
# so a test copy repeats them next to the CDP port.
$script:WebViewFlags = '--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --autoplay-policy=no-user-gesture-required'

# ---------- paths ----------

function Get-AutoRoot {
    $r = $env:OMNEX_AUTO_ROOT
    if ([string]::IsNullOrWhiteSpace($r)) { $r = 'G:\OmnexWork\auto' }
    foreach ($d in @($r, (Join-Path $r 'reports'), (Join-Path $r 'logs'))) {
        if (-not (Test-Path -LiteralPath $d)) { New-Item -ItemType Directory -Path $d -Force | Out-Null }
    }
    return [IO.Path]::GetFullPath($r)
}

function Get-BackupRoot([string]$Override) {
    $r = $Override
    if ([string]::IsNullOrWhiteSpace($r)) { $r = $env:OMNEX_BACKUP_ROOT }
    if ([string]::IsNullOrWhiteSpace($r)) { $r = 'G:\OmnexBackups' }
    if (-not (Test-Path -LiteralPath $r)) { New-Item -ItemType Directory -Path $r -Force | Out-Null }
    return [IO.Path]::GetFullPath($r)
}

function Get-DefaultAppDir {
    if (-not [string]::IsNullOrWhiteSpace($env:OMNEX_APP_DIR)) { return $env:OMNEX_APP_DIR }
    return 'N:\Omnex'
}

function Get-DefaultDataDir {
    if (-not [string]::IsNullOrWhiteSpace($env:OMNEX_MAIN_DATA_DIR)) { return $env:OMNEX_MAIN_DATA_DIR }
    return (Join-Path ([Environment]::GetFolderPath('ApplicationData')) 'com.omnex.app')
}

function Get-RepoRoot {
    # scripts/auto/lib -> repo root
    return [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\..'))
}

# True when $Child is $Parent itself or lies inside it (case-insensitive, after normalizing).
function Test-PathInside([string]$Child, [string]$Parent) {
    if ([string]::IsNullOrWhiteSpace($Child) -or [string]::IsNullOrWhiteSpace($Parent)) { return $false }
    $c = [IO.Path]::GetFullPath($Child).TrimEnd('\').ToLowerInvariant()
    $p = [IO.Path]::GetFullPath($Parent).TrimEnd('\').ToLowerInvariant()
    return ($c -eq $p) -or $c.StartsWith($p + '\')
}

# Deletes a folder only when it lies strictly inside $Under (never $Under itself, never a drive root).
function Remove-SafeDir([string]$Path, [string]$Under) {
    if (-not (Test-Path -LiteralPath $Path)) { return }
    $full = [IO.Path]::GetFullPath($Path).TrimEnd('\')
    $root = [IO.Path]::GetFullPath($Under).TrimEnd('\')
    if (-not (Test-PathInside $full $root) -or ($full.ToLowerInvariant() -eq $root.ToLowerInvariant())) {
        throw "Refusing to delete '$full': it is not inside '$root'."
    }
    if ($full.Length -le 3) { throw "Refusing to delete a drive root: $full" }
    Remove-Item -LiteralPath $full -Recurse -Force
}

# ---------- time ----------

function Get-IsoNow { return (Get-Date).ToString('yyyy-MM-ddTHH:mm:ss.fffzzz') }

# ---------- JSON files ----------

function Write-TextNoBom([string]$Path, [string]$Text) {
    $dir = Split-Path -Parent $Path
    if ($dir -and -not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    [IO.File]::WriteAllText($Path, $Text, $script:Utf8NoBom)
}

# Writes JSON atomically: a temp file in the same folder (ending .tmp), then a rename over the target.
# UTF-8 without a BOM, so serde_json and JSON.parse read it.
function Write-JsonAtomic([string]$Path, $Object) {
    $json = ConvertTo-Json -InputObject $Object -Depth 12
    $dir = Split-Path -Parent $Path
    if ($dir -and -not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    $tmp = '{0}.{1}.{2}.tmp' -f $Path, $PID, ([guid]::NewGuid().ToString('N').Substring(0, 8))
    [IO.File]::WriteAllText($tmp, $json, $script:Utf8NoBom)
    $done = $false
    for ($i = 0; $i -lt 20 -and -not $done; $i++) {
        try {
            if (Test-Path -LiteralPath $Path) { [IO.File]::Replace($tmp, $Path, [System.Management.Automation.Language.NullString]::Value) } else { [IO.File]::Move($tmp, $Path) }
            $done = $true
        } catch {
            Start-Sleep -Milliseconds 150
        }
    }
    if (-not $done) {
        Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue
        throw "Could not write $Path"
    }
}

function Read-JsonFile([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path)) { return $null }
    try { return (Get-Content -LiteralPath $Path -Raw -Encoding UTF8 | ConvertFrom-Json) } catch { return $null }
}

# ---------- change log, status, reports ----------

function Add-AutoChangelog([string]$Source, [string]$Message) {
    $root = Get-AutoRoot
    $path = Join-Path $root 'changelog.md'
    if (-not (Test-Path -LiteralPath $path)) {
        Write-TextNoBom $path "# Omnex autonomy change log`r`n`r`nOne line per event, newest last. Written by scripts/auto (no AI).`r`n`r`n"
    }
    $line = '- {0} | {1} | {2}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Source, ($Message -replace "[`r`n]+", ' ')
    for ($i = 0; $i -lt 20; $i++) {
        try { [IO.File]::AppendAllText($path, $line + "`r`n", $script:Utf8NoBom); return } catch { Start-Sleep -Milliseconds 100 }
    }
}

# status.json: { state, task?, since, usageWeeklyPct?, next? }. usageWeeklyPct is kept from the old file when not given,
# and "since" stays the same while state and task do not change.
function Write-AutoStatus {
    param([string]$State, [string]$Task, [string]$Next, [Nullable[double]]$UsageWeeklyPct = $null)
    $path = Join-Path (Get-AutoRoot) 'status.json'
    $old = Read-JsonFile $path
    $since = Get-IsoNow
    if ($old -and $old.state -eq $State -and "$($old.task)" -eq "$Task" -and $old.since) { $since = [string]$old.since }
    $s = [ordered]@{ state = $State }
    if ($Task) { $s.task = $Task }
    $s.since = $since
    if ($null -ne $UsageWeeklyPct) { $s.usageWeeklyPct = [double]$UsageWeeklyPct }
    elseif ($old -and ($old.PSObject.Properties.Name -contains 'usageWeeklyPct') -and $null -ne $old.usageWeeklyPct) { $s.usageWeeklyPct = [double]$old.usageWeeklyPct }
    if ($Next) { $s.next = $Next }
    Write-JsonAtomic $path $s
}

function New-AutoAction([string]$Id, [string]$Label, [string]$Arg) {
    if ($script:ActionIds -notcontains $Id) { throw "Unknown action id '$Id'" }
    $a = [ordered]@{ id = $Id; label = $Label }
    if ($Arg) { $a.arg = $Arg }
    return $a
}

# One report = one JSON file in <root>\reports, picked up by the Omnex Inbox. Returns the id.
function Write-AutoReport {
    param(
        [Parameter(Mandatory = $true)][string]$Kind,
        [Parameter(Mandatory = $true)][string]$Title,
        [string]$Body = '',
        [string]$Commit,
        [string]$Version,
        [object[]]$Actions,
        [string]$Source = 'auto'
    )
    if ($script:ReportKinds -notcontains $Kind) { throw "Unknown report kind '$Kind'" }
    $root = Get-AutoRoot
    $id = '{0}-{1}-{2}' -f (Get-Date -Format 'yyyyMMdd-HHmmss'), $Kind, ([guid]::NewGuid().ToString('N').Substring(0, 6))
    $r = [ordered]@{ id = $id; at = (Get-IsoNow); kind = $Kind; title = $Title; body = $Body }
    if ($Commit) { $r.commit = $Commit }
    if ($Version) { $r.version = $Version }
    if ($Actions -and $Actions.Count -gt 0) {
        $list = @()
        foreach ($a in $Actions) {
            if ($script:ActionIds -notcontains [string]$a.id) { throw "Unknown action id '$($a.id)'" }
            $one = [ordered]@{ id = [string]$a.id; label = [string]$a.label }
            if ($a.arg) { $one.arg = [string]$a.arg }
            $list += , $one
        }
        $r.actions = $list
    }
    Write-JsonAtomic (Join-Path $root "reports\$id.json") $r
    Add-AutoChangelog $Source ("[{0}] {1}" -f $Kind, $Title)
    return $id
}

# ---------- STOP switch ----------

function Get-StopInfo {
    $p = Join-Path (Get-AutoRoot) 'STOP'
    if (-not (Test-Path -LiteralPath $p)) { return $null }
    $reason = 'stop'
    try {
        $raw = Get-Content -LiteralPath $p -Raw -Encoding UTF8 -ErrorAction Stop
        if ($raw) {
            $j = $null
            try { $j = $raw | ConvertFrom-Json } catch { $j = $null }
            if ($j -and $j.reason) { $reason = [string]$j.reason }
            elseif ($raw.Trim()) { $reason = ($raw.Trim() -split "`r?`n")[0] }
        }
    } catch { }
    return [pscustomobject]@{ reason = $reason; path = $p }
}

# Call before every step. When STOP exists it writes status "stopped" and throws the stop token, which each script's
# top level turns into a clean exit (code 0) after its cleanup ran.
function Assert-NotStopped([string]$Source, [string]$Step) {
    $s = Get-StopInfo
    if ($s) {
        Write-AutoStatus -State 'stopped' -Task $s.reason
        Add-AutoChangelog $Source ("STOP found before '{0}' (reason: {1}); exiting" -f $Step, $s.reason)
        throw $script:StopToken
    }
}

function Test-IsStopError($ErrorRecord) {
    return ($ErrorRecord -and $ErrorRecord.Exception -and $ErrorRecord.Exception.Message -eq $script:StopToken)
}

# ---------- Win32: idle time, windows, full screen ----------

function Initialize-AutoNative {
    if (([System.Management.Automation.PSTypeName]'OmnexAuto.Native').Type) { return }
    Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
namespace OmnexAuto {
  public class WinInfo { public IntPtr Handle; public uint Pid; public string Title; public string ClassName; public bool Visible; }
  public static class Native {
    [StructLayout(LayoutKind.Sequential)] struct LASTINPUTINFO { public uint cbSize; public uint dwTime; }
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] struct MONITORINFO { public int cbSize; public RECT rcMonitor; public RECT rcWork; public uint dwFlags; }
    delegate bool EnumProc(IntPtr h, IntPtr l);
    [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LASTINPUTINFO p);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr l);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint flags);
    [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m, ref MONITORINFO mi);
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
    [DllImport("shell32.dll")] static extern int SHQueryUserNotificationState(out int state);
    [DllImport("kernel32.dll")] static extern uint GetTickCount();

    public static double IdleSeconds() {
      LASTINPUTINFO i = new LASTINPUTINFO(); i.cbSize = (uint)Marshal.SizeOf(i);
      if (!GetLastInputInfo(ref i)) return 0;
      return unchecked(GetTickCount() - i.dwTime) / 1000.0;
    }
    public static List<WinInfo> Windows(uint pidFilter) {
      var list = new List<WinInfo>();
      EnumWindows((h, l) => {
        uint pid; GetWindowThreadProcessId(h, out pid);
        if (pidFilter != 0 && pid != pidFilter) return true;
        var t = new StringBuilder(512); GetWindowText(h, t, 512);
        var c = new StringBuilder(256); GetClassName(h, c, 256);
        list.Add(new WinInfo { Handle = h, Pid = pid, Title = t.ToString(), ClassName = c.ToString(), Visible = IsWindowVisible(h) });
        return true;
      }, IntPtr.Zero);
      return list;
    }
    // 2 = busy (full-screen app), 3 = Direct3D full screen, 4 = presentation mode. -1 = unknown.
    public static int NotificationState() { int s; return SHQueryUserNotificationState(out s) == 0 ? s : -1; }
    // True when the foreground window covers its whole monitor and is not the desktop or the shell.
    public static bool ForegroundCoversMonitor(out string cls, out uint pid) {
      cls = ""; pid = 0;
      IntPtr h = GetForegroundWindow(); if (h == IntPtr.Zero) return false;
      GetWindowThreadProcessId(h, out pid);
      var c = new StringBuilder(256); GetClassName(h, c, 256); cls = c.ToString();
      if (cls == "Progman" || cls == "WorkerW" || cls == "Shell_TrayWnd" || cls == "Shell_SecondaryTrayWnd") return false;
      RECT r; if (!GetWindowRect(h, out r)) return false;
      IntPtr m = MonitorFromWindow(h, 2);
      MONITORINFO mi = new MONITORINFO(); mi.cbSize = Marshal.SizeOf(mi);
      if (!GetMonitorInfo(m, ref mi)) return false;
      return r.Left <= mi.rcMonitor.Left && r.Top <= mi.rcMonitor.Top && r.Right >= mi.rcMonitor.Right && r.Bottom >= mi.rcMonitor.Bottom;
    }
  }
}
'@
}

function Get-IdleMinutes {
    Initialize-AutoNative
    return [math]::Round([OmnexAuto.Native]::IdleSeconds() / 60.0, 2)
}

function Get-FullscreenInfo {
    Initialize-AutoNative
    $state = [OmnexAuto.Native]::NotificationState()
    $cls = ''
    $fpid = [uint32]0
    $covers = [OmnexAuto.Native]::ForegroundCoversMonitor([ref]$cls, [ref]$fpid)
    $name = ''
    if ($fpid -ne 0) { try { $name = (Get-Process -Id $fpid -ErrorAction Stop).ProcessName } catch { $name = '' } }
    $busy = ($state -eq 2) -or ($state -eq 3) -or ($state -eq 4)
    # Claude, Omnex and the desktop being in front (maximized) is not a game or a presentation: don't block installs (2026-12-28).
    if ($name -in @('claude', 'omnex', 'explorer', 'ShellExperienceHost', 'SearchHost')) { $busy = $false; $covers = $false }
    return [pscustomobject]@{ fullscreen = ($busy -or $covers); notificationState = $state; foregroundClass = $cls; foregroundProcess = $name }
}

# Pure decision, so the tests can feed it numbers. Install when:
#   - no full-screen app, and
#   - idle >= AwayMinutes, or the hour is in [NightStart, NightEnd) and idle >= NightIdleMinutes
#     (owner answer 11: never while using Omnex, so a few idle minutes are required at night too).
function Test-InstallWindow {
    param([double]$IdleMinutes, [int]$Hour, [bool]$Fullscreen, [double]$AwayMinutes = 20, [int]$NightStart = 3, [int]$NightEnd = 6, [double]$NightIdleMinutes = 5)
    if ($Fullscreen) { return [pscustomobject]@{ ok = $false; why = 'a full-screen app is open' } }
    if ($IdleMinutes -ge $AwayMinutes) { return [pscustomobject]@{ ok = $true; why = ('away for {0:N0} min' -f $IdleMinutes) } }
    if ($Hour -ge $NightStart -and $Hour -lt $NightEnd -and $IdleMinutes -ge $NightIdleMinutes) {
        return [pscustomobject]@{ ok = $true; why = ('night window ({0}:00-{1}:00), idle {2:N0} min' -f $NightStart, $NightEnd, $IdleMinutes) }
    }
    return [pscustomobject]@{ ok = $false; why = ('in use (idle {0:N1} min)' -f $IdleMinutes) }
}

# ---------- processes ----------

function Get-ExeProcesses([string]$ExePath) {
    if ([string]::IsNullOrWhiteSpace($ExePath)) { return @() }
    $full = [IO.Path]::GetFullPath($ExePath)
    $leaf = (Split-Path -Leaf $full) -replace "'", "''"
    $all = @(Get-CimInstance -ClassName Win32_Process -Filter "Name='$leaf'" -ErrorAction SilentlyContinue)
    return @($all | Where-Object { $_.ExecutablePath -and [string]::Equals([IO.Path]::GetFullPath($_.ExecutablePath), $full, [StringComparison]::OrdinalIgnoreCase) })
}

function Get-ProcessWindows([uint32]$ProcessId) {
    Initialize-AutoNative
    return @([OmnexAuto.Native]::Windows($ProcessId))
}

# Closes every process started from $ExePath: an optional quit request file (for the main copy), then WM_CLOSE to its
# top-level windows, then a kill after the timeout. Only processes whose ExecutablePath equals $ExePath are touched.
function Close-ExeGracefully {
    param([string]$ExePath, [int]$TimeoutSec = 30, [string]$Source = 'auto', [switch]$QuitRequest)
    $procs = @(Get-ExeProcesses $ExePath)
    if ($procs.Count -eq 0) { return 'not-running' }
    $root = Get-AutoRoot
    $qr = Join-Path $root 'quit-request.json'
    if ($QuitRequest) {
        Write-JsonAtomic $qr ([ordered]@{ at = (Get-IsoNow); target = 'main'; reason = $Source })
        $until = (Get-Date).AddSeconds([math]::Min(10, $TimeoutSec))
        while ((Get-Date) -lt $until -and @(Get-ExeProcesses $ExePath).Count -gt 0) { Start-Sleep -Milliseconds 500 }
    }
    $WM_CLOSE = 0x0010
    foreach ($p in @(Get-ExeProcesses $ExePath)) {
        foreach ($w in (Get-ProcessWindows ([uint32]$p.ProcessId))) {
            if ($w.ClassName -notmatch '^(IME|MSCTFIME UI)$') { [void][OmnexAuto.Native]::PostMessage($w.Handle, $WM_CLOSE, [IntPtr]::Zero, [IntPtr]::Zero) }
        }
    }
    $until = (Get-Date).AddSeconds($TimeoutSec)
    while ((Get-Date) -lt $until -and @(Get-ExeProcesses $ExePath).Count -gt 0) { Start-Sleep -Milliseconds 500 }
    if ($QuitRequest) { Remove-Item -LiteralPath $qr -Force -ErrorAction SilentlyContinue }
    $left = @(Get-ExeProcesses $ExePath)
    if ($left.Count -eq 0) { return 'closed' }
    foreach ($p in $left) {
        # Re-checked by path right before the kill.
        $again = @(Get-ExeProcesses $ExePath | Where-Object { $_.ProcessId -eq $p.ProcessId })
        if ($again.Count -gt 0) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
    }
    Start-Sleep -Seconds 2
    if (@(Get-ExeProcesses $ExePath).Count -eq 0) { return 'killed' }
    throw "Could not close $ExePath"
}

# Starts a program through WMI Win32_Process.Create, so it runs in the real user environment (Start-Process from a
# sandboxed shell can see a stale virtual AppData). Returns the new process id.
function Start-ViaWmi {
    param([string]$CommandLine, [string]$WorkDir, [switch]$Hidden)
    $args2 = @{ CommandLine = $CommandLine }
    if ($WorkDir) { $args2.CurrentDirectory = $WorkDir }
    if ($Hidden) {
        $startup = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16]0 }
        $args2.ProcessStartupInformation = $startup
    }
    $r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments $args2
    if ($r.ReturnValue -ne 0) { throw "Win32_Process.Create failed with code $($r.ReturnValue): $CommandLine" }
    return [int]$r.ProcessId
}

# Starts a test copy of Omnex (live check or Lab): its own data folder, its own WebView2 folder and a CDP port.
# A small .cmd sets the environment and starts the exe, and WMI starts that .cmd hidden.
function Start-TestCopy {
    param([string]$ExePath, [string]$DataDir, [string]$WebViewDir, [int]$CdpPort, [string]$Label, [string]$LauncherPath)
    foreach ($d in @($DataDir, $WebViewDir)) { if (-not (Test-Path -LiteralPath $d)) { New-Item -ItemType Directory -Path $d -Force | Out-Null } }
    foreach ($v in @($ExePath, $DataDir, $WebViewDir)) { if ($v -match '[%"&|<>^]') { throw "Unsafe character in path: $v" } }
    $lines = @(
        '@echo off',
        ('set "OMNEX_DATA_DIR={0}"' -f $DataDir),
        ('set "WEBVIEW2_USER_DATA_FOLDER={0}"' -f $WebViewDir),
        ('set "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port={0} {1}"' -f $CdpPort, $script:WebViewFlags),
        'set "OMNEX_NO_KEY_SEED=1"',
        ('set "OMNEX_AUTO_COPY={0}"' -f $Label),
        'set "OMNEX_TEST_SYNC="',
        'set "TAURI_SIGNING_PRIVATE_KEY="',
        'set "TAURI_SIGNING_PRIVATE_KEY_PASSWORD="',
        ('start "" "{0}"' -f $ExePath)
    )
    Write-TextNoBom $LauncherPath (($lines -join "`r`n") + "`r`n")
    [void](Start-ViaWmi -CommandLine ('cmd.exe /d /c "{0}"' -f $LauncherPath) -WorkDir (Split-Path -Parent $ExePath) -Hidden)
}

function Test-PortListening([int]$Port) {
    try { return (@(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction Stop).Count -gt 0) } catch { return $false }
}

# Runs a command line through cmd.exe with stdout+stderr going to a log file (no PowerShell stderr wrapping).
# Returns the exit code, or -1 on timeout (the process tree is killed).
function Invoke-Logged {
    param([string]$CommandLine, [string]$WorkDir, [string]$LogPath, [hashtable]$EnvVars, [int]$TimeoutMin = 60)
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = 'cmd.exe'
    $psi.Arguments = '/d /s /c "{0} >> "{1}" 2>&1"' -f $CommandLine, $LogPath
    $psi.WorkingDirectory = $WorkDir
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    if ($EnvVars) { foreach ($k in $EnvVars.Keys) { $psi.EnvironmentVariables[$k] = [string]$EnvVars[$k] } }
    foreach ($k in @('TAURI_SIGNING_PRIVATE_KEY', 'TAURI_SIGNING_PRIVATE_KEY_PASSWORD', 'TAURI_PRIVATE_KEY', 'TAURI_KEY_PASSWORD')) {
        if ($psi.EnvironmentVariables.ContainsKey($k)) { $psi.EnvironmentVariables.Remove($k) }
    }
    [IO.File]::AppendAllText($LogPath, ("`r`n### {0}  {1}`r`n" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $CommandLine), $script:Utf8NoBom)
    $p = [Diagnostics.Process]::Start($psi)
    if (-not $p.WaitForExit($TimeoutMin * 60 * 1000)) {
        & taskkill.exe /T /F /PID $p.Id | Out-Null
        return -1
    }
    return $p.ExitCode
}

# Reads the tail of a log for a report body.
function Get-LogTail([string]$Path, [int]$Lines = 30) {
    if (-not (Test-Path -LiteralPath $Path)) { return '' }
    return ((Get-Content -LiteralPath $Path -Tail $Lines -Encoding UTF8) -join "`n")
}

# A Markdown code block. Built from a literal so no escape sequence can end up on the fence line.
function Format-LogBlock([string]$Text) {
    $fence = '```'
    return ($fence + "`n" + $Text + "`n" + $fence)
}

# ---------- mutex folders ----------

# Programs that run while someone really holds the cargo lock (tests, clippy, the installer build).
$script:BuildProcesses = @('cargo', 'rustc', 'clippy-driver', 'cargo-clippy', 'cargo-tauri', 'rustdoc', 'link', 'lld-link', 'makensis', 'candle', 'light')

# Tracks how long a lock has gone without any build program running.
function New-LockWatch { return @{ stamp = $null; since = $null } }

# True when the same lock ($Stamp) stayed idle for $QuietMin minutes. A new holder or a running build starts over.
function Test-LockAbandoned {
    param([hashtable]$Watch, $Stamp, [bool]$Busy, [datetime]$Now, [double]$QuietMin)
    if ($Busy) { $Watch.stamp = $Stamp; $Watch.since = $null; return $false }
    if ($null -eq $Watch.since -or $Watch.stamp -ne $Stamp) { $Watch.stamp = $Stamp; $Watch.since = $Now; return $false }
    return (($Now - $Watch.since).TotalMinutes -ge $QuietMin)
}

function Get-DirStamp([string]$Path) {
    try { return (Get-Item -LiteralPath $Path -Force -ErrorAction Stop).LastWriteTimeUtc.Ticks } catch { return $null }
}

function Test-ProgramRunning([string[]]$Names) {
    return (@(Get-Process -Name $Names -ErrorAction SilentlyContinue).Count -gt 0)
}

# mkdir as a mutex (the shared cargo lock is G:\OmnexWork\cargo-lock). Re-checks STOP while waiting.
# The lock is an empty folder, so it cannot say who holds it. With -StaleQuietMin, a lock left by a killed run is taken
# over once none of -BusyProcesses ran for that many minutes in a row. Without it, a held lock is only waited for.
function Enter-DirLock {
    param([string]$Path, [double]$TimeoutMin = 180, [string]$Source = 'auto', [int]$PollSec = 10,
        [double]$StaleQuietMin = 0, [string[]]$BusyProcesses = $script:BuildProcesses)
    $until = (Get-Date).AddMinutes($TimeoutMin)
    $watch = New-LockWatch
    while ($true) {
        try {
            # Left empty, like the builders' own 'mkdir G:/OmnexWork/cargo-lock' (their 'rmdir' needs an empty folder).
            New-Item -ItemType Directory -Path $Path -ErrorAction Stop | Out-Null
            return $true
        } catch {
            if ((Get-Date) -gt $until) { return $false }
            Assert-NotStopped $Source ('waiting for ' + $Path)
            if ($StaleQuietMin -gt 0) {
                $stamp = Get-DirStamp $Path
                if ($stamp -and (Test-LockAbandoned -Watch $watch -Stamp $stamp -Busy (Test-ProgramRunning $BusyProcesses) -Now (Get-Date) -QuietMin $StaleQuietMin)) {
                    # Directory.Delete without recursion refuses a folder with files in it, so nothing else can be lost.
                    $removed = $false
                    if ((Get-DirStamp $Path) -eq $stamp) { try { [IO.Directory]::Delete($Path, $false); $removed = $true } catch { } }
                    $watch = New-LockWatch
                    if ($removed) {
                        Add-AutoChangelog $Source ("Removed an abandoned lock {0} (nothing was building for {1} min)" -f $Path, $StaleQuietMin)
                        continue
                    }
                }
            }
            Start-Sleep -Seconds $PollSec
        }
    }
}

function Exit-DirLock([string]$Path) {
    if (Test-Path -LiteralPath $Path) {
        Remove-Item -LiteralPath (Join-Path $Path 'owner.txt') -Force -ErrorAction SilentlyContinue
        Remove-Item -LiteralPath $Path -Force -ErrorAction SilentlyContinue
    }
}

# ---------- versions ----------

function Get-ExeVersion([string]$ExePath) {
    if (-not (Test-Path -LiteralPath $ExePath)) { return 'unknown' }
    $v = (Get-Item -LiteralPath $ExePath).VersionInfo.ProductVersion
    if ([string]::IsNullOrWhiteSpace($v)) { $v = (Get-Item -LiteralPath $ExePath).VersionInfo.FileVersion }
    if ([string]::IsNullOrWhiteSpace($v)) { return 'unknown' }
    return (($v.Trim()) -replace '[^0-9A-Za-z.+-]', '')
}

function Get-InstalledInfo { return (Read-JsonFile (Join-Path (Get-AutoRoot) 'installed.json')) }
