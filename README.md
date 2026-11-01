# Confidentiality Guard

An early, local-first DLP guard for text and files submitted to ChatGPT, Clio, and Harvey in Chromium-based browsers on macOS and Windows.

## What works in this MVP

- Scans pasted text, form submissions, Enter-to-send actions, and local file uploads.
- Detects credentials, private keys, government IDs, payment cards, financial identifiers, privilege markers, confidentiality labels, legal matter IDs, health identifiers, and email addresses.
- Applies destination-aware `allow`, `warn`, or `block` rules.
- Stores audit metadata locally without storing source text or matched values.
- Accepts a locally configured policy or an organization-managed Chrome policy under the `policy` storage key.
- Converts ordinary identifiers into readable local pseudonyms or non-routable, format-preserving values.
- Flags linkable legal narratives using document, structural, jurisdiction, issue-cluster, and optional local semantic-similarity signals.
- Offers separate **Anonymize** and **Generalize** actions: deterministic identifier replacement plus an optional open-weight language model served only on loopback.
- Uses a confidentiality-first profile: private names become stable generic names, emails/phones/SSNs become literal placeholders, and locations are generalized unless the minimum jurisdiction is legally material.
- Scrubs text files, modern `.docx`/`.xlsx` files, and text-bearing PDFs in the browser before upload.
- Lets policy owners choose whether flagged narratives can be ignored or must be adjusted.
- Ships a zero-network semantic baseline and a 34-case narrative calibration benchmark.

This is a working prototype, not a complete DLP product. It does not decrypt TLS, inspect native desktop apps, identify the signed-in tenant reliably, or resist a user who can disable the extension. Legacy `.doc`/`.xls`, image-only PDFs, and document layout-perfect redaction are not yet supported. See [Threat model](docs/threat-model.md).

## Run it

```bash
pnpm install
pnpm test
pnpm build
```

Load `apps/browser-extension/dist` as an unpacked extension:

1. Open `chrome://extensions` or `edge://extensions`.
2. Enable Developer mode.
3. Choose **Load unpacked** and select the `dist` directory.
4. Pin the extension, open its popup, and choose **Open safe test lab**.
5. Pick a simulated destination and try **Names + IDs**, **Narrative fingerprint**, and **Semantic paraphrase**. Nothing entered in the test lab is transmitted.

The UI presents four separate outcomes: `allow`, `sanitize`, `flag`, and `block`. **Anonymize** replaces detected identifiers locally. **Generalize** uses an open-weight model behind a local OpenAI-compatible server and then runs the result back through the local privacy engine. A policy setting controls whether a user may continue past a `flag`; hard `block` decisions cannot be overridden.

The recommended model is the Apache-2.0-licensed `Qwen/Qwen3-4B`, served with `llama-server` on `127.0.0.1:8080`. Start it before using Generalize:

```bash
llama-server -m /absolute/path/to/qwen3-4b-q4_k_m.gguf --host 127.0.0.1 --port 8080 -c 8192
```

The extension discovers the model ID from the server and never falls back to a cloud model. Prompt and document contents are not sent to an application server by this project. See [the agentic fine-tuning guide](training/README.md) for LoRA/GRPO training and reward evaluation.

When using the MLX model and fine-tuned adapter included in this workspace, run `pnpm model:serve` instead of the generic `llama-server` command. Keep it running while the extension is active, then reload the unpacked extension after rebuilding it.

After the safe lab works, visit a covered site and paste the same synthetic privileged example into a composer. The extension should interrupt the paste before any submission. Do not use real client or employee data for testing.

The default policy is intentionally conservative: credentials are blocked everywhere, regulated identifiers are blocked in ChatGPT, privileged content in ChatGPT causes a warning, and high-risk content in Clio or Harvey causes a warning. This is not a judgment that one service is categorically safe or unsafe; production policy must reflect the exact contract, tenant, workspace, matter, ethical wall, and client instruction.

## Repository layout

```text
apps/browser-extension/       Manifest V3 extension for Chrome and Edge
packages/policy-engine/       Browser-independent detectors and policy evaluation
packages/deidentification-engine/ Local legal pseudonymisation and linkage-risk analysis
packages/reidentification-benchmark/ Synthetic attacker-style privacy regression suite
training/                       Local LoRA/GRPO pipeline with agentic utility rewards
docs/                         Architecture, threat model, and rollout notes
policies/                     Example organization policy
```

## Near-term production path

1. Add tenant identity and approved-workspace verification instead of trusting only the hostname.
2. Integrate the de-identification engine with a matter dictionary sourced from the firm’s DMS, Clio, and ethical-wall system.
3. Sign policy bundles, distribute them through MDM, and make the extension force-installed.
4. Add layout-preserving Office/PDF redaction and local OCR, potentially through a signed native helper.
5. Add an encrypted event collector with short retention and role-based access.
6. Extend enforcement to native apps through Microsoft Purview Endpoint DLP and macOS Endpoint Security/network controls, or a small signed native agent.

## Privacy principle

Classification happens on-device. An audit event contains only time, service, hostname, decision, finding categories, matched rule IDs, and interaction type. Do not add snippets, hashes of source text, or full filenames to telemetry without a separately reviewed privacy design.
