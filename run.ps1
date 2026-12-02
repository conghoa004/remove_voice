param(
    [int]$Port = 8083,
    [string]$BindHost = "127.0.0.1"
)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

$VenvPython = Join-Path $PSScriptRoot ".venv\Scripts\python.exe"
if (-not (Test-Path $VenvPython)) {
    Write-Host "Creating virtual environment at .venv..."
    python -m venv (Join-Path $PSScriptRoot ".venv")
}

& $VenvPython -c "import fastapi, uvicorn" 2>$null
if ($LASTEXITCODE -ne 0) {
    Write-Host "Installing web dependencies from requirements.txt..."
    & $VenvPython -m pip install -r (Join-Path $PSScriptRoot "requirements.txt")
}

& $VenvPython -m pip show bs-roformer-infer 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
    Write-Host "Installing bs-roformer-infer..."
    & $VenvPython -m pip install "bs-roformer-infer @ git+https://github.com/openmirlab/bs-roformer-infer.git"
}

& $VenvPython -m uvicorn app.main:app --host $BindHost --port $Port --reload
