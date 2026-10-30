import { detectEntitySpans } from "./detect";
import type { EntityKind, ResidualSignal, RiskBand } from "./types";

const entityWeight: Record<EntityKind, number> = {
  private_key: 100,
  secret_token: 100,
  government_id: 50,
  credit_card: 50,
  account_number: 45,
  age: 10,
  email: 30,
  phone: 25,
  address: 35,
  asset: 30,
  case_specific_fact: 45,
  docket_number: 45,
  legal_matter: 40,
  case_caption: 45,
  judge: 25,
  expert: 35,
  law_firm: 30,
  location: 25,
  measurement: 15,
  court: 15,
  count: 10,
  client: 45,
  opposing_party: 40,
  witness: 40,
  person: 35,
  organization: 30,
  product: 25,
  project: 25,
  date: 10,
  distinctive_quote: 45,
  duration: 10,
  amount: 12,
  party: 40,
  percentage: 10,
  time: 8,
  transaction: 35,
  unique_code: 35,
  url: 20,
};

export const bandForScore = (score: number): RiskBand => {
  if (score >= 80) return "critical";
  if (score >= 45) return "high";
  if (score >= 20) return "medium";
  return "low";
};

export const riskForKinds = (kinds: EntityKind[]): RiskBand =>
  bandForScore(Math.min(100, kinds.reduce((score, kind) => score + entityWeight[kind], 0)));

const legalContext = /\b(?:attorney|client|plaintiff|defendant|claimant|respondent|matter|litigation|lawsuit|settlement|agreement|deposition|complaint|motion|court|counsel)\b/i;
const caseSpecificLegalContext = /\b(?:my|our|the|this)\s+(?:client|plaintiff|defendant|claimant|respondent|matter|litigation|lawsuit|settlement|agreement|deposition|complaint|motion|counsel)\b/i;
const probableProperName = /\b[A-Z][a-z]{2,}(?:\s+(?:[A-Z][a-z]{2,}|&)){1,3}\b/g;
const distinctiveQuote = /[“"]([^”"\n]{60,})[”"]/g;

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

const isPublicLegalTerm = (value: string): boolean => publicLegalTerms.has(value.toLocaleLowerCase());

export const analyzeResidualRisk = (
  scrubbedText: string,
  knownEntityMatches: number,
): { risk: RiskBand; signals: ResidualSignal[] } => {
  const signals: ResidualSignal[] = [];
  const remaining = detectEntitySpans(scrubbedText);
  if (remaining.length > 0) {
    signals.push({
      kind: "structured_identifier_remaining",
      severity: riskForKinds(remaining.map((span) => span.kind)),
      count: remaining.length,
      reason: "A structured identifier remained after transformation.",
    });
  }

  const properNames = Array.from(scrubbedText.matchAll(probableProperName))
    .filter((match) => !match[0].includes("Confidential")
      && !match[0].includes("Privileged")
      && !isPublicLegalTerm(match[0]));
  if (properNames.length > 0) {
    signals.push({
      kind: "possible_proper_name",
      severity: properNames.length > 2 ? "high" : "medium",
      count: properNames.length,
      reason: "Possible names or named entities remain and need matter-specific review.",
    });
  }

  const quotes = Array.from(scrubbedText.matchAll(distinctiveQuote));
  if (quotes.length > 0) {
    signals.push({
      kind: "distinctive_quotation",
      severity: "high",
      count: quotes.length,
      reason: "A long quotation may be searchable or uniquely identify the matter.",
    });
  }

  if (knownEntityMatches === 0 && caseSpecificLegalContext.test(scrubbedText)) {
    signals.push({
      kind: "legal_context_without_dictionary",
      severity: "high",
      count: 1,
      reason: "Legal text was scrubbed without a matter-specific entity dictionary.",
    });
  }

  const wordCount = scrubbedText.trim().split(/\s+/).filter(Boolean).length;
  if (wordCount >= 120 && legalContext.test(scrubbedText)) {
    signals.push({
      kind: "narrative_detail_density",
      severity: "medium",
      count: 1,
      reason: "A detailed legal narrative may remain identifiable from its fact pattern even after entity replacement.",
    });
  }

  const score = signals.reduce((total, signal) => {
    const weight = signal.severity === "critical" ? 80 : signal.severity === "high" ? 45 : signal.severity === "medium" ? 20 : 5;
    return total + weight;
  }, 0);
  return { risk: bandForScore(Math.min(100, score)), signals };
};
