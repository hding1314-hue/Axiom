[CmdletBinding()]
param(
    [string]$PythonExe = '',
    [switch]$Offline,
    [switch]$VerifyOnly
)

# Reproducible installer for Axiom RF backend: ngspice 47 + scikit-rf 2.3.0.
# No system-wide changes: everything lives under this script's directory.
# Usage: pwsh -NoProfile -File .\tools\rf-sim\install-rf-sim.ps1
#        pwsh -NoProfile -File .\tools\rf-sim\install-rf-sim.ps1 -Offline
#        pwsh -NoProfile -File .\tools\rf-sim\install-rf-sim.ps1 -VerifyOnly
$ErrorActionPreference = 'Stop'
$Root = $PSScriptRoot
$Downloads = Join-Path $Root 'downloads'
$Wheels = Join-Path $Downloads 'wheels'
$NgRoot = Join-Path $Root 'ngspice-47'
$NgExe = Join-Path $NgRoot 'Spice64\bin\ngspice_con.exe'
$NgArchive = Join-Path $Downloads 'ngspice-47_64.7z'
$NgUrl = 'https://downloads.sourceforge.net/project/ngspice/ng-spice-rework/47/ngspice-47_64.7z'
$NgSha = '59225971BD68CDD1199443649AA4615A9E6D684933F205AB49006A3942518F5A'
$Venv = Join-Path $Root 'venv'
$VenvPy = Join-Path $Venv 'Scripts\python.exe'
$Lock = Join-Path $Root 'requirements.lock.txt'

$WheelHashes = [ordered]@{
    'numpy-2.5.5-cp312-cp312-win_amd64.whl' = '919EB420662B0B4BA34889DF503F3D5329775B0C1D5F7E5F5AF4FBA8315B1E30'
    'pandas-3.1.2-cp312-cp312-win_amd64.whl' = '32A1B598E148B8C1EA028F3DC1324DD0D8F4D2850E968151638EDF6EFD31C276'
    'python_dateutil-4.0.0-py3-none-any.whl' = 'A5E246F79EB80475E691BF93862CEAD98DECD8A498CF53BA0516FCDC0F50DC1C'
    'scikit_rf-2.3.0-py3-none-any.whl' = 'C94537FF37ED2E1070E632EF7520A7387645F2348B630845F6FF0647452ED4D7'
    'scipy-1.18.1-cp312-cp312-win_amd64.whl' = '5E4D44984ABC0020154EA81B247ADEDDCC3AC5527B975FF798BD1BA0ADC513C2'
    'typing_extensions-4.16.0-py3-none-any.whl' = '481CAA481374E813C1B176ADA14E97F1F67A4539CE9CFEB3F350D78D6370C2E8'
    'tzdata-2026.6-py2.py3-none-any.whl' = '0A10EEC6E13EF16B627FABED9A5F2BA61A62B1C67F327305F4E7E412A70B4AEC'
}

