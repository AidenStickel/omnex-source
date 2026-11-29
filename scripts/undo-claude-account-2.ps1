<#
.SYNOPSIS
  Undoes everything the second Claude account did, putting Omnex back exactly
  as it was before that session (2026-11-29).

.DESCRIPTION
  Restores:
    - the source code: commit e26c462 plus Codex's uncommitted 5.0 Developer
      Studio files, exactly as they were (left uncommitted again);
    - the two Claude memory files that session changed.
  Removes what that session created (mobile/, docs/vision/, the vision PDF,
  mobile.rs, the 5.2 work and fixes).

  Nothing is thrown away: before resetting, all of that work is committed to a
  new branch archive/claude-account-2-<time>, so you can still look at it or
  bring it back.

  Optional, only if that session already published 5.2:
    -AlsoRemoveRelease   deletes the v5.5.0, v5.4.0 and v5.2.0 GitHub releases and
                         tags, so the update feed points to 4.10.0 again.
    -AlsoResetGitHub     also resets the private source repo's main branch on
                         GitHub (force push). Only needed if that work was pushed.
    -RestoreDatabase     puts back the database copy saved before 5.2 was
                         installed (the 4.10 app cannot open a 5.2 database).
                         Chats made after that point are lost.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts\undo-claude-account-2.ps1
#>
param(
    [switch]$AlsoRemoveRelease,
    [switch]$AlsoResetGitHub,
    [switch]$RestoreDatabase,
    [switch]$Yes
)
$ErrorActionPreference = 'Stop'
$Baseline = 'e26c462'
$BackupBranch = 'backup/before-claude-account-2'
$CodexFiles = @('src-tauri/src/lib.rs', 'src/App.tsx', 'src/components/Sidebar.tsx',
                'src-tauri/src/studio.rs', 'src/pages/StudioPage.tsx', 'src/studio.css')
$CreatedPaths = @('mobile', 'docs/vision', 'docs/roadmap-2027', 'docs/Omnex_Roadmap_200_Ideas_and_10_Looks.pdf', 'docs/Omnex_Vision_Roadmap.pdf', 'src-tauri/src/mobile.rs', 'src/lib/lineDiff.ts')
$Memory = if ($env:OMNEX_UNDO_MEMORY) { $env:OMNEX_UNDO_MEMORY } else { Join-Path $env:USERPROFILE '.claude\projects\N--CodingStuff-Omnex\memory' }  # override is for testing only
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

function Step($n, $text) { Write-Host "[$n/9] $text" -ForegroundColor Cyan }

git rev-parse --verify --quiet "$BackupBranch" | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Backup branch $BackupBranch is missing; nothing was changed." }
if ((git rev-parse --abbrev-ref HEAD) -ne 'main') { throw 'Switch to the main branch first; nothing was changed.' }

Write-Host ''
Write-Host 'This puts Omnex back exactly as it was before the second Claude account helped.' -ForegroundColor Yellow
Write-Host 'That work is first saved to an archive branch, so nothing is lost.'
if (-not $Yes) {
    $answer = Read-Host 'Type UNDO to continue'
    if ($answer -ne 'UNDO') { Write-Host 'Cancelled. Nothing was changed.'; exit 1 }
}

Step 1 'Saving the current work to an archive branch'
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$archive = "archive/claude-account-2-$stamp"
git checkout -q -b $archive
git add -A
git diff --cached --quiet
if ($LASTEXITCODE -ne 0) { git commit -q -m "Archive: Claude account 2 work before undo ($stamp)" }
git checkout -q main
Write-Host "      Saved to branch $archive"

Step 2 "Resetting the code to $Baseline"
git reset -q --hard $Baseline

Step 3 "Restoring Codex's uncommitted Developer Studio files"
# autocrlf off: restore the files byte-for-byte (they were LF), not re-encoded.
git -c core.autocrlf=false checkout $BackupBranch -- $CodexFiles
git reset -q
foreach ($p in $CreatedPaths) { if (Test-Path $p) { Remove-Item -Recurse -Force $p } }

