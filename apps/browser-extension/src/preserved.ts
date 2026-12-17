type Kind = "deadline" | "date" | "amount";
type Evidence = { kind: Kind; text: string; kept: boolean };

// Keep each match bounded, including its whitespace and numeric groups. A single
// scan gives us complete spans in reading order without rescanning per fact.
const gap = String.raw`\s{1,8}`;
const join = String.raw`(?:[-‐‑]|${gap})`;
const units = "(?:one|two|three|four|five|six|seven|eight|nine)";
const tens = "(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)";
const count = String.raw`(?:\d{1,5}|${units}|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|${tens}(?:${join}${units})?)`;
const duration = String.raw`${count}${join}(?:(?:business|calendar|working)${join})?(?:hours?|days?|weeks?|months?|years?)`;
const deadline = String.raw`(?:within${gap}${duration}|${duration}${gap}(?:filing${gap})?deadline|deadline${gap}(?:is|of|in)${gap}${duration})`;

const month = String.raw`(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)`;
const day = String.raw`(?:0?[1-9]|[12]\d|3[01])`;
const ordinal = String.raw`${day}(?:st|nd|rd|th)?`;
const namedDate = String.raw`(?:${month}\.?${gap}${ordinal}|${ordinal}${gap}${month})(?:[,.]?${gap}\d{4})?`;
const mm = String.raw`(?:0?[1-9]|1[0-2])`;
const numericDate = String.raw`(?:\d{4}[-/.]${mm}[-/.]${day}|(?:${mm}[-/.]${day}|${day}[-/.]${mm})[-/.](?:\d{4}|\d{2}))`;

const currency = String.raw`(?:US\$|CA\$|A\$|\p{Sc}|USD|CAD|AUD|EUR|GBP|CHF|JPY|CNY|INR|NZD|HKD|SGD)`;
const value = String.raw`(?:\d{1,3}(?:[,.]\d{3}){1,5}|\d{1,18})(?:[,.]\d{1,4})?(?:\s{0,4}(?:thousand|million|billion|bn|[km]))?`;
const amount = String.raw`[+−-]?(?:${currency}\s{0,4}[+−-]?${value}|${value}\s{0,4}(?:${currency}|dollars?|euros?|pounds?|yen|rupees?))`;

const facts = new RegExp(
  String.raw`(?<![\p{L}\p{N}_\p{Sc}])(?<!\d[.,/])(?<![\p{L}\p{N}][-‐‑])(?:(?<deadline>${deadline})|(?<date>${namedDate}|${numericDate})|(?<amount>${amount}))(?![\p{L}\p{N}_]|[.,/-]\d)`,
  "giu",
);

function extract(input: string) {
  const entries = new Map<string, { kind: Kind; text: string; occurrences: number }>();
  for (const match of input.matchAll(facts)) {
    const text = match[0];
    const kind = match.groups?.deadline ? "deadline" : match.groups?.date ? "date" : "amount";
    const key = text.toLowerCase().replace(/\s+/gu, " ");
    const existing = entries.get(key);
    if (existing) existing.occurrences++;
    else entries.set(key, { kind, text, occurrences: 1 });
  }
  return entries;
}

/** Checks repeated textual evidence only. Matching words cannot verify legal meaning. */
export function checkPreserved(original: string, revision: string): Evidence[] {
  const source = extract(original);
  if (!source.size) return [];
  const revised = extract(revision);
  return Array.from(source, ([key, { kind, text, occurrences }]) => ({
    kind, text, kept: (revised.get(key)?.occurrences ?? 0) >= occurrences,
  }));
}
