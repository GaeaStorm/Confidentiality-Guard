import { detectEntitySpans, type EntitySpan } from "./detect";
import { analyzeResidualRisk, riskForKinds } from "./risk";
import type {
  EntityKind,
  ScrubOptions,
  ReplacementProfile,
  ScrubResult,
  ScrubSession,
  TransformationSummary,
  VaultEntry,
} from "./types";

const tokenLabel = (kind: EntityKind): string => kind.toLocaleUpperCase();

const readableCategory = (kind: EntityKind): string => {
  if (["person", "witness", "expert", "judge"].includes(kind)) return "name";
  if (kind === "opposing_party") return "opposingparty";
  if (kind === "law_firm") return "lawfirm";
  return kind.replaceAll("_", "");
};

const replaceDigits = (source: string, digits: string): string => {
  let cursor = 0;
  return source.replace(/\d/g, () => digits[cursor++] ?? "0");
};

const numericSurrogate = (span: EntitySpan, next: number): string => {
  const digitCount = (span.original.match(/\d/g) ?? []).length;
  const suffixWidth = Math.min(4, digitCount);
  const prefix = span.kind === "phone" && digitCount === 11 ? "1" : "";
  const bodyWidth = digitCount - prefix.length;
  const body = `${"0".repeat(Math.max(0, bodyWidth - suffixWidth))}${String(next).padStart(suffixWidth, "0").slice(-suffixWidth)}`;
  return replaceDigits(span.original, `${prefix}${body}`);
};

const readableReplacement = (span: EntitySpan, next: number): string => {
  if (["government_id", "phone", "credit_card", "account_number"].includes(span.kind)) {
    return numericSurrogate(span, next);
  }
  if (span.kind === "email") return `user${next}@example.invalid`;
  if (span.kind === "url") return `https://example.invalid/resource${next}`;
  return `<${readableCategory(span.kind)}${next}>`;
};

const genericPersonNames = [
  "John Doe",
  "Jane Smith",
  "Alex Johnson",
  "Taylor Brown",
  "Jordan Davis",
  "Casey Wilson",
  "Morgan Clark",
  "Riley Martin",
];

const letter = (next: number): string => String.fromCharCode(64 + Math.min(next, 26));

const confidentialityReplacement = (span: EntitySpan, next: number): string => {
  if (["person", "witness", "expert", "judge"].includes(span.kind)) {
    return genericPersonNames[next - 1] ?? `Person ${next}`;
  }
  switch (span.kind) {
    case "email": return "<email>";
    case "phone": return "<phone number>";
    case "government_id": return "<SSN>";
    case "credit_card": return "<credit card>";
    case "account_number": return "<account number>";
    case "address": return "<address>";
    case "url": return "<URL>";
    case "docket_number": return "<docket number>";
    case "legal_matter": return "<matter number>";
    case "client": return `Client ${letter(next)}`;
    case "organization": return `Company ${letter(next)}`;
    case "opposing_party": return `Opposing Party ${letter(next)}`;
    case "law_firm": return `Law Firm ${letter(next)}`;
    case "party": return `Party ${letter(next)}`;
    default: return `<${span.kind.replaceAll("_", " ")}>`;
  }
};

class LocalScrubSession implements ScrubSession {
  readonly #options: ScrubOptions;
  readonly #tokensByKey = new Map<string, string>();
  readonly #counters = new Map<string, number>();
  readonly #vault = new Map<string, { kind: EntityKind; originals: Set<string> }>();
  #destroyed = false;

  constructor(options: ScrubOptions) {
    this.#options = options;
  }

  #tokenFor(span: EntitySpan): string {
    const current = this.#tokensByKey.get(span.key);
    if (current) return current;
    const profile: ReplacementProfile = this.#options.replacementProfile ?? "semantic_tokens";
    const counterKey = profile === "readable_synthetic"
      ? readableCategory(span.kind)
      : profile === "confidentiality_first" && ["person", "witness", "expert", "judge"].includes(span.kind)
        ? "generic_person"
        : span.kind;
    const next = (this.#counters.get(counterKey) ?? 0) + 1;
    this.#counters.set(counterKey, next);
    const token = profile === "readable_synthetic"
      ? readableReplacement(span, next)
      : profile === "confidentiality_first"
        ? confidentialityReplacement(span, next)
        : `[${tokenLabel(span.kind)}_${next}]`;
    this.#tokensByKey.set(span.key, token);
    return token;
  }

