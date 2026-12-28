# Self-check for the process helpers: Start-TestCopy (WMI + launcher .cmd), Get-ExeProcesses (exact path match) and
# Close-ExeGracefully. A copy of node.exe named omnex-fake.exe stands in for Omnex, so no real Omnex is touched.
. (Join-Path $PSScriptRoot '_harness.ps1')
$root = New-TestRoot 'process'
. (Join-Path $script:AutoDir 'lib\auto-common.ps1')

$node = (Get-Command node.exe).Source
$fake = Join-Path $root 'bin\omnex-fake.exe'
New-Item -ItemType Directory -Path (Split-Path -Parent $fake) | Out-Null
Copy-Item -LiteralPath $node -Destination $fake
$other = Join-Path $root 'other\omnex-fake.exe'
New-Item -ItemType Directory -Path (Split-Path -Parent $other) | Out-Null
Copy-Item -LiteralPath $node -Destination $other

Assert-Equal (Close-ExeGracefully -ExePath $fake -TimeoutSec 2) 'not-running' 'nothing to close at first'
$launcher = Join-Path $root 'launch.cmd'
Start-TestCopy -ExePath $fake -DataDir (Join-Path $root 'data') -WebViewDir (Join-Path $root 'wv') -CdpPort 9397 -Label 'test' -LauncherPath $launcher
$text = Get-Content -LiteralPath $launcher -Raw
Assert-True ($text -like '*set "OMNEX_DATA_DIR=*\data"*') 'launcher sets OMNEX_DATA_DIR'
Assert-True ($text -like '*WEBVIEW2_USER_DATA_FOLDER=*\wv"*') 'launcher sets its own WebView2 folder'
Assert-True ($text -like '*--remote-debugging-port=9397 --disable-features=msWebOOUI*') 'launcher sets the CDP port and keeps the app flags'
Assert-True ($text -like '*OMNEX_NO_KEY_SEED=1*') 'launcher asks for no key copy'
Assert-True ($text -like '*OMNEX_AUTO_COPY=test*') 'launcher labels the copy'
$p = @()
for ($i = 0; $i -lt 20 -and $p.Count -eq 0; $i++) { Start-Sleep -Milliseconds 500; $p = @(Get-ExeProcesses $fake) }
Assert-Equal $p.Count 1 'the copy started through WMI and is found by its exact path'
Assert-Equal @(Get-ExeProcesses $other).Count 0 'the same file name in another folder does not match'
$r = Close-ExeGracefully -ExePath $fake -TimeoutSec 3
Assert-True ($r -eq 'closed' -or $r -eq 'killed') "closed ($r)"
Assert-Equal @(Get-ExeProcesses $fake).Count 0 'no process left'
Assert-True (-not (Test-Path -LiteralPath (Join-Path $env:OMNEX_AUTO_ROOT 'quit-request.json'))) 'no quit request left behind'
$bad = $false
try { Start-TestCopy -ExePath ($fake + '&calc') -DataDir (Join-Path $root 'data') -WebViewDir (Join-Path $root 'wv') -CdpPort 9397 -Label 'test' -LauncherPath $launcher } catch { $bad = $true }
Assert-True $bad 'a path with cmd special characters is refused'

Complete-Tests
