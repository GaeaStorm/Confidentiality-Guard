import { normalized, registrantIdentity, rowText, type RedactionTerm, type ReviewPage } from "./pdf-review";

const street = /\b(?:\d{1,6}|[Oo]ne|[Tt]wo|[Tt]hree|[Ff]our|[Ff]ive)\s+(?:[\p{Lu}\d][\p{L}\p{N}.'’#-]*\s+){1,6}(?:Street|St\.?|Avenue|Ave\.?|Drive|Dr\.?|Road|Rd\.?|Boulevard|Blvd\.?|Lane|Ln\.?|Way|Place|Pl\.?|Court|Ct\.?|Parkway|Pkwy\.?|Circle|Square|STREET|AVENUE|ROAD|DRIVE)\b/gu;
const postal = /(?:\s|,)(?:\d{5}(?:-\d{4})?|[A-Z]\d[A-Z]\s*\d[A-Z]\d|[A-Z]{1,2}\d[A-Z\d]?\s+\d[A-Z]{2})(?![\p{L}\p{N}-])/u;
const locality = /^[\p{Lu}][\p{L}.'’ -]+,?\s+[\p{Lu}][\p{L}.'’ -]+(?:,|\s)/u;
const addressUnit = /^(?:(?:(?:suite|unit|apartment|apt|building|floor|mail\s*(?:code|stop)|[A-Z]{1,4})\.?\s*#?\d[\p{L}\p{N}-]*\s*,\s*)+)/u;
const month = "January|February|March|April|May|June|July|August|September|October|November|December|Jan\\.?|Feb\\.?|Mar\\.?|Apr\\.?|Jun\\.?|Jul\\.?|Aug\\.?|Sept?\\.?|Oct\\.?|Nov\\.?|Dec\\.?";
const dates = new RegExp(`\\b(?:(?<month>${month})\\s+(?<day>\\d{1,2})(?:st|nd|rd|th)?\\s*,?\\s*(?<year>\\d{4})|(?<reverseDay>\\d{1,2})(?:st|nd|rd|th)?\\s+(?<reverseMonth>${month})\\s*,?\\s*(?<reverseYear>\\d{4})|(?<isoYear>\\d{4})-(?<isoMonth>\\d{2})-(?<isoDay>\\d{2})|(?<usMonth>\\d{1,2})/(?<usDay>\\d{1,2})/(?<usYear>\\d{4}))\\b`, "giu");
const months = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
const event = /\b(?:acqui(?:red?|sitions?)|merger|merged|divest(?:ed|iture)|initial public offering|public listing|disposition|transaction|completed the sale|completed the purchase|effective date|executed|signed|settlement|hearing|arraignment|indict(?:ed|ment)|date of birth|born|incorporat(?:ed|ion)|founded|launched|announced|filed)\b/i;
const reportingDate = /\b(?:(?:fiscal\s+)?(?:years?|quarters?|periods?|months?)\s+(?:ended|ending)|(?:consolidated )?balance sheets? (?:as of|at))\s*$/i;
const eventDateLead = /\b(?:on|dated|effective|born|the date of|took place|scheduled for)\s*$/i;

const addressLocality = (text: string): { span: string; city: string } | undefined => {
  const unit = text.match(addressUnit)?.[0] ?? "";
  const city = text.slice(unit.length);
  const zip = postal.exec(city);
  if (!zip || zip.index > 100 || !locality.test(city.slice(0, zip.index + zip[0].length))) return undefined;
  const place = city.slice(0, zip.index + zip[0].length);
  return { span: unit + place, city: place };
};

const addAddressTerms = (rows: string[], add: (text: string, replacement: string) => void): void => {
  for (const [index, row] of rows.entries()) {
    for (const match of row.matchAll(street)) {
      const rest = row.slice(match.index + match[0].length).replace(/^[.,\s]+/, "").trim();
      const place = addressLocality(rest) ?? addressLocality(rows[index + 1]?.trim() ?? "");
      if (!place) continue;
      const { city, span } = place;
      add(`${match[0]} ${span}`, "<Address>");
      add(match[0], "<Address>");
      add(city, "<Location>");
      const withoutPostal = city.replace(postal, "").trim().replace(/,$/, "");
      if (withoutPostal.includes(",")) add(withoutPostal, "<Location>");
    }
  }
};

const dateKey = (groups: Record<string, string>): string => {
  const monthName = groups.month ?? groups.reverseMonth;
  const m = monthName ? months.indexOf(monthName.slice(0, 3).toLowerCase()) + 1 : Number(groups.isoMonth ?? groups.usMonth);
  const d = Number(groups.day ?? groups.reverseDay ?? groups.isoDay ?? groups.usDay);
  const y = Number(groups.year ?? groups.reverseYear ?? groups.isoYear ?? groups.usYear);
  return m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 1800 && y <= 2200 ? `${y}-${m}-${d}` : "";
};

export const findIndirectPdfIdentifiers = (pages: ReviewPage[]): RedactionTerm[] => {
  const terms = new Map<string, RedactionTerm>();
  const add = (text: string, replacement: string): void => {
    if (text && !terms.has(normalized(text))) terms.set(normalized(text), { text, replacement, enabled: true });
  };
  const eventDates = new Set<string>();
  const periodDates = new Set<string>();
  const candidates: { text: string; key: string }[] = [];
  for (const page of pages) {
    const rows = page.rows.map(rowText);
    addAddressTerms(rows, add);
    const text = rows.join(" ");
    for (const match of text.matchAll(dates)) {
      const key = dateKey(match.groups!);
      if (!key) continue;
      const before = text.slice(Math.max(0, match.index - 95), match.index);
      const after = text.slice(match.index + match[0].length, match.index + match[0].length + 95);
      const leftClause = before.split(/[;.!?]\s/).at(-1) ?? "";
      const rightClause = after.split(/[;.!?]\s/)[0] ?? "";
      candidates.push({ text: match[0], key });
      if (reportingDate.test(leftClause)) periodDates.add(key);
      if ((eventDateLead.test(leftClause) && event.test(`${leftClause} ${rightClause}`))
        || /^\s*\([^)]{0,85}\b(?:acquisition|merger|closing|transaction|settlement|effective) date\b/i.test(rightClause)) eventDates.add(key);
    }
  }
  for (const { text, key } of candidates) if (eventDates.has(key) && !periodDates.has(key)) add(text, "<Event date>");
  return [...terms.values()];
};

const isNameWord = (word: string): boolean => /^[\p{Lu}][\p{L}\p{N}&'’.-]*$/u.test(word)
  && !/['’]s$/i.test(word) && !/^(?:a|an|the|see|our|we|its|company|and|with|of|from|on|by|to|or)$/i.test(word);
const brandContext = /\b(?:brands?|trademarks?|trade names?|loyalty|membership program|products? (?:called|marketed|sold)|doing business as|d\/b\/a)\b/i;
const namedTrademarkList = /\b(?:trademarks|trade names)\s+(?:include|are|consist of)\s+([^.!?]{2,500})/i;
const brandWord = /^(?:[\p{Lu}][\p{L}\p{N}&'’.-]*|[a-z]{1,4}\p{Lu}\p{L}+|the|of|for|and|&)$/u;
const corporateSuffix = /^(?:inc(?:orporated)?|corp(?:oration)?|l l c|llc|ltd|limited|plc|company|co)$/;

export const isPdfBrandName = (name: string, hasTrademarkEvidence: boolean): boolean => {
  const key = normalized(name);
  return !!key && !corporateSuffix.test(key) && (hasTrademarkEvidence || !/^[A-Z]{2,5}$/.test(name));
};

export const collectPdfBrandEvidence = (pages: ReviewPage[], companyAliases: string[]): { marked: string[]; issuerAliases: string[][]; legalRoots: Set<string>; excerpt: string } => {
  const marked = new Map<string, string>();
  const issuerNames = new Map<string, { name: string; count: number }>();
  const legalRoots = new Set<string>();
  const extracts = new Set<string>();
  const trademarkExtracts = new Set<string>();
  const registrar = registrantIdentity(pages[0]);
  const ticker = registrar.ticker && companyAliases.some(alias => normalized(alias) === normalized(registrar.ticker!));
  const tickerKey = ticker ? normalized(registrar.ticker!) : "";
  const businessNoun = /^(?:group|international|global|health|holding[s]?|corporation|inc|corp|llc|ltd|retail|pharmacy|services|insurance|financial|bank|capital|fund|operations|medical|care|plan[s]?|software|solutions|systems|technology|labs?|company|network)$/i;
  for (const page of pages) {
    for (const [index, row] of page.rows.entries()) {
      const text = rowText(row);
      const words = text.split(/\s+/u);
      const listedName = text.match(/^[^\p{L}\p{N}]*([\p{Lu}][\p{L}\p{N}-]+)(?:\s+[\p{Lu}][\p{L}\p{N}&.-]*){0,4},?\s+(?:Inc\b|Corp\b|Corporation\b|LLC\b|L\.L\.C\b|Ltd\b|Limited\b|PLC\b)/u)?.[1];
      if (listedName) legalRoots.add(normalized(listedName));
      const foundMarks = /[®™]/.test(text);
      if (foundMarks || /\b(?:trademarks?|trade names?)\b/i.test(text)) {
        const context = page.rows.slice(index, index + 3).map(rowText).join(" ");
        trademarkExtracts.add(context);
        const list = context.match(namedTrademarkList)?.[1];
        for (const raw of list?.split(/\s*,\s*|\s+and\s+/i) ?? []) {
          const name = raw.trim().replace(/^(?:and\s+)|[®™]/gu, "");
          const words = name.split(/\s+/u);
          if (words.length <= 7 && words.every(word => brandWord.test(word)) && /\p{Lu}/u.test(name)) marked.set(normalized(name), name);
        }
      }
      if (foundMarks) {
        for (const [index, word] of words.entries()) {
          if (!/[®™]/.test(word)) continue;
          const stem = word.split(/[®™]/)[0] ?? "";
          const last = stem ? index : index - 1;
          const clean = (value: string): string => value.replace(/^[“"‘(]+|[®,™.;:!?\])”"’]+$/gu, "");
          if (last < 0) continue;
          const final = clean(words[last]!);
          if (!isNameWord(final) && !/^[a-z]{1,4}\p{Lu}\p{L}+/u.test(final)) continue;
          const name = [final];
          const compound = /\p{Ll}\p{Lu}/u.test(final);
          for (let previous = last - 1; !compound && previous >= Math.max(0, last - 3) && name.length < 4; previous--) {
            const raw = words[previous]!;
            if (!isNameWord(clean(raw)) || /[,.;:!?)”"]$/.test(raw)) break;
            name.unshift(clean(raw));
            if (/^[“"‘(]/.test(raw)) break;
          }
          const phrase = name.join(" ");
          marked.set(normalized(phrase), phrase);
        }
      }
      const tethered = tickerKey ? words.findIndex(word => normalized(word) === tickerKey) : -1;
      if (tethered >= 0) {
        const next = words[tethered + 1]?.replace(/(?:['’]s)?[.,;:!?)]*$/u, "");
        if (next && isNameWord(next) && !businessNoun.test(normalized(next).replaceAll(" ", "")) && !/^[A-Z]+$/.test(next)) {
          const key = normalized(next);
          issuerNames.set(key, { name: next, count: (issuerNames.get(key)?.count ?? 0) + 1 });
          extracts.add(text);
        }
      }
      if (foundMarks || brandContext.test(text)) extracts.add(text);
    }
  }
  const issuerAliases = [...issuerNames.values()].filter(({ count }) => count >= 2)
    .map(({ name }) => [`${registrar.ticker} ${name}`, name]);
  let excerpt = "";
  for (const row of new Set([...trademarkExtracts, ...extracts])) {
    if (excerpt.length + row.length + 1 > 8_000) continue;
    excerpt += `${row}\n`;
  }
  return { marked: [...marked.values()].filter(name => isPdfBrandName(name, true)), issuerAliases, legalRoots, excerpt };
};
