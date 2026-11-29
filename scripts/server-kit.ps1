<#
.SYNOPSIS
  Builds Omnex-Server-Kit.zip: everything a newcomer needs to run their own
  Omnex sync server (the in-app Private server guide links to it).

.DESCRIPTION
  Contains selfhost\ (setup, start/stop, backup/restore, update, Tailscale and
  ntfy helpers, README) and docs\cloud\ (the Omnex database schema), laid out
  so the scripts' relative paths work. Never includes secrets or data:
  selfhost\supabase (downloaded Supabase + .env), backups, CONNECT.txt and
  supabase.ref are left out.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\server-kit.ps1 -Out dist\Omnex-Server-Kit.zip
#>
param([string]$Out = 'dist\Omnex-Server-Kit.zip')
$ErrorActionPreference = 'Stop'
$root = Split-Path (Split-Path $MyInvocation.MyCommand.Path)
$stage = Join-Path ([IO.Path]::GetTempPath()) ("omnex-kit-" + [guid]::NewGuid().ToString('N'))
$kit = Join-Path $stage 'OmnexServer'
New-Item -ItemType Directory -Force (Join-Path $kit 'selfhost'), (Join-Path $kit 'docs\cloud') | Out-Null

$exclude = @('supabase', 'backups', 'CONNECT.txt', 'supabase.ref')
Get-ChildItem (Join-Path $root 'selfhost') -File | Where-Object { $exclude -notcontains $_.Name } |
    ForEach-Object { Copy-Item $_.FullName (Join-Path $kit 'selfhost') }
Copy-Item (Join-Path $root 'docs\cloud\supabase-schema.sql') (Join-Path $kit 'docs\cloud')
Copy-Item (Join-Path $root 'docs\cloud\SETUP.md') (Join-Path $kit 'docs\cloud') -ErrorAction SilentlyContinue

# Safety net: refuse to ship anything that looks like a secret.
$bad = Get-ChildItem $kit -Recurse -File | Where-Object { $_.Name -match '^\.env|CONNECT|\.key$|\.pem$' -or (Select-String -Path $_.FullName -Pattern 'SERVICE_ROLE_KEY=ey|POSTGRES_PASSWORD=\S{8}' -Quiet) }
if ($bad) { throw "Refusing to build the kit; possible secrets: $($bad.FullName -join ', ')" }

@"
Omnex private sync server kit
=============================
Open Omnex → AI & Setup → Private server guide and follow the steps.
Short version (Windows, PowerShell in this folder):
  powershell -ExecutionPolicy Bypass -File selfhost\setup-windows.ps1
  powershell -ExecutionPolicy Bypass -File selfhost\tailnet-windows.ps1
Mac (Terminal in this folder):
  bash selfhost/setup.sh --local
  tailscale serve --bg http://127.0.0.1:8000
Details: selfhost\README.md
"@ | Set-Content (Join-Path $kit 'START-HERE.txt') -Encoding ascii

$outPath = if ([IO.Path]::IsPathRooted($Out)) { $Out } else { Join-Path $root $Out }
New-Item -ItemType Directory -Force (Split-Path $outPath) | Out-Null
if (Test-Path $outPath) { Remove-Item $outPath -Force }
# Forward slashes in entry names so the zip also extracts correctly on a Mac
# (Windows PowerShell 5's Compress-Archive writes backslashes).
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::Open($outPath, 'Create')
try {
    Get-ChildItem $kit -Recurse -File | ForEach-Object {
        $rel = 'OmnexServer/' + $_.FullName.Substring($kit.Length + 1).Replace('\', '/')
        [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $rel)
    }
} finally { $zip.Dispose() }
Remove-Item $stage -Recurse -Force
Write-Host "Wrote $outPath"
