param([string]$PackageDefaults)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$python = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
if (!(Test-Path $python)) {
    python -m venv .venv
    if ($LASTEXITCODE) { throw 'Python environment setup failed' }
}
& $python -m pip install -r backend/requirements.txt pyinstaller==6.22.3
if ($LASTEXITCODE) { throw 'Unable to install build tools' }
Push-Location frontend
try {
    if (!(Test-Path node_modules/.bin/vite.cmd)) { npm.cmd ci --no-audit --no-fund }
    if ($LASTEXITCODE) { throw 'Frontend dependencies failed' }
    npm.cmd run build
    if ($LASTEXITCODE) { throw 'Frontend build failed' }
} finally { Pop-Location }
New-Item -ItemType Directory -Force -Path build | Out-Null
Add-Type -AssemblyName System.Drawing
$bitmap = [Drawing.Bitmap]::new(96,96)
$graphics = [Drawing.Graphics]::FromImage($bitmap)
$graphics.SmoothingMode = 'AntiAlias'
$graphics.Clear([Drawing.ColorTranslator]::FromHtml('#092838'))
$mint = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#30d6c1'))
function Draw-WeldShape($brush, [int[]]$coords) {
    $points = for ($i=0; $i -lt $coords.Length; $i+=2) {
        [Drawing.Point]::new($coords[$i],$coords[$i+1])
    }
    $graphics.FillPolygon($brush,[Drawing.Point[]]$points)
}
Draw-WeldShape ([Drawing.Brushes]::White) @(10,18,26,18,42,58,34,76)
Draw-WeldShape ([Drawing.Brushes]::White) @(34,18,50,18,58,38,50,58)
Draw-WeldShape $mint @(68,18,86,18,62,76,44,76)
$icon = [Drawing.Icon]::FromHandle($bitmap.GetHicon())
$file = [IO.File]::Create((Join-Path $PSScriptRoot 'build\weld.ico'))
try { $icon.Save($file) } finally {
    $file.Dispose()
    $icon.Dispose()
    $mint.Dispose()
    $graphics.Dispose()
    $bitmap.Dispose()
}
$siteArgs = @()
if ($PackageDefaults) {
    $source = (Resolve-Path -LiteralPath $PackageDefaults).Path
    if ([IO.Path]::GetFileName($source) -ne 'weld-package-defaults.json') { throw 'Use weld-package-defaults.json' }
    $siteArgs = @('--add-data', ($source + ':.'))
}
& $python -m PyInstaller @siteArgs --noconfirm --onefile --windowed --noupx --name WELD --distpath release --specpath . --icon build/weld.ico --add-data 'build/weld.ico:.' --add-data 'frontend/dist:frontend/dist' --add-data 'backend/migrations/env.py:backend/migrations' --add-data 'backend/migrations/versions/*.py:backend/migrations/versions' --hidden-import sqlalchemy.dialects.sqlite.pysqlite --hidden-import uvicorn.loops.asyncio --hidden-import uvicorn.protocols.http.h11_impl --hidden-import uvicorn.lifespan.on --hidden-import alembic.ddl.sqlite --hidden-import python_multipart.multipart --exclude-module pytest --exclude-module psycopg --exclude-module psycopg_binary backend/desktop.py
if ($LASTEXITCODE) { throw 'Executable packaging failed' }
$test = Start-Process -FilePath (Join-Path $PSScriptRoot 'release\WELD.exe') -ArgumentList '--check' -WindowStyle Hidden -PassThru -Wait
if ($test.ExitCode) { throw "WELD self-test failed. See $env:TEMP\WELD-check-error.log" }
Get-FileHash -Algorithm SHA256 -LiteralPath release/WELD.exe
