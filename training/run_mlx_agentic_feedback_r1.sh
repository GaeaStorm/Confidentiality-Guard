#!/bin/sh
set -eu

PATH="/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin"
export PATH
MLX_MPI_LIBNAME="/dev/null"
export MLX_MPI_LIBNAME
HF_HUB_OFFLINE=1
export HF_HUB_OFFLINE
TRANSFORMERS_OFFLINE=1
export TRANSFORMERS_OFFLINE

.venv/bin/python -m agentic_rl.mlx_round
exec .venv/bin/python -m mlx_lm lora --config mlx-agentic-feedback-r1.yaml
