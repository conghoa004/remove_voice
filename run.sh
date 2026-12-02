#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

PORT="${1:-${PORT:-8083}}"
BIND_HOST="${2:-${BIND_HOST:-127.0.0.1}}"

if [[ ! -x "$SCRIPT_DIR/.venv/bin/python" ]]; then
  if command -v python3 >/dev/null 2>&1; then
    BASE_PY="python3"
  else
    BASE_PY="python"
  fi
  echo "Creating virtual environment at .venv..."
  "$BASE_PY" -m venv "$SCRIPT_DIR/.venv"
fi

PYTHON_BIN="$SCRIPT_DIR/.venv/bin/python"

if ! "$PYTHON_BIN" -c "import fastapi, uvicorn" >/dev/null 2>&1; then
  echo "Installing web dependencies from requirements.txt..."
  "$PYTHON_BIN" -m pip install -r "$SCRIPT_DIR/requirements.txt"
fi

if ! "$PYTHON_BIN" -m pip show bs-roformer-infer >/dev/null 2>&1; then
  echo "Installing bs-roformer-infer..."
  "$PYTHON_BIN" -m pip install "bs-roformer-infer @ git+https://github.com/openmirlab/bs-roformer-infer.git"
fi

exec "$PYTHON_BIN" -m uvicorn app.main:app --host "$BIND_HOST" --port "$PORT" --reload
