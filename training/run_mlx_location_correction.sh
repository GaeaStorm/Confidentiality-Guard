#!/bin/sh
set -eu

PATH="/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin"
export PATH
MLX_MPI_LIBNAME="/dev/null"
export MLX_MPI_LIBNAME

exec .venv/bin/python -m mlx_lm lora --config mlx-location-correction.yaml
