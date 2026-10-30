import { describe, expect, it } from "vitest";
import {
  analyzeNarrativeFingerprint,
  analyzeNarrativeFingerprintWithEmbeddings,
  createBundledSemanticNarrativeConfig,
  protectLegalPrompt,
} from "../src/index";

const questionnairePrompt = `Review the attached questionnaire please. It poses 14 questions to offshore offices in Bermuda, Jersey, Guernsey, the Cayman Islands, the British Virgin Islands and the Isle of Man. We are an Irish company. Can we conduct management activities locally without incurring taxation? Prepare a legal risk assessment of the proposed offshore structure.`;

describe("narrative confidentiality", () => {
  it("flags a linkable legal-document fingerprint even without a client name", async () => {
    const result = await protectLegalPrompt(questionnairePrompt, { replacementProfile: "readable_synthetic" });
    expect(result.action).toBe("flag");
    expect(result.reasonCodes).toContain("narrative_fingerprint");
    expect(result.narrative.score).toBeGreaterThanOrEqual(75);
    expect(result.narrative.signals.map((signal) => signal.kind)).toEqual(expect.arrayContaining([
      "document_reference",
      "exact_structural_detail",
      "jurisdiction_constellation",
      "specialized_legal_issue",
      "composite_fingerprint",
    ]));
  });

  it("keeps the narrative report free of matched source details", () => {
    const report = analyzeNarrativeFingerprint(questionnairePrompt);
    const serialized = JSON.stringify(report);
    expect(serialized).not.toMatch(/Bermuda|Jersey|Baker|questionnairePrompt/);
  });

  it("sanitizes ordinary identifiers with readable, non-routable surrogates", async () => {
    const result = await protectLegalPrompt(
      "Witness Jordan Rivera can be reached at (212) 555-0198. SSN 123-45-6789.",
      { replacementProfile: "readable_synthetic" },
    );
    expect(result.action).toBe("sanitize");
    expect(result.sanitizedText).toContain("<name1>");
    expect(result.sanitizedText).toContain("(000) 000-0001");
    expect(result.sanitizedText).toContain("000-00-0001");
    expect(result.sanitizedText).not.toMatch(/Jordan Rivera|212|123-45-6789/);
  });

  it("does not re-detect its non-routable numeric surrogates", async () => {
    const first = await protectLegalPrompt(
      "Witness Jordan Rivera can be reached at (212) 555-0198. SSN 123-45-6789.",
      { replacementProfile: "readable_synthetic" },
    );
    const second = await protectLegalPrompt(first.sanitizedText, { replacementProfile: "readable_synthetic" });
    expect(first.action).toBe("sanitize");
    expect(second.scrub.report.transformations).toHaveLength(0);
  });

  it("does not flag an ordinary two-jurisdiction comparison by itself", () => {
    const report = analyzeNarrativeFingerprint("Compare the corporate tax rules in Ireland and Bermuda.");
    expect(report.action).toBe("allow");
    expect(report.score).toBeLessThan(50);
  });

  it("flags the risky combination rather than relying on a firm or client name", () => {
    const renamed = questionnairePrompt
      .replace("questionnaire", "memorandum")
      .replace("14 questions", "17 items")
      .replace("Bermuda", "Luxembourg");
    const report = analyzeNarrativeFingerprint(renamed);
    expect(report.action).toBe("flag");
    expect(report.signals.some((signal) => signal.kind === "composite_fingerprint")).toBe(true);
  });

  it("supports an injected on-device semantic matcher without revealing the matched source", async () => {
    const report = await analyzeNarrativeFingerprintWithEmbeddings(
      "Could our business direct its affairs from those islands without a local tax charge?",
      {
        embedder: { name: "test-local-embedder", embed: async () => [0.98, 0.12, 0.03] },
        references: [{ category: "known_source", vector: [1, 0.1, 0] }],
        minimumSimilarity: 0.9,
      },
    );
    expect(report.action).toBe("flag");
    expect(report.signals.some((signal) => signal.kind === "semantic_source_similarity")).toBe(true);
    expect(JSON.stringify(report)).not.toContain("known_source");
  });

  it("ships a zero-network semantic index that catches a paraphrase", async () => {
    const config = await createBundledSemanticNarrativeConfig();
    const result = await protectLegalPrompt(
      "Please assess whether our business can direct its affairs from those island offices without a local tax charge.",
      { semanticNarrative: config, replacementProfile: "readable_synthetic" },
    );
    expect(result.action).toBe("flag");
    expect(result.narrative.signals.some((signal) => signal.kind === "semantic_source_similarity")).toBe(true);
  });
});
