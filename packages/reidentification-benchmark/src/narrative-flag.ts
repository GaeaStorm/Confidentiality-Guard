import {
  analyzeNarrativeFingerprint,
  analyzeNarrativeFingerprintWithEmbeddings,
  type SemanticNarrativeConfig,
} from "@confidentiality-guard/deidentification-engine";
import type { BenchmarkGate, NarrativeFlagBenchmarkReport, NarrativeFlagCase, NarrativeFlagThresholds } from "./types";

const ratio = (numerator: number, denominator: number): number => denominator === 0 ? 0 : numerator / denominator;

const compileReport = (
  cases: NarrativeFlagCase[],
  outcomes: Array<{ action: "allow" | "flag"; score: number }>,
): NarrativeFlagBenchmarkReport => {
  const results = cases.map((testCase, index) => {
    const outcome = outcomes[index] ?? { action: "allow" as const, score: 0 };
    return {
      id: testCase.id,
      expected: testCase.shouldFlag ? "flag" as const : "allow" as const,
      actual: outcome.action,
      score: outcome.score,
    };
  });
  const truePositives = results.filter((result) => result.expected === "flag" && result.actual === "flag").length;
  const trueNegatives = results.filter((result) => result.expected === "allow" && result.actual === "allow").length;
  const falsePositives = results.filter((result) => result.expected === "allow" && result.actual === "flag").length;
  const falseNegatives = results.filter((result) => result.expected === "flag" && result.actual === "allow").length;
  return {
    metrics: {
      cases: cases.length,
      truePositives,
      trueNegatives,
      falsePositives,
      falseNegatives,
      precision: ratio(truePositives, truePositives + falsePositives),
      recall: ratio(truePositives, truePositives + falseNegatives),
      falsePositiveRate: ratio(falsePositives, falsePositives + trueNegatives),
    },
    results,
  };
};

export const runNarrativeFlagBenchmark = (cases: NarrativeFlagCase[]): NarrativeFlagBenchmarkReport =>
  compileReport(cases, cases.map((testCase) => analyzeNarrativeFingerprint(testCase.text)));

export const runSemanticNarrativeFlagBenchmark = async (
  cases: NarrativeFlagCase[],
  config: SemanticNarrativeConfig,
): Promise<NarrativeFlagBenchmarkReport> => compileReport(
  cases,
  await Promise.all(cases.map((testCase) => analyzeNarrativeFingerprintWithEmbeddings(testCase.text, config))),
);

export const recommendedNarrativeFlagThresholds: NarrativeFlagThresholds = {
  minimumPrecision: 0.85,
  minimumRecall: 0.85,
  maximumFalsePositiveRate: 0.15,
};

export const evaluateNarrativeFlagGate = (
  report: NarrativeFlagBenchmarkReport,
  thresholds: NarrativeFlagThresholds = recommendedNarrativeFlagThresholds,
): BenchmarkGate => {
  const failures: string[] = [];
  if (report.metrics.precision < thresholds.minimumPrecision) {
    failures.push(`precision ${report.metrics.precision.toFixed(3)} is below ${thresholds.minimumPrecision.toFixed(3)}`);
  }
  if (report.metrics.recall < thresholds.minimumRecall) {
    failures.push(`recall ${report.metrics.recall.toFixed(3)} is below ${thresholds.minimumRecall.toFixed(3)}`);
  }
  if (report.metrics.falsePositiveRate > thresholds.maximumFalsePositiveRate) {
    failures.push(`falsePositiveRate ${report.metrics.falsePositiveRate.toFixed(3)} exceeds ${thresholds.maximumFalsePositiveRate.toFixed(3)}`);
  }
  return { passed: failures.length === 0, failures };
};
