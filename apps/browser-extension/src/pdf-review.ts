export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Word {
  text: string;
  box: Box;
}

export interface ReviewPage {
  width: number;
  height: number;
  rows: Word[][];
  words: Word[];
}

export interface Selection {
  page: number;
  box: Box;
}

export const intersects = (a: Box, b: Box): boolean =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

export const union = (a: Box, b: Box): Box => ({
  left: Math.min(a.left, b.left),
  top: Math.min(a.top, b.top),
  right: Math.max(a.right, b.right),
  bottom: Math.max(a.bottom, b.bottom),
});

export const padBox = (box: Box, page: ReviewPage, pad: number): Box => ({
  left: Math.max(0, box.left - pad),
  top: Math.max(0, box.top - pad),
  right: Math.min(page.width, box.right + pad),
  bottom: Math.min(page.height, box.bottom + pad),
});

export const rowText = (row: Word[]): string => row.map(({ text }) => text).join(" ");
export const normalized = (text: string): string => text.replace(/[®™]/gu, "").normalize("NFKC")
  .replace(/[‘’]/g, "'").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

const stop = new Set("a all an and are as at be by can check compare could did do document does dollar dollars figures financial filing find fiscal for from i in is it keep me of on or our please preserve report retain show that the their this to total values verify was were what which with year you".split(" "));
const aliases = [
  ["revenues", "revenue", "sales", "turnover"],
  ["net income", "net earnings", "net profit", "net loss"],
  ["operating cash flow", "cash from operations", "cash provided by operating activities", "cash used in operating activities"],
];

const figure = /^(?:[($€£¥+\-−]*\s*\d[\d,.]*[)%*‡†a-z]*|[—–-])$/i;
const unitsOrPeriods = /\b(?:in (?:millions|billions|thousands)|in (?:U\.?S\.? )?dollars|(?:years?|periods?|months?) ended|\d{4}\s+\d{4})\b/i;

interface ProtectedRow {
  page: number;
  boxes: Box[];
  words: Word[];
  text: string;
}

const unitOrLabel = /^(?:[$€£¥()%+−–—-]+|USD|US|EUR|GBP|millions?|billions?|thousands?|dollars?|fiscal|years?|periods?|months?|ended|January|February|March|April|May|June|July|August|September|October|November|December|FY\d*)[.,:]?$/i;