function Assert-Sha256 {
    param([string]$Path, [string]$Expected)
    $actual = (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToUpperInvariant()
    if ($actual -ne $Expected.ToUpperInvariant()) {
        throw "SHA256 mismatch for $Path (got $actual, expected $Expected). Delete the cached file and retry."
    }
}

function Test-BasePython {
    param([string]$Exe)
    if (-not (Test-Path -LiteralPath $Exe -PathType Leaf)) { return $false }
    $tag = & $Exe -c "import sys,struct;print(sys.version_info.major,sys.version_info.minor,struct.calcsize('P')*8)" 2>$null
    if ($LASTEXITCODE -ne 0) { return $false }
    $parts = ("$tag".Trim() -split '\s+')
    return ($parts.Length -ge 3 -and $parts[0] -eq '3' -and $parts[1] -eq '12' -and $parts[2] -eq '64')
}

function Find-BasePython {
    if ($PythonExe) {
        if (Test-BasePython $PythonExe) { return (Resolve-Path -LiteralPath $PythonExe).Path }
        throw "-PythonExe must point to Windows x64 Python 3.12: $PythonExe"
    }
    $candidates = New-Object System.Collections.Generic.List[string]
    if ($env:LOCALAPPDATA) { $candidates.Add((Join-Path $env:LOCALAPPDATA 'Programs\Python\Python312\python.exe')) }
    foreach ($base in @($env:ProgramFiles, ${env:ProgramFiles(x86)})) {
        if ($base) { $candidates.Add((Join-Path $base 'Python312\python.exe')) }
    }
    foreach ($name in @('python.exe', 'python3.exe')) {
        $cmd = Get-Command $name -ErrorAction SilentlyContinue
        if ($cmd) { $candidates.Add($cmd.Source) }
    }
    $py = Get-Command 'py.exe' -ErrorAction SilentlyContinue
    if ($py) {
        $p = & $py.Source -3.12 -c "import sys;print(sys.executable)" 2>$null
        if ($LASTEXITCODE -eq 0 -and $p) { $candidates.Add(("$p".Trim())) }
    }
    foreach ($candidate in $candidates) {
        if (Test-BasePython $candidate) { return (Resolve-Path -LiteralPath $candidate).Path }
    }
    throw 'Windows x64 Python 3.12 was not found. Install it, or pass -PythonExe <python.exe>.'
}

function Get-HttpFile {
    param([string]$Url, [string]$Destination)
    $part = $Destination + '.part-' + [Guid]::NewGuid().ToString('N')
    try {
        Write-Host "Downloading $Url"
        Invoke-WebRequest -UseBasicParsing -Uri $Url -OutFile $part -MaximumRedirection 10 -TimeoutSec 600
        Move-Item -LiteralPath $part -Destination $Destination -Force
    } finally {
        if (Test-Path -LiteralPath $part) { Remove-Item -LiteralPath $part -Force }
    }
}

if (-not $VerifyOnly) {
    if (-not (Test-Path -LiteralPath $Lock -PathType Leaf)) { throw "Missing requirements lock: $Lock" }
    New-Item -ItemType Directory -Force -Path $Downloads | Out-Null
    New-Item -ItemType Directory -Force -Path $Wheels | Out-Null

    # 1. ngspice 47 official Windows x64 archive, pinned by SHA-256.
    if (-not (Test-Path -LiteralPath $NgArchive -PathType Leaf)) {
        if ($Offline) { throw "Offline mode but ngspice archive is missing: $NgArchive" }
        $ProgressPreference = 'SilentlyContinue'
        Get-HttpFile -Url $NgUrl -Destination $NgArchive
    }
    Assert-Sha256 -Path $NgArchive -Expected $NgSha

    # 2. Local Python 3.12 x64 venv (never installs to the C: drive).
    if (-not (Test-Path -LiteralPath $VenvPy -PathType Leaf)) {
        $basePython = Find-BasePython
        Write-Host "Creating venv with $basePython"
        & $basePython -m venv $Venv
        if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $VenvPy -PathType Leaf)) { throw 'python -m venv failed' }
    }

    # 3. Pinned wheels. If missing, download them with the venv's pip, then verify every SHA-256.
    $missingWheels = @($WheelHashes.Keys | Where-Object { -not (Test-Path -LiteralPath (Join-Path $Wheels $_) -PathType Leaf) })
    if ($missingWheels.Count -gt 0) {
        if ($Offline) { throw "Offline mode but wheels are missing: $($missingWheels -join ', ')" }
        & $VenvPy -m pip download --disable-pip-version-check --only-binary=:all: --dest $Wheels -r $Lock
        if ($LASTEXITCODE -ne 0) { throw 'pip download failed' }
    }
    foreach ($name in $WheelHashes.Keys) {
        $wheelPath = Join-Path $Wheels $name
        if (-not (Test-Path -LiteralPath $wheelPath -PathType Leaf)) { throw "Wheel is missing after download: $wheelPath" }
        Assert-Sha256 -Path $wheelPath -Expected $WheelHashes[$name]
    }
    & $VenvPy -m pip install --disable-pip-version-check --no-index --find-links $Wheels -r $Lock
    if ($LASTEXITCODE -ne 0) { throw 'pip install failed' }

    # 4. Extract ngspice using the cached 7zr.exe or Windows built-in tar.exe. Never overwrite an existing tree.
    if (-not (Test-Path -LiteralPath $NgExe -PathType Leaf)) {
        if (Test-Path -LiteralPath $NgRoot) { throw "$NgRoot exists but ngspice_con.exe is missing. Move it away and retry." }
        $scratch = Join-Path $Root 'scratch'
        New-Item -ItemType Directory -Force -Path $scratch | Out-Null
        $stage = Join-Path $scratch ('ngspice-stage-' + [Guid]::NewGuid().ToString('N'))
        New-Item -ItemType Directory -Force -Path $stage | Out-Null
        try {
            $seven = Join-Path $Downloads '7zr.exe'
            if (Test-Path -LiteralPath $seven -PathType Leaf) {
                & $seven x ("-o$stage") -y $NgArchive | Out-Null
                if ($LASTEXITCODE -ne 0) { throw '7zr extraction failed' }
            } else {
                $tar = Get-Command 'tar.exe' -ErrorAction SilentlyContinue
                if (-not $tar) { throw 'No 7zr.exe and no Windows tar.exe available to extract the archive' }
                & $tar.Source -xf $NgArchive -C $stage
                if ($LASTEXITCODE -ne 0) { throw 'tar extraction failed' }
            }
            if (-not (Test-Path -LiteralPath (Join-Path $stage 'Spice64\bin\ngspice_con.exe') -PathType Leaf)) {
                throw "Unexpected archive layout: Spice64\bin\ngspice_con.exe not found in $stage"
            }
            Move-Item -LiteralPath $stage -Destination $NgRoot
            $stage = $null
        } finally {
            if ($stage -and (Test-Path -LiteralPath $stage)) { Remove-Item -LiteralPath $stage -Recurse -Force }
        }
    }
}

