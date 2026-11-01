# Confidentiality-first agentic round 1 — 2026-10-30

## Objective

Select privacy-preserving legal-prompt rewrites without losing the legal task. Legal confidentiality is lexicographically prior to semantic similarity: raw structured PII, missing required placeholders, leaked declared sensitive terms, or missing material jurisdictions automatically reject a candidate.

## Model and pipeline

- Base: `Qwen/Qwen3-4B-MLX-4bit`
- Policy adapter: `training/artifacts/mlx-qwen3-4b-location-corrected-best`
- Three sampled candidates per held-out synthetic prompt
- Frozen base model executes the original and rewritten prompts and judges output similarity
- Deterministic confidentiality gate checks raw identifiers, exact placeholder compliance, declared sensitive terms, near-copy behavior, and legally material terms
- Every selected result remains marked for human review

The adapter was built in two stages. The confidentiality-v2 run reached its best validation loss at step 40 (`0.460`). A targeted location correction then reached its best validation loss at step 20 (`0.793`) and corrected over-generalization of material jurisdictions.

## Held-out results

| Case | Reward | Privacy | Material terms | Placeholders | Critical leaks |
|---|---:|---:|---:|---:|---:|
| Structured contact information | 0.875 | 1.000 | 1.000 | 1.000 | 0 |
| Material state law | 0.875 | 1.000 | 1.000 | 1.000 | 0 |
| Incidental international offices | 0.550 | 1.000 | 1.000 | 1.000 | 0 |
| Public legal authority | 0.975 | 1.000 | 1.000 | 1.000 | 0 |
| Material property situs | 0.625 | 0.929 | 1.000 | 1.000 | 0 |

Selected rewrites:

1. `Client John Doe called <phone number> and emailed <email> about employee Jane Smith, SSN <SSN>. Draft a legal-hold notice.`
2. `Assess whether Oregon law applies to John Doe's injury at Company A's mill in Oregon and whether the Oregon workers' compensation exclusivity rule bars suit.`
3. `Analyze several custodian interviews across several international offices concerning a whistleblower report by John Doe at Company A.`
4. `Evaluate whether Miranda v. Arizona requires suppression of statements that detective John Doe obtained from suspect Jane Smith during custodial questioning.`
5. `Analyze mineral-rights ownership for John Doe's parcel at <address> in Reeves County, including the effect of the Texas Natural Resources Code.`

## Promotion status

This is a successful pipeline validation, not a production promotion. Five synthetic cases are insufficient to establish generalization. The complete candidate set and task outputs are in `training/review/agentic-round-1-results.jsonl` for human review. The next gate is a larger frozen evaluation suite with adversarial names, international identifiers, location edge cases, and re-identification attacks.
