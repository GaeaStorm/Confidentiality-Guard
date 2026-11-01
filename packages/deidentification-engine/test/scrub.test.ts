import { describe, expect, it } from "vitest";
import { createScrubSession, restoreText, scrubText } from "../src/index";

const dictionary = [
  { id: "client-1", kind: "client" as const, values: ["Acme Corporation", "Acme"] },
  { id: "witness-1", kind: "witness" as const, values: ["Jordan Rivera", "Ms. Rivera"] },
  { id: "opponent-1", kind: "opposing_party" as const, values: ["Beacon Labs"] },
];

describe("legal de-identification", () => {
  it("uses one stable placeholder for aliases without leaking originals into the report", () => {
    const result = scrubText("Acme retained Jordan Rivera. Acme Corporation later called Ms. Rivera.", {
      knownEntities: dictionary,
    });
    expect(result.text).toBe("[CLIENT_1] retained [WITNESS_1]. [CLIENT_1] later called [WITNESS_1].");
    expect(JSON.stringify(result.report)).not.toContain("Acme");
    expect(result.vault.find((entry) => entry.placeholder === "[CLIENT_1]")?.originals).toEqual([
      "Acme",
      "Acme Corporation",
    ]);
  });

  it("scrubs legal quasi-identifiers and structured identifiers", () => {
    const result = scrubText(
      "Acme paid $4,250,000 on January 12, 2025 in case no. 24-CV-9182. Email lead@example.com.",
      { knownEntities: dictionary },
    );
    expect(result.text).not.toMatch(/Acme|4,250,000|January 12|24-CV-9182|lead@example\.com/);
    expect(result.text).toContain("[CLIENT_1]");
    expect(result.text).toContain("[AMOUNT_1]");
    expect(result.text).toContain("[DATE_1]");
    expect(result.text).toContain("[DOCKET_NUMBER_1]");
    expect(result.text).toContain("[EMAIL_1]");
  });

  it("rotates tokens between requests but keeps them stable in an explicit session", () => {
    const session = createScrubSession({ knownEntities: dictionary });
    const first = session.scrub("Acme met Beacon Labs.");
    const second = session.scrub("Beacon Labs replied to Acme.");
    expect(first.text).toBe("[CLIENT_1] met [OPPOSING_PARTY_1].");
    expect(second.text).toBe("[OPPOSING_PARTY_1] replied to [CLIENT_1].");
    expect(session.restore("Draft a response from [CLIENT_1] to [OPPOSING_PARTY_1].")).toBe(
      "Draft a response from Acme to Beacon Labs.",
    );
    session.destroy();
    expect(() => session.scrub("Acme")).toThrow("destroyed");
  });

  it("requires review when legal text has no matter dictionary", () => {
    const result = scrubText("The plaintiff discussed a confidential settlement with counsel.");
    expect(result.report.disposition).toBe("review_required");
    expect(result.report.residualSignals.map((signal) => signal.kind)).toContain("legal_context_without_dictionary");
  });

  it("requires review when a supplied dictionary does not match the text", () => {
    const result = scrubText("The plaintiff discussed a settlement with counsel.", {
      knownEntities: [{ id: "unrelated", kind: "client", values: ["Unrelated Client"] }],
    });
    expect(result.report.residualSignals.map((signal) => signal.kind)).toContain("legal_context_without_dictionary");
  });

  it("does not treat generic legal instruction as an unidentified matter", () => {
    const result = scrubText("Explain what happens between filing a lawsuit and trial for new clients.");
    expect(result.report.residualSignals.map((signal) => signal.kind)).not.toContain("legal_context_without_dictionary");
  });

  it("flags distinctive quotations as a narrative fingerprint", () => {
    const result = scrubText(
      'The witness wrote, "This unusually specific sentence contains enough distinctive language that a public search could identify the underlying dispute and its participants."',
      { knownEntities: dictionary },
    );
    expect(result.report.disposition).toBe("review_required");
    expect(result.report.residualSignals.map((signal) => signal.kind)).toContain("distinctive_quotation");
  });

  it("never treats pseudonymisation as permission to disclose", () => {
    const result = scrubText("Acme instructed counsel to proceed.", { knownEntities: dictionary });
    expect(result.report.warnings.join(" ")).toMatch(/does not establish anonymity or authorize disclosure/);
  });

  it("uses confidentiality-first generic names and literal structured placeholders", () => {
    const result = scrubText(
      "Witness Jordan Rivera emailed lead@example.com and called (212) 555-0198 about SSN 123-45-6789. Expert Priya Shah replied.",
      {
        knownEntities: [
          { id: "witness", kind: "witness", values: ["Jordan Rivera"] },
          { id: "expert", kind: "expert", values: ["Priya Shah"] },
        ],
        replacementProfile: "confidentiality_first",
      },
    );
    expect(result.text).toContain("Witness John Doe");
    expect(result.text).toContain("Expert Jane Smith");
    expect(result.text).toContain("<email>");
    expect(result.text).toContain("<phone number>");
    expect(result.text).toContain("<SSN>");
    expect(result.text).not.toMatch(/Jordan|Priya|lead@example|212|123-45/);
  });

  it("does not ambiguously restore a shared confidentiality placeholder", () => {
    const result = scrubText("Email first@example.com and second@example.com.", {
      replacementProfile: "confidentiality_first",
    });
    expect(result.text).toBe("Email <email> and <email>.");
    expect(restoreText(result.text, result.vault)).toBe(result.text);
  });
});
