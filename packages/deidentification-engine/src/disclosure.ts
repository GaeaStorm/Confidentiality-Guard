import type {
  DisclosureContext,
  DisclosureDecision,
  DisclosureReasonCode,
  MatterDisclosurePolicy,
  RiskBand,
  ScrubResult,
} from "./types";

const riskRank: Record<RiskBand, number> = { low: 0, medium: 1, high: 2, critical: 3 };

export const defaultMatterDisclosurePolicy: MatterDisclosurePolicy = {
  aiUse: "deidentified_only",
  allowedServices: [],
  maxResidualRisk: "low",
  requireHumanReview: true,
  permitOriginalText: false,
  requireTrainingDisabled: true,
};

export const evaluateDisclosure = (
  originalText: string,
  scrubbed: ScrubResult,
  policy: MatterDisclosurePolicy,
  context: DisclosureContext,
): DisclosureDecision => {
  const blocking: DisclosureReasonCode[] = [];
  const review: DisclosureReasonCode[] = [];

  if (policy.aiUse === "forbidden") blocking.push("matter_forbids_ai");
  if (!policy.allowedServices.includes(context.service)) blocking.push("service_not_allowed");
  if (context.ethicalWall === "conflict") blocking.push("ethical_wall_conflict");
  if (context.ethicalWall === "unknown") blocking.push("ethical_wall_unknown");
  if (context.clientConsent === "required_missing") blocking.push("client_consent_missing");
  if (context.clientConsent === "unknown") blocking.push("client_consent_unknown");
  if (context.retention !== "approved") blocking.push("retention_not_approved");
  if (scrubbed.report.transformations.some(({ kind }) => kind === "private_key" || kind === "secret_token")) {
    blocking.push("secrets_detected");
  }
  if (scrubbed.report.disposition === "insufficient_deidentification") {
    blocking.push("deidentification_insufficient");
  }
  if (riskRank[scrubbed.report.riskAfter] > riskRank[policy.maxResidualRisk]) {
    blocking.push("residual_risk_too_high");
  }

  if (policy.aiUse === "approved_tenants_only" && context.tenant !== "approved") {
    blocking.push("tenant_not_approved");
  }
  if (policy.requireTrainingDisabled && context.trainingOnInputs !== "disabled") {
    blocking.push("training_status_not_approved");
  }
  if (policy.requireHumanReview && !context.humanReviewConfirmed) review.push("human_review_required");
  if (scrubbed.report.requiresHumanReview && !context.humanReviewConfirmed) {
    review.push("deidentification_review_required");
  }

  if (blocking.length > 0) return { action: "block", reasonCodes: Array.from(new Set(blocking)) };
  if (review.length > 0 || scrubbed.report.requiresHumanReview) {
    return { action: "review", reasonCodes: Array.from(new Set(review)) };
  }

  if (policy.aiUse === "deidentified_only") {
    return { action: "send_scrubbed", reasonCodes: [], modelBoundText: scrubbed.text };
  }
  if (!policy.permitOriginalText) {
    return { action: "block", reasonCodes: ["original_text_not_permitted"] };
  }
  return { action: "send_original", reasonCodes: [], modelBoundText: originalText };
};
