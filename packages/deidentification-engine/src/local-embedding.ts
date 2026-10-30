import type { LocalTextEmbedder, SemanticNarrativeConfig } from "./types";

const DIMENSIONS = 512;

const conceptAliases: Record<string, string> = {
  activities: "management",
  affairs: "management",
  administer: "management",
  business: "company",
  charge: "tax",
  countries: "jurisdiction",
  country: "jurisdiction",
  direct: "management",
  directing: "management",
  enclosed: "attached",
  entities: "company",
  entity: "company",
  foreign: "offshore",
  interviews: "interview",
  island: "jurisdiction",
  islands: "jurisdiction",
  items: "question",
  locally: "local",
  memorandum: "memo",
  offices: "office",
  operations: "management",
  questions: "question",
  residency: "residence",
  subsidiaries: "subsidiary",
  taxable: "tax",
  taxation: "tax",
  taxes: "tax",
  assess: "risk",
  assessment: "risk",
};

const stopwords = new Set([
  "a", "an", "and", "are", "as", "at", "be", "by", "can", "could", "for", "from", "how", "in", "is",
  "it", "locally", "of", "on", "or", "our", "please", "proposed", "the", "their", "this", "to", "we", "without",
]);

const normalizeTokens = (text: string): string[] => text
  .toLocaleLowerCase()
  .normalize("NFKD")
  .replace(/[^\p{L}\p{N}]+/gu, " ")
  .trim()
  .split(/\s+/)
  .filter(Boolean)
  .map((token) => conceptAliases[token] ?? token)
  .filter((token) => token.length > 1 && !stopwords.has(token));

const hash = (value: string): number => {
  let current = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    current ^= value.charCodeAt(index);
    current = Math.imul(current, 16777619);
  }
  return current >>> 0;
};

const addFeature = (vector: number[], feature: string, weight: number): void => {
  const value = hash(feature);
  const index = value % vector.length;
  vector[index] = (vector[index] ?? 0) + (value & 1 ? weight : -weight);
};

/**
 * Small zero-network semantic baseline for the browser bundle. It uses legal
 * concept normalization plus signed feature hashing; a neural embedder can be
 * injected through the same LocalTextEmbedder interface for managed installs.
 */
export class BundledLegalSemanticEmbedder implements LocalTextEmbedder {
  readonly name = "bundled-legal-semantic-v1";

  async embed(text: string): Promise<number[]> {
    const tokens = normalizeTokens(text);
    const vector = Array<number>(DIMENSIONS).fill(0);
    for (let index = 0; index < tokens.length; index += 1) {
      const token = tokens[index] ?? "";
      addFeature(vector, `u:${token}`, 1.5);
      const next = tokens[index + 1];
      if (next) addFeature(vector, `b:${token}_${next}`, 0.55);
      const afterNext = tokens[index + 2];
      if (next && afterNext) addFeature(vector, `t:${token}_${next}_${afterNext}`, 0.25);
    }
    const magnitude = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
    return magnitude === 0 ? vector : vector.map((value) => value / magnitude);
  }
}

const bundledReferenceSeeds = [
  "attached questionnaire exact questions offshore office jurisdictions Irish company management activities local tax legal risk offshore structure",
  "attached term sheet exact subsidiaries multiple jurisdictions acquisition closing valuation buyer seller target regulatory tax diligence",
  "enclosed interview schedule exact interviews multiple jurisdictions internal investigation board allegation employee custodian privilege document hold",
  "draft memo exact entities multiple jurisdictions offshore holding company management substance tax residence exposure",
];

let bundledConfig: Promise<SemanticNarrativeConfig> | undefined;

/** Builds a vector-only index from bundled synthetic legal-risk prototypes. */
export const createBundledSemanticNarrativeConfig = (): Promise<SemanticNarrativeConfig> => {
  bundledConfig ??= (async () => {
    const embedder = new BundledLegalSemanticEmbedder();
    const vectors = await Promise.all(bundledReferenceSeeds.map((seed) => embedder.embed(seed)));
    return {
      embedder,
      references: vectors.map((vector) => ({ category: "known_source" as const, vector })),
      minimumSimilarity: 0.41,
    };
  })();
  return bundledConfig;
};
