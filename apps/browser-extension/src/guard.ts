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

const explicitProfessionalContext = /\b(?:attorney[- ]client|counsel|docket|legal\s+matter|litigation|my\s+client|our\s+client|privileged|sealed\s+(?:filing|order|record)|work\s+product|i\s+represent|witness)\b/i;
const professionalTask = /\b(?:advise|analy[sz]e|assess|draft|evaluate|prepare|review|summarize)\b/i;
const professionalDomain = /\b(?:arbitration|board|claimant|company|contract|corporate|court|defendant|employee|employer|fiduciary|governing\s+law|investigation|jurisdiction|law|legal|merger|plaintiff|regulat(?:ion|or|ory)|tax(?:ation)?|venue)\b/i;

/** Distinguishes professional/confidential work from ordinary revealing personal conversation. */
export const isLikelyConfidentialWorkPrompt = (text: string): boolean =>
  explicitProfessionalContext.test(text)
  || (professionalTask.test(text) && professionalDomain.test(text));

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

  const personalChatContext = (destination.service === "chatgpt" || destination.service === "claude")
    && !isLikelyConfidentialWorkPrompt(text);

  let decision: GuardDecision;
  if (personalChatContext) {
    // Keep ChatGPT's existing personal-chat behavior. Claude also respects
    // explicit warnings and hard blocks outside a legal work context.
    if (policyEvaluation.decision === "block" || (destination.service === "claude" && protection.action === "block")) {
      decision = "block";
    } else {
      decision = destination.service === "claude" && policyEvaluation.decision === "warn" ? "flag" : "allow";
    }
  } else if (protection.action === "block" || transformedPolicyEvaluation.decision === "block") {
    decision = "block";
  } else if (protection.action === "flag" || transformedPolicyEvaluation.decision === "warn") {
    decision = "flag";
  } else {
    decision = protection.scrub.report.transformations.length > 0 ? "sanitize" : "allow";
  }

  return {
    decision,
    policy: policyEvaluation,
    protection,
    canOverride: (decision === "flag" || decision === "sanitize")
      && (policy.flagHandling ?? "must_adjust") === "can_ignore",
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
