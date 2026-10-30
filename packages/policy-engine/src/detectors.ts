import type { Finding, FindingKind, Severity } from "./types";

type Detector = {
  kind: FindingKind;
  severity: Severity;
  reason: string;
  count: (text: string) => number;
};

const regexCount = (regex: RegExp) => (text: string): number =>
  Array.from(text.matchAll(regex)).length;

const luhnValid = (candidate: string): boolean => {
  const digits = candidate.replace(/[^0-9]/g, "");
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

const creditCardCount = (text: string): number => {
  const candidates = text.match(/(?:\d[ -]*?){13,19}/g) ?? [];
  return candidates.filter(luhnValid).length;
};

const detectors: Detector[] = [
  {
    kind: "private_key",
    severity: "critical",
    reason: "A private cryptographic key marker was detected.",
    count: regexCount(/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g),
  },
  {
    kind: "secret_token",
    severity: "critical",
    reason: "A credential or access token pattern was detected.",
    count: regexCount(/\b(?:sk-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})\b/g),
  },
  {
    kind: "government_id",
    severity: "high",
    reason: "A US Social Security number pattern was detected.",
    count: regexCount(/\b(?!000|666|9\d\d)\d{3}[- ]?(?!00)\d{2}[- ]?(?!0000)\d{4}\b/g),
  },
  {
    kind: "credit_card",
    severity: "high",
    reason: "A payment-card number passing a checksum was detected.",
    count: creditCardCount,
  },
  {
    kind: "financial_account",
    severity: "high",
    reason: "Bank account or routing information was detected.",
    count: regexCount(/\b(?:routing|aba|account)\s*(?:number|no\.?|#)?\s*[:=-]?\s*\d{6,17}\b/gi),
  },
  {
    kind: "attorney_client",
    severity: "high",
    reason: "Attorney-client or work-product language was detected.",
    count: regexCount(/\b(?:attorney[- ]client privileged|privileged and confidential|attorney work product)\b/gi),
  },
  {
    kind: "health_information",
    severity: "high",
    reason: "A health-information identifier was detected.",
    count: regexCount(/\b(?:medical record|patient id|member id|diagnosis)\s*(?:number|no\.?|#)?\s*[:=-]?\s*[A-Z0-9-]{5,}\b/gi),
  },
  {
    kind: "confidential_marker",
    severity: "medium",
    reason: "A confidentiality marking was detected.",
    count: regexCount(/\b(?:confidential|strictly confidential|internal use only|do not distribute|trade secret|sealed(?:\s+(?:order|record|filing))?|attorneys['’]? eyes only)\b/gi),
  },
  {
    kind: "legal_matter",
    severity: "medium",
    reason: "A legal matter or client identifier was detected.",
    count: regexCount(/\b(?:matter|client)\s*(?:id|number|no\.?|#)\s*[:=-]?\s*[A-Z0-9][A-Z0-9._/-]{3,}\b/gi),
  },
  {
    kind: "email_address",
    severity: "low",
    reason: "An email address was detected.",
    count: regexCount(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi),
  },
];

export const detectFindings = (text: string): Finding[] =>
  detectors.flatMap((detector) => {
    const count = detector.count(text);
    return count === 0
      ? []
      : [{ kind: detector.kind, severity: detector.severity, reason: detector.reason, count }];
  });
