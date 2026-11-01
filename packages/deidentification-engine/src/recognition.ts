import { scrubText } from "./scrub";
import type {
  EntityKind,
  LocalEntityRecognizer,
  RecognitionOptions,
  RecognitionSummary,
  RecognizedEntity,
  RecognizedScrubResult,
  ResidualSignal,
} from "./types";

type RecognitionPattern = {
  kind: EntityKind;
  regex: RegExp;
  confidence: number;
  group?: number;
};

const explicitGenericIntent = /\b(?:fictional|hypothetical|invented|law[- ]school|generic|generally|template|sample\s+exercise)\b/i;
const publicLegalTerms = new Set([
  "copyright act",
  "european patent office",
  "first amendment",
  "fourth amendment",
  "model rules",
  "patent act",
  "securities act",
  "sherman act",
]);

const isPublicLegalTerm = (value: string): boolean => {
  const normalized = value.toLocaleLowerCase();
  return publicLegalTerms.has(normalized)
    || /\b(?:county|district|islands?|isle|kingdom|republic|states)\b/i.test(value);
};

const patterns: RecognitionPattern[] = [
  { kind: "witness", confidence: 0.96, group: 2, regex: /\b([Ww]itness|[Dd]eponent)\s+(?:named\s+|is\s+|was\s+|:\s*)?([A-Z][A-Za-z'-]+(?:\s+[A-Z][A-Za-z'-]+){1,3})\b/g },
  { kind: "expert", confidence: 0.96, group: 2, regex: /\b([Ee]xpert|[Cc]onsultant)\s+(?:named\s+|is\s+|was\s+|:\s*)?([A-Z][A-Za-z'-]+(?:\s+[A-Z][A-Za-z'-]+){1,3})\b/g },
  { kind: "judge", confidence: 0.98, group: 2, regex: /\b([Jj]udge|[Jj]ustice|[Hh]onorable)\s+([A-Z][A-Za-z'-]+(?:\s+[A-Z][A-Za-z'-]+){0,3})\b/g },
  { kind: "client", confidence: 0.94, group: 2, regex: /\b([Cc]lient)\s+(?:named\s+|is\s+|was\s+|:\s*)?([A-Z][A-Za-z0-9&.'-]+(?:\s+[A-Z][A-Za-z0-9&.'-]+){0,4})\b/g },
  { kind: "party", confidence: 0.91, group: 2, regex: /\b([Pp]laintiff|[Dd]efendant|[Cc]laimant|[Rr]espondent|[Pp]etitioner|[Aa]ppellant|[Aa]ppellee)\s+([A-Z][A-Za-z0-9&.'-]+(?:\s+[A-Z][A-Za-z0-9&.'-]+){0,4})\b/g },
  { kind: "person", confidence: 0.9, group: 2, regex: /\b([Cc]ounsel|[Aa]ttorney)\s+([A-Z][A-Za-z'-]+(?:\s+[A-Z][A-Za-z'-]+){1,3})\b/g },
  { kind: "organization", confidence: 0.95, regex: /\b(?:[A-Z][A-Za-z&.'-]*\s+){1,6}(?:Department|Agency|Office|Division|Bureau|Services|Society|Authority)(?:\s+of\s+[A-Z][A-Za-z&.'-]*){0,3}\b/g },
  { kind: "percentage", confidence: 0.99, regex: /(?<!\w)\d+(?:\.\d+)?\s*%(?!\w)/g },
  { kind: "count", confidence: 0.94, regex: /\b\d[\d,]*\s+(?:calls?|employees?|engineers?|servers?|records?|customers?|units?|stores?|locations?|vehicles?|devices?|contracts?|claims?|patients?|questions?|offices?|entities?|jurisdictions?|countries?|subsidiaries?)\b/gi },
  { kind: "measurement", confidence: 0.97, regex: /\b\d+(?:\.\d+)?\s*(?:psi|kpa|mpa|°[cf]|degrees?\s+[cf]|kg|kilograms?|lb|pounds?|miles?|kilometers?|feet|meters?)\b/gi },
  { kind: "duration", confidence: 0.97, regex: /\b\d+(?:\.\d+)?\s+(?:business\s+)?(?:hours?|days?|weeks?|months?|years?)\b/gi },
  { kind: "unique_code", confidence: 0.91, regex: /\b(?=[A-Z0-9-]{6,}\b)(?=[A-Z0-9-]*[A-Z])(?=[A-Z0-9-]*\d)[A-Z0-9]+(?:-[A-Z0-9]+)+\b/g },
  { kind: "distinctive_quote", confidence: 0.96, group: 1, regex: /[“"]([^”"\n]{60,})[”"]/g },
  { kind: "location", confidence: 0.67, group: 1, regex: /\b(?:in|at|near)\s+([A-Z][A-Za-z.'-]+(?:,?\s+[A-Z][A-Za-z.'-]+){0,3})\b/g },
  { kind: "person", confidence: 0.9, regex: /\b[A-Z][a-z'-]{2,}(?:\s+[A-Z][a-z'-]{2,}){1,3}\b/g },
];

