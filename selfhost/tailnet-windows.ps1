<#
.SYNOPSIS
  Makes the Omnex sync server on this PC reachable from your own devices only,
  through Tailscale, and prints what to paste into Omnex.

.DESCRIPTION
  - Checks Docker and the server (http://127.0.0.1:8000) are up.
  - Runs: tailscale serve --bg http://127.0.0.1:8000
    so the server answers at https://<this PC>.<your tailnet>.ts.net with a
    real HTTPS certificate, reachable only by devices signed in to your
    tailnet (not the internet, not your Wi-Fi).
  - Prints the Project URL and Public key, and saves them to
    selfhost\CONNECT.txt (keep that file private).
  Needs MagicDNS and HTTPS certificates turned on in the Tailscale admin
  console (DNS page). Re-runnable.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File selfhost\tailnet-windows.ps1
  powershell -ExecutionPolicy Bypass -File selfhost\tailnet-windows.ps1 -Off
#>
param([switch]$Off)
$ErrorActionPreference = 'Stop'
$here = Split-Path $MyInvocation.MyCommand.Path
$ts = Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe'
if (-not (Test-Path $ts)) { $ts = 'tailscale' }
if (-not (Get-Command $ts -ErrorAction SilentlyContinue)) { throw 'Tailscale is not installed: winget install Tailscale.Tailscale, then sign in.' }

if ($Off) {
    & $ts serve --https=443 off | Out-Null
    Write-Host 'The sync server is no longer published on your tailnet.'
    exit 0
}

docker info *> $null
if ($LASTEXITCODE -ne 0) { throw 'Docker Desktop is not running. Open it, wait for "Engine running", then run this again.' }
try { Invoke-WebRequest 'http://127.0.0.1:8000/auth/v1/health' -UseBasicParsing -TimeoutSec 5 | Out-Null }
catch {
    if (-not $_.Exception.Response) { throw 'The sync server is not answering on port 8000. Run selfhost\setup-windows.ps1 first (or bash selfhost/start.sh).' }
}

$status = (& $ts status --json) | ConvertFrom-Json
if ($status.BackendState -ne 'Running') { throw 'Tailscale is not connected. Open Tailscale and sign in.' }
$dns = $status.Self.DNSName.TrimEnd('.')
if (-not $dns) { throw 'Tailscale has no MagicDNS name for this PC. Turn on MagicDNS in the Tailscale admin console (DNS page).' }

& $ts serve --bg http://127.0.0.1:8000 | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'tailscale serve failed. In the Tailscale admin console, DNS page: turn on MagicDNS and HTTPS Certificates, then run this again.' }

$envFile = Join-Path $here 'supabase\docker\.env'
$anon = $null
if (Test-Path $envFile) {
    $line = Select-String -Path $envFile -Pattern '^ANON_KEY=' | Select-Object -First 1
    if ($line) { $anon = $line.Line.Substring(9).Trim('"') }
}
$url = "https://$dns"
Write-Host ''
Write-Host '============================================================'
Write-Host ' Your private Omnex sync server is on your tailnet.'
Write-Host ''
Write-Host " Project URL : $url"
Write-Host " Public key  : $(if ($anon) { $anon } else { '(see ANON_KEY in selfhost\supabase\docker\.env)' })"
Write-Host ''
Write-Host ' In Omnex: Settings -> Account & Server -> Change server, paste both,'
Write-Host ' then create your account. Other devices need Tailscale signed in'
Write-Host ' to the same tailnet.'
Write-Host '============================================================'
if ($anon) { Set-Content -Path (Join-Path $here 'CONNECT.txt') -Value @($url, $anon) -Encoding ascii }
