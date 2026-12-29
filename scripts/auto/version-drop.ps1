<#
.SYNOPSIS
  Puts a built Omnex version into Desktop\Omnex Stuff\Versions with a "what changed and what's new" PDF.
.DESCRIPTION
  Owner, 2026-12-28: "I want new test versions with a what all you changed + added pdf to this folder." Copies the
  staged installer from <auto>\builds\<sha7> into Versions\<YYYY-MM-DD_HHMM>_<version>_<sha7>\ and makes the PDF with
  version-notes.mjs (range: the previous dropped version .. this one). Deterministic, no AI. Never fails the pipeline:
  problems become a report.
#>
param(
    [Parameter(Mandatory = $true)][string]$Stage,
    [string]$VersionsDir = (Join-Path $env:USERPROFILE 'Desktop\Omnex Stuff\Versions'),
    [string]$RepoPath = 'N:\CodingStuff\Omnex'
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib\auto-common.ps1')
try {
    $b = Get-Content -LiteralPath (Join-Path $Stage 'build.json') -Raw | ConvertFrom-Json
    $sha7 = "$($b.commit)".Substring(0, 7)
    New-Item -ItemType Directory -Force $VersionsDir | Out-Null
    $prevFile = Join-Path (Get-AutoRoot) 'versions-last.json'
    $prev = Read-JsonFile $prevFile
    if ($prev -and "$($prev.commit)" -eq "$($b.commit)") { return }
    $dst = Join-Path $VersionsDir ('{0}_{1}_{2}' -f (Get-Date -Format 'yyyy-MM-dd_HHmm'), $b.version, $sha7)
    New-Item -ItemType Directory -Force $dst | Out-Null
    Copy-Item -LiteralPath (Join-Path $Stage $b.installer) -Destination $dst
    $pdf = Join-Path $dst ("Omnex_{0}_{1}_What_Changed.pdf" -f $b.version, $sha7)
    $node = 'C:\Program Files\nodejs\node.exe'
    $nargs = @((Join-Path $PSScriptRoot 'version-notes.mjs'), '--repo', $RepoPath, '--to', "$($b.commit)", '--version', "$($b.version)", '--out', $pdf)
    if ($prev -and $prev.commit) { $nargs += @('--from', "$($prev.commit)") }
    & $node @nargs | Out-Null
    Write-JsonAtomic $prevFile ([ordered]@{ commit = $b.commit; version = $b.version; at = (Get-IsoNow); folder = $dst })
    [void](Write-AutoReport -Kind 'info' -Title "New test version saved: $($b.version) ($sha7)" -Body "Installer and **What changed** PDF in ``$dst``." -Commit "$($b.commit)" -Version "$($b.version)")
    $dst
} catch {
    [void](Write-AutoReport -Kind 'problem' -Title 'Saving the version to Omnex Stuff\Versions failed' -Body "$($_.Exception.Message)")
}