  scrub(text: string): ScrubResult {
    if (this.#destroyed) throw new Error("This scrub session has been destroyed.");
    const preserve = new Set(this.#options.preserveKinds ?? []);
    const detected = detectEntitySpans(text, this.#options.knownEntities ?? []);
    const selected = detected.filter((span) => !preserve.has(span.kind));
    const counts = new Map<string, TransformationSummary>();
    const tokenBySpan = new Map<EntitySpan, string>();
    let scrubbedText = text;

    for (const span of selected) {
      const placeholder = this.#tokenFor(span);
      tokenBySpan.set(span, placeholder);
      const vaultEntry = this.#vault.get(placeholder) ?? { kind: span.kind, originals: new Set<string>() };
      vaultEntry.originals.add(span.original);
      this.#vault.set(placeholder, vaultEntry);
      const summary = counts.get(placeholder) ?? { placeholder, kind: span.kind, occurrences: 0 };
      summary.occurrences += 1;
      counts.set(placeholder, summary);
    }
    for (const span of [...selected].reverse()) {
      const placeholder = tokenBySpan.get(span);
      if (!placeholder) continue;
      scrubbedText = `${scrubbedText.slice(0, span.start)}${placeholder}${scrubbedText.slice(span.end)}`;
    }

    const knownEntityMatches = detected.filter((span) => span.key.startsWith("known:")).length;
    // Generated surrogates can intentionally resemble the source format. Normalize
    // only those trusted replacements before looking for identifiers that escaped.
    const residualInput = Array.from(counts.values()).reduce(
      (current, item) => current.replaceAll(item.placeholder, `[${tokenLabel(item.kind)}_REDACTED]`),
      scrubbedText,
    );
    const residual = analyzeResidualRisk(residualInput, knownEntityMatches);
    const disposition = residual.signals.some((signal) => signal.kind === "structured_identifier_remaining")
      ? "insufficient_deidentification"
      : residual.signals.length > 0
        ? "review_required"
        : "transformed";
    const warnings = [
      "Pseudonymisation reduces identification risk but does not establish anonymity or authorize disclosure.",
      "Keep the reversal vault on-device and separate from model-bound text.",
    ];
    if (preserve.size > 0) warnings.push("One or more identifier kinds were intentionally preserved.");

    return {
      text: scrubbedText,
      vault: Array.from(this.#vault, ([placeholder, entry]): VaultEntry => ({
        placeholder,
        kind: entry.kind,
        originals: Array.from(entry.originals),
      })),
      report: {
        disposition,
        riskBefore: riskForKinds(detected.map((span) => span.kind)),
        riskAfter: residual.risk,
        requiresHumanReview: disposition !== "transformed",
        transformations: Array.from(counts.values()),
        residualSignals: residual.signals,
        warnings,
      },
    };
  }

  restore(text: string): string {
    if (this.#destroyed) throw new Error("This scrub session has been destroyed.");
    return restoreText(text, Array.from(this.#vault, ([placeholder, entry]) => ({
      placeholder,
      kind: entry.kind,
      originals: Array.from(entry.originals),
    })));
  }

  destroy(): void {
    this.#tokensByKey.clear();
    this.#counters.clear();
    this.#vault.clear();
    this.#destroyed = true;
  }
}

export const createScrubSession = (options: ScrubOptions = {}): ScrubSession => new LocalScrubSession(options);

/** Restore only after model output returns to the trusted local boundary. */
export const restoreText = (text: string, vault: VaultEntry[]): string =>
  [...vault]
    .sort((a, b) => b.placeholder.length - a.placeholder.length)
    .reduce((current, entry) => {
      // Generic confidentiality placeholders may intentionally represent several
      // different source values and therefore cannot be safely reversed.
      const canonical = entry.originals.length === 1 ? entry.originals[0] : undefined;
      return canonical ? current.replaceAll(entry.placeholder, canonical) : current;
    }, text);

/** Uses a fresh per-request namespace to prevent linkability across separate tasks. */
export const scrubText = (text: string, options: ScrubOptions = {}): ScrubResult =>
  createScrubSession(options).scrub(text);
