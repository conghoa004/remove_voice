param(
    [int]$Port = 8083,
    [string]$BindHost = "127.0.0.1"
)

$VenvPython = Join-Path $PSScriptRoot ".venv\Scripts\python.exe"
if (Test-Path $VenvPython) {
    & $VenvPython -m uvicorn app.main:app --host $BindHost --port $Port --reload
} else {
    python -m uvicorn app.main:app --host $BindHost --port $Port --reload
}
