# Self-checks for backup-omnex.ps1 with fake app and data folders, a live SQLite writer, retention and STOP.
. (Join-Path $PSScriptRoot '_harness.ps1')
$root = New-TestRoot 'backup'
. (Join-Path $script:AutoDir 'lib\auto-common.ps1')
$f = New-FakeOmnex $root
$backups = $env:OMNEX_BACKUP_ROOT

# A writer that keeps omnex.db open with 100 rows still in the -wal file (no checkpoint), like a running Omnex.
$writerJs = Join-Path $root 'writer.js'
Set-Content -LiteralPath $writerJs -Encoding ASCII -Value @'
const { DatabaseSync } = require("node:sqlite");
const d = new DatabaseSync(process.argv[2]);
d.exec("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0;");
d.exec("BEGIN"); for (let i = 0; i < 100; i++) d.prepare("INSERT INTO t (n) VALUES (?)").run(i); d.exec("COMMIT");
d.prepare("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('theme', 'slate', 1)").run();
require("fs").writeFileSync(process.argv[3], "ready");
setTimeout(() => d.close(), 120000);
'@
$ready = Join-Path $root 'writer.ready'
$writer = Start-Process -FilePath 'node.exe' -ArgumentList @("`"$writerJs`"", "`"$(Join-Path $f.Data 'omnex.db')`"", "`"$ready`"") -PassThru -WindowStyle Hidden
for ($i = 0; $i -lt 50 -and -not (Test-Path -LiteralPath $ready); $i++) { Start-Sleep -Milliseconds 200 }
Assert-True (Test-Path -LiteralPath (Join-Path $f.Data 'omnex.db-wal')) 'the live database has a -wal file'

