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

exec .venv/bin/python -m mlx_lm server \
  --model Qwen/Qwen3-4B-MLX-4bit \
  --host 127.0.0.1 \
  --port 8080 \
  --temp 0.2 \
  --max-tokens 384 \
  --chat-template-args '{"enable_thinking":false}' \
  --decode-concurrency 1 \
  --prompt-concurrency 1 \
  --log-level INFO
