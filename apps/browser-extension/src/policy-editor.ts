import type { Policy } from "@confidentiality-guard/policy-engine";

const decision = (value: unknown) => ["allow", "warn", "block"].includes(String(value)) && typeof value === "string";
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(entry => typeof entry === "string" && !!entry.trim());
const kinds = ["attorney_client", "confidential_marker", "credit_card", "email_address", "financial_account",
  "government_id", "health_information", "legal_matter", "private_key", "secret_token"];

export function parsePolicy(json: string): Policy {
  const policy = JSON.parse(json);
  if (policy?.version !== 1 || !Array.isArray(policy.rules) || !decision(policy.defaultDecision)) {
    throw new Error("Expected policy version 1, a defaultDecision of allow, warn or block, and a rules array.");
  }
  if (policy.flagHandling !== undefined && !["can_ignore", "must_adjust"].includes(policy.flagHandling)) {
    throw new Error("flagHandling must be can_ignore or must_adjust.");
  }
  for (const [i, rule] of policy.rules.entries()) {
    if (!rule || typeof rule.id !== "string" || !rule.id.trim() || typeof rule.description !== "string" || !decision(rule.decision)) {
      throw new Error(`Check the ID, description and decision in rule ${i + 1}.`);
    }
    for (const field of ["services", "hosts", "findingKinds"]) {
      if (rule[field] !== undefined && !strings(rule[field])) throw new Error(`Expected a list of names for ${field} in rule ${i + 1}.`);
    }
    if (rule.findingKinds?.some((kind: string) => !kinds.includes(kind))) throw new Error(`Unknown finding kind in rule ${i + 1}.`);
    if (rule.minimumSeverity !== undefined && !["low", "medium", "high", "critical"].includes(rule.minimumSeverity)) {
      throw new Error(`Check the minimum severity in rule ${i + 1}.`);
    }
  }
  return policy;
}