/** Match requests against the visible row labels and amounts. Column periods are kept together. */
export const findProtectedRows = (pages: ReviewPage[], prompt: string): ProtectedRow[] => {
  if (!prompt.trim()) return [];
  const quoted = Array.from(prompt.matchAll(/["“]([^"”]+)["”]/g), ([, phrase]) => normalized(phrase ?? "")).filter(Boolean);
  const query = ` ${normalized(prompt)} `;
  const phrases = aliases.filter(group => group.some(term => query.includes(` ${term} `))).flat();
  const keywords = query.trim().split(" ").filter(word => word.length > 2 && !stop.has(word) && !/\d/.test(word));
  const amounts = Array.from(prompt.matchAll(/[$€£¥]\s*[\d,.]+|\b\d[\d,]*\.\d+%?|\b\d[\d,.]*%/g), ([value]) =>
    value.replace(/[\s,]/g, ""));
  return pages.flatMap((page, index) => {
    const hits = page.rows.filter(row => {
      if (!row.some(word => /\d/.test(word.text) && figure.test(word.text))) return false;
      const text = rowText(row);
      const candidate = ` ${normalized(text)} `;
      if (amounts.some(amount => text.replace(/[\s,]/g, "").includes(amount))) return true;
      if (quoted.length) return quoted.some(phrase => candidate.includes(` ${phrase} `));
      if (phrases.some(phrase => candidate.includes(` ${phrase} `))) return true;
      const matches = keywords.filter(term => candidate.includes(` ${term} `)).length;
      return matches >= Math.min(2, keywords.length) && matches > 0;
    });
    if (!hits.length) return [];
    const kept = new Set([...hits, ...page.rows.filter(row => unitsOrPeriods.test(rowText(row)))]);
    const labels = new Set([...keywords, ...quoted.flatMap(phrase => phrase.split(" ")), ...phrases.flatMap(phrase => phrase.split(" "))]);
    return [...kept].map(row => {
      // A table row has a gap before its value columns. In prose, lock the requested terms,
      // numeric values and units independently so an adjacent name can still be redacted.
      const tabular = row.some((next, n) => n > 0 && figure.test(next.text) && next.box.left - row[n - 1]!.box.right >= 16);
      const heading = !hits.includes(row) && row.length <= 12;
      const words = row.filter((word, i) => tabular || heading || figure.test(word.text) || unitOrLabel.test(word.text)
        || labels.has(normalized(word.text)) || (word.text === "of" && unitOrLabel.test(row[i + 1]?.text ?? "")));
      // Range rectangles include font leading. In tight tables the edges of two
      // lines can slightly overlap even though their glyphs occupy separate bands.
      const boxes = words.map(({ box }) => {
        const leading = Math.min(0.6, (box.bottom - box.top) * 0.07);
        return { ...box, top: box.top + leading, bottom: box.bottom - leading };
      });
      return { page: index, words, boxes, text: rowText(row) };
    });
  });
};

const pageIndexes = new WeakMap<ReviewPage, { text: string; byCharacter: { word: Word; row: number }[] }>();

const getPageIndex = (page: ReviewPage) => {
  const cached = pageIndexes.get(page);
  if (cached) return cached;
  const pieces: string[] = [];
  const byCharacter: { word: Word; row: number }[] = [];
  for (const [row, words] of page.rows.entries()) {
    for (const word of words) {
      const piece = normalized(word.text);
      if (!piece) continue;
      pieces.push(piece);
      const position = { word, row };
      for (let i = 0; i <= piece.length; i++) byCharacter.push(position);
    }
  }
  const index = { text: ` ${pieces.join(" ")} `, byCharacter };
  pageIndexes.set(page, index);
  return index;
};

export interface TermOccurrence {
  rows: { row: number; words: Word[]; box: Box }[];
  words: Word[];
}

/** Locate individual occurrences, keeping each wrapped line in its own rectangle. */
export const findTermOccurrences = (page: ReviewPage, term: string): TermOccurrence[] => {
  const needle = normalized(term);
  if (!needle) return [];
  const { text, byCharacter } = getPageIndex(page);
  const target = ` ${needle} `;
  const occurrences: TermOccurrence[] = [];
  for (let at = text.indexOf(target); at !== -1; at = text.indexOf(target, at + 1)) {
    const byRow = new Map<number, Set<Word>>();
    for (const { word, row } of byCharacter.slice(at, at + needle.length)) {
      const selected = byRow.get(row) ?? new Set<Word>();
      selected.add(word);
      byRow.set(row, selected);
    }
    const rows = [...byRow].map(([row, selected]) => {
      const ordered = [...selected];
      const original = page.rows[row]!;
      const words = original.slice(original.indexOf(ordered[0]!), original.indexOf(ordered.at(-1)!) + 1);
      return { row, words, box: padBox(words.map(word => word.box).reduce(union), page, 1.4) };
    });
    if (rows.length) occurrences.push({ rows, words: rows.flatMap(row => row.words) });
  }
  return occurrences;
};

export const findTerm = (page: ReviewPage, term: string): Box[] =>
  findTermOccurrences(page, term).flatMap(occurrence => occurrence.rows.map(row => row.box));

export const registrantIdentity = (page: ReviewPage | undefined): { name?: string; ticker?: string } => {
  const rows = page?.rows.map(rowText) ?? [];
  const label = rows.findIndex(row => /exact name of registrant/i.test(row));
  const name = label > 0 ? rows[label - 1]?.trim() : undefined;
  if (!name || name.length < 4 || name.length > 100) return {};
  const ticker = rows.find(row => /\b(?:common stock|ordinary shares)\b/i.test(row))
    ?.match(/\b([A-Z][A-Z0-9.-]{1,9})\s+(?:The )?(?:New York Stock Exchange|NASDAQ|Nasdaq)\b/)?.[1];
  return { name, ...(ticker ? { ticker } : {}) };
};

export interface RedactionTerm {
  text: string;
  enabled: boolean;
  replacement?: string;
}

export const suggestTerms = (pages: ReviewPage[]): RedactionTerm[] => {
  const found = new Map<string, RedactionTerm>();
  const add = (text: string, enabled: boolean): void => {
    const key = normalized(text);
    if (key && !found.has(key) && found.size < 100) found.set(key, { text, enabled });
  };
  for (const [pageIndex, page] of pages.entries()) {
    const rows = page.rows.map(rowText);
    const tradingTable = pageIndex < 2 && rows.some(row => /trading symbol/i.test(row));
    rows.forEach((text, index) => {
      for (const match of text.matchAll(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b|\bhttps?:\/\/[^\s)]+|(?:\(\d{3}\)\s*|\b\d{3}[-. ])\d{3}[-. ]\d{4}\b/g)) add(match[0].replace(/[.,;]+$/, ""), true);
      const identifier = text.match(/\b(?:tax(?:payer)? id|employer identification (?:no\.?|number)|commission file number|ticker(?: symbol)?)\s*[:#]?\s+([\w-]{2,20})\s*$/i)?.[1];
      if (identifier && (identifier === identifier.toUpperCase() || /\d/.test(identifier))) add(identifier, true);
      const company = text.match(/(?:\b(?:[A-Z][\p{L}’'&-]+)\s+){1,7}(?:Inc\.?|Corp\.?|Corporation|LLC|Ltd\.?|Limited|PLC)\b/gu);
      company?.forEach(name => add(name, false));
      if (/exact name of registrant/i.test(text)) {
        const name = rows[index - 1]?.trim();
        if (name && name.length < 100 && name.length >= 4) add(name, false);
      }
      if (pageIndex < 2 && /employer identification/i.test(text)) {
        const ein = (rows[index - 1] ?? "").match(/\b\d{2}-\d{7}\b/)?.[0];
        if (ein) add(ein, true);
      }
      if (pageIndex < 2 && /address of principal executive offices/i.test(text)) {
        for (const address of rows.slice(Math.max(0, index - 2), index)) {
          if (address.length < 90 && !/^[([]/.test(address)) add(address, false);
        }
      }
      if (tradingTable) {
        const ticker = text.match(/\b([A-Z][A-Z0-9.-]{1,9})\s+(?:The )?(?:New York Stock Exchange|NASDAQ|Nasdaq)\b/)?.[1];
        if (ticker) add(ticker, false);
      }
      const signature = text.match(/\/s\/\s*((?:[A-Z][\p{L}.'’-]*\s*){2,5})/u)?.[1]?.trim();
      if (signature) add(signature, false);
    });
  }
  return [...found.values()];
};
