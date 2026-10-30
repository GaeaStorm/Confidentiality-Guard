import type { EntityKind, KnownEntity } from "./types";

export interface EntitySpan {
  start: number;
  end: number;
  original: string;
  kind: EntityKind;
  key: string;
  priority: number;
}

type Pattern = {
  kind: EntityKind;
  regex: RegExp;
  priority: number;
  validate?: (value: string) => boolean;
};

const escapeRegex = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const luhnValid = (candidate: string): boolean => {
  const digits = candidate.replace(/\D/g, "");
  if (digits.length < 13 || digits.length > 19 || /^(\d)\1+$/.test(digits)) return false;
  let sum = 0;
  let doubleDigit = false;
  for (let index = digits.length - 1; index >= 0; index -= 1) {
    let digit = Number(digits[index]);
    if (doubleDigit) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    doubleDigit = !doubleDigit;
  }
  return sum % 10 === 0;
};

const plausibleNanpPhone = (candidate: string): boolean => {
  const national = candidate.replace(/\D/g, "").slice(-10);
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(national);
};

const patterns: Pattern[] = [
  { kind: "private_key", priority: 99, regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g },
  { kind: "secret_token", priority: 98, regex: /\b(?:sk-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})\b/g },
  { kind: "email", priority: 95, regex: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi },
  { kind: "url", priority: 94, regex: /\bhttps?:\/\/[^\s<>"']+/gi },
  { kind: "government_id", priority: 95, regex: /\b(?!000|666|9\d\d)\d{3}[- ]?(?!00)\d{2}[- ]?(?!0000)\d{4}\b/g },
  { kind: "credit_card", priority: 95, regex: /\b(?:\d[ -]*?){13,19}\b/g, validate: luhnValid },
  { kind: "phone", priority: 90, regex: /(?<!\w)(?:\+?1[-.\s]?)?(?:\(\d{3}\)|\d{3})[-.\s]\d{3}[-.\s]\d{4}(?!\w)/g, validate: plausibleNanpPhone },
  { kind: "account_number", priority: 92, regex: /\b(?:routing|aba|account)\s*(?:number|no\.?|#)?\s*[:=-]?\s*\d{6,17}\b/gi },
  { kind: "docket_number", priority: 93, regex: /\b(?:case|docket)\s*(?:number|no\.?|#)\s*[:=-]?\s*[A-Z0-9][A-Z0-9:._/-]{3,}\b/gi },
  { kind: "legal_matter", priority: 92, regex: /\b(?:matter|client)\s*(?:id|number|no\.?|#)\s*[:=-]?\s*[A-Z0-9][A-Z0-9._/-]{3,}\b/gi },
  { kind: "case_caption", priority: 88, regex: /\b[A-Z][A-Za-z0-9&.'-]+(?:\s+(?:(?:of|the|and)\s+)?[A-Z][A-Za-z0-9&.'-]+){0,7}\s+v(?:s\.?|\.)\s+[A-Z][A-Za-z0-9&.'-]+(?:\s+(?:(?:of|the|and)\s+)?[A-Z][A-Za-z0-9&.'-]+){0,7}\b/g },
  { kind: "judge", priority: 89, regex: /\b(?:Hon\.|Honorable|Judge|Justice)\s+[A-Z][A-Za-z'-]+(?:\s+[A-Z][A-Za-z'-]+){0,3}\b/g },
  { kind: "court", priority: 84, regex: /\b(?:(?:United States|U\.S\.)\s+(?:District Court|Court of Appeals)(?:\s+for\s+the\s+[A-Z][A-Za-z ]+)?|Supreme Court of [A-Z][A-Za-z ]+|[A-Z][A-Za-z ]+\s+(?:Superior|Supreme|District|Circuit) Court)\b/g },
  { kind: "address", priority: 87, regex: /\b\d{1,6}\s+(?:[A-Z0-9][A-Za-z0-9.'-]*\s+){1,6}(?:Street|St\.?|Avenue|Ave\.?|Road|Rd\.?|Boulevard|Blvd\.?|Lane|Ln\.?|Drive|Dr\.?|Court|Ct\.?|Way)\b/gi },
  { kind: "date", priority: 72, regex: /\b(?:(?:January|February|March|April|May|June|July|August|September|October|November|December)(?:\s+and\s+(?:January|February|March|April|May|June|July|August|September|October|November|December))?\s+\d{4}|(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4})\b/gi },
  { kind: "time", priority: 68, regex: /\b(?:[01]?\d|2[0-3]):[0-5]\d(?:\s?[ap]\.?m\.?)?\b/gi },
  { kind: "age", priority: 68, regex: /\b(?:age(?:d)?\s*[:=-]?\s*\d{1,3}|\d{1,3}[- ]year[- ]old)\b/gi },
  { kind: "amount", priority: 70, regex: /(?<!\w)(?:US\$|USD\s*|\$)\s?\d{1,3}(?:,\d{3})*(?:\.\d{2})?(?:\s*(?:million|billion|m|bn))?\b/gi },
  { kind: "organization", priority: 74, regex: /\b[A-Z][A-Za-z0-9&.'-]*(?:\s+[A-Z][A-Za-z0-9&.'-]*){0,5}\s+(?:LLC|L\.L\.C\.|LLP|L\.L\.P\.|Inc\.?|Incorporated|Corporation|Corp\.?|Company|Co\.?|PLC|Ltd\.?)\b/g },
  { kind: "person", priority: 76, regex: /\b(?:Mr\.|Mrs\.|Ms\.|Dr\.|Professor|Attorney)\s+[A-Z][A-Za-z'-]+(?:\s+[A-Z][A-Za-z'-]+){0,3}\b/g },
];

const spanFromMatch = (match: RegExpMatchArray, kind: EntityKind, priority: number, key?: string): EntitySpan | undefined => {
  if (match.index === undefined || !match[0]) return undefined;
  return {
    start: match.index,
    end: match.index + match[0].length,
    original: match[0],
    kind,
    key: key ?? `${kind}:${match[0].toLocaleLowerCase()}`,
    priority,
  };
};

const knownEntitySpans = (text: string, entities: KnownEntity[]): EntitySpan[] => entities.flatMap((entity) =>
  entity.values.flatMap((value) => {
    if (!value.trim()) return [];
    const regex = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(value)}(?![\\p{L}\\p{N}])`, "giu");
    return Array.from(text.matchAll(regex)).flatMap((match) => {
      const span = spanFromMatch(match, entity.kind, 110, `known:${entity.id}`);
      return span ? [span] : [];
    });
  }),
);

export const detectEntitySpans = (text: string, knownEntities: KnownEntity[] = []): EntitySpan[] => {
  const candidates = knownEntitySpans(text, knownEntities);
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern.regex)) {
      if (pattern.validate && !pattern.validate(match[0])) continue;
      const span = spanFromMatch(match, pattern.kind, pattern.priority);
      if (span) candidates.push(span);
    }
  }

  const selected: EntitySpan[] = [];
  for (const candidate of candidates.sort((a, b) => b.priority - a.priority || (b.end - b.start) - (a.end - a.start) || a.start - b.start)) {
    if (selected.some((current) => candidate.start < current.end && candidate.end > current.start)) continue;
    selected.push(candidate);
  }
  return selected.sort((a, b) => a.start - b.start);
};
