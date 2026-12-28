# Self-check for cdp-check.mjs end to end: a headless Microsoft Edge (already on Windows, nothing downloaded) opens a
# stand-in Omnex page (fixtures/fake-omnex.html) with its own temp profile, and both a passing and a failing scenario
# run against it over CDP. Skipped when Edge is missing. The real app is never started here.
. (Join-Path $PSScriptRoot '_harness.ps1')
$root = New-TestRoot 'cdp'
$edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if (-not $edge) { Write-Host '  skip Edge is not installed'; Complete-Tests }

$port = 9399
$edgeProfile = Join-Path $root 'edge-profile'
$page = (New-Object Uri (Join-Path $PSScriptRoot 'fixtures\fake-omnex.html')).AbsoluteUri
$proc = Start-Process -FilePath $edge -ArgumentList @('--headless=new', "--remote-debugging-port=$port", "--user-data-dir=`"$edgeProfile`"", '--no-first-run', '--no-default-browser-check', '--disable-extensions', $page) -PassThru -WindowStyle Hidden
try {
    $seed = Join-Path $root 'seed.json'
    Set-Content -LiteralPath $seed -Value '{"theme":"slate"}' -Encoding ASCII
    $cdp = Join-Path $script:AutoDir 'cdp-check.mjs'

    Write-Host '## a passing scenario'
    $out = Join-Path $root 'pass.json'
    $files = Join-Path $root 'files'
    & node.exe $cdp --port $port --scenario (Join-Path $PSScriptRoot 'fixtures\fake-pass.json') --out $out --seed $seed --files $files | Out-Null
    Assert-Equal $LASTEXITCODE 0 'exit 0'
    $r = Get-Content -LiteralPath $out -Raw | ConvertFrom-Json
    Assert-True $r.ok 'result ok'
    foreach ($s in $r.steps) { Assert-True $s.ok ("step {0}: {1}" -f $s.name, $s.detail) }
    Assert-True ((Get-Item -LiteralPath (Join-Path $files 'line.wav')).Length -gt 20) 'the test line was saved to a file'
    Assert-True ((Get-Item -LiteralPath (Join-Path $files 'fake.png')).Length -gt 1000) 'screenshot saved'

    Write-Host '## a failing scenario'
    $out2 = Join-Path $root 'fail.json'
    & node.exe $cdp --port $port --scenario (Join-Path $PSScriptRoot 'fixtures\fake-fail.json') --out $out2 | Out-Null
    Assert-Equal $LASTEXITCODE 1 'exit 1'
    $f = Get-Content -LiteralPath $out2 -Raw | ConvertFrom-Json
    Assert-True (-not $f.ok) 'result not ok'
    $byName = @{}; foreach ($s in $f.steps) { $byName[$s.name] = $s }
    Assert-True ($byName['a page that logs an error'].detail -like '*Page crashed*') 'a console error while opening a page fails the step'
    Assert-True ($byName['not understood'].detail -like '*did not understand*') 'a command Omnex did not understand fails'
    Assert-True (-not $byName['missing listener'].ok) 'a missing listener fails'
    Assert-True ((-not $byName['soft miss'].ok) -and $byName['soft miss'].soft) 'a soft step is recorded as soft'

    Write-Host '## no page'
    $out3 = Join-Path $root 'none.json'
    & node.exe $cdp --port 9398 --scenario (Join-Path $PSScriptRoot 'fixtures\fake-fail.json') --out $out3 | Out-Null
    Assert-Equal $LASTEXITCODE 1 'no app on the port: exit 1'
    Assert-True (((Get-Content -LiteralPath $out3 -Raw | ConvertFrom-Json).steps[0].detail) -like '*no page*') 'says there is no page'
} finally {
    Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($edgeProfile) } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Start-Sleep -Seconds 1
}
Complete-Tests
