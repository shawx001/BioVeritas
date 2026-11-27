# Prepare the fixed hardware and experimental-reference diagnostic on Windows.
# CUDA calls use the installed NVIDIA driver. Python 3.11+ is sufficient.
[CmdletBinding()]
param(
    [string]$Python = "python",
    [string]$DiagnosticDir = (Join-Path $PSScriptRoot "../.diagnostics"),
    [switch]$FetchReference,
    [switch]$InstallFixedModels
)
$ErrorActionPreference = "Stop"
$destination = [IO.Path]::GetFullPath($DiagnosticDir)
[void][IO.Directory]::CreateDirectory($destination)
$environmentDir = Join-Path $destination "venv"
$interpreter = Join-Path $environmentDir "Scripts/python.exe"
if (!(Test-Path -LiteralPath $interpreter -PathType Leaf)) {
    & $Python -m venv --without-pip $environmentDir
    if ($LASTEXITCODE -ne 0) { throw "Python environment creation failed." }
}
if ($FetchReference -or $InstallFixedModels) {
    $expected = "66594e3f81cbc1d4a028e0410f3ff4c37057e53afa239ec38007de9727f147c0"
    $target = Join-Path $destination "3I40.cif"
    $part = Join-Path $destination ([Guid]::NewGuid().ToString() + ".part")
    try {
        Invoke-WebRequest -UseBasicParsing -Uri "https://files.rcsb.org/download/3I40.cif" -OutFile $part
        if ((Get-FileHash -Algorithm SHA256 -LiteralPath $part).Hash.ToLowerInvariant() -ne $expected) {
            throw "RCSB reference differs from the verified 3I40 snapshot."
        }
        [IO.File]::Copy($part, $target, $true)
    } finally {
        if ([IO.File]::Exists($part)) { [IO.File]::Delete($part) }
    }
}
$env:BIO_REFERENCE_DIR = $destination
if ($InstallFixedModels) {
    $root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
    $gpuEnv = Join-Path $root '.gpu-reference'
    $gpuPython = Join-Path $gpuEnv 'Scripts/python.exe'
    if (!(Test-Path -LiteralPath $gpuPython)) {
        & $Python -m venv $gpuEnv
        if ($LASTEXITCODE) { exit $LASTEXITCODE }
    }
    & $gpuPython -m pip install 'torch==2.7.1' --index-url 'https://download.pytorch.org/whl/cu128'
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
    & $gpuPython -m pip install 'setuptools<81' wheel 'packaging<26' 'transformers==4.48.3'
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
    & $gpuPython -m pip install --no-build-isolation 'boltz==0.4.1' 'rdkit==2024.9.6'
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
    & $gpuPython (Join-Path $PSScriptRoot 'fetch_reference_weights.py') (Join-Path $destination 'weights')
    if ($LASTEXITCODE) { exit $LASTEXITCODE }
}
& $interpreter (Join-Path $PSScriptRoot "verify_rtx5080.py")
exit $LASTEXITCODE
