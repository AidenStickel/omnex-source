# Runs every scripts/auto self-check: each *.tests.ps1 in its own Windows PowerShell 5.1 process, then the node:test
# checks. Exit 0 when everything passed.
#   powershell -ExecutionPolicy Bypass -File scripts\auto\tests\run-all.ps1
$ErrorActionPreference = 'Continue'
$failed = @()
foreach ($t in @(Get-ChildItem -LiteralPath $PSScriptRoot -Filter '*.tests.ps1' | Sort-Object Name)) {
    Write-Host "=== $($t.Name)"
    & powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File $t.FullName
    if ($LASTEXITCODE -ne 0) { $failed += $t.Name }
}
Write-Host '=== auto-node.test.mjs'
& node.exe --test (Join-Path $PSScriptRoot 'auto-node.test.mjs')
if ($LASTEXITCODE -ne 0) { $failed += 'auto-node.test.mjs' }
if ($failed.Count) { Write-Host ("FAILED: {0}" -f ($failed -join ', ')); exit 1 }
Write-Host 'All scripts/auto self-checks passed.'
exit 0