# 5. Verify the installed pip packages, ngspice CLI, and the real end-to-end probe.
if (-not (Test-Path -LiteralPath $VenvPy -PathType Leaf)) { throw "venv Python missing: $VenvPy" }
if (-not (Test-Path -LiteralPath $NgExe -PathType Leaf)) { throw "ngspice_con.exe missing: $NgExe" }
$versions = & $VenvPy -c "import importlib.metadata as m, numpy, scipy, pandas, skrf; print('scikit-rf', m.version('scikit-rf')); print('numpy', numpy.__version__); print('scipy', scipy.__version__); print('pandas', pandas.__version__)"
if ($LASTEXITCODE -ne 0) { throw 'Python/skf import failed' }
$versionText = ($versions | Out-String).Trim()
if ($versionText -notmatch 'scikit-rf 2\.3\.0' -or $versionText -notmatch 'numpy 2\.5\.5' -or $versionText -notmatch 'scipy 1\.18\.1' -or $versionText -notmatch 'pandas 3\.1\.2') { throw "Unexpected package versions:`n$versionText" }
$vtext = (& $NgExe --version 2>&1 | Out-String)
if ($LASTEXITCODE -ne 0 -or $vtext -notmatch 'ngspice-47') { throw 'ngspice --version did not report ngspice-47' }
$appRoot = (Resolve-Path -LiteralPath (Join-Path $Root '..\..')).Path
$worker = Join-Path $appRoot 'plugins\rf-circuit-sim\rf_worker.py'
if (-not (Test-Path -LiteralPath $worker -PathType Leaf)) { throw "Plugin worker not found: $worker" }
$probeLines = '{"tool":"rf_engine_probe","args":{}}' | & $VenvPy $worker $appRoot 2>$null
if ($LASTEXITCODE -ne 0) { throw 'rf_worker.py rf_engine_probe failed' }
$lastLine = @($probeLines)[-1]
$probe = $lastLine | ConvertFrom-Json
if (-not $probe.ready -or -not $probe.smokeTest.passed) { throw 'RF smoke test did not pass' }

Write-Host ''
Write-Host 'Axiom RF backend is ready.'
Write-Host "  ngspice: $NgExe"
Write-Host "  python:  $VenvPy"
Write-Host "  packages: $($versionText -replace "`r?`n", '; ')"
Write-Host "  probe: ready=$($probe.ready), smoke passed=$($probe.smokeTest.passed), maxAbsError=$($probe.smokeTest.maxAbsErrorVsClosedForm)"
Write-Host "  next:   node --test tests/rf-circuit-sim.test.mjs  (from $appRoot)"