export class RuleBasedLegalRecognizer implements LocalEntityRecognizer {
  readonly name = "legal-rules-v1";

  async recognize(text: string): Promise<RecognizedEntity[]> {
    const entities: RecognizedEntity[] = [];
    for (const pattern of patterns) {
      for (const match of text.matchAll(pattern.regex)) {
        const group = pattern.group ?? 0;
        const value = match[group];
        if (!value || match.index === undefined) continue;
        if ((pattern.kind === "person" || pattern.kind === "organization") && isPublicLegalTerm(value)) continue;
        if (pattern.kind === "location" && pattern.confidence < 0.85 && explicitGenericIntent.test(text)) continue;
        const relative = group === 0 ? 0 : match[0].indexOf(value);
        const start = match.index + relative;
        entities.push({
          start,
          end: start + value.length,
          value,
          kind: pattern.kind,
          confidence: pattern.confidence,
          recognizer: this.name,
        });
      }
    }
    return entities;
  }
}

/**
 * Aggressive privacy mode. Removes detailed causal or quantitative clauses that
 * commonly fingerprint a public filing, at a significant cost to legal utility.
 */
export class StrictLegalFactRecognizer implements LocalEntityRecognizer {
  readonly name = "strict-legal-facts-v1";

  async recognize(text: string): Promise<RecognizedEntity[]> {
    const regex = /\b(?:after|when|involving|covering|tied\s+to)\s+[^.;\n]{20,220}(?=[.;]|$)/gi;
    return Array.from(text.matchAll(regex)).flatMap((match) => {
      if (match.index === undefined) return [];
      return [{
        start: match.index,
        end: match.index + match[0].length,
        value: match[0],
        kind: "case_specific_fact" as const,
        confidence: 0.995,
        recognizer: this.name,
      }];
    });
  }
}

const countByKind = (entities: RecognizedEntity[]): Partial<Record<EntityKind, number>> => {
  const result: Partial<Record<EntityKind, number>> = {};
  for (const entity of entities) result[entity.kind] = (result[entity.kind] ?? 0) + 1;
  return result;
};

const deduplicate = (entities: RecognizedEntity[]): RecognizedEntity[] => {
  const seen = new Set<string>();
  const selected: RecognizedEntity[] = [];
  for (const entity of [...entities].sort((a, b) => b.confidence - a.confidence || (b.end - b.start) - (a.end - a.start))) {
    const key = `${entity.kind}:${entity.value.toLocaleLowerCase()}`;
    if (seen.has(key) || selected.some((current) => entity.start < current.end && entity.end > current.start)) continue;
    seen.add(key);
    selected.push(entity);
  }
  return selected.sort((a, b) => a.start - b.start);
};