Step 4 'Restoring Claude memory files'
if (Test-Path $Memory) {
    foreach ($f in @('omnex-project-state.md', 'MEMORY.md')) {
        # cmd's redirect writes git's bytes unchanged (PowerShell would re-encode them).
        $target = Join-Path $Memory $f
        cmd /c "git -c core.autocrlf=false show `"${BackupBranch}:undo-data/memory/$f`" > `"$target`""
        if ($LASTEXITCODE -ne 0) { throw "Could not restore memory file $f" }
    }
    # Memory notes this session created (they did not exist before).
    foreach ($f in @('feedback-design-concepts.md', 'omnex-decisions-2026-11-29.md', 'omnex-decisions-5-5.md', 'omnex-decisions-5-6.md', 'feedback-whole-updates.md')) {
        $p = Join-Path $Memory $f
        if (Test-Path $p) { Remove-Item $p -Force }
    }
}

Step 5 'Published release'
if ($AlsoRemoveRelease) {
    foreach ($v in @('v5.5.0', 'v5.4.0', 'v5.2.0')) {
        gh release view $v -R AidenStickel/Omnex *> $null
        if ($LASTEXITCODE -eq 0) {
            gh release delete $v -R AidenStickel/Omnex --cleanup-tag --yes
            Write-Host "      Deleted the $v release."
        } else { Write-Host "      No $v release found." }
        git tag -d $v 2>$null | Out-Null
        git push origin ":refs/tags/$v" 2>$null | Out-Null
    }
    Write-Host '      The update feed is back to 4.10.0.'
} else { Write-Host '      Skipped (use -AlsoRemoveRelease if 5.2, 5.4 or 5.5 was published).' }

Step 6 'GitHub source repo'
if ($AlsoResetGitHub) {
    git push --force-with-lease origin main
    Write-Host '      origin/main reset to the baseline.'
} else { Write-Host '      Skipped (use -AlsoResetGitHub if that work was pushed).' }

Step 7 'Database'
$data = Join-Path $env:APPDATA 'com.omnex.app'
$saved = Join-Path $data 'undo-before-5.2\omnex.db'
if ($RestoreDatabase) {
    if (Test-Path $saved) {
        if (Get-Process -Name omnex -ErrorAction SilentlyContinue) { throw 'Quit Omnex first, then run this again with -RestoreDatabase.' }
        # Keep the 5.2 database (with its journal files) next to it, then restore.
        foreach ($ext in @('', '-wal', '-shm')) {
            $f = Join-Path $data "omnex.db$ext"
            if (Test-Path $f) { Move-Item $f (Join-Path $data "omnex.db.5.2-$stamp$ext") -Force }
        }
        Copy-Item $saved (Join-Path $data 'omnex.db') -Force
        Write-Host '      Database restored from before 5.2 (the 5.2 copy was kept next to it).'
    } else { Write-Host '      No pre-5.2 database copy found; nothing to restore.' }
} else { Write-Host '      Skipped (use -RestoreDatabase only if 5.2 was installed).' }

Step 8 'Phone notification server (5.4)'
# Same as selfhost\ntfy-setup.ps1 -Remove (that script is gone after the reset).
$ts = Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe'
if (-not (Test-Path $ts)) { $ts = 'tailscale' }
& $ts serve --https=8443 off 2>$null | Out-Null
docker rm -f omnex-ntfy 2>$null | Out-Null
docker volume rm omnex-ntfy-cache 2>$null | Out-Null
Write-Host '      Removed the omnex-ntfy container, its data and its Tailscale address (if they existed).'

Step 9 'Docker Desktop start-at-sign-in (5.5)'
# That session turned on Docker Desktop's "Start when you sign in" (AutoStart).
$dockerSettings = Join-Path $env:APPDATA 'Docker\settings-store.json'
if (Test-Path $dockerSettings) {
    $text = [IO.File]::ReadAllText($dockerSettings)
    [IO.File]::WriteAllText($dockerSettings, ($text -replace '"AutoStart":\s*true', '"AutoStart": false'))
    Write-Host '      Docker Desktop no longer starts at sign-in (it was off before).'
} else { Write-Host '      Docker Desktop settings not found; nothing to change.' }

Write-Host ''
Write-Host 'Done. Omnex is back to where it was before the second Claude account.' -ForegroundColor Green
Write-Host "The undone work is kept on branch $archive."
git status --short
