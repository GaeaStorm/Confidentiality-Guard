#!/bin/sh
set -eu

# Keep Conda's MPICH binaries out of MLX's single-device startup path.
PATH="/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin"
export PATH
MLX_MPI_LIBNAME="/dev/null"
export MLX_MPI_LIBNAME

exec .venv/bin/python -m mlx_lm lora --config mlx-smoke.yaml