export const scrubTextWithRecognition = async (
  text: string,
  recognizers: LocalEntityRecognizer[],
  options: RecognitionOptions = {},
): Promise<RecognizedScrubResult> => {
  const minimumConfidence = options.minimumConfidence ?? 0.85;
  const recognized = deduplicate((await Promise.all(recognizers.map((recognizer) => recognizer.recognize(text)))).flat());
  const accepted = recognized.filter((entity) => entity.confidence >= minimumConfidence);
  const reviewCandidates = recognized.filter((entity) => entity.confidence < minimumConfidence);
  const inferredEntities = accepted.map((entity, index) => {
    const words = entity.value.trim().split(/\s+/);
    const canUseSurname = ["client", "expert", "judge", "party", "person", "witness"].includes(entity.kind)
      && words.length >= 2
      && words.at(-1)!.length >= 3;
    return {
      id: `recognized-${index + 1}`,
      kind: entity.kind,
      values: canUseSurname ? [entity.value, words.at(-1)!] : [entity.value],
    };
  });
  const scrubbed = scrubText(text, {
    knownEntities: [...(options.knownEntities ?? []), ...inferredEntities],
    ...(options.preserveKinds ? { preserveKinds: options.preserveKinds } : {}),
    ...(options.replacementProfile ? { replacementProfile: options.replacementProfile } : {}),
  });

  const recognition: RecognitionSummary = {
    acceptedByKind: countByKind(accepted),
    reviewCandidatesByKind: countByKind(reviewCandidates),
    recognizers: recognizers.map((recognizer) => recognizer.name),
    minimumConfidence,
  };
  if (reviewCandidates.length === 0) return { ...scrubbed, recognition };

  const lowConfidenceSignal: ResidualSignal = {
    kind: "possible_proper_name",
    severity: reviewCandidates.some((entity) => entity.confidence >= minimumConfidence - 0.1) ? "high" : "medium",
    count: reviewCandidates.length,
    reason: "A local recognizer found lower-confidence named entities that require review.",
  };
  return {
    ...scrubbed,
    report: {
      ...scrubbed.report,
      disposition: scrubbed.report.disposition === "insufficient_deidentification" ? scrubbed.report.disposition : "review_required",
      riskAfter: scrubbed.report.riskAfter === "critical" ? "critical" : "high",
      requiresHumanReview: true,
      residualSignals: [...scrubbed.report.residualSignals, lowConfidenceSignal],
    },
    recognition,
  };
};

export interface TokenClassificationItem {
  entity?: string;
  entity_group?: string;
  score: number;
  word: string;
  start?: number | null;
  end?: number | null;
}

export type TokenClassificationPipeline = (
  text: string,
  options?: { aggregation_strategy?: string },
) => Promise<TokenClassificationItem[]>;

/** Adapter for an injected, preloaded on-device token-classification pipeline. */
export class TokenClassificationRecognizer implements LocalEntityRecognizer {
  readonly name: string;
  readonly #pipeline: TokenClassificationPipeline;

  constructor(pipeline: TokenClassificationPipeline, name = "local-token-classifier") {
    this.#pipeline = pipeline;
    this.name = name;
  }

  async recognize(text: string): Promise<RecognizedEntity[]> {
    const items = await this.#pipeline(text, { aggregation_strategy: "simple" });
    let searchFrom = 0;
    return items.flatMap((item) => {
      const label = (item.entity_group ?? item.entity ?? "").replace(/^[BI]-/, "").toLocaleUpperCase();
      const kind: EntityKind | undefined = label === "PER" || label === "PERSON"
        ? "person"
        : label === "ORG" || label === "ORGANIZATION"
          ? "organization"
          : label === "LOC" || label === "LOCATION" || label === "GPE"
            ? "location"
            : undefined;
      if (!kind) return [];
      const cleanWord = item.word.replace(/^##/, "").trim();
      const fallbackStart = text.toLocaleLowerCase().indexOf(cleanWord.toLocaleLowerCase(), searchFrom);
      const start = item.start ?? fallbackStart;
      const end = item.end ?? (start >= 0 ? start + cleanWord.length : -1);
      if (start < 0 || end <= start) return [];
      searchFrom = end;
      return [{
        start,
        end,
        value: text.slice(start, end),
        kind,
        confidence: item.score,
        recognizer: this.name,
      }];
    });
  }
}
