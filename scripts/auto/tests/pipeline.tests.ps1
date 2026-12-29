# Self-checks for update-pipeline.ps1: benchmark compare, worktree + junction safety on a temp repo, and the early
# exits (STOP, unknown branch, already installed, failed before). No build, install or Omnex closing happens.
. (Join-Path $PSScriptRoot '_harness.ps1')
$root = New-TestRoot 'pipeline'
. (Join-Path $script:AutoDir 'lib\auto-common.ps1')
. (Join-Path $script:AutoDir 'lib\pipeline-lib.ps1')

Write-Host '## benchmark compare'
$now = [ordered]@{ baseline = 68.8; after = 80.5 }
$c = Compare-Bench -Last $null -Now $now
Assert-True $c.ok 'first run passes'
$c = Compare-Bench -Last ([pscustomobject]@{ baseline = 68.8; after = 80.5 }) -Now $now
Assert-True $c.ok 'same scores pass'
$c = Compare-Bench -Last ([pscustomobject]@{ baseline = 69.0; after = 80.9 }) -Now $now -Tolerance 0.5
Assert-True $c.ok 'a drop inside the tolerance passes'
$c = Compare-Bench -Last ([pscustomobject]@{ baseline = 68.8; after = 82.0 }) -Now $now -Tolerance 0.5
Assert-True (-not $c.ok) 'a drop of 1.5 points fails'
Assert-True (($c.lines -join ' ') -like '*WORSE*') 'the worse score is named'
$c = Compare-Bench -Last ([ordered]@{ baseline = 60; after = 70 }) -Now $now
Assert-True $c.ok 'better scores pass (dictionary input)'
$c = Compare-Bench -Last $null -Now $null
Assert-True ($c.ok -and $c.skipped) 'no scores: skipped'
$sf = Join-Path $root 'score.json'
Set-Content -LiteralPath $sf -Encoding ASCII -Value '{"baseline":{"overall":68.8},"after":{"overall":80.5},"live":{"overall":80.5}}'
$s = Get-BenchScores $sf
Assert-Equal $s['after'] 80.5 'reads after.overall'
Assert-Equal $s['baseline'] 68.8 'reads baseline.overall'

Write-Host '## worktree and node_modules junction'
$repo = Join-Path $root 'repo'
New-Item -ItemType Directory -Path $repo | Out-Null
$log = Join-Path $root 'git.log'
& git.exe -C $repo init -q -b auto | Out-Null
Set-Content -LiteralPath (Join-Path $repo '.gitignore') -Value 'node_modules/' -Encoding ASCII
Set-Content -LiteralPath (Join-Path $repo 'a.txt') -Value 'hello' -Encoding ASCII
& git.exe -C $repo add .gitignore a.txt | Out-Null
& git.exe -C $repo -c user.name=test -c user.email=test@example.invalid -c commit.gpgsign=false commit -q -m init | Out-Null
$sha = "$(& git.exe -C $repo rev-parse HEAD)".Trim()
Assert-True ($sha -match '^[0-9a-f]{40}$') 'temp repo has a commit'
New-Item -ItemType Directory -Path (Join-Path $repo 'node_modules\pkg') -Force | Out-Null
Set-Content -LiteralPath (Join-Path $repo 'node_modules\pkg\index.js') -Value 'x' -Encoding ASCII
$wt = Join-Path $root 'build\auto-test'
New-BuildWorktree -Repo $repo -Sha $sha -Path $wt -Log $log
Assert-True (Test-Path -LiteralPath (Join-Path $wt 'a.txt')) 'worktree checked out'
Assert-True (Test-ReparsePoint (Join-Path $wt 'node_modules')) 'node_modules is a junction'
Assert-True (Test-Path -LiteralPath (Join-Path $wt 'node_modules\pkg\index.js')) 'packages visible through the junction'
Remove-BuildWorktree -Repo $repo -Path $wt -Log $log
Assert-True (-not (Test-Path -LiteralPath $wt)) 'worktree removed'
Assert-True (Test-Path -LiteralPath (Join-Path $repo 'node_modules\pkg\index.js')) "the repo's node_modules survived"
$wtList = (& git.exe -C $repo worktree list) -join "`n"
Assert-True ($wtList -notlike '*build/auto-test*') 'git forgot the worktree'
New-BuildWorktree -Repo $repo -Sha $sha -Path $wt -Log $log
New-BuildWorktree -Repo $repo -Sha $sha -Path $wt -Log $log
Assert-True (Test-ReparsePoint (Join-Path $wt 'node_modules')) 'making it twice replaces the old one'
Remove-BuildWorktree -Repo $repo -Path $wt -Log $log
Assert-True (Test-Path -LiteralPath (Join-Path $repo 'node_modules\pkg\index.js')) "node_modules still there after a re-make"

