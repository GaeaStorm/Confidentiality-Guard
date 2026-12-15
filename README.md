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
- Offers broader rewrites for distinctive scenarios using a local language model.
- Scrubs text files, modern `.docx`/`.xlsx` files, and text-bearing PDFs in the browser before upload.
- Lets policy owners choose whether flagged narratives can be ignored or must be adjusted.
- Ships a zero-network semantic baseline and a 34-case narrative calibration benchmark.

This is a working prototype, not a complete DLP product. It does not decrypt TLS, inspect native desktop apps, identify the signed-in tenant reliably, or resist a user who can disable the extension. Legacy `.doc`/`.xls`, image-only PDFs, and document layout-perfect redaction are not yet supported. See [Threat model](docs/threat-model.md).

## Run it

```bash
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm build
```

Load `apps/browser-extension/dist` as an unpacked extension.

1. Open `chrome://extensions` or `edge://extensions`.
2. Enable Developer mode.
3. Choose **Load unpacked** and select the `dist` directory.
4. Pin the extension and select **Open workspace**. The optional quick tour is also available from the information button.
5. Under **Prompt review**, choose a simulated destination and try **Names & IDs**, **Four-city investigation**, **Credential** and **Public filing**. Use synthetic material only. The workspace does not submit drafts to the simulated sites.
6. Under **PDF review**, open a searchable PDF, identify figures to keep, inspect the proposed changes and confirm before exporting. Check images and logos manually. Every page needs searchable text and must be upright. Limits are 20 MB and 300 pages. An anonymized PDF attached directly through a site becomes a text-only copy.

![Prompt review with synthetic identifiers](docs/ui-preview.png)

[Dark theme](docs/ui-dark.png) · [PDF review](docs/ui-pdf.png) · [Warning on a synthetic page](docs/ui-warning.png) · [Toolbar popup](docs/ui-popup.png)

### Reviewing a draft

On covered sites, paste a synthetic prompt or attempt to send one. The site can read text entered in its editor, including a paste before Guard reviews it. Only the workspace checks while you type.

- A clear check leaves the composer uninterrupted. This does not guarantee confidentiality.
- For identifiers, inspect the highlighted replacements and select **Apply changes**. For a matter warning, **Generalize details** creates a local proposal. Check facts, deadlines and legal meaning first.
- Applying a revision updates the draft. Send with the site's own controls when ready. Guard evaluates the revised text on that attempt. Drag the heading, collapse the panel or press Escape to return to the original editor.
- If permitted, **More options → Send original once** resumes the interrupted send immediately. Personal mode in the popup pauses eligible warnings on the current ChatGPT tab until reload or manual reset. Hard blocks always apply.
- **Settings → Protection** controls exceptions. Appearance is saved separately. Activity shows which checks raised a concern.

### Browser tests

After building the extension, install the Playwright test browser once and run the interaction suite.

```bash
pnpm --filter @confidentiality-guard/browser-extension exec playwright install chromium --no-shell
pnpm --filter @confidentiality-guard/browser-extension test:browser
```

The suite loads the built extension into a temporary Chromium profile. It uses synthetic destination pages and simulated native model replies. It exercises real PDF rendering, verification and download. See the [pilot checklist](docs/ui-pilot.md) for manual testing with the actual helper and destination editors.

### Local model

Standard checks work independently of model availability. For local generalization and PDF name grouping, see the [macOS native helper guide](packaging/macos/README.md). The Generalize action can also use a local development server.

The recommended model is the Apache-2.0-licensed `Qwen/Qwen3-4B`, served with `llama-server` on `127.0.0.1:8080`. Start it before using Generalize.

```bash
llama-server -m /absolute/path/to/qwen3-4b-q4_k_m.gguf --host 127.0.0.1 --port 8080 -c 8192
```

The extension discovers the model ID from the server and never falls back to a cloud model. Prompt and document contents are not sent to an application server by this project. See [the agentic fine-tuning guide](training/README.md) for LoRA/GRPO training and reward evaluation.

When using the MLX model and fine-tuned adapter included in this workspace, run `pnpm model:serve` instead of the generic `llama-server` command. Keep it running while the extension is active, then reload the unpacked extension after rebuilding it.

The default policy blocks credentials on covered sites, restricts regulated identifiers in ChatGPT and warns about high-risk content in Clio and Harvey. Replaceable identifiers can trigger a proposed revision. This is not a judgment that one service is categorically safe or unsafe; production policy must reflect the exact contract, tenant, workspace, matter, ethical wall, and client instruction.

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
