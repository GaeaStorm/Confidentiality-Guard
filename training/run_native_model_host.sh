#!/bin/sh
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
PATH="/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin"
export PATH
MLX_MPI_LIBNAME="/dev/null"
export MLX_MPI_LIBNAME
HF_HUB_OFFLINE=1
export HF_HUB_OFFLINE
TRANSFORMERS_OFFLINE=1
export TRANSFORMERS_OFFLINE

exec "$SCRIPT_DIR/.venv/bin/python" "$SCRIPT_DIR/native_model_host.py"
