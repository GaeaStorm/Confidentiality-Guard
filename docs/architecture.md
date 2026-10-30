# Architecture

## Enforcement layers

The browser extension is the first enforcement layer because it can intervene before a browser submission on both macOS and Windows without intercepting TLS. A production deployment should combine it with two additional layers:

- **Managed SaaS controls:** approved enterprise tenants, retention settings, SSO, audit logs, ethical walls, and contractual data-handling rules.
- **Endpoint controls:** a signed native companion or existing enterprise DLP for native ChatGPT, Word/Outlook add-ins, drag-and-drop, and binary document inspection.
- **Network controls:** DNS/SWG/CASB rules for unsanctioned AI destinations and personal tenants. Network controls should classify metadata and identity; avoid ad hoc TLS interception where privileged legal content would be exposed to another processor.

## Request flow

1. A content script observes an in-scope paste, send, form submission, or file selection.
2. For text, deterministic detectors, local entity recognition, and narrative-linkage checks run in the page's extension-isolated world.
3. For a supported attachment, the extension extracts text locally. If the user chooses anonymization, it creates a new scrubbed file locally and substitutes that copy before the page receives the file-selection event.
4. The shared policy engine combines finding categories with destination identity and the administrator's `can_ignore` or `must_adjust` flag policy.
5. The action is allowed, anonymized, generalized, confirmed, or blocked. A hard block is never overridable.
6. Generalization is optional and uses an OpenAI-compatible model server bound to `127.0.0.1:8080`. The recommended model is `Qwen/Qwen3-4B`; the extension discovers the loaded model ID so a fine-tuned replacement can be served without changing the extension. There is no remote-model fallback. The generated text passes through the deterministic privacy engine before insertion.
7. The background worker stores a metadata-only event. Production deployments can forward the same schema to an encrypted collector.

The policy engine has no browser dependency. Native agents and server-side gateways can use the same `Finding`, `Rule`, and `Evaluation` model. The separate de-identification engine converts matter text into semantic placeholders, evaluates residual linkage risk, and keeps reversal material inside the trusted local boundary. See [Legal-matter de-identification](deidentification.md).

The prototype keeps recognition in the extension's isolated execution boundary and makes no application-server request. Cross-origin loopback requests are made by the extension background worker, not by the content script. A hardened deployment should package and authenticate the local server as a signed native companion, pin the model digest, and reject non-loopback binding. Privacy releases are gated by the synthetic and controlled-corpus re-identification benchmark, not only detector unit tests.

## Why deterministic rules first

Legal confidentiality decisions need predictable behavior, offline operation, and an explanation suitable for audit. Regex and checksums will not recognize every confidential fact, but they provide a testable baseline. The local generative model proposes a rewrite; it does not make the enforcement decision. The deterministic privacy and policy engines remain the decision points.

## Document boundary

The browser bundle currently handles plain text, `.docx`, `.xlsx`, and text-bearing PDF files up to 20 MB. Word and Excel packages are unzipped and rewritten in memory. PDF text is extracted locally and a text-only sanitized PDF is generated. Legacy Office formats, encrypted files, image-only PDFs, embedded objects, and layout-perfect redaction require a later native helper and local OCR pipeline.

## Destination identity

Hostname matching is only a bootstrap mechanism. A production build must distinguish:

- approved enterprise tenant vs. personal account;
- correct geographic/data-residency environment;
- allowed matter/client vs. conflicted or walled matter;
- approved feature vs. third-party connector or action with different data handling.

Use administrator-signed tenant claims, an enterprise gateway, or supported vendor admin APIs. Do not scrape user-visible organization names and treat them as authoritative.
