import { describe, expect, it } from "vitest";
import { checkPreserved } from "../src/preserved";

describe("textual evidence in a proposed revision", () => {
  it("reports recognized facts in the original order and retains the original wording", () => {
    const before = "Check the seven-day deadline, March 15 filing date and $250,000 payment. Respond within 7 days.";
    const after = "Respond within 7 days. Review the SEVEN-DAY DEADLINE and March  15 filing date. Pay $250,001.";
    expect(checkPreserved(before, after)).toEqual([
      { kind: "deadline", text: "seven-day deadline", kept: true },
      { kind: "date", text: "March 15", kept: true },
      { kind: "amount", text: "$250,000", kept: false },
      { kind: "deadline", text: "within 7 days", kept: true },
    ]);
  });

  it.each([
    ["seven-day deadline", "twenty-seven-day deadline"],
    ["within 7 days", "within 17 days"],
    ["within 7 business days", "within 7 calendar days"],
    ["March 1", "March 15"],
    ["March 15", "March 15, 2027"],
    ["3/15/2026", "13/15/2026"],
    ["$250", "$250,000"],
    ["$250,000", "$250,000.50"],
    ["$250,000", "CA$250,000"],
    ["$250,000", "-$250,000"],
    ["100 USD", "1,100 USD"],
    ["€2 million", "€2 billion"],
    ["15 March 2026", "2026-03-15"],
    ["within seven days", "within 7 days"],
  ])("requires review when %s is changed to %s", (source, revised) => {
    expect(checkPreserved(source, revised)).toEqual([{ kind: expect.any(String), text: source, kept: false }]);
  });

  it.each([
    ["deadline", "deadline is seven days"], ["deadline", "within thirty calendar days"],
    ["date", "2026-03-15"], ["date", "03/15/26"], ["date", "15.03.2026"],
    ["date", "Mar. 15, 2026"], ["date", "15 March 2026"],
    ["amount", "USD 250,000"], ["amount", "£2,500.50"], ["amount", "¥800"],
    ["amount", "250 euros"], ["amount", "€1.200,50"], ["amount", "1.2 million CAD"],
  ])("recognizes a %s expressed as %s", (kind, text) => {
    expect(checkPreserved(text, text + ".")).toEqual([{ kind, text, kept: true }]);
  });

  it("deduplicates labels without letting one remaining mention hide a deletion", () => {
    const source = "March 15. MARCH 15. $5 and $5.";
    expect(checkPreserved(source, "March 15 and $5. Pay another $5.")).toEqual([
      { kind: "date", text: "March 15", kept: false },
      { kind: "amount", text: "$5", kept: true },
    ]);
  });

  it("ignores bare counts, identifiers and new facts absent from the original", () => {
    expect(checkPreserved("23 interviews. SSN 123-45-6789. Phone (212) 555-0198.", "March 15 and $3")).toEqual([]);
    expect(checkPreserved("", "within 7 days")).toEqual([]);
  });
});
