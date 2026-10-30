import {
  createBundledSemanticNarrativeConfig,
  protectLegalPrompt,
  type PromptProtectionResult,
} from "@confidentiality-guard/deidentification-engine";
import {
  detectFindings,
  evaluatePolicy,
  type Evaluation,
  type Policy,
} from "@confidentiality-guard/policy-engine";

export type GuardDecision = "allow" | "sanitize" | "flag" | "block";

export interface GuardEvaluation {
  decision: GuardDecision;
  policy: Evaluation;
  protection: PromptProtectionResult;
  canOverride: boolean;
}

const semanticConfigPromise = createBundledSemanticNarrativeConfig();

export const evaluateGuard = async (
  policy: Policy,
  destination: { service: string; host: string; path: string },
  text: string,
): Promise<GuardEvaluation> => {
  const [semanticNarrative] = await Promise.all([semanticConfigPromise]);
  const protection = await protectLegalPrompt(text, {
    replacementProfile: "readable_synthetic",
    semanticNarrative,
  });
  const policyEvaluation = evaluatePolicy(policy, destination, detectFindings(text));
  const transformedPolicyEvaluation = protection.action === "sanitize"
    ? evaluatePolicy(policy, destination, detectFindings(protection.sanitizedText))
    : policyEvaluation;

  const decision: GuardDecision = protection.action === "block" || transformedPolicyEvaluation.decision === "block"
    ? "block"
    : protection.action === "flag"
      ? "flag"
      : transformedPolicyEvaluation.decision === "warn"
        ? "flag"
        : protection.scrub.report.transformations.length > 0
          ? "sanitize"
          : "allow";

  return {
    decision,
    policy: policyEvaluation,
    protection,
    canOverride: decision === "flag" && (policy.flagHandling ?? "must_adjust") === "can_ignore",
  };
};

export const guardReasons = (evaluation: GuardEvaluation): string[] => {
  const reasons = evaluation.protection.narrative.signals.map((signal) => signal.reason);
  if (evaluation.protection.scrub.report.transformations.length > 0) {
    reasons.push(`${evaluation.protection.scrub.report.transformations.length} identifier type${evaluation.protection.scrub.report.transformations.length === 1 ? "" : "s"} can be replaced locally.`);
  }
  reasons.push(...evaluation.policy.findings.map((finding) => finding.reason));
  return Array.from(new Set(reasons));
};