Write-Host '## early exits'
$common = @('-RepoPath', $repo, '-AppDir', (Join-Path $root 'fake-app'), '-BuildRoot', (Join-Path $root 'build'), '-TargetDir', (Join-Path $root 'target'))
Set-Content -LiteralPath (Join-Path $env:OMNEX_AUTO_ROOT 'STOP') -Value 'stop' -Encoding ASCII
$res = Invoke-AutoScript 'update-pipeline.ps1' $common
Assert-Equal $res.Code 0 'STOP: clean exit'
Assert-Equal (Get-Status).state 'stopped' 'STOP: status stopped'
Assert-Equal @(Get-Reports 'problem').Count 0 'STOP: no problem report'
Remove-Item -LiteralPath (Join-Path $env:OMNEX_AUTO_ROOT 'STOP')

$res = Invoke-AutoScript 'update-pipeline.ps1' ($common + @('-Branch', 'no-such-branch'))
Assert-Equal $res.Code 1 'unknown branch: exit 1'
$p = @(Get-Reports 'problem')
Assert-Equal $p.Count 1 'unknown branch: one problem report'
Assert-True ($p[0].title -like '*prepare*') 'the report names the step'
Assert-Equal $p[0].actions[0].id 'open' 'the report opens the log'
Assert-True (-not (Test-Path -LiteralPath (Join-Path $env:OMNEX_AUTO_ROOT 'pipeline.lock'))) 'pipeline lock released'

$res = Invoke-AutoScript 'update-pipeline.ps1' ($common + @('-Branch', 'bad;name'))
Assert-Equal $res.Code 1 'a branch name with odd characters is refused'

Write-JsonAtomic (Join-Path $env:OMNEX_AUTO_ROOT 'installed.json') ([ordered]@{ commit = $sha; version = '5.12.0' })
$res = Invoke-AutoScript 'update-pipeline.ps1' $common
Assert-Equal $res.Code 0 'already installed: exit 0'
Assert-True ((Get-Status).task -like 'up to date*') 'already installed: status up to date'
Remove-Item -LiteralPath (Join-Path $env:OMNEX_AUTO_ROOT 'installed.json')

Write-JsonAtomic (Join-Path $env:OMNEX_AUTO_ROOT 'failed.json') ([ordered]@{ commit = $sha; step = 'checks' })
$res = Invoke-AutoScript 'update-pipeline.ps1' $common
Assert-Equal $res.Code 0 'failed before: exit 0 (waits for a new commit)'
Assert-True ((Get-Status).task -like 'waiting for a fix*') 'failed before: status says so'
Assert-Equal @(Get-Reports 'problem').Count 2 'no extra problem report for a known failure'

# A lock left by a process that is gone is taken over.
New-Item -ItemType Directory -Path (Join-Path $env:OMNEX_AUTO_ROOT 'pipeline.lock') | Out-Null
Set-Content -LiteralPath (Join-Path $env:OMNEX_AUTO_ROOT 'pipeline.lock\owner.txt') -Value 'pipeline pid 999999 x' -Encoding ASCII
$res = Invoke-AutoScript 'update-pipeline.ps1' $common
Assert-True ((Get-Content -LiteralPath (Join-Path $env:OMNEX_AUTO_ROOT 'changelog.md') -Raw) -like '*stale pipeline lock*') 'a stale lock is removed'
# A live lock makes the run exit.
New-Item -ItemType Directory -Path (Join-Path $env:OMNEX_AUTO_ROOT 'pipeline.lock') | Out-Null
Set-Content -LiteralPath (Join-Path $env:OMNEX_AUTO_ROOT 'pipeline.lock\owner.txt') -Value ("pipeline pid {0} x" -f $PID) -Encoding ASCII
$res = Invoke-AutoScript 'update-pipeline.ps1' $common
Assert-Equal $res.Code 0 'a live lock: exit 0'
Assert-True ((Get-Content -LiteralPath (Join-Path $env:OMNEX_AUTO_ROOT 'changelog.md') -Raw) -like '*Another pipeline run is going*') 'a live lock: says so'
Assert-True (Test-Path -LiteralPath (Join-Path $env:OMNEX_AUTO_ROOT 'pipeline.lock')) "a live lock is not removed by another run"

Complete-Tests
