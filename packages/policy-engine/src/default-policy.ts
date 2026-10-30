import type { Policy } from "./types";

export const defaultPolicy: Policy = {
  version: 1,
  defaultDecision: "allow",
  flagHandling: "must_adjust",
  rules: [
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
  ],
};
