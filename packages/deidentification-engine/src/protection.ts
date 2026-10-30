import { analyzeNarrativeFingerprint, analyzeNarrativeFingerprintWithEmbeddings } from "./narrative";
import { RuleBasedLegalRecognizer, scrubTextWithRecognition } from "./recognition";
import type { LocalEntityRecognizer, PromptProtectionOptions, PromptProtectionResult } from "./types";

export const protectLegalPrompt = async (
  text: string,
  options: PromptProtectionOptions = {},
  recognizers: LocalEntityRecognizer[] = [new RuleBasedLegalRecognizer()],
): Promise<PromptProtectionResult> => {
  const narrative = options.semanticNarrative
    ? await analyzeNarrativeFingerprintWithEmbeddings(text, options.semanticNarrative)
    : analyzeNarrativeFingerprint(text);
  const scrub = await scrubTextWithRecognition(text, recognizers, options);
  const reasonCodes: PromptProtectionResult["reasonCodes"] = [];
  const transformationKinds = new Set(scrub.report.transformations.map((item) => item.kind));

  if (transformationKinds.has("private_key") || transformationKinds.has("secret_token")) {
    reasonCodes.push("secrets_detected");
  }
  if (scrub.report.disposition === "insufficient_deidentification") {
    reasonCodes.push("insufficient_deidentification");
  }
  if (narrative.action === "flag") reasonCodes.push("narrative_fingerprint");
  if (scrub.report.requiresHumanReview) reasonCodes.push("identifier_review_required");

  const action = reasonCodes.includes("secrets_detected") || reasonCodes.includes("insufficient_deidentification")
    ? "block"
    : reasonCodes.length > 0
      ? "flag"
      : "sanitize";

  return {
    action,
    sanitizedText: scrub.text,
    scrub,
    narrative,
    reasonCodes,
  };
};
