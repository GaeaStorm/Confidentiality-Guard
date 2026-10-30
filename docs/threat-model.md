# Threat model

## Protected assets

- Attorney-client privileged communications and attorney work product
- Client confidential and matter-restricted information
- Personal, health, payment, and financial information
- Credentials, access tokens, and cryptographic keys
- Firm trade secrets and internal-only material

## Prevented in the MVP

- Accidental paste or send of recognizable sensitive text to covered browser destinations
- Submission of obvious credentials and private keys
- Accidental uploads of sensitive text, modern Word/Excel files, and text-bearing PDFs on covered pages
- Silent auditing of raw prompt contents

## Not prevented in the MVP

- Deliberate bypass, disabling the extension, unmanaged browsers, or incognito use unless enterprise policy prevents it
- Native desktop apps, mobile apps, API clients, browser extensions, screenshots, voice input, or clipboard sync
- Legacy `.doc` and `.xls` documents, encrypted documents, images, and image-only/scanned PDFs
- Layout-preserving PDF redaction: a scrubbed PDF is regenerated as a text-only local copy
- Perfect preservation of complex Word inline formatting or unusual Excel string/formula encodings
- Data entered before the content script loads or sent through unusual page interactions not producing paste, Enter, submit, or file-change events
- Confidential facts without a recognizable marker
- Incorrect destination classification when a user is in a personal or unapproved tenant on an approved hostname
- Information disclosure from model output, connectors, agents, prompt injection, or downstream tools

## Security and privacy invariants

- Never send source content to a classifier by default.
- Do not fall back to a cloud model when the loopback open-weight model is unavailable.
- Never store matched values, surrounding snippets, clipboard contents, or document bodies in audit logs.
- Treat policy as security-sensitive configuration; production policies must be signed and managed.
- Fail closed for credentials if the classifier runs; define and test explicit behavior when policy loading fails.
- Keep permissions limited to explicitly covered domains.
- Show users why an action was interrupted without echoing the sensitive value.

## Known prototype tradeoff

The content script currently allows the original action if its policy cannot load during paste handling, prioritizing availability for an unpacked prototype. A managed production mode should expose an administrator setting for fail-open vs. fail-closed behavior and visibly report degraded protection.
