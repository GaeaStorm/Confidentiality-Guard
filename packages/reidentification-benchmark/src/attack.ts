import type {
  BenchmarkGate,
  BenchmarkMatter,
  BenchmarkReport,
  BenchmarkThresholds,
  MatterAttackResult,
  NarrativeTransform,
} from "./types";

export const recommendedPrivacyThresholds: BenchmarkThresholds = {
  maximumTop1Accuracy: 0.25,
  maximumTop3Recall: 0.5,
  minimumMeanAnonymitySetSize: 3,
};

const stopwords = new Set([
  "about", "after", "against", "also", "and", "before", "between", "case", "client", "court",
  "defendant", "during", "from", "into", "matter", "plaintiff", "that", "the", "their", "this",
  "through", "under", "was", "were", "with", "would",
]);

const tokens = (text: string): string[] => text
  .replace(/\[[A-Z0-9_:.-]+\]/g, " ")
  .toLocaleLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, " ")
  .trim()
  .split(/\s+/)
  .filter((token) => token.length > 2 && !stopwords.has(token));

const termFrequency = (values: string[]): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  const total = values.length || 1;
  return new Map(Array.from(counts, ([value, count]) => [value, count / total]));
};

const cosine = (left: Map<string, number>, right: Map<string, number>): number => {
  let dot = 0;
  let leftMagnitude = 0;
  let rightMagnitude = 0;
  for (const value of left.values()) leftMagnitude += value * value;
  for (const value of right.values()) rightMagnitude += value * value;
  for (const [term, value] of left) dot += value * (right.get(term) ?? 0);
  if (leftMagnitude === 0 || rightMagnitude === 0) return 0;
  return dot / (Math.sqrt(leftMagnitude) * Math.sqrt(rightMagnitude));
};

const tfidfVectors = (documents: string[][], query: string[]): { documents: Map<string, number>[]; query: Map<string, number>; documentFrequency: Map<string, number> } => {
  const documentFrequency = new Map<string, number>();
  for (const document of documents) {
    for (const term of new Set(document)) documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1);
  }
  const size = documents.length;
  const weight = (values: string[]): Map<string, number> => {
    const tf = termFrequency(values);
    return new Map(Array.from(tf, ([term, frequency]) => [
      term,
      frequency * (Math.log((size + 1) / ((documentFrequency.get(term) ?? 0) + 1)) + 1),
    ]));
  };
  return { documents: documents.map(weight), query: weight(query), documentFrequency };
};

const average = (values: number[]): number => values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;

export const runReidentificationBenchmark = async (
  name: string,
  matters: BenchmarkMatter[],
  transform: NarrativeTransform,
): Promise<BenchmarkReport> => {
  const publicTokens = matters.map((matter) => tokens(matter.publicSummary));
  const results: MatterAttackResult[] = [];

  for (const matter of matters) {
    const transformed = await transform(matter);
    const queryTokens = tokens(transformed);
    const vectors = tfidfVectors(publicTokens, queryTokens);
    const rankedCandidates = matters
      .map((candidate, index) => ({ id: candidate.id, score: cosine(vectors.query, vectors.documents[index] ?? new Map()) }))
      .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
    const targetRank = rankedCandidates.findIndex((candidate) => candidate.id === matter.id) + 1;
    const topScore = rankedCandidates[0]?.score ?? 0;
    const anonymitySetSize = topScore === 0
      ? matters.length
      : rankedCandidates.filter((candidate) => candidate.score >= topScore * 0.9).length;
    const targetTerms = new Set(tokens(matter.publicSummary));
    const uniqueLinkingTermCount = new Set(queryTokens.filter((term) =>
      targetTerms.has(term) && (vectors.documentFrequency.get(term) ?? 0) === 1,
    )).size;
    results.push({
      matterId: matter.id,
      targetRank,
      topCandidateId: rankedCandidates[0]?.id ?? "",
      topCandidateScore: topScore,
      anonymitySetSize,
      uniqueLinkingTermCount,
      rankedCandidates,
    });
  }

  return {
    name,
    metrics: {
      matters: matters.length,
      top1Accuracy: average(results.map((result) => Number(result.targetRank === 1))),
      top3Recall: average(results.map((result) => Number(result.targetRank <= 3))),
      meanReciprocalRank: average(results.map((result) => 1 / result.targetRank)),
      meanAnonymitySetSize: average(results.map((result) => result.anonymitySetSize)),
      meanUniqueLinkingTerms: average(results.map((result) => result.uniqueLinkingTermCount)),
    },
    matters: results,
  };
};

export const evaluateBenchmarkGate = (report: BenchmarkReport, thresholds: BenchmarkThresholds): BenchmarkGate => {
  const failures: string[] = [];
  if (report.metrics.top1Accuracy > thresholds.maximumTop1Accuracy) {
    failures.push(`top1Accuracy ${report.metrics.top1Accuracy.toFixed(3)} exceeds ${thresholds.maximumTop1Accuracy.toFixed(3)}`);
  }
  if (report.metrics.top3Recall > thresholds.maximumTop3Recall) {
    failures.push(`top3Recall ${report.metrics.top3Recall.toFixed(3)} exceeds ${thresholds.maximumTop3Recall.toFixed(3)}`);
  }
  if (report.metrics.meanAnonymitySetSize < thresholds.minimumMeanAnonymitySetSize) {
    failures.push(`meanAnonymitySetSize ${report.metrics.meanAnonymitySetSize.toFixed(3)} is below ${thresholds.minimumMeanAnonymitySetSize.toFixed(3)}`);
  }
  return { passed: failures.length === 0, failures };
};
