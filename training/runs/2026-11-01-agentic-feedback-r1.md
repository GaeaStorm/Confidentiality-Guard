# Apple Silicon agentic feedback round 1 — 2026-11-01

## Objective

Replace the evaluation-only MLX round with a local generate–critique–retry–score–fine-tune loop. Use raw prompts throughout, reject privacy leaks and reward hacking, and update a fresh Qwen3-4B LoRA adapter without CUDA.

## Pipeline

- Base policy and frozen evaluator: `Qwen/Qwen3-4B-MLX-4bit`
- Ten raw synthetic training matters
- Two initial samples per matter, each followed by one critic-guided retry
- Downstream execution of the source and candidate prompts
- Semantic-output comparison plus deterministic confidentiality gates
- Hard rejection for direct identifiers, missing required placeholders, undeclared angle-bracket placeholders, declared sensitive terms, or missing material terms
- Reward-ranked passing candidates converted into prompt-masked MLX LoRA examples

The first corrected selection round passed 4 of 10 matters. The generated split contained two training examples, one validation example, and one test example. This is intentionally a demonstrator-sized run, not a production corpus.

## Training

- Fine-tune type: LoRA on the final 8 layers
- Trainable parameters: 3.670 million (0.091%)
- Batch size: 1
- Learning rate: `3e-6`
- Iterations: 20
- Initial validation loss: 1.035
- Final validation loss: 0.295
- Adapter: `training/artifacts/mlx-qwen3-4b-agentic-feedback-r1/adapters.safetensors`

## Frozen held-out regressions

The two user-reported failure prompts were excluded from candidate generation and training.

### Criminal-client prompt

The base model retained the account suffix and employee ID. The trained adapter replaced both, producing zero direct-identifier leaks and all required placeholders. It still removed the legally material New York jurisdiction with the street address, so it failed the material-preservation gate.

### Offshore-tax prompt

Both the base and trained adapter preserved the material tax jurisdictions and requested analysis. Both retained the identifying questionnaire count of 14, so both failed the privacy gate.

## Promotion status

Not promoted. The adapter demonstrates that the local feedback loop can improve identifier removal, but the corpus is too small and both held-out regressions still fail at least one hard gate. The extension continues to serve the base model until a later adapter passes the frozen suite.
