# Local Lens

Local Lens checks legal drafts and supported attachments on your device. Review a proposed change over the ChatGPT or Claude composer, apply it to the draft, then decide when to send. The extension also covers Clio and Harvey.

![Local Lens reviewing a synthetic ChatGPT draft](docs/ui-warning.png)

[Claude review](docs/ui-claude.png) · [Minimized review](docs/ui-mini.png) · [Silver glass](docs/ui-silver.png) · [Toolbar popup](docs/ui-popup.png)

[Contextual warning](docs/ui-context.png) · [Settlement review](docs/ui-settlement.png) · [Undo](docs/ui-undo.png) · [Local processing](docs/ui-processing.png)

These screenshots show the unpacked extension over simulated chat pages with fictional details and simulated model responses. The model status in the screenshots reflects the test environment.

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
4. If upgrading, reload the extension. Allow access to `https://claude.ai/*` when prompted and refresh any open chat tabs. Pin Local Lens and select **Open workspace**. The optional quick tour is also available from the information button.
5. Under **Prompt review**, choose a simulated destination and try **Names & IDs**, **Four-city investigation**, **Credential** and **Public filing**. Use synthetic material only. The workspace does not submit drafts to the simulated sites.
6. Under **PDF review**, open a searchable PDF, identify figures to keep, inspect the proposed changes and confirm before exporting. Check images and logos manually. Every page needs searchable text and must be upright. Limits are 20 MB and 300 pages. An anonymized PDF attached directly through a site becomes a text-only copy.

[Prompt workspace](docs/ui-preview.png) · [Dark theme](docs/ui-dark.png) · [PDF review](docs/ui-pdf.png)

### Try the chat demo

Open [the rehearsal guide](docs/demo.html) from your local checkout for three copyable drafts, opening and closing title cards and a timed walkthrough. The witness and settlement examples work with the local language model turned off.

1. Open `chatgpt.com` or `claude.ai` in a test profile. Check that the toolbar says **Local Lens active** and names the expected site. Leave Personal mode off.
2. Paste this fictional draft into the composer. Standard identifier checks work without a model.

   > Witness Jordan Rivera can be reached at (212) 555-0198. Draft a follow-up about the seven-day deadline.

3. Press and hold **Hold to compare** with the mouse, Space or Enter. Release to see the revision. Select a highlight to edit that replacement. Confirm the seven-day deadline appears in both drafts.
4. Select **Apply changes**. The draft should keep the deadline. **Undo** restores an unchanged draft for up to 12 seconds in the same chat. Stop before sending anything.
5. The floating lens opens a processing summary. **Settings → Appearance** can hide the idle shortcut while keeping warnings and undo available.

With focus inside the review, **⌘ Return** on Mac or **Ctrl Enter** on Windows activates the primary action. For narrative warnings this first creates a preview. The shortcut never chooses the one-time exception. **Esc** closes an open disclosure or dismisses the review. **Settings → Appearance → Light** changes the graphite overlay to silver. **Reduce transparency** makes it opaque.

### Reviewing a draft

On covered sites, paste a synthetic prompt or attempt to send one. The site can read text entered in its editor, including a paste before Local Lens reviews it. Only the workspace checks while you type.

- The comparison checks recognized English date, amount and deadline wording. It cannot verify legal meaning. Reformatting, changing or dropping a detected phrase can require acknowledgment before applying a revision. New edits rerun this comparison.
- A clear check leaves the composer uninterrupted. This does not guarantee confidentiality.
- For identifiers, inspect the highlighted replacements and select **Apply changes**. For a matter warning, **Generalize** creates a local proposal. Check facts, deadlines and legal meaning first.
- Applying a revision updates the draft. Send with the site's own controls when ready. Local Lens evaluates the revised text on that attempt. Drag the heading, collapse the panel or press Escape to return to the original editor.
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

The default policy blocks credentials on covered sites, restricts regulated identifiers on ChatGPT and Claude, and warns about high-risk content in Clio and Harvey. A removable identifier can trigger a proposed revision. Existing custom and organization-managed policies keep their own rules. Review them for the `claude` service before rollout. Production policy must reflect the exact contract, tenant, workspace, matter, ethical wall and client instruction.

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
