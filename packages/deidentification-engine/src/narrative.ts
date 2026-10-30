import type { NarrativeFingerprintReport, NarrativeSignal, SemanticNarrativeConfig } from "./types";

const documentReference = /\b(?:review|analy[sz]e|summari[sz]e|complete|respond\s+to)\s+(?:the\s+|this\s+|our\s+)?(?:attached|enclosed|draft|circulated)?\s*(?:questionnaire|memorandum|memo|schedule|annex|exhibit|term\s+sheet|report|letter)\b/gi;
const exactStructuralDetail = /\b\d{1,4}\s+(?:questions?|items?|offices?|entities?|jurisdictions?|countries?|subsidiaries?|interviews?|claims?|allegations?|transactions?|contracts?)\b/gi;
const explicitGenericIntent = /\b(?:fictional|hypothetical|law[- ]school|public\s+(?:training|lesson)|generic|generally|template|sample\s+exercise)\b/i;

const jurisdictions = [
  "Bermuda", "Jersey", "Guernsey", "Cayman Islands", "British Virgin Islands", "BVI", "Isle of Man",
  "Ireland", "Irish", "Luxembourg", "Liechtenstein", "Switzerland", "Singapore", "Hong Kong", "Panama",
  "Bahamas", "Barbados", "Mauritius", "Malta", "Cyprus", "Delaware", "New York", "California", "Texas",
  "England", "Wales", "Scotland", "Northern Ireland", "United Kingdom", "United States", "European Union",
  "United Arab Emirates", "Dubai", "Saudi Arabia", "China", "Japan", "Australia", "Canada", "Germany", "France",
  "Netherlands", "Belgium", "Spain", "Italy", "Brazil", "Mexico", "India", "South Africa",
] as const;

