#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

PORT="${1:-${PORT:-8083}}"
BIND_HOST="${2:-${BIND_HOST:-127.0.0.1}}"

if command -v python3 >/dev/null 2>&1; then
  BASE_PY="python3"
elif command -v python >/dev/null 2>&1; then
  BASE_PY="python"
else
  echo "Error: Python 3 is not installed." >&2
  exit 1
fi

VENV_DIR="$SCRIPT_DIR/.venv"
VENV_PY="$VENV_DIR/bin/python"

# Repair or remove an incomplete .venv that lacks pip (common when ensurepip is missing)
if [[ -x "$VENV_PY" ]] && ! "$VENV_PY" -m pip --version >/dev/null 2>&1; then
  echo "Existing .venv is missing pip; attempting repair..."
  "$VENV_PY" -m ensurepip --upgrade >/dev/null 2>&1 || true
  if ! "$VENV_PY" -m pip --version >/dev/null 2>&1; then
    echo "Removing incomplete .venv..."
    rm -rf "$VENV_DIR"
  fi
fi

# Create .venv if missing (on Kaggle, reuse system site-packages for preinstalled CUDA PyTorch & wrapt)
if [[ ! -x "$VENV_PY" ]]; then
  echo "Creating virtual environment at .venv..."
  VENV_ARGS=()
  if [[ -d /kaggle || -n "${KAGGLE_KERNEL_RUN_TYPE:-}" ]]; then
    VENV_ARGS+=(--system-site-packages)
  fi
  if ! "$BASE_PY" -m venv "${VENV_ARGS[@]}" "$VENV_DIR" >/dev/null 2>&1; then
    rm -rf "$VENV_DIR"
  fi
fi

# Bootstrap pip into .venv if venv succeeded without ensurepip
if [[ -x "$VENV_PY" ]] && ! "$VENV_PY" -m pip --version >/dev/null 2>&1; then
  "$VENV_PY" -m ensurepip --upgrade >/dev/null 2>&1 || true
  if ! "$VENV_PY" -m pip --version >/dev/null 2>&1; then
    echo "Bootstrapping pip into .venv..."
    GET_PIP_TMP="$(mktemp)"
    if "$BASE_PY" -c "import urllib.request; urllib.request.urlretrieve('https://bootstrap.pypa.io/get-pip.py', '$GET_PIP_TMP')" >/dev/null 2>&1; then
      "$VENV_PY" "$GET_PIP_TMP" >/dev/null 2>&1 || true
    fi
    rm -f "$GET_PIP_TMP"
  fi
fi

if [[ -x "$VENV_PY" ]] && "$VENV_PY" -m pip --version >/dev/null 2>&1; then
  PYTHON_BIN="$VENV_PY"
else
  echo "Warning: Could not provision .venv with pip; falling back to $BASE_PY."
  PYTHON_BIN="$BASE_PY"
fi

if ! "$PYTHON_BIN" -c "import fastapi, uvicorn, importlib.metadata; importlib.metadata.version('python-multipart')" >/dev/null 2>&1; then
  echo "Installing web dependencies from requirements.txt..."
  "$PYTHON_BIN" -m pip install -r "$SCRIPT_DIR/requirements.txt"
fi

if ! "$PYTHON_BIN" -m pip show bs-roformer-infer >/dev/null 2>&1; then
  echo "Installing bs-roformer-infer..."
  "$PYTHON_BIN" -m pip install "bs-roformer-infer @ git+https://github.com/openmirlab/bs-roformer-infer.git"
fi

exec "$PYTHON_BIN" -m uvicorn app.main:app --host "$BIND_HOST" --port "$PORT" --reload
