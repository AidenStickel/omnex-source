# Self-checks for rollback-omnex.ps1 on fake folders (no Omnex is closed or started: -NoRestart and a fake exe name).
. (Join-Path $PSScriptRoot '_harness.ps1')
$root = New-TestRoot 'rollback'
. (Join-Path $script:AutoDir 'lib\auto-common.ps1')
$f = New-FakeOmnex $root
$backups = $env:OMNEX_BACKUP_ROOT
Invoke-Node "const {DatabaseSync}=require('node:sqlite'); const d=new DatabaseSync(process.argv[1]); d.exec('INSERT INTO t (n) VALUES (1),(2),(3)'); d.close();" @((Join-Path $f.Data 'omnex.db')) | Out-Null

$res = Invoke-AutoScript 'backup-omnex.ps1' @('-Reason', 'manual', '-ExePath', $f.Exe)
Assert-Equal $res.Code 0 'snapshot made'
$snap = @(Get-ChildItem -LiteralPath $backups -Directory | Where-Object { $_.Name -match $script:SnapshotPattern })[0]

# Things change after the snapshot.
[IO.File]::WriteAllText((Join-Path $f.Data 'notes\a.md'), 'note A edited')
[IO.File]::WriteAllText((Join-Path $f.Data 'notes\new.md'), 'made later')
Remove-Item -LiteralPath (Join-Path $f.Data 'notes\b.md')
[IO.File]::WriteAllText($f.Exe, 'fake exe v2')
Invoke-Node "const {DatabaseSync}=require('node:sqlite'); const d=new DatabaseSync(process.argv[1]); d.exec('INSERT INTO t (n) VALUES (4),(5)'); d.close();" @((Join-Path $f.Data 'omnex.db')) | Out-Null
[IO.File]::WriteAllText((Join-Path $f.Data 'omnex.db-wal'), 'stale wal')
[IO.File]::WriteAllText((Join-Path $f.Data 'EBWebView\Default\cache.bin'), 'cache v2')

Write-Host '## roll back'
Start-Sleep -Seconds 1
$res = Invoke-AutoScript 'rollback-omnex.ps1' @('-Snapshot', $snap.Name, '-ExePath', $f.Exe, '-NoRestart')
Assert-Equal $res.Code 0 'exit code 0'
Assert-Equal ([IO.File]::ReadAllText((Join-Path $f.Data 'notes\a.md'))) 'note A' 'edited file restored'
Assert-True (Test-Path -LiteralPath (Join-Path $f.Data 'notes\b.md')) 'deleted file restored'
Assert-True (-not (Test-Path -LiteralPath (Join-Path $f.Data 'notes\new.md'))) 'file made later removed'
Assert-Equal ([IO.File]::ReadAllText($f.Exe)) 'fake exe v1' 'app restored'
Assert-True (-not (Test-Path -LiteralPath (Join-Path $f.Data 'omnex.db-wal'))) 'stale -wal removed'
$rows = Invoke-Node "const {DatabaseSync}=require('node:sqlite'); const d=new DatabaseSync(process.argv[1],{readOnly:true}); console.log(d.prepare('SELECT COUNT(*) AS c FROM t').get().c)" @((Join-Path $f.Data 'omnex.db'))
Assert-Equal "$rows".Trim() '3' 'database back to 3 rows'
Assert-Equal ([IO.File]::ReadAllText((Join-Path $f.Data 'EBWebView\Default\cache.bin'))) 'cache v2' 'a folder the snapshot left out is left alone'
$pre = @(Get-ChildItem -LiteralPath $backups -Directory | Where-Object { $_.Name -like '*_pre-rollback*' })
Assert-Equal $pre.Count 1 'a pre-rollback backup was taken'
Assert-True (Test-Path -LiteralPath (Join-Path $pre[0].FullName 'data\notes\new.md')) 'the pre-rollback backup has the later file'
$inst = Get-Content -LiteralPath (Join-Path $env:OMNEX_AUTO_ROOT 'installed.json') -Raw | ConvertFrom-Json
Assert-Equal $inst.via 'rollback' 'installed.json says rollback'
$rep = @(Get-Reports 'install')
Assert-Equal $rep.Count 1 'one install report'
Assert-Equal $rep[0].actions[0].id 'rollback' 'report offers undo'
Assert-Equal $rep[0].actions[0].arg $pre[0].FullName 'undo points at the pre-rollback backup'
Assert-Equal (Get-Status).state 'idle' 'status idle'

Write-Host '## refuses bad snapshots'
$res = Invoke-AutoScript 'rollback-omnex.ps1' @('-Snapshot', 'C:\Windows', '-ExePath', $f.Exe, '-NoRestart')
Assert-Equal $res.Code 1 'a folder outside the backup folder is refused'
New-Item -ItemType Directory -Path (Join-Path $backups 'random-folder') | Out-Null
$res = Invoke-AutoScript 'rollback-omnex.ps1' @('-Snapshot', 'random-folder', '-ExePath', $f.Exe, '-NoRestart')
Assert-Equal $res.Code 1 'a folder without a snapshot name is refused'
New-Item -ItemType Directory -Path (Join-Path $backups '2026-01-01_0000_1.0.0_manual') | Out-Null
$res = Invoke-AutoScript 'rollback-omnex.ps1' @('-Snapshot', '2026-01-01_0000_1.0.0_manual', '-ExePath', $f.Exe, '-NoRestart')
Assert-Equal $res.Code 1 'a snapshot without a manifest is refused'
Assert-Equal @(Get-Reports 'problem' | Where-Object { $_.title -eq 'Rollback failed' }).Count 3 'three problem reports'
Assert-Equal ([IO.File]::ReadAllText((Join-Path $f.Data 'notes\a.md'))) 'note A' 'data untouched by refused rollbacks'

Write-Host '## STOP and -IgnoreStop'
Set-Content -LiteralPath (Join-Path $env:OMNEX_AUTO_ROOT 'STOP') -Value 'stop' -Encoding ASCII
[IO.File]::WriteAllText((Join-Path $f.Data 'notes\a.md'), 'edited again')
$res = Invoke-AutoScript 'rollback-omnex.ps1' @('-Snapshot', $snap.Name, '-ExePath', $f.Exe, '-NoRestart')
Assert-Equal $res.Code 0 'exits cleanly with STOP'
Assert-Equal ([IO.File]::ReadAllText((Join-Path $f.Data 'notes\a.md'))) 'edited again' 'nothing restored with STOP'
$res = Invoke-AutoScript 'rollback-omnex.ps1' @('-Snapshot', $snap.Name, '-ExePath', $f.Exe, '-NoRestart', '-IgnoreStop')
Assert-Equal $res.Code 0 'owner-started rollback runs with -IgnoreStop'
Assert-Equal ([IO.File]::ReadAllText((Join-Path $f.Data 'notes\a.md'))) 'note A' 'restored with -IgnoreStop'

Complete-Tests
