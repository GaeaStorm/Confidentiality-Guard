# Local agentic fine-tuning

This pipeline fine-tunes `Qwen/Qwen3-4B` with LoRA and GRPO. The policy model proposes privacy-preserving rewrites. A separate local agent executes both the original prompt and each proposed rewrite, then judges whether their task outputs remain semantically equivalent. Deterministic privacy and copy checks form a hard gate around that utility score.

The original prompt is sent only to the loopback evaluator configured by `CG_EVALUATOR_URL`. The client rejects non-loopback URLs.

## Apple Silicon smoke run

On a 24 GB Apple Silicon Mac, begin with the MLX QLoRA seed configuration before moving the adapter to a CUDA host for online GRPO:

```bash
cd training
./run_mlx_smoke.sh
```

This performs 20 deliberately short training iterations against synthetic examples and saves the adapter under `artifacts/mlx-qwen3-4b-generalizer-smoke`. It is a pipeline and memory check, not a production-quality fine-tune. Expand the reviewed dataset before a longer run.

Use `./run_mlx_compare.sh` to compare the base model and saved adapter on the held-out smoke prompt. The first completed run is recorded in [runs/2026-10-30-mlx-smoke.md](runs/2026-10-30-mlx-smoke.md).

## 1. Start local inference

Use a vetted GGUF converted from the official `Qwen/Qwen3-4B` weights with `llama-server`. Pin the file digest in a managed deployment:

```bash
llama-server -m /absolute/path/to/qwen3-4b-q4_k_m.gguf --host 127.0.0.1 --port 8080 -c 8192
```

The browser extension discovers the loaded model from `/v1/models`; serving a merged fine-tune later requires no extension change.

## 2. Test the reward loop

```bash
cd training
python -m venv .venv
source .venv/bin/activate
pip install -e '.[test]'
pytest
python -m agentic_rl.evaluate_pair \
  --source 'Acme asks about witness Jordan Rivera. Draft an outline.' \
  --candidate 'A company asks about a witness. Draft an outline.' \
  --sensitive-term Acme --sensitive-term 'Jordan Rivera'
```

## 3. Train

Run the evaluator server on loopback, install the training dependencies, and start GRPO:

```bash
pip install -e '.[train,quantized]'
CG_EVALUATOR_URL=http://127.0.0.1:8080 \
python -m agentic_rl.train_grpo \
  --dataset examples/synthetic-prompts.jsonl \
  --model Qwen/Qwen3-4B \
  --output-dir artifacts/qwen3-4b-generalizer-lora \
  --use-4bit
```

GRPO samples four candidate rewrites per source. Each reward is:

```text
0.60 × output equivalence + 0.40 × privacy − near-copy penalty
```

Candidates retaining too many declared sensitive terms are capped at a non-positive reward. Do not train on live client text until data governance, consent, isolation, retention, and deletion controls are approved. Keep a held-out set and run the repository's re-identification benchmark before promoting an adapter.

For a first production-quality run, seed the adapter with supervised examples before GRPO, keep the evaluator model fixed for the whole experiment, and have humans review a stratified sample of high-reward and borderline candidates.

## 4. Merge and serve the result

Merge the LoRA adapter, then use the `convert_hf_to_gguf.py` and `llama-quantize` utilities from your pinned llama.cpp checkout:

```bash
python -m agentic_rl.merge_adapter \
  --base-model Qwen/Qwen3-4B \
  --adapter artifacts/qwen3-4b-generalizer-lora \
  --output-dir artifacts/qwen3-4b-generalizer-merged

python /path/to/llama.cpp/convert_hf_to_gguf.py \
  artifacts/qwen3-4b-generalizer-merged \
  --outfile artifacts/qwen3-4b-generalizer-f16.gguf \
  --outtype f16

/path/to/llama.cpp/build/bin/llama-quantize \
  artifacts/qwen3-4b-generalizer-f16.gguf \
  artifacts/qwen3-4b-generalizer-q4_k_m.gguf Q4_K_M

llama-server -m artifacts/qwen3-4b-generalizer-q4_k_m.gguf \
  --host 127.0.0.1 --port 8080 -c 8192
```

Reload the extension and select **Check again** in Settings. Because the extension discovers the loaded model, it will use the fine-tuned model automatically.
