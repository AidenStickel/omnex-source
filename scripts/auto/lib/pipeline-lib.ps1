# Helpers for update-pipeline.ps1 that the tests call directly. ASCII only (Windows PowerShell 5.1).
# Needs auto-common.ps1 dot-sourced first.

# True when $Path is a junction or symbolic link (a reparse point).
function Test-ReparsePoint([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path)) { return $false }
    $item = Get-Item -LiteralPath $Path -Force
    return [bool]($item.Attributes -band [IO.FileAttributes]::ReparsePoint)
}

# A clean detached worktree of $Sha at $Path, with node_modules as a junction to the repo's node_modules.
function New-BuildWorktree {
    param([string]$Repo, [string]$Sha, [string]$Path, [string]$Log)
    if (Test-Path -LiteralPath $Path) { Remove-BuildWorktree -Repo $Repo -Path $Path -Log $Log }
    $parent = Split-Path -Parent $Path
    if (-not (Test-Path -LiteralPath $parent)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }
    $rc = Invoke-Logged -CommandLine ('git -C "{0}" worktree add --detach "{1}" {2}' -f $Repo, $Path, $Sha) -WorkDir $Repo -LogPath $Log -TimeoutMin 10
    if ($rc -ne 0) { throw "git worktree add failed ($rc)" }
    $nm = Join-Path $Repo 'node_modules'
    if (Test-Path -LiteralPath $nm) {
        $link = Join-Path $Path 'node_modules'
        $rc = Invoke-Logged -CommandLine ('mklink /J "{0}" "{1}"' -f $link, $nm) -WorkDir $Path -LogPath $Log -TimeoutMin 1
        if ($rc -ne 0 -or -not (Test-ReparsePoint $link)) { throw "Could not link node_modules ($rc)" }
    }
}

# Removes the node_modules junction with "cmd /c rmdir" (removes only the link; deleting through a junction would
# wipe the repo's real node_modules), checks it is gone, then removes the worktree.
function Remove-BuildWorktree {
    param([string]$Repo, [string]$Path, [string]$Log)
    if (-not (Test-Path -LiteralPath $Path)) {
        [void](Invoke-Logged -CommandLine ('git -C "{0}" worktree prune' -f $Repo) -WorkDir $Repo -LogPath $Log -TimeoutMin 2)
        return
    }
    $link = Join-Path $Path 'node_modules'
    if (Test-Path -LiteralPath $link) {
        if (Test-ReparsePoint $link) {
            & cmd.exe /d /c rmdir "$link" | Out-Null
        }
        if (Test-Path -LiteralPath $link) {
            if (Test-ReparsePoint $link) { throw "The node_modules junction at $link is still there; not removing the worktree." }
        }
    }
    $rc = Invoke-Logged -CommandLine ('git -C "{0}" worktree remove --force "{1}"' -f $Repo, $Path) -WorkDir $Repo -LogPath $Log -TimeoutMin 10
    if ($rc -ne 0 -and (Test-Path -LiteralPath $Path)) {
        # Last resort for a folder git no longer tracks: only after the junction is confirmed gone.
        if (Test-ReparsePoint (Join-Path $Path 'node_modules')) { throw "Junction still present in $Path" }
        Remove-Item -LiteralPath $Path -Recurse -Force -ErrorAction SilentlyContinue
    }
    [void](Invoke-Logged -CommandLine ('git -C "{0}" worktree prune' -f $Repo) -WorkDir $Repo -LogPath $Log -TimeoutMin 2)
}

# Scores from docs/understanding-score.json: rules only (baseline) and rules + recorded model answers (after).
function Get-BenchScores([string]$ScoreFile) {
    $j = Read-JsonFile $ScoreFile
    if (-not $j) { return $null }
    $s = [ordered]@{}
    foreach ($k in @('baseline', 'after')) {
        if ($j.PSObject.Properties.Name -contains $k -and $j.$k -and $null -ne $j.$k.overall) { $s[$k] = [double]$j.$k.overall }
    }
    if ($s.Count -eq 0) { return $null }
    return $s
}

# Compares new scores with the last accepted ones. Any score lower by more than $Tolerance points fails.
function Compare-Bench {
    param($Last, $Now, [double]$Tolerance = 0.5)
    $lines = @()
    $ok = $true
    if (-not $Now) { return [pscustomobject]@{ ok = $true; skipped = $true; lines = @('No benchmark scores.') } }
    foreach ($k in @($Now.Keys)) {
        $n = [double]$Now[$k]
        $l = $null
        if ($Last) {
            if ($Last -is [System.Collections.IDictionary]) { if ($Last.Contains($k)) { $l = [double]$Last[$k] } }
            elseif ($Last.PSObject.Properties.Name -contains $k -and $null -ne $Last.$k) { $l = [double]$Last.$k }
        }
        if ($null -eq $l) { $lines += ('{0}: {1} (first run)' -f $k, $n); continue }
        $d = [math]::Round($n - $l, 2)
        if ($d -lt -$Tolerance) { $ok = $false; $lines += ('{0}: {1} -> {2} ({3}) WORSE' -f $k, $l, $n, $d) }
        else { $lines += ('{0}: {1} -> {2} ({3:+0.##;-0.##;0})' -f $k, $l, $n, $d) }
    }
    return [pscustomobject]@{ ok = $ok; skipped = $false; lines = $lines }
}

function Get-FileSha256([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path)) { return $null }
    return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash
}

# Keeps the newest $Keep staged builds in <auto>\builds (folders named after a 7+ character commit).
function Remove-OldBuilds([string]$BuildsDir, [int]$Keep = 5) {
    if (-not (Test-Path -LiteralPath $BuildsDir)) { return }
    $all = @(Get-ChildItem -LiteralPath $BuildsDir -Directory | Where-Object { $_.Name -match '^[0-9a-f]{7,40}$' } | Sort-Object LastWriteTime -Descending)
    foreach ($b in ($all | Select-Object -Skip $Keep)) { Remove-SafeDir $b.FullName $BuildsDir }
}

# The newest staged build (build.json with the highest builtAt), or $null.
function Get-NewestBuild([string]$BuildsDir) {
    if (-not (Test-Path -LiteralPath $BuildsDir)) { return $null }
    $best = $null
    foreach ($d in @(Get-ChildItem -LiteralPath $BuildsDir -Directory)) {
        $j = Read-JsonFile (Join-Path $d.FullName 'build.json')
        if (-not $j -or -not $j.builtAt) { continue }
        if (-not (Test-Path -LiteralPath (Join-Path $d.FullName 'omnex.exe'))) { continue }
        if (-not $best -or ([string]$j.builtAt -gt [string]$best.builtAt)) {
            $best = $j | Select-Object *, @{ n = 'dir'; e = { $d.FullName } }
        }
    }
    return $best
}
