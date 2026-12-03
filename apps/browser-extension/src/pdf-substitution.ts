import { findTermOccurrences, normalized, registrantIdentity, union, type Box, type ReviewPage, type Selection, type TermOccurrence, type Word } from "./pdf-review";

export interface CompanyGroup {
  aliases: string[];
  replacement: string;
  enabled: boolean;
}

export const companyPlaceholder = (index: number, kind: "Company" | "Brand" = "Company"): string => {
  let label = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    label = String.fromCharCode(65 + (n - 1) % 26) + label;
  }
  return `<${kind} ${label}>`;
};

const mergeAliasGroups = (passes: string[][]): string[][] => {
  const groups: string[][] = [];
  for (const aliases of passes) {
    const keys = new Set(aliases.map(normalized));
    const overlaps = groups.filter(group => group.some(alias => keys.has(normalized(alias))));
    const target = overlaps[0] ?? [];
    if (overlaps.length > 1) continue;
    if (!overlaps.length) groups.push(target);
    const seen = new Set(target.map(normalized));
    for (const alias of aliases) {
      const key = normalized(alias);
      if (seen.has(key)) continue;
      seen.add(key);
      target.push(alias);
    }
  }
  return groups;
};

export const groupBrands = (passes: string[][]): CompanyGroup[] => mergeAliasGroups(passes).map((aliases, index) => ({
  aliases,
  replacement: companyPlaceholder(index, "Brand"),
  enabled: true,
}));

export const groupCompanies = (passes: string[][], cover: ReviewPage | undefined): CompanyGroup[] => {
  const groups = mergeAliasGroups(passes);
  const { name, ticker } = registrantIdentity(cover);
  if (name) {
    const registrant = groups.find(group => group.some(alias => normalized(alias) === normalized(name)));
    if (registrant) {
      groups.splice(groups.indexOf(registrant), 1);
      if (ticker && !registrant.some(alias => normalized(alias) === normalized(ticker))) {
        for (const aliases of groups) {
          const index = aliases.findIndex(alias => normalized(alias) === normalized(ticker));
          if (index !== -1) aliases.splice(index, 1);
        }
        registrant.push(ticker);
      }
      groups.unshift(registrant);
    }
  }
  return groups.filter(group => group.length > 0).map((aliases, index) => ({
    aliases,
    replacement: companyPlaceholder(index),
    enabled: true,
  }));
};

export interface ReplacementRule {
  text: string;
  replacement: string;
}

export const brandRules = (groups: CompanyGroup[]): ReplacementRule[] => groups.filter(group => group.enabled).flatMap(group =>
  group.aliases.flatMap(text => {
    const exact = { text, replacement: group.replacement };
    if (!/\p{L}$/u.test(text)) return [exact];
    const plural = /[^aeiou]y$/i.test(text) ? `${text.slice(0, -1)}ies` : /(?:[sxz]|ch|sh)$/i.test(text) ? `${text}es` : `${text}s`;
    return [exact, { text: plural, replacement: `${group.replacement}s` }];
  }),
);

export interface PdfEdit extends Selection {
  /** Empty for the continuation line of a single wrapped replacement. */
  replacement: string;
  words?: Word[];
  company?: boolean;
}

export const companyWordsIn = (edits: PdfEdit[]): Set<Word> => new Set(
  edits.filter(edit => edit.company).flatMap(edit => edit.words ?? []),
);

export const matchesReplacement = (rule: ReplacementRule, occurrence: TermOccurrence): boolean => {
  // Single-word company aliases may also occur as ordinary words, such as "Target".
  const capitalizedAlias = /^<(?:Company|Brand) /.test(rule.replacement) && /^\p{Lu}\p{Ll}+$/u.test(rule.text);
  return !capitalizedAlias || Array.from(occurrence.words[0]!.text.matchAll(/\p{L}+/gu)).some(([part]) =>
    /^\p{Lu}/u.test(part) && normalized(part) === normalized(rule.text));
};

const replacementText = (rule: ReplacementRule, first: string, last: string, company: boolean): string => {
  let open = first.match(/^[([“"‘]+/)?.[0] ?? "";
  let suffix = last.match(/(?:['’]s)?[.,;:!?\])”"’]*$/i)?.[0] ?? "";
  if (company) {
    const parts = normalized(rule.text).split(" ");
    const start = Array.from(first.matchAll(/[\p{L}\p{N}]+/gu)).find(([part]) => normalized(part) === parts[0]);
    const end = Array.from(last.matchAll(/[\p{L}\p{N}]+/gu)).reverse().find(([part]) => normalized(part) === parts.at(-1));
    const before = start ? first.slice(0, start.index) : "";
    const after = end ? last.slice(end.index + end[0].length) : "";
    if (/^[([“"‘]*(?:[\p{L}\p{N}]+[-–—])+$/u.test(before)) open = before;
    if (/^[-–—]\p{L}/u.test(after)) suffix = after;
  }
  return `${open}${rule.replacement}${suffix}`;
};

/** Trim extra coverage at the edge of adjacent words and densely spaced lines. */
const fitAroundWords = (box: Box, words: Word[], neighbors: Word[]): Box => {
  const bounds = words.map(word => word.box).reduce(union);
  const fitted = { ...box };
  for (const { box: other } of neighbors) {
    if (other.left < bounds.right && other.right > bounds.left) {
      const leading = Math.min(1.2, (other.bottom - other.top) * 0.13, (bounds.bottom - bounds.top) * 0.13);
      if (other.bottom <= bounds.top + leading) fitted.top = Math.max(fitted.top, (other.bottom + bounds.top) / 2);
      if (other.top >= bounds.bottom - leading) fitted.bottom = Math.min(fitted.bottom, (other.top + bounds.bottom) / 2);
    }
    if (other.top < bounds.bottom && other.bottom > bounds.top) {
      if (other.right <= bounds.left) fitted.left = Math.max(fitted.left, (other.right + bounds.left) / 2);
      if (other.left >= bounds.right) fitted.right = Math.min(fitted.right, (other.left + bounds.right) / 2);
    }
  }
  return fitted;
};

export const planPdfSubstitutions = (pages: ReviewPage[], rules: ReplacementRule[]): PdfEdit[] => {
  const ranked = [...rules].sort((a, b) => normalized(b.text).length - normalized(a.text).length);
  return pages.flatMap((page, index) => {
    const occupied = new Set<Word>();
    const edits: PdfEdit[] = [];
    for (const rule of ranked) {
      const company = /^<(?:Company|Brand) /.test(rule.replacement);
      for (const occurrence of findTermOccurrences(page, rule.text)) {
        if (occurrence.words.some(word => occupied.has(word)) || !matchesReplacement(rule, occurrence)) continue;
        occurrence.words.forEach(word => occupied.add(word));
        const widest = occurrence.rows.reduce((a, b) =>
          a.box.right - a.box.left >= b.box.right - b.box.left ? a : b);
        const first = occurrence.words[0]!.text;
        const last = occurrence.words.at(-1)!.text;
        occurrence.rows.forEach(row => edits.push({
          page: index,
          box: fitAroundWords(row.box, row.words, page.words),
          words: row.words,
          company,
          replacement: row === widest ? replacementText(rule, first, last, company) : "",
        }));
      }
    }
    return edits;
  });
};