const escapeRegex = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const jurisdictionPattern = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${[...jurisdictions].sort((a, b) => b.length - a.length).map(escapeRegex).join("|")})(?![\\p{L}\\p{N}])`,
  "giu",
);

type TopicCluster = { tests: RegExp[] };

const topicClusters: TopicCluster[] = [
  {
    tests: [
      /\b(?:tax|taxation|taxable|tax\s+residen(?:ce|cy)|permanent\s+establishment)\b/i,
      /\b(?:management\s+activities|central\s+management|managed\s+locally|incur(?:ring)?\s+taxation|substance\s+requirements?)\b/i,
      /\b(?:company|corporat(?:e|ion)|entity|structure|office|subsidiar(?:y|ies))\b/i,
    ],
  },
  {
    tests: [
      /\b(?:offshore|cross[- ]border|foreign|multi[- ]jurisdictional)\b/i,
      /\b(?:structure|holding\s+compan(?:y|ies)|subsidiar(?:y|ies)|office|domicil(?:e|ed)|incorporat(?:e|ed|ion))\b/i,
      /\b(?:jurisdiction|tax|regulator|management|governance|legal\s+risk)\b/i,
    ],
  },
  {
    tests: [
      /\b(?:internal\s+investigation|whistleblow(?:er|ing)|subpoena|regulatory\s+inquiry)\b/i,
      /\b(?:interview|custodian|allegation|document\s+hold|preservation|privilege)\b/i,
      /\b(?:board|executive|employee|regulator|government|counsel)\b/i,
    ],
  },
  {
    tests: [
      /\b(?:merger|acquisition|divestiture|joint\s+venture|financing|transaction)\b/i,
      /\b(?:closing|consideration|valuation|bid|buyer|seller|target)\b/i,
      /\b(?:antitrust|competition|tax|regulatory|diligence|approval)\b/i,
    ],
  },
];

const countMatches = (text: string, regex: RegExp): number => Array.from(text.matchAll(regex)).length;

/**
 * Scores whether a prompt's combination of facts can act as a searchable matter
 * fingerprint. The report contains categories and counts, never the matched text.
 */
export const analyzeNarrativeFingerprint = (text: string): NarrativeFingerprintReport => {
  const signals: NarrativeSignal[] = [];
  let score = 0;

  const documentCount = countMatches(text, documentReference);
  if (documentCount > 0) {
    score += 18;
    signals.push({
      kind: "document_reference",
      severity: "medium",
      count: documentCount,
      reason: "The prompt asks the model to work from a specific legal or business document.",
    });
  }

  const structuralCount = countMatches(text, exactStructuralDetail);
  if (structuralCount > 0) {
    score += 18;
    signals.push({
      kind: "exact_structural_detail",
      severity: "medium",
      count: structuralCount,
      reason: "An exact document or matter structure can be a searchable quasi-identifier.",
    });
  }

  const jurisdictionNames = Array.from(text.matchAll(jurisdictionPattern), (match) => {
    const normalized = match[0].toLocaleLowerCase();
    if (normalized === "irish") return "ireland";
    if (normalized === "bvi") return "british virgin islands";
    return normalized;
  });
  const jurisdictionCount = new Set(jurisdictionNames).size;
  if (jurisdictionCount >= 3) {
    score += Math.min(32, 12 + jurisdictionCount * 4);
    signals.push({
      kind: "jurisdiction_constellation",
      severity: jurisdictionCount >= 5 ? "high" : "medium",
      count: jurisdictionCount,
      reason: "The combination of several jurisdictions may identify a particular matter or source document.",
    });
  }

  const clusterCount = topicClusters.filter((cluster) => cluster.tests.every((test) => test.test(text))).length;
  if (clusterCount > 0) {
    score += Math.min(32, 18 + clusterCount * 7);
    signals.push({
      kind: "specialized_legal_issue",
      severity: clusterCount > 1 ? "high" : "medium",
      count: clusterCount,
      reason: "A specialized legal issue cluster may remain identifying even after names are removed.",
    });
  }

  if (signals.length >= 3) {
    score += 25;
    signals.push({
      kind: "composite_fingerprint",
      severity: "high",
      count: signals.length,
      reason: "Multiple individually ordinary details combine into a high-linkability narrative fingerprint.",
    });
  }

  score = Math.min(100, score);
  const risk = score >= 75 ? "high" : score >= 35 ? "medium" : "low";
  return {
    score,
    risk,
    action: score >= 50 ? "flag" : "allow",
    signals,
    warnings: [
      "A narrative flag indicates linkability risk, not proof that a source is confidential or publicly indexed.",
      "Do not send flagged text automatically; require matter-aware human review or a more general rewrite.",
    ],
  };
};

const cosineSimilarity = (left: number[], right: number[]): number => {
  if (left.length === 0 || left.length !== right.length) return 0;
  let dot = 0;
  let leftMagnitude = 0;
  let rightMagnitude = 0;
  for (let index = 0; index < left.length; index += 1) {
    const leftValue = left[index] ?? 0;
    const rightValue = right[index] ?? 0;
    dot += leftValue * rightValue;
    leftMagnitude += leftValue * leftValue;
    rightMagnitude += rightValue * rightValue;
  }
  if (leftMagnitude === 0 || rightMagnitude === 0) return 0;
  return dot / (Math.sqrt(leftMagnitude) * Math.sqrt(rightMagnitude));
};

/** Adds local embedding similarity without exposing the matched document identity. */
export const analyzeNarrativeFingerprintWithEmbeddings = async (
  text: string,
  config: SemanticNarrativeConfig,
): Promise<NarrativeFingerprintReport> => {
  const base = analyzeNarrativeFingerprint(text);
  const minimumSimilarity = config.minimumSimilarity ?? 0.84;
  const vector = await config.embedder.embed(text);
  const similarities = config.references
    .map((reference) => cosineSimilarity(vector, reference.vector))
    .filter(Number.isFinite);
  const matchingCount = similarities.filter((score) => score >= minimumSimilarity).length;
  if (matchingCount === 0) return base;
  if (base.action === "allow" && explicitGenericIntent.test(text)) return base;

  const score = Math.max(60, Math.min(100, base.score + 35));
  return {
    ...base,
    score,
    risk: score >= 75 ? "high" : "medium",
    action: "flag",
    signals: [...base.signals, {
      kind: "semantic_source_similarity",
      severity: "high",
      count: matchingCount,
      reason: "The prompt is semantically similar to one or more locally indexed source or matter documents.",
    }],
  };
};
