export { createScrubSession, restoreText, scrubText } from "./scrub";
export { defaultMatterDisclosurePolicy, evaluateDisclosure } from "./disclosure";
export { RuleBasedLegalRecognizer, StrictLegalFactRecognizer, TokenClassificationRecognizer, scrubTextWithRecognition } from "./recognition";
export { analyzeNarrativeFingerprint, analyzeNarrativeFingerprintWithEmbeddings } from "./narrative";
export { protectLegalPrompt } from "./protection";
export { BundledLegalSemanticEmbedder, createBundledSemanticNarrativeConfig } from "./local-embedding";
export type {
  AiUseRule,
  AssuranceState,
  ConsentState,
  DisclosureAction,
  DisclosureContext,
  DisclosureDecision,
  DisclosureReasonCode,
  EntityKind,
  KnownEntity,
  LocalEntityRecognizer,
  LocalTextEmbedder,
  MatterDisclosurePolicy,
  NarrativeFingerprintReport,
  NarrativeSignal,
  NarrativeSignalKind,
  NarrativeEmbeddingReference,
  PromptProtectionAction,
  PromptProtectionOptions,
  PromptProtectionResult,
  RecognitionOptions,
  RecognitionSummary,
  RecognizedEntity,
  RecognizedScrubResult,
  ResidualSignal,
  ResidualSignalKind,
  ReplacementProfile,
  SemanticNarrativeConfig,
  RiskBand,
  ScrubDisposition,
  ScrubOptions,
  ScrubReport,
  ScrubResult,
  ScrubSession,
  TransformationSummary,
  VaultEntry,
} from "./types";
export type { TokenClassificationItem, TokenClassificationPipeline } from "./recognition";
