# Runs the Omnex self-host setup on this Windows PC (Docker Desktop + Git Bash).
#   powershell -ExecutionPolicy Bypass -File selfhost\setup-windows.ps1
param([string]$Domain = "")
$ErrorActionPreference = "Stop"
$bash = "C:\Program Files\Git\bin\bash.exe"
if (-not (Test-Path $bash)) { throw "Git for Windows (Git Bash) is required: winget install Git.Git" }
$docker = Get-Command docker -ErrorAction SilentlyContinue
if (-not $docker) { throw "Docker Desktop is not installed or not on PATH yet. Install it, open it once, then re-run." }
$here = Split-Path $MyInvocation.MyCommand.Path
$args = if ($Domain) { @("--domain", $Domain) } else { @("--local") }
& $bash "$here/setup.sh" @args
if ($LASTEXITCODE -ne 0) { throw "Setup failed (exit $LASTEXITCODE)." }
