# Self-checks for lab-start.ps1 / lab-stop.ps1 and the non-secret settings copy (no Lab is actually started).
. (Join-Path $PSScriptRoot '_harness.ps1')
$root = New-TestRoot 'lab'
. (Join-Path $script:AutoDir 'lib\auto-common.ps1')
. (Join-Path $script:AutoDir 'lib\pipeline-lib.ps1')

Write-Host '## non-secret settings'
$db = Join-Path $root 'main\omnex.db'
New-Item -ItemType Directory -Path (Split-Path -Parent $db) | Out-Null
$rows = @(
    @('theme', 'slate'), @('ui.advancedMode', '1'), @('device.voice.naturalSpeed', '1.1'),
    @('provider.openai.apiKey', 'abc'), @('auth.session', 'x'), @('sync.passphrase', 'p'), @('profile.email', 'a@b.c'),
    @('notes.folder', 'C:\Users\x\Notes'), @('device.voice.wakeEnabled', '1'), @('device.voice.serverUrl', 'http://127.0.0.1:8095'),
    @('custom.thing', 'sk-ant-123'), @('other.value', 'C:\secret\path'), @('spotify.clientId', 'id'), @('intro.enabled', '1')
)
$rowsFile = Join-Path $root 'rows.json'
[IO.File]::WriteAllText($rowsFile, (ConvertTo-Json -InputObject @($rows | ForEach-Object { , @($_[0], $_[1]) }) -Compress))
Invoke-Node "const {DatabaseSync}=require('node:sqlite'); const d=new DatabaseSync(process.argv[1]); d.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL)'); for (const [k,v] of JSON.parse(require('fs').readFileSync(process.argv[2],'utf8'))) d.prepare('INSERT INTO settings VALUES (?,?,1)').run(k,v); d.close();" @($db, $rowsFile) | Out-Null
$out = Join-Path $root 'seed.json'
$r = & node.exe (Join-Path $script:AutoDir 'sqlite-tool.mjs') settings $db $out
Assert-Equal $LASTEXITCODE 0 'settings export runs'
$seed = Get-Content -LiteralPath $out -Raw | ConvertFrom-Json
$keys = @($seed.PSObject.Properties.Name)
foreach ($k in @('theme', 'ui.advancedMode', 'device.voice.naturalSpeed')) { Assert-True ($keys -contains $k) "keeps $k" }
foreach ($k in @('provider.openai.apiKey', 'auth.session', 'sync.passphrase', 'profile.email', 'notes.folder', 'device.voice.wakeEnabled', 'device.voice.serverUrl', 'custom.thing', 'other.value', 'spotify.clientId')) {
    Assert-True (-not ($keys -contains $k)) "drops $k"
}
Assert-Equal $seed.'intro.enabled' '0' 'intro forced off'
Assert-Equal $seed.'auth.offline' '1' 'sign-in skipped (offline)'
Assert-Equal $seed.'device.tutorialDone' '1' 'tutorial skipped'
$r = & node.exe (Join-Path $script:AutoDir 'sqlite-tool.mjs') settings (Join-Path $root 'missing.db') $out
Assert-Equal $LASTEXITCODE 0 'a missing main database gives only the forced settings'

Write-Host '## builds'
$builds = Join-Path $env:OMNEX_AUTO_ROOT 'builds'
Assert-True ($null -eq (Get-NewestBuild $builds)) 'no builds yet'
$res = Invoke-AutoScript 'lab-start.ps1' @()
Assert-Equal $res.Code 1 'lab-start without a build: exit 1'
Assert-Equal @(Get-Reports 'problem' | Where-Object { $_.title -eq 'Omnex Lab has no build yet' }).Count 1 'problem report: no build yet'
foreach ($b in @(@('aaaaaaa', '2026-12-28T01:00:00.000+00:00'), @('bbbbbbb', '2026-12-28T03:00:00.000+00:00'), @('ccccccc', '2026-12-28T02:00:00.000+00:00'))) {
    $d = Join-Path $builds $b[0]
    New-Item -ItemType Directory -Path $d -Force | Out-Null
    [IO.File]::WriteAllText((Join-Path $d 'omnex.exe'), 'x')
    Write-JsonAtomic (Join-Path $d 'build.json') ([ordered]@{ commit = ($b[0] * 6).Substring(0, 40); version = '5.12.0'; builtAt = $b[1] })
}
$nb = Get-NewestBuild $builds
Assert-Equal (Split-Path -Leaf $nb.dir) 'bbbbbbb' 'newest build by builtAt'
for ($i = 0; $i -lt 4; $i++) { $d = Join-Path $builds ('{0}000000' -f $i); New-Item -ItemType Directory -Path $d -Force | Out-Null; (Get-Item $d).LastWriteTime = (Get-Date).AddDays(-10 + $i) }
New-Item -ItemType Directory -Path (Join-Path $builds 'not-a-build') | Out-Null
Remove-OldBuilds $builds 5
Assert-Equal @(Get-ChildItem -LiteralPath $builds -Directory | Where-Object { $_.Name -match '^[0-9a-f]{7,40}$' }).Count 5 'keeps 5 builds'
Assert-True (Test-Path -LiteralPath (Join-Path $builds 'not-a-build')) 'other folders stay'

Write-Host '## stop and STOP'
$res = Invoke-AutoScript 'lab-stop.ps1' @()
Assert-Equal $res.Code 0 'lab-stop with nothing running: exit 0'
Assert-True ($res.Out -like '*not running*') 'says it was not running'
Set-Content -LiteralPath (Join-Path $env:OMNEX_AUTO_ROOT 'STOP') -Value 'stop' -Encoding ASCII
$res = Invoke-AutoScript 'lab-start.ps1' @()
Assert-Equal $res.Code 0 'lab-start with STOP: clean exit'
Assert-Equal (Get-Status).state 'stopped' 'status stopped'
Assert-True (-not (Test-Path -LiteralPath (Join-Path $env:OMNEX_AUTO_ROOT 'lab\bin'))) 'nothing copied with STOP'

Complete-Tests
