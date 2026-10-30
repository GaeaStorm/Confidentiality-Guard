export { evaluateBenchmarkGate, recommendedPrivacyThresholds, runReidentificationBenchmark } from "./attack";
export { syntheticLegalMatters } from "./fixtures";
export { narrativeFlagCases } from "./fixtures";
export {
  evaluateNarrativeFlagGate,
  recommendedNarrativeFlagThresholds,
  runNarrativeFlagBenchmark,
  runSemanticNarrativeFlagBenchmark,
} from "./narrative-flag";
export type {
  BenchmarkGate,
  BenchmarkMatter,
  BenchmarkMetrics,
  BenchmarkReport,
  BenchmarkThresholds,
  MatterAttackResult,
  NarrativeTransform,
  NarrativeFlagBenchmarkReport,
  NarrativeFlagCase,
  NarrativeFlagMetrics,
  NarrativeFlagThresholds,
  RankedCandidate,
} from "./types";
