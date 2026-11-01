# Legal-matter de-identification

## Product position

Confidentiality Guard should treat de-identification as a controlled transformation, not as a promise of anonymity. The useful product wedge is a local legal-context firewall:

1. understand the destination and matter policy;
2. replace direct and quasi-identifiers before transmission;
3. measure what remains linkable;
4. require review when a fact pattern may still identify the matter;
5. send only transformed text;
6. restore approved identifiers locally after the response returns.

The browser extension is one interface to this engine. The engine should also support Word, Outlook, document-management systems, desktop AI clients, and firm gateways.

See [Local recognition and semantic generalization](local-recognition.md) and the [Legal re-identification benchmark](reidentification-benchmark.md) for the current pre-browser logic layers and measured privacy baseline.

## Why names-only redaction is insufficient

A case can be identified through combinations such as an exact incident date, city, court, judge, amount, unusual product, distinctive quotation, and procedural posture. A searchable quotation can identify a public filing even when every party name is removed. Client confidentiality also extends beyond regulated personal data.

NIST SP 800-188 distinguishes removing identifiers from actually evaluating re-identification risk, and warns that tools which merely mask personal information may not provide sufficient de-identification. The ICO likewise treats pseudonymised data as personal data for a party that holds the additional information. See:

- [NIST SP 800-188: De-Identifying Government Datasets](https://www.nist.gov/publications/de-identifying-government-datasets-techniques-and-governance)
- [ICO guidance on pseudonymisation](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/data-sharing/anonymisation/pseudonymisation)
- [ABA Formal Opinion 512](https://www.americanbar.org/content/dam/aba/administrative/professional_responsibility/ethics-opinions/aba-formal-opinion-512.pdf)

These sources inform the design; they do not turn an automated result into a legal conclusion. Applicable duties and client consent requirements remain jurisdiction- and matter-specific.

## Transformation model

The browser's confidentiality-first replacement profile uses stable generic private-person names such as `John Doe` and `Jane Smith`, generic private organizations such as `Company A`, and literal `<email>`, `<phone number>`, `<SSN>`, `<address>`, and related structured placeholders. It does not create realistic replacement contact information. Ambiguous shared placeholders are intentionally not reversible.

Location handling is contextual rather than blanket redaction. Incidental cities, offices, and test sites are generalized, while the minimum state, country, county, court district, regulatory jurisdiction, or property situs required for legal analysis is retained. Public statutes, court names, doctrines, and case authorities remain intact.

### Direct identifiers

The deterministic engine detects structured values such as email addresses, phone numbers, street addresses, account numbers, government IDs, payment cards, URLs, credentials, and private-key markers.

### Legal identifiers

It also detects matter and docket numbers, case captions, courts, judges, organizations, exact dates, exact times, ages, and amounts.

### Matter dictionary

The most important input is a local matter dictionary supplied by the DMS, Clio, or an authorized user. Each entity has a local ID, semantic role, and aliases:

```ts
{
  id: "client-1",
  kind: "client",
  values: ["Acme Corporation", "Acme", "Project Bluebird"]
}
```

All aliases map to the same placeholder. Dictionary values may include clients, opposing parties, witnesses, experts, law firms, locations, products, projects, transactions, and unique assets or code names.

### Pseudonyms and readable surrogates

Replacements are semantic and request-scoped:

```text
Acme paid Beacon Labs $4,250,000 on January 12, 2025.

→ [CLIENT_1] paid [OPPOSING_PARTY_1] [AMOUNT_1] on [DATE_1].
```

The engine deliberately does not use unsalted hashes as pseudonyms. Names are guessable, and a stable hash would allow dictionary attacks and cross-matter correlation. A fresh request creates a fresh placeholder namespace. A caller must explicitly create a session when several prompt/response turns need consistent placeholders.

The optional `readable_synthetic` replacement profile is intended for lawyer-facing drafts. People and legal roles become readable local tokens such as `<name1>` or `<client1>`. Structured identifiers retain their shape but use deliberately non-routable values: for example, an SSN becomes `000-00-0001` and a US phone number becomes `(000) 000-0001`. Email addresses use `example.invalid`. The local vault still retains the source mapping; the replacement must never be mistaken for anonymisation.

## Two-lane prompt decision

`protectLegalPrompt()` separates two different risks:

1. **Identifier risk:** ordinary names, contact details, IDs, dates, amounts, and matter nouns are transformed locally.
2. **Narrative linkability:** document references, exact structural counts, unusual jurisdiction constellations, and specialized legal-issue clusters cause the prompt to be flagged instead of automatically sent.

A prompt may therefore contain no name and still be flagged. The engine returns `sanitize`, `flag`, or `block`; only `sanitize` is eligible for automatic continuation to the separate disclosure gate.

```ts
const result = await protectLegalPrompt(text, {
  replacementProfile: "readable_synthetic",
  knownEntities: matterDictionary,
});
```

The heuristic fingerprint scorer is complemented by an optional local embedding adapter. `analyzeNarrativeFingerprintWithEmbeddings()` compares a prompt with precomputed vectors for approved source or matter documents, returns only aggregate match counts, and never includes the matched document ID in its report. Model inference and index lookup must remain on-device.

## Local reversal vault

The result has three separately handled parts:

- `text`: model-bound transformed content;
- `report`: metadata-only findings, residual signals, and disposition;
- `vault`: sensitive local mapping from placeholders to originals.

Only `text` may cross the AI boundary. `report` can be audited because it contains no source values. `vault` stays on the device, should be encrypted by a production native host, and is destroyed at session end. Returned model text can be rehydrated locally with `session.restore()` or `restoreText()`.

## Residual-risk dispositions

The engine never emits `safe` or `anonymous`.

| Disposition | Meaning |
| --- | --- |
| `transformed` | Configured identifiers were replaced and no deterministic residual signal fired. A separate destination/matter policy still decides whether sending is permitted. |
| `review_required` | Possible names, a distinctive quotation, a detailed narrative, or legal text without matching matter-dictionary entries remains. |
| `insufficient_deidentification` | A structured identifier remains after transformation. Do not transmit. |

Long legal narratives remain reviewable even after entity replacement because a distinctive sequence of facts may identify the case.

## Required production boundary

De-identification is one safeguard in a layered decision. The eventual send decision should require all of:

- an approved vendor, tenant, feature, and region;
- client and matter policy permitting the use;
- no ethical-wall conflict;
- an acceptable de-identification disposition;
- any required lawyer review or client consent;
- an audit event that excludes source text and the reversal vault.

No detector can establish that confidential information is safe to disclose merely because it failed to find an identifier.

## Disclosure gate

`evaluateDisclosure()` implements that boundary as a deny-by-default gate. It combines the scrub report with:

- matter AI rule: forbidden, de-identified only, or approved tenants only;
- an explicit allowed-service list;
- approved/unknown/unapproved tenant and retention state;
- enabled/disabled/unknown input-training state;
- clear/conflict/unknown ethical-wall state;
- client-consent state;
- configured residual-risk tolerance; and
- confirmed human review.

It returns one of `block`, `review`, `send_scrubbed`, or `send_original`. Model-bound text is returned only for a send decision. Private keys and secret tokens always block even when they were successfully replaced. Original text requires an approved tenant and an explicit `permitOriginalText` policy; the default policy allows neither a service nor original text.

The default also requires training to be disabled and retention to be approved. A firm can model a more adversarial “the provider may train” scenario by setting `requireTrainingDisabled: false`, but only after accepting the residual re-identification risk and retaining `deidentified_only` mode. Transformation cannot guarantee that a detailed fact pattern is unlinkable.
