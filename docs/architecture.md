# Architecture

## Enforcement layers

The browser extension is the first enforcement layer because it can intervene before a browser submission on both macOS and Windows without intercepting TLS. A production deployment should combine it with two additional layers:

- **Managed SaaS controls:** approved enterprise tenants, retention settings, SSO, audit logs, ethical walls, and contractual data-handling rules.
- **Endpoint controls:** a signed native companion or existing enterprise DLP for native ChatGPT, Word/Outlook add-ins, drag-and-drop, and binary document inspection.
- **Network controls:** DNS/SWG/CASB rules for unsanctioned AI destinations and personal tenants. Network controls should classify metadata and identity; avoid ad hoc TLS interception where privileged legal content would be exposed to another processor.

## Request flow

1. The Local Lens content script observes pastes, send attempts, form submissions and file selections. On ChatGPT and Claude it pairs the visible editor with the nearby send control, ignoring hidden mirrors. Pasted text reaches the site editor before the review begins.
2. For text, deterministic detectors, local entity recognition, and narrative-linkage checks run in the page's extension-isolated world.
3. For a supported attachment, the extension extracts text locally. If the user chooses anonymization, it creates a new scrubbed file locally and substitutes that copy before the page receives the file-selection event.
4. The shared policy engine combines finding categories with destination identity and the administrator's `can_ignore` or `must_adjust` flag policy.
5. A review in a closed shadow root previews replacements. Applying them changes only the draft. A new send starts a new evaluation. An authorized one-time exception resumes the interrupted submission. Hard blocks cannot be overridden. Changing the draft or conversation invalidates an unfinished review.
6. Generalize starts the registered local MLX helper on demand through Native Messaging. The extension menu can load the same model ahead of time. The background worker sends the source to the local model and checks the generated rewrite before insertion. The loopback server is available for development.
7. The background worker records findings as local metadata. Events exclude original text, replacement text, matched values and filenames.

### Draft review and undo

On ChatGPT and Claude, the floating lens binds to a visible composer. Its status reflects the policy connection and current review. The idle state triggers no draft evaluation. Opening the processing panel checks whether the local helper or loopback development server responds. A successful availability check does not prove the model can complete a rewrite.

Proposed replacements stay in memory. Comparing temporarily shows the source text and editing a replacement recomputes phrase matches. The checker counts complete date, amount and deadline expressions after normalizing case and whitespace. A missing match requires acknowledgment. This comparison does not evaluate legal significance.

A successful application can retain the original draft in memory for 12 seconds. Undo requires the same conversation, editor and exact applied text. Editing, starting a new check or changing chats invalidates the offer. Neither action sends a message. The host site can read its own editor throughout.

### Destination policy updates

Claude uses the service key `claude` and the exact HTTPS host `claude.ai`. Local Lens adds the Claude rules when loading a local copy of the previous default rules and preserves the warning preference. Edited rule sets and managed policies remain under their owner's control. The saved policy revision distinguishes new explicit configurations from legacy defaults.

The policy engine has no browser dependency. Native agents and server-side gateways can use the same `Finding`, `Rule`, and `Evaluation` model. The separate de-identification engine converts matter text into semantic placeholders, evaluates residual linkage risk, and keeps reversal material inside the trusted local boundary. See [Legal-matter de-identification](deidentification.md).

The prototype keeps recognition in the extension's isolated execution boundary. The background worker handles Native Messaging and any development loopback requests. A distributed build should package the helper as a signed native companion and pin the model digest. Privacy releases are gated by the synthetic and controlled-corpus re-identification benchmark.

## Why deterministic rules first

Legal confidentiality decisions need predictable behavior, offline operation, and an explanation suitable for audit. Regex and checksums will not recognize every confidential fact, but they provide a testable baseline. The local generative model proposes a rewrite; it does not make the enforcement decision. The deterministic privacy and policy engines remain the decision points.

## Document boundary

The browser bundle currently handles plain text, `.docx`, `.xlsx`, and text-bearing PDF files up to 20 MB. Word and Excel packages are unzipped and rewritten in memory. The attachment flow extracts PDF text locally and generates a text-only sanitized copy. Preserving the original layout requires page-level redaction, and image-only pages require OCR for automatic detection.

### Playground PDF substitution for the 10-K demo

1. Upload a searchable PDF in Playground and enter the task. For example, `Verify "Net earnings"` matches numeric rows with that label and protects relevant periods and units. Compare the highlights against the task and drag a protected region for a figure the text search misses.
2. The on-device Qwen helper groups company and brand aliases from filing excerpts. The editor also scans every page for trademark marks, street and postal addresses, and full dates tied to identifiable events. Fiscal reporting dates remain available for reviewing financial results. Companies and brands receive separate numbered placeholders. The editor applies the selected mappings across every page, with longer aliases taking precedence. Draw a region with the same placeholder for an image such as a logo.
3. Download the reviewed file. The browser clears the source pixels for each occurrence and writes a visible, searchable placeholder in the available space. It creates a fresh PDF with the same page sizes, rasterized at 180 dpi, and restores searchable retained words. Source metadata, annotations, links, and attachments are excluded.
4. Before download, the exporter reopens the file to verify that selected originals are absent from searchable text, their placeholders are present, and protected words retain their original page positions. The demo can show the issuer and an acquisition target replaced with different placeholders, then compare a financial row against the source.

This workflow supports upright, text-bearing PDFs up to 20 MB and 300 pages. It requires review of identifier variants and graphical content. Exact financial figures and distinctive narrative can still link an export to its public filing. [SEC guide to EDGAR and 10-K filings](https://www.sec.gov/search-filings/edgar-search-assistance/using-edgar-research-investments)

## Destination identity

Hostname matching is only a bootstrap mechanism. A production build must distinguish:

- approved enterprise tenant vs. personal account;
- correct geographic/data-residency environment;
- allowed matter/client vs. conflicted or walled matter;
- approved feature vs. third-party connector or action with different data handling.

Use administrator-signed tenant claims, an enterprise gateway, or supported vendor admin APIs. Do not scrape user-visible organization names and treat them as authoritative.
