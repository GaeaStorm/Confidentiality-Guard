import { describe, expect, it } from "vitest";
import { buildPdfEntityExcerpt, MAX_PDF_ENTITY_CHARS, readPdfEntityGroups } from "../src/pdf-entity-scan";
import { groupCompanies, planPdfSubstitutions } from "../src/pdf-substitution";
import { findProtectedRows, intersects, type ReviewPage } from "../src/pdf-review";

const page = (...lines: string[]): ReviewPage => {
  const rows = lines.map(text => [{ text, box: { left: 0, top: 0, right: 1, bottom: 1 } }]);
  return { width: 600, height: 800, rows, words: rows.flat() };
};

describe("local PDF entity scan", () => {
  it("prioritizes defined business names and keeps the request bounded", () => {
    const pages = [
      page("Form 10-K", "Meridian Health Corporation", "Exact name of registrant"),
      page("Meridian Health Corporation (“Meridian Health”) acquired Shoreline Inc. (“Shoreline”)."),
      ...Array.from({ length: 250 }, (_, i) => page(`The group acquired a business and reported its fiscal results in exhibit ${i}.`)),
    ];
    const excerpt = buildPdfEntityExcerpt(pages);
    expect(excerpt.length).toBeLessThanOrEqual(MAX_PDF_ENTITY_CHARS);
    expect(excerpt).toContain("Meridian Health Corporation");
    expect(excerpt).toContain("Shoreline Inc. (“Shoreline”)");
  });

  it("only keeps names grounded in the excerpt and preserves separately used aliases", () => {
    const excerpt = "Meridian Health Corporation (“Meridian Health”) acquired Shoreline Inc. (“Shoreline”).";
    const response = JSON.stringify([["Meridian Health Corporation", "Meridian Health", "Unaffiliated Ltd"], ["Shoreline Inc.", "Shoreline", "shoreline", 225]]);
    expect(readPdfEntityGroups(response, excerpt))
      .toEqual([["Meridian Health Corporation", "Meridian Health"], ["Shoreline Inc.", "Shoreline"]]);
  });

  it("joins the registrant's cover ticker to the same placeholder and keeps acquisitions distinct", () => {
    const cover = page("Meridian Health Corporation", "Exact name of registrant", "Common Stock MRDN New York Stock Exchange");
    expect(groupCompanies([["Shoreline Inc.", "Shoreline"], ["Meridian Health Corporation", "Meridian Health"], ["MRDN"]], cover))
      .toEqual([
        { aliases: ["Meridian Health Corporation", "Meridian Health", "MRDN"], replacement: "<Company A>", enabled: true },
        { aliases: ["Shoreline Inc.", "Shoreline"], replacement: "<Company B>", enabled: true },
      ]);
  });

  it("substitutes the longest alias once and preserves its possessive suffix", () => {
    const words = ["Meridian", "Health’s", "reported", "$85.06", "on", "Meridian."].map((text, index) =>
      ({ text, box: { left: index * 50, top: 10, right: index * 50 + 45, bottom: 20 } }));
    const edits = planPdfSubstitutions([{ width: 600, height: 800, words, rows: [words] }], [
      { text: "Meridian", replacement: "<Company A>" },
      { text: "Meridian Health", replacement: "<Company A>" },
    ]);
    expect(edits.map(edit => edit.replacement)).toEqual(["<Company A>’s", "<Company A>."]);
    expect(edits.flatMap(edit => edit.words?.map(word => word.text) ?? [])).toEqual(["Meridian", "Health’s", "Meridian."]);
  });

  it("fits a substitution beside protected figures even when line rectangles overlap slightly", () => {
    const company = { text: "Meridian", box: { left: 40, top: 10, right: 70, bottom: 20 } };
    const label = { text: "Revenue", box: { left: 5, top: 19.8, right: 38, bottom: 29.8 } };
    const amount = { text: "$85.06", box: { left: 43, top: 19.8, right: 72, bottom: 29.8 } };
    const pages = [{ width: 600, height: 800, words: [company, label, amount], rows: [[company], [label, amount]] }];
    const [edit] = planPdfSubstitutions(pages, [{ text: "Meridian", replacement: "<Company A>" }]);
    const [row] = findProtectedRows(pages, 'Verify "Revenue"');
    expect(row?.words).toContain(amount);
    expect(edit?.box.bottom).toBeCloseTo(19.9);
    expect(row?.boxes.some(box => intersects(edit!.box, box))).toBe(false);
  });

  it("preserves modifiers attached to company names and skips lowercase common-word matches", () => {
    const words = ["pre-Meridian", "Meridian-branded", "target", "Target"].map((text, index) =>
      ({ text, box: { left: index * 100, top: 10, right: index * 100 + 90, bottom: 20 } }));
    const edits = planPdfSubstitutions([{ width: 600, height: 800, words, rows: [words] }], [
      { text: "Meridian", replacement: "<Company A>" }, { text: "Target", replacement: "<Company B>" },
    ]);
    expect(edits.map(edit => edit.replacement)).toEqual(["pre-<Company A>", "<Company A>-branded", "<Company B>"]);
  });
});
