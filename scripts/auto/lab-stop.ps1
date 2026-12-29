<#
.SYNOPSIS
  Stop Omnex Lab (the automated test copy started by lab-start.ps1).

.DESCRIPTION
  Closes only the Lab exe (<auto>\lab\bin\omnex.exe): WM_CLOSE, then a kill after -TimeoutSec. Removes
  <auto>\lab\running.json and reports an "info" event. Always allowed, also while the STOP switch is on (the Stop
  button should call it too). Deterministic; no AI calls.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\auto\lab-stop.ps1
#>
param([int]$TimeoutSec = 15)
. (Join-Path $PSScriptRoot 'lib\auto-common.ps1')
$ErrorActionPreference = 'Stop'
$src = 'lab'
$root = Get-AutoRoot
$lab = Join-Path $root 'lab'
$running = Join-Path $lab 'running.json'
$labExe = Join-Path $lab 'bin\omnex.exe'
$info = Read-JsonFile $running
try {
    $result = Close-ExeGracefully -ExePath $labExe -TimeoutSec $TimeoutSec -Source $src
} catch {
    [void](Write-AutoReport -Kind 'problem' -Title 'Omnex Lab did not stop' -Body ("``{0}``" -f $_.Exception.Message) -Source $src)
    exit 1
}
Remove-Item -LiteralPath $running -Force -ErrorAction SilentlyContinue
if ($result -eq 'not-running' -and -not $info) {
    Write-Output 'Omnex Lab was not running.'
    exit 0
}
$ver = ''
$commit = ''
if ($info) { $ver = [string]$info.version; $commit = [string]$info.commit }
[void](Write-AutoReport -Kind 'info' -Title 'Omnex Lab stopped' -Body ("Lab was {0}. Its data stays in ``{1}`` until the next start." -f $result, (Join-Path $lab 'data')) -Version $ver -Commit $commit -Source $src)
$st = Read-JsonFile (Join-Path $root 'status.json')
if ($st -and ([string]$st.state) -like 'lab-*') { Write-AutoStatus -State 'idle' -Task 'Lab stopped' }
Write-Output "Omnex Lab $result."
exit 0
