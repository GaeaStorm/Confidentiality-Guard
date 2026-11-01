import { describe, expect, it } from "vitest";
import {
  RuleBasedLegalRecognizer,
  StrictLegalFactRecognizer,
  TokenClassificationRecognizer,
  scrubTextWithRecognition,
} from "../src/index";

describe("local recognition", () => {
  it("discovers legal-role entities and identifying fact spans locally", async () => {
    const result = await scrubTextWithRecognition(
      'Witness Jordan Rivera said "The prototype failed only after the copper valve reached an unusually precise pressure during the overnight test." after 17 months.',
      [new RuleBasedLegalRecognizer()],
    );
    expect(result.text).toContain("[WITNESS_1]");
    expect(result.text).toContain("[DISTINCTIVE_QUOTE_1]");
    expect(result.text).toContain("[DURATION_1]");
    expect(result.recognition.acceptedByKind).toMatchObject({ witness: 1, distinctive_quote: 1, duration: 1 });
    expect(JSON.stringify(result.recognition)).not.toContain("Jordan Rivera");
  });

  it("auto-scrubs likely two-token person names", async () => {
    const result = await scrubTextWithRecognition(
      "Jordan Rivera reviewed the memorandum.",
      [new RuleBasedLegalRecognizer()],
    );
    expect(result.report.disposition).toBe("transformed");
    expect(result.recognition.acceptedByKind.person).toBe(1);
    expect(result.text).not.toContain("Jordan Rivera");
  });

  it("does not mistake public legal authorities for private people", async () => {
    const result = await scrubTextWithRecognition(
      "Compare the Copyright Act, European Patent Office rules, Model Rules, and Fourth Amendment.",
      [new RuleBasedLegalRecognizer()],
    );
    expect(result.recognition.reviewCandidatesByKind.person).toBeUndefined();
    expect(result.report.disposition).toBe("transformed");
  });

  it("does not mistake multiword jurisdictions for private people", async () => {
    const recognizer = new RuleBasedLegalRecognizer();
    const entities = await recognizer.recognize(
      "Compare tax exposure in the Cayman Islands, the British Virgin Islands, and the Isle of Man.",
    );
    expect(entities.filter((entity) => entity.kind === "person")).toEqual([]);
  });

  it("does not escalate a jurisdiction in an expressly generic template", async () => {
    const result = await scrubTextWithRecognition(
      "Draft a generic employment template for use in California.",
      [new RuleBasedLegalRecognizer()],
    );
    expect(result.recognition.reviewCandidatesByKind.location).toBeUndefined();
    expect(result.report.disposition).toBe("transformed");
  });

  it("adapts an injected local token-classification pipeline", async () => {
    const recognizer = new TokenClassificationRecognizer(async () => [
      { entity_group: "PER", score: 0.99, word: "Jordan Rivera", start: 8, end: 21 },
      { entity_group: "LOC", score: 0.97, word: "Boston", start: 29, end: 35 },
    ]);
    const result = await scrubTextWithRecognition(
      "Counsel Jordan Rivera met in Boston.",
      [recognizer],
      { minimumConfidence: 0.9 },
    );
    expect(result.text).not.toContain("Jordan Rivera");
    expect(result.text).not.toContain("Boston");
  });

  it("offers an explicit strict mode for case-specific narrative clauses", async () => {
    const result = await scrubTextWithRecognition(
      "The client seeks advice after a prototype failed at 312 psi during a unique overnight test in Austin.",
      [new RuleBasedLegalRecognizer(), new StrictLegalFactRecognizer()],
      { knownEntities: [{ id: "location", kind: "location", values: ["Austin"] }] },
    );
    expect(result.text).toContain("[CASE_SPECIFIC_FACT_1]");
    expect(result.text).not.toContain("312 psi");
  });

  it("scrubs full names, later surnames, case parties, organizations, counts, and dates", async () => {
    const source = "Can you organize the call-recording issues from Matter of Marcus Reid v. New York City Department of Correction? Reid reported that 43 calls with his attorney were recorded during May and June 2020. Eric Leon also identified a January 21, 2021 call with counsel that was later provided to the prosecutor's office. The defender agency audit identified 1,450 calls involving Brooklyn Defender Services and another 1,302 calls associated with the Legal Aid Society.";
    const result = await scrubTextWithRecognition(source, [new RuleBasedLegalRecognizer()], {
      replacementProfile: "readable_synthetic",
    });
    expect(result.text).not.toMatch(/Marcus|Reid|Eric|Leon|New York City Department of Correction|Brooklyn Defender Services|Legal Aid Society/);
    expect(result.text).not.toMatch(/43 calls|1,450 calls|1,302 calls|May and June 2020|January 21, 2021/);
    expect(result.text).toMatch(/<name\d+>/);
    expect(result.text).toMatch(/<organization\d+>/);
  });
});
