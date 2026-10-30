# Local recognition and semantic generalization

## Boundary

Recognition runs before deterministic scrubbing and must run inside the trusted endpoint boundary. A recognizer receives raw legal text, so a cloud NER API would defeat the design.

`LocalEntityRecognizer` is an asynchronous interface returning source offsets, entity kind, confidence, and recognizer name. Source values remain local and are converted into the existing matter dictionary. Audit summaries contain only counts by kind and model name.

## Built-in modes

### Legal rules baseline

`RuleBasedLegalRecognizer` recognizes high-confidence legal roles and fact types:

- labeled witnesses, experts, judges, clients, parties, and counsel;
- percentages, counts, durations, and measurements;
- mixed alphanumeric project/product codes; and
- long distinctive quotations.

Likely multi-token personal names are transformed at the default threshold, and later surname references share the same placeholder. Inferred locations remain deliberately lower confidence unless another rule or matter dictionary confirms them.

### Strict semantic mode

`StrictLegalFactRecognizer` removes longer causal and quantitative clauses introduced by terms such as “after,” “when,” “involving,” “covering,” and “tied to.” This materially reduces narrative fingerprinting but can remove facts necessary for legal analysis. It must therefore be an explicit mode, not an invisible default.

### On-device model adapter

`TokenClassificationRecognizer` accepts an injected token-classification pipeline and maps person, organization, and location labels into local entity kinds. The package does not download a model and does not depend directly on a model vendor.

Transformers.js supports token classification with ONNX models in browsers and Node, but its normal first use may download and cache model files. A production native host must ship an approved model locally, verify its digest, pin its version and license, and disable remote-model loading before constructing the injected pipeline. See the [Transformers.js pipeline documentation](https://github.com/huggingface/transformers.js/blob/main/packages/transformers/docs/source/pipelines.md).

The model should run in a native host or dedicated worker, not in every page content script. Recommended production controls:

- no network permission in the inference process;
- signed, versioned ONNX weights;
- fixed tokenizer and label map;
- confidence calibration on legal text;
- bounded input chunks with overlap;
- no prompt or entity-value logs; and
- regression evaluation before a model update is released.

## Confidence behavior

Accepted predictions become semantic placeholders. Predictions below `minimumConfidence` remain unchanged and create a `possible_proper_name` residual signal. This prevents an uncertain model from silently rewriting legally meaningful text while still preventing automatic transmission.

Overlapping predictions are resolved in favor of the higher-confidence, longer span. For example, a high-confidence `witness` span wins over a low-confidence generic `person` prediction covering the same name.

## Narrative fingerprinting

Names and noun phrases are only one confidentiality channel. `analyzeNarrativeFingerprint()` separately scores combinations that can identify a source or matter:

- a request to review a specific attached document;
- an exact number of questions, offices, entities, interviews, or transactions;
- three or more named jurisdictions; and
- a specialized tax, offshore-structure, investigation, or transaction issue cluster.

No single ordinary legal term is enough. Multiple signals create a composite fingerprint and a `flag` action. This preserves legal facts for the lawyer to review rather than silently deleting the facts that make the request useful.

For paraphrases, the engine accepts a `LocalTextEmbedder` and a vector-only local reference index. `BundledLegalSemanticEmbedder` is the zero-network browser baseline: it normalizes legal concepts, hashes unigram and phrase features into a 512-dimensional vector, and compares that vector with bundled synthetic risk prototypes. It is small enough to ship inside the extension and performs no model download.

Managed production installs can replace that baseline with a signed local neural embedding model through the same interface. Reference vectors should be precomputed inside the trusted firm boundary. Reports expose a similarity signal and aggregate match count, not the source-document or matter identity.

## Utility-preserving generalization

The browser extension asks an open-weight model behind an OpenAI-compatible loopback server to rewrite a flagged prompt. The recommended model is `Qwen/Qwen3-4B`, served by `llama-server` on `127.0.0.1:8080`. Its instruction preserves the legal task, requested deliverable, doctrines, procedural posture, and legally material relationships while broadening exact dates, counts, locations, provenance, quotations, and unusual combinations. The result is then anonymized and scored again locally; a still-linkable rewrite receives one additional abstraction pass.

This feature never falls back to a hosted model. Model acquisition and lifecycle are external to the extension so a base model can be replaced by a merged fine-tune without changing browser code. If the local server is unavailable, the extension leaves the source untouched and asks the user to edit it manually.
