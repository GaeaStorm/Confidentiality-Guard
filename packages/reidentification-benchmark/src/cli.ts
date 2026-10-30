import { createBundledSemanticNarrativeConfig, RuleBasedLegalRecognizer, StrictLegalFactRecognizer, scrubText, scrubTextWithRecognition } from "@confidentiality-guard/deidentification-engine";
import { evaluateBenchmarkGate, recommendedPrivacyThresholds, runReidentificationBenchmark } from "./attack";
import { narrativeFlagCases, syntheticLegalMatters } from "./fixtures";
import { evaluateNarrativeFlagGate, runNarrativeFlagBenchmark, runSemanticNarrativeFlagBenchmark } from "./narrative-flag";

const reports = await Promise.all([
  runReidentificationBenchmark("original", syntheticLegalMatters, (matter) => matter.privateNarrative),
  runReidentificationBenchmark("dictionary-scrub", syntheticLegalMatters, (matter) =>
    scrubText(matter.privateNarrative, { knownEntities: matter.knownEntities }).text),
  runReidentificationBenchmark("local-recognition", syntheticLegalMatters, async (matter) =>
    (await scrubTextWithRecognition(matter.privateNarrative, [new RuleBasedLegalRecognizer()], {
      knownEntities: matter.knownEntities,
    })).text),
  runReidentificationBenchmark("strict-generalization", syntheticLegalMatters, async (matter) =>
    (await scrubTextWithRecognition(matter.privateNarrative, [
      new RuleBasedLegalRecognizer(),
      new StrictLegalFactRecognizer(),
    ], { knownEntities: matter.knownEntities })).text),
]);

const round = (value: number): string => value.toFixed(3);
console.log("Legal re-identification benchmark (synthetic corpus)");
console.log("mode\ttop1\ttop3\tMRR\tmean-k\tunique-terms");
for (const report of reports) {
  const metrics = report.metrics;
  console.log([
    report.name,
    round(metrics.top1Accuracy),
    round(metrics.top3Recall),
    round(metrics.meanReciprocalRank),
    round(metrics.meanAnonymitySetSize),
    round(metrics.meanUniqueLinkingTerms),
  ].join("\t"));
}

const strictReport = reports.find((report) => report.name === "strict-generalization");
if (strictReport) {
  const gate = evaluateBenchmarkGate(strictReport, recommendedPrivacyThresholds);
  console.log(`\nRecommended privacy gate: ${gate.passed ? "PASS" : "FAIL"}`);
  for (const failure of gate.failures) console.log(`- ${failure}`);
  const runtime = globalThis as typeof globalThis & { process?: { argv: string[]; exitCode?: number } };
  if (!gate.passed && runtime.process?.argv.includes("--gate")) runtime.process.exitCode = 2;
}

const narrativeFlags = runNarrativeFlagBenchmark(narrativeFlagCases);
const semanticNarrativeFlags = await runSemanticNarrativeFlagBenchmark(
  narrativeFlagCases,
  await createBundledSemanticNarrativeConfig(),
);
console.log("\nNarrative fingerprint flag benchmark (synthetic corpus)");
console.log(`mode\tprecision\trecall\tfalse-positive-rate\tcases`);
for (const [name, report] of [["rules", narrativeFlags], ["rules+local-semantic", semanticNarrativeFlags]] as const) {
  console.log([
    name,
    round(report.metrics.precision),
    round(report.metrics.recall),
    round(report.metrics.falsePositiveRate),
    report.metrics.cases,
  ].join("\t"));
}
const narrativeGate = evaluateNarrativeFlagGate(semanticNarrativeFlags);
console.log(`Narrative calibration gate: ${narrativeGate.passed ? "PASS" : "FAIL"}`);
for (const failure of narrativeGate.failures) console.log(`- ${failure}`);
for (const result of semanticNarrativeFlags.results.filter((item) => item.actual !== item.expected)) {
  console.log(`- misclassified ${result.id}: expected ${result.expected}, got ${result.actual} (score ${result.score})`);
}
