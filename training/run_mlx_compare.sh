#!/bin/sh
set -eu

PATH="/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin"
export PATH
MLX_MPI_LIBNAME="/dev/null"
export MLX_MPI_LIBNAME

.venv/bin/python -m agentic_rl.smoke_generate
.venv/bin/python -m agentic_rl.smoke_generate --adapter artifacts/mlx-qwen3-4b-generalizer-smoke
