import type { Decision, Destination, Evaluation, Finding, Policy, Rule, Severity } from "./types";

const severityRank: Record<Severity, number> = { low: 0, medium: 1, high: 2, critical: 3 };
const decisionRank: Record<Decision, number> = { allow: 0, warn: 1, block: 2 };

const wildcardMatches = (value: string, pattern: string): boolean => {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replaceAll("*", ".*");
  return new RegExp(`^${escaped}$`, "i").test(value);
};

const ruleMatches = (rule: Rule, destination: Destination, findings: Finding[]): boolean => {
  if (rule.services && !rule.services.includes(destination.service)) return false;
  if (rule.hosts && !rule.hosts.some((host) => wildcardMatches(destination.host, host))) return false;
  if (rule.findingKinds && !findings.some((finding) => rule.findingKinds?.includes(finding.kind))) return false;
  if (rule.minimumSeverity && !findings.some((finding) => severityRank[finding.severity] >= severityRank[rule.minimumSeverity!])) return false;
  return true;
};

export const evaluatePolicy = (
  policy: Policy,
  destination: Destination,
  findings: Finding[],
): Evaluation => {
  const matchingRules = policy.rules.filter((rule) => ruleMatches(rule, destination, findings));
  const decision = matchingRules.reduce<Decision>(
    (current, rule) => decisionRank[rule.decision] > decisionRank[current] ? rule.decision : current,
    policy.defaultDecision,
  );
  return {
    decision,
    destination,
    findings,
    matchedRuleIds: matchingRules.map((rule) => rule.id),
  };
};
