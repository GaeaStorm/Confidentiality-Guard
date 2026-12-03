import { describe, expect, it } from "vitest";
import { findProtectedRows, findTerm, intersects, type ReviewPage, type Word } from "../src/pdf-review";

const makePage = (lines: string[]): ReviewPage => {
  const rows = lines.map((line, index) => {
    let x = 50;
    return line.split(" ").map<Word>(text => {
      const width = text.length * 5;
      const box = { left: x, right: x + width, top: index * 20, bottom: index * 20 + 10 };
      x += width + 5;
      return { text, box };
    });
  });
  return { rows, words: rows.flat(), width: 612, height: 792 };
};

describe("PDF review selections", () => {
  it("changes protected rows with the task while preserving applicable unit headings", () => {
    const page = makePage(["Reporting in millions of USD", "Net revenue $1,200.50", "Operating cash flow ($32.25)"]);
    expect(findProtectedRows([page], 'Verify "net revenue"').map(row => row.text))
      .toEqual(["Net revenue $1,200.50", "Reporting in millions of USD"]);
    expect(findProtectedRows([page], 'Check "operating cash flow"').map(row => row.text))
      .toEqual(["Operating cash flow ($32.25)", "Reporting in millions of USD"]);
    expect(findProtectedRows([page], 'Check "dividends"')).toEqual([]);
  });

  it("locks figures in prose without also locking an unrelated name on the same line", () => {
    const page = makePage(["Acacia Harbor reported net earnings of $45.6 million.", "Acacia", "Harbor"]);
    const masks = findTerm(page, "Acacia Harbor");
    const locks = findProtectedRows([page], 'Check "net earnings"')[0]!.boxes;
    expect(masks).toHaveLength(3);
    expect(masks.some(mask => locks.some(lock => intersects(mask, lock)))).toBe(false);
    expect(findTerm(page, "$45.6").some(mask => locks.some(lock => intersects(mask, lock)))).toBe(true);
  });

  it("redacts the internal punctuation of an identifier with one continuous mask", () => {
    const page = makePage(["Acacia & Harbor reported results."]);
    const masks = findTerm(page, "Acacia & Harbor");
    expect(masks).toHaveLength(1);
    expect(intersects(masks[0]!, page.words[1]!.box)).toBe(true);
    expect(intersects(masks[0]!, page.words[3]!.box)).toBe(false);
  });
});
