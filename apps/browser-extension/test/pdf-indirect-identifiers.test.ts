import { describe, expect, it } from "vitest";
import { collectPdfBrandEvidence, findIndirectPdfIdentifiers, isPdfBrandName } from "../src/pdf-indirect-identifiers";
import { brandRules, groupBrands, planPdfSubstitutions } from "../src/pdf-substitution";
import type { ReviewPage } from "../src/pdf-review";

const page = (...lines: string[]): ReviewPage => {
  const rows = lines.map((line, y) => line.split(" ").map((word, x) => ({
    text: word, box: { left: x * 28, right: x * 28 + 23, top: y * 12, bottom: y * 12 + 9 },
  })));
  return { width: 800, height: 700, rows, words: rows.flat() };
};

describe("indirect PDF identifiers", () => {
  it("finds a street and locality as one address, also recognizing their separate mentions", () => {
    const pages = [page("119 Lantern Avenue", "East Haven, CT 06512", "revenue was 65,120", "The company operates in France.")];
    const terms = findIndirectPdfIdentifiers(pages);
    expect(terms.map(({ text, replacement }) => [text, replacement])).toEqual([
      ["119 Lantern Avenue East Haven, CT 06512", "<Address>"],
      ["119 Lantern Avenue", "<Address>"],
      ["East Haven, CT 06512", "<Location>"],
      ["East Haven, CT", "<Location>"],
    ]);
  });

  it("finds an address with a mail code inside a sentence without substituting the surrounding text", () => {
    const pages = [page("Send the document to 119 Lantern Avenue, MC 1103, East Haven, CT 06512. Keep a copy.")];
    const terms = findIndirectPdfIdentifiers(pages);
    expect(terms.map(({ text }) => text)).toContain("119 Lantern Avenue MC 1103, East Haven, CT 06512");
    const edits = planPdfSubstitutions(pages, terms.map(({ text }) => ({ text, replacement: "<Address>" })));
    expect(edits.flatMap(edit => edit.words?.map(word => word.text) ?? [])).not.toContain("Keep");
  });

  it("generalizes event-date variants while keeping fiscal periods and financial values", () => {
    const pages = [page("On April 20, 2021, the Company acquired Redwood Labs.",
      "The effective date was 20 April 2021.", "On 2021-04-20, consideration was $85.06.",
      "For the fiscal year ended December 31, 2021, total revenue was $103.95.",
      "On December 31, 2021, management announced its periodic review.")];
    const terms = findIndirectPdfIdentifiers(pages);
    expect(terms.map(({ text }) => text)).toEqual(["April 20, 2021", "20 April 2021", "2021-04-20"]);
    const edits = planPdfSubstitutions(pages, terms.map(({ text }) => ({ text, replacement: "<Event date>" })));
    expect(edits).toHaveLength(3);
    expect(edits.flatMap(edit => edit.words?.map(word => word.text) ?? [])).not.toContain("$85.06.");
  });

  it("substitutes trademark names and their inflected spellings consistently", () => {
    const pages = [page("Our MeadowBox™ service and MeadowBoxes are offered with River Rewards®.", "Customers renewed the service in March.")];
    const { marked, excerpt } = collectPdfBrandEvidence(pages, []);
    expect(marked).toEqual(["MeadowBox", "River Rewards"]);
    expect(excerpt).toContain("River Rewards®");
    const edits = planPdfSubstitutions(pages, brandRules(groupBrands(marked.map(name => [name]))));
    expect(edits.map(edit => edit.replacement)).toEqual(["<Brand B>.", "<Brand A>s", "<Brand A>"]);
  });

  it("recognizes different products in a trademark list without symbols", () => {
    const pages = [page("Our primary trademarks include Meadow Box, River Rewards, and Waterside Café.")];
    const { marked } = collectPdfBrandEvidence(pages, []);
    expect(marked).toEqual(["Meadow Box", "River Rewards", "Waterside Café"]);
    expect(groupBrands(marked.map(name => [name])).map(group => group.replacement)).toEqual(["<Brand A>", "<Brand B>", "<Brand C>"]);
  });

  it("keeps corporate suffixes and unsupported industry abbreviations intact", () => {
    expect(isPdfBrandName("Inc.", true)).toBe(false);
    expect(isPdfBrandName("APR", false)).toBe(false);
    expect(isPdfBrandName("XYZ", true)).toBe(true);
    expect(isPdfBrandName("XYZ Rewards", false)).toBe(true);
  });
});
