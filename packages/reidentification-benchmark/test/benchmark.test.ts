import { describe, expect, it } from "vitest";
import { createBundledSemanticNarrativeConfig, RuleBasedLegalRecognizer, StrictLegalFactRecognizer, scrubTextWithRecognition } from "@confidentiality-guard/deidentification-engine";
import { evaluateBenchmarkGate, recommendedPrivacyThresholds, runReidentificationBenchmark } from "../src/attack";
import { syntheticLegalMatters } from "../src/fixtures";
import { narrativeFlagCases } from "../src/fixtures";
import { evaluateNarrativeFlagGate, runNarrativeFlagBenchmark, runSemanticNarrativeFlagBenchmark } from "../src/narrative-flag";

describe("re-identification benchmark", () => {
  it("runs an attacker ranking against every synthetic matter", async () => {
    const report = await runReidentificationBenchmark("original", syntheticLegalMatters, (matter) => matter.privateNarrative);
    expect(report.metrics.matters).toBe(syntheticLegalMatters.length);
    expect(report.matters.every((matter) => matter.targetRank >= 1)).toBe(true);
    expect(report.metrics.top1Accuracy).toBeGreaterThanOrEqual(0);
    expect(report.metrics.top1Accuracy).toBeLessThanOrEqual(1);
  });

  it("measures the local recognition pipeline and exposes a release gate", async () => {
    const report = await runReidentificationBenchmark("local-recognition", syntheticLegalMatters, async (matter) =>
      (await scrubTextWithRecognition(matter.privateNarrative, [new RuleBasedLegalRecognizer()], {
        knownEntities: matter.knownEntities,
      })).text);
    const gate = evaluateBenchmarkGate(report, {
      maximumTop1Accuracy: 1,
      maximumTop3Recall: 1,
      minimumMeanAnonymitySetSize: 1,
    });
    expect(gate.passed).toBe(true);
    expect(report.matters).toHaveLength(8);
  });

  it("fails a deliberately impossible privacy threshold", async () => {
    const report = await runReidentificationBenchmark("original", syntheticLegalMatters, (matter) => matter.privateNarrative);
    const gate = evaluateBenchmarkGate(report, {
      maximumTop1Accuracy: -1,
      maximumTop3Recall: -1,
      minimumMeanAnonymitySetSize: 99,
    });
    expect(gate.passed).toBe(false);
    expect(gate.failures).toHaveLength(3);
  });

  it("keeps the current strict baseline below the recommended release bar", async () => {
    const report = await runReidentificationBenchmark("strict", syntheticLegalMatters, async (matter) =>
      (await scrubTextWithRecognition(matter.privateNarrative, [
        new RuleBasedLegalRecognizer(),
        new StrictLegalFactRecognizer(),
      ], { knownEntities: matter.knownEntities })).text);
    const gate = evaluateBenchmarkGate(report, recommendedPrivacyThresholds);
    expect(gate.passed).toBe(false);
    expect(gate.failures.length).toBeGreaterThan(0);
  });

  it("separates synthetic narrative fingerprints from ordinary legal questions", () => {
    const report = runNarrativeFlagBenchmark(narrativeFlagCases);
    expect(report.metrics.cases).toBe(34);
    expect(report.metrics.precision).toBeGreaterThanOrEqual(0.85);
  });

  it("passes the calibrated local semantic narrative gate", async () => {
    const report = await runSemanticNarrativeFlagBenchmark(
      narrativeFlagCases,
      await createBundledSemanticNarrativeConfig(),
    );
    expect(evaluateNarrativeFlagGate(report).passed).toBe(true);
  });
});
