# Legal re-identification benchmark

## Purpose

The benchmark asks an attacker-style question: given transformed matter text and a corpus of public case summaries, can the target matter still be identified?

This is different from measuring whether names and email addresses were removed. It evaluates linkage through remaining narrative facts.

## Current synthetic corpus

The checked-in corpus contains eight invented matters in four deliberately similar pairs:

- two product-failure matters;
- two employment matters;
- two security incidents; and
- two acquisition matters.

Each matter includes a private narrative, public summary, target ID, and local matter dictionary. No real person, client, docket, or dispute is used.

## Attack

The baseline attacker:

1. tokenizes the transformed narrative and each public candidate;
2. removes placeholders and common legal stop words;
3. constructs TF-IDF vectors;
4. ranks candidate matters by cosine similarity; and
5. records the target’s rank and uniquely linking terms.

Reported metrics are:

- **top-1 accuracy:** fraction where the attacker’s first result is correct;
- **top-3 recall:** fraction where the target remains among the first three;
- **mean reciprocal rank:** average inverse target rank;
- **mean anonymity-set size:** candidates within 90% of the top similarity score; and
- **mean unique linking terms:** retained terms appearing in only the target public summary.

Run it with:

```bash
pnpm --filter @confidentiality-guard/reidentification-benchmark benchmark
```

Pass `-- --gate` to return a failing process status when the recommended thresholds are missed.

## Initial baseline

On the initial eight-matter corpus:

| Mode | Top-1 | Top-3 | MRR | Mean anonymity set | Unique linking terms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Original | 1.000 | 1.000 | 1.000 | 1.000 | 6.500 |
| Dictionary scrub | 1.000 | 1.000 | 1.000 | 1.000 | 3.250 |
| Local recognition | 0.875 | 1.000 | 0.938 | 1.250 | 2.625 |
| Strict generalization | 0.500 | 0.875 | 0.682 | 1.250 | 1.000 |

The strict mode improves privacy materially but still fails the recommended pilot gate of top-1 ≤ 0.25, top-3 ≤ 0.50, and mean anonymity set ≥ 3. It is intentionally not release-ready.

## Narrative flag benchmark

The suite also contains 24 synthetic classification cases: 12 high-linkability prompt fingerprints and 12 hard negatives. The positives combine document type, exact structure, jurisdiction sets, specialized legal issues, and paraphrases; negatives isolate those features so the engine does not flag ordinary comparisons, public lessons, fictional exercises, or generic requests to review a memo.

The rule-only baseline currently has precision 1.000, recall 0.667, and false-positive rate 0.000. Rules plus the bundled local semantic baseline reach precision 1.000, recall 1.000, and false-positive rate 0.000, passing the checked-in calibration gate. This only confirms the synthetic regression cases. It is not a production performance claim; firm-approved historical examples and independent red-team paraphrases must be added before pilot thresholds are selected.

## Limitations and next corpus

TF-IDF is a weak attacker. A production benchmark should add local embedding retrieval, fuzzy quotation search, knowledge-graph linkage, and a human red-team. The synthetic corpus must grow to hundreds of matters with decoys matched by practice area and procedural posture. Real matters may only be added through a reviewed, access-controlled evaluation enclave with results exported as aggregate metrics.

NIST recommends measurable de-identification performance and re-identification studies rather than relying on masking alone. See [NIST SP 800-188](https://www.nist.gov/publications/de-identifying-government-datasets-techniques-and-governance).
