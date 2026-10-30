export type Severity = "low" | "medium" | "high" | "critical";
export type Decision = "allow" | "warn" | "block";
export type FlagHandling = "can_ignore" | "must_adjust";

export type FindingKind =
  | "attorney_client"
  | "confidential_marker"
  | "credit_card"
  | "email_address"
  | "financial_account"
  | "government_id"
  | "health_information"
  | "legal_matter"
  | "private_key"
  | "secret_token";

export interface Finding {
  kind: FindingKind;
  severity: Severity;
  count: number;
  /** Human-readable reason with no matched source text. */
  reason: string;
}

export interface Destination {
  host: string;
  path: string;
  service: string;
}

export interface Rule {
  id: string;
  description: string;
  services?: string[];
  hosts?: string[];
  findingKinds?: FindingKind[];
  minimumSeverity?: Severity;
  decision: Decision;
}

export interface Policy {
  version: 1;
  defaultDecision: Decision;
  /** Whether a user may explicitly continue after a non-blocking flag. */
  flagHandling?: FlagHandling;
  rules: Rule[];
}

export interface Evaluation {
  decision: Decision;
  destination: Destination;
  findings: Finding[];
  matchedRuleIds: string[];
}
