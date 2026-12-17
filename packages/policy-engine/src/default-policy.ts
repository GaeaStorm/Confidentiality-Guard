import type { Policy, Rule } from "./types";

const previousDefaultRules: Rule[] = [
  {
    id: "block-secrets-everywhere",
    description: "Credentials and private keys must never be submitted to a covered service.",
    findingKinds: ["private_key", "secret_token"],
    decision: "block",
  },
  {
    id: "block-regulated-data-in-chatgpt",
    description: "Block regulated identifiers in ChatGPT until an approved workspace policy is configured.",
    services: ["chatgpt"],
    findingKinds: ["government_id", "credit_card", "financial_account", "health_information"],
    decision: "block",
  },
  {
    id: "warn-confidential-chatgpt",
    description: "Warn on confidential or privileged legal content in ChatGPT.",
    services: ["chatgpt"],
    findingKinds: ["attorney_client", "confidential_marker", "legal_matter"],
    decision: "warn",
  },
  {
    id: "warn-high-risk-legal-tools",
    description: "Require confirmation for high-risk data in approved legal tools.",
    services: ["clio", "harvey"],
    minimumSeverity: "high",
    decision: "warn",
  },
];

export const defaultPolicy: Policy = {
  version: 1,
  defaultDecision: "allow",
  flagHandling: "can_ignore",
  rules: [
    ...previousDefaultRules,
    {
      id: "block-regulated-data-in-claude",
      description: "Block regulated identifiers in Claude until an approved workspace policy is configured.",
      services: ["claude"],
      findingKinds: ["government_id", "credit_card", "financial_account", "health_information"],
      decision: "block",
    },
    {
      id: "warn-confidential-claude",
      description: "Warn on confidential or privileged legal content in Claude.",
      services: ["claude"],
      findingKinds: ["attorney_client", "confidential_marker", "legal_matter"],
      decision: "warn",
    },
  ],
};

// Chrome storage can reorder object keys. Compare every field of the old,
// flat rule format so an edited policy is never mistaken for a saved default.
const serializedRule = (rule: Rule) => JSON.stringify(rule, Object.keys(rule).sort());
const previousRules = previousDefaultRules.map(serializedRule);

/** Upgrade only local copies of the previous defaults, in memory, on read. */
export function resolveLocalPolicy(stored?: Policy): Policy {
  if (!stored) return defaultPolicy;
  if (stored.version !== 1 || stored.defaultDecision !== "allow"
    || !Array.isArray(stored.rules) || stored.rules.length !== previousRules.length
    || !stored.rules.every((rule, i) => rule && serializedRule(rule) === previousRules[i])) return stored;
  return { ...stored, rules: defaultPolicy.rules };
}
