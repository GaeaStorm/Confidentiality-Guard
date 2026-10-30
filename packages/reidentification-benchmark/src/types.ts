import type { KnownEntity } from "@confidentiality-guard/deidentification-engine";

export interface BenchmarkMatter {
  id: string;
  privateNarrative: string;
  publicSummary: string;
  knownEntities: KnownEntity[];
}

export interface RankedCandidate {
  id: string;
  score: number;
}

export interface MatterAttackResult {
  matterId: string;
  targetRank: number;
  topCandidateId: string;
  topCandidateScore: number;
  anonymitySetSize: number;
  uniqueLinkingTermCount: number;
  rankedCandidates: RankedCandidate[];
}

export interface BenchmarkMetrics {
  matters: number;
  top1Accuracy: number;
  top3Recall: number;
  meanReciprocalRank: number;
  meanAnonymitySetSize: number;
  meanUniqueLinkingTerms: number;
}

export interface BenchmarkReport {
  name: string;
  metrics: BenchmarkMetrics;
  matters: MatterAttackResult[];
}

export interface BenchmarkThresholds {
  maximumTop1Accuracy: number;
  maximumTop3Recall: number;
  minimumMeanAnonymitySetSize: number;
}

export interface BenchmarkGate {
  passed: boolean;
  failures: string[];
}

export type NarrativeTransform = (matter: BenchmarkMatter) => Promise<string> | string;

export interface NarrativeFlagCase {
  id: string;
  text: string;
  shouldFlag: boolean;
}

export interface NarrativeFlagMetrics {
  cases: number;
  truePositives: number;
  trueNegatives: number;
  falsePositives: number;
  falseNegatives: number;
  precision: number;
  recall: number;
  falsePositiveRate: number;
}

export interface NarrativeFlagBenchmarkReport {
  metrics: NarrativeFlagMetrics;
  results: Array<{ id: string; expected: "allow" | "flag"; actual: "allow" | "flag"; score: number }>;
}

export interface NarrativeFlagThresholds {
  minimumPrecision: number;
  minimumRecall: number;
  maximumFalsePositiveRate: number;
}
