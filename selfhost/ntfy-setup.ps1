<#
.SYNOPSIS
  Runs a private ntfy notification server next to the Omnex sync server, for
  Omnex Mobile push notifications (release 5.4).

.DESCRIPTION
  - Starts the official ntfy image (binwiederhier/ntfy) in Docker, listening
    only on 127.0.0.1:2586, restarting with Docker.
  - Publishes it on your tailnet only with Tailscale Serve at
    https://<this PC>.ts.net:8443 (not on the internet, not on the LAN).
  - Omnex posts to a random topic (Settings -> Omnex Mobile). On the phone, the
    ntfy app subscribes to that topic on this server.
  Re-runnable: an existing container is kept.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File selfhost\ntfy-setup.ps1
  powershell -ExecutionPolicy Bypass -File selfhost\ntfy-setup.ps1 -Remove
#>
param([switch]$Remove)
$ErrorActionPreference = 'Stop'
$name = 'omnex-ntfy'
$tailscale = Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe'
if (-not (Test-Path $tailscale)) { $tailscale = 'tailscale' }

if ($Remove) {
    & $tailscale serve --https=8443 off 2>$null | Out-Null
    docker rm -f $name 2>$null | Out-Null
    Write-Host 'Removed the ntfy container and its Tailscale address. Notification history volume omnex-ntfy-cache was kept.'
    exit 0
}

$dns = ((& $tailscale status --json) | ConvertFrom-Json).Self.DNSName.TrimEnd('.')
if (-not $dns) { throw 'Tailscale is not connected.' }
$base = "https://${dns}:8443"

# 5.12: port 8443 is also the only port Omnex allows for a public site (Tailscale Funnel). If
# Funnel is on there, serving ntfy would make the notification server public: stop instead.
$serve = (& $tailscale serve status --json 2>$null | Out-String)
if ($serve.Trim()) {
    $funnel = ($serve | ConvertFrom-Json).AllowFunnel
    if ($funnel -and ($funnel.PSObject.Properties | Where-Object { $_.Name -like '*:8443' -and $_.Value })) {
        throw 'A public site (Tailscale Funnel) is using port 8443. Turn it off in Omnex (Server -> Tailscale) before setting up phone notifications.'
    }
}

$exists = docker ps -a --filter "name=^$name$" --format '{{.Names}}'
if (-not $exists) {
    docker run -d --name $name --restart unless-stopped -p 127.0.0.1:2586:80 `
        -v omnex-ntfy-cache:/var/cache/ntfy -e NTFY_BASE_URL=$base -e NTFY_CACHE_FILE=/var/cache/ntfy/cache.db `
        -e NTFY_BEHIND_PROXY=true binwiederhier/ntfy serve | Out-Null
} else {
    docker start $name | Out-Null
}
& $tailscale serve --bg --https=8443 http://127.0.0.1:2586 | Out-Null

for ($i = 0; $i -lt 20; $i++) {
    try { $h = Invoke-RestMethod "http://127.0.0.1:2586/v1/health" -TimeoutSec 2; if ($h.healthy) { break } } catch { Start-Sleep -Milliseconds 500 }
}
Write-Host "ntfy is running at $base (tailnet only)."
Write-Host 'In Omnex: Settings -> Omnex Mobile -> Phone notifications -> Set up, then Send test.'