Write-Host '## a manual backup while the database is open'
$res = Invoke-AutoScript 'backup-omnex.ps1' @('-Reason', 'manual', '-ExePath', $f.Exe)
Assert-Equal $res.Code 0 'exit code 0'
$snaps = @(Get-ChildItem -LiteralPath $backups -Directory | Where-Object { $_.Name -match $script:SnapshotPattern })
Assert-Equal $snaps.Count 1 'one snapshot folder'
$snap = $snaps[0].FullName
Assert-True ($res.Out.Trim().EndsWith($snap)) 'prints the snapshot folder last'
Assert-True ($snaps[0].Name -like '*_unknown_manual') 'name has version (unknown for the fake exe) and reason'
$m = Get-Content -LiteralPath (Join-Path $snap 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
foreach ($k in @('version', 'commit', 'at', 'reason', 'sizeBytes', 'files')) { Assert-True ($m.PSObject.Properties.Name -contains $k) "manifest has $k" }
Assert-Equal $m.reason 'manual' 'manifest reason'
Assert-True ($m.sizeBytes -gt 0) 'manifest size'
Assert-True ($m.fileCount -gt 3) 'manifest file count'
Assert-True ((@($m.files) -join ',') -eq 'app,data') 'manifest files lists the parts (like the first pre-install snapshot)'
Assert-Equal @($m.databases | Where-Object { $_.method -eq 'sqlite-online-backup' }).Count 2 'both databases copied with the online backup API'
$rows = Invoke-Node "const {DatabaseSync}=require('node:sqlite'); const d=new DatabaseSync(process.argv[1],{readOnly:true}); console.log(d.prepare('SELECT COUNT(*) AS c FROM t').get().c)" @((Join-Path $snap 'data\omnex.db'))
Assert-Equal "$rows".Trim() '100' 'the copy has the 100 rows that were only in the -wal file'
Assert-True (-not (Test-Path -LiteralPath (Join-Path $snap 'data\omnex.db-wal'))) 'no -wal file in the snapshot'
Assert-True (Test-Path -LiteralPath (Join-Path $snap 'data\backups\old.db')) 'nested database copied'
Assert-True (Test-Path -LiteralPath (Join-Path $snap 'data\notes\a.md')) 'notes copied'
Assert-True (Test-Path -LiteralPath (Join-Path $snap 'data\search\index.bin')) 'small search index kept'
Assert-True (-not (Test-Path -LiteralPath (Join-Path $snap 'data\EBWebView'))) 'WebView cache left out'
Assert-True (-not (Test-Path -LiteralPath (Join-Path $snap 'data\temp'))) 'temp left out'
Assert-True (-not (Test-Path -LiteralPath (Join-Path $snap 'data\half.tmp'))) '*.tmp left out'
Assert-True (Test-Path -LiteralPath (Join-Path $snap 'app\omnex-test.exe')) 'app copied'
$rep = @(Get-Reports 'backup')
Assert-Equal $rep.Count 1 'one backup report'
Assert-Equal $rep[0].actions[0].id 'open' 'backup report has an Open action'
Assert-Equal (Get-Status).state 'idle' 'status idle after the backup'
Stop-Process -Id $writer.Id -Force -ErrorAction SilentlyContinue

Write-Host '## a large search index is left out'
$res = Invoke-AutoScript 'backup-omnex.ps1' @('-Reason', 'daily', '-ExePath', $f.Exe, '-SearchMaxMB', '0')
Assert-Equal $res.Code 0 'exit code 0'
$daily = @(Get-ChildItem -LiteralPath $backups -Directory | Where-Object { $_.Name -like '*_daily' })[0].FullName
$m2 = Get-Content -LiteralPath (Join-Path $daily 'manifest.json') -Raw | ConvertFrom-Json
Assert-True (@($m2.excluded) -contains 'search') 'manifest lists search as excluded'
Assert-True (-not (Test-Path -LiteralPath (Join-Path $daily 'data\search'))) 'search index not copied'

Write-Host '## keep the newest 30'
for ($i = 1; $i -le 32; $i++) { $nm = '2020-01-{0:D2}_{1:D2}00_1.0.0_daily' -f (($i % 28) + 1), ($i % 24); New-Item -ItemType Directory -Path (Join-Path $backups $nm) -Force | Out-Null }
for ($i = 1; $i -le 4; $i++) { New-Item -ItemType Directory -Path (Join-Path $backups ('2019-06-01_000{0}_1.0.0_pre-install' -f $i)) -Force | Out-Null }
New-Item -ItemType Directory -Path (Join-Path $backups 'keep-me'), (Join-Path $backups '2019-01-01_0000_1.0.0_holiday') -Force | Out-Null
$before = @(Get-ChildItem -LiteralPath $backups -Directory | Where-Object { $_.Name -match $script:SnapshotPattern }).Count
$res = Invoke-AutoScript 'backup-omnex.ps1' @('-Reason', 'pre-install', '-ExePath', $f.Exe, '-Keep', '30')
Assert-Equal $res.Code 0 'exit code 0'
$after = @(Get-ChildItem -LiteralPath $backups -Directory | Where-Object { $_.Name -match $script:SnapshotPattern } | Sort-Object Name)
Assert-True ($before -gt 30) "there were more than 30 before ($before)"
Assert-Equal $after.Count 30 'exactly 30 snapshots kept'
Assert-True (Test-Path -LiteralPath $snap) 'the newest real snapshots stay'
Assert-True (-not (Test-Path -LiteralPath (Join-Path $backups '2019-06-01_0001_1.0.0_pre-install'))) 'the oldest is removed'
Assert-True (Test-Path -LiteralPath (Join-Path $backups 'keep-me')) 'a folder with another name is never touched'
Assert-True (Test-Path -LiteralPath (Join-Path $backups '2019-01-01_0000_1.0.0_holiday')) 'a name with an unknown reason is never touched'

Write-Host '## STOP'
Set-Content -LiteralPath (Join-Path $env:OMNEX_AUTO_ROOT 'STOP') -Value 'stop' -Encoding ASCII
$count = @(Get-ChildItem -LiteralPath $backups -Directory).Count
$res = Invoke-AutoScript 'backup-omnex.ps1' @('-Reason', 'manual', '-ExePath', $f.Exe)
Assert-Equal $res.Code 0 'exits cleanly with STOP'
Assert-Equal @(Get-ChildItem -LiteralPath $backups -Directory).Count $count 'no new snapshot'
Assert-Equal (Get-Status).state 'stopped' 'status stopped'
Remove-Item -LiteralPath (Join-Path $env:OMNEX_AUTO_ROOT 'STOP')

Write-Host '## a missing data folder is a problem report'
$res = Invoke-AutoScript 'backup-omnex.ps1' @('-Reason', 'manual', '-ExePath', $f.Exe, '-DataDir', (Join-Path $root 'nope'))
Assert-Equal $res.Code 1 'exit code 1'
Assert-True (@(Get-Reports 'problem' | Where-Object { $_.title -eq 'Backup failed' }).Count -eq 1) 'problem report written'
Assert-Equal @(Get-ChildItem -LiteralPath $backups -Directory -Filter '.partial-*').Count 0 'no half-done folder left'

Complete-Tests
