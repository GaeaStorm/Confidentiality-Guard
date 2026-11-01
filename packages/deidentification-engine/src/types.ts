export type EntityKind =
  | "account_number"
  | "address"
  | "age"
  | "amount"
  | "asset"
  | "case_specific_fact"
  | "case_caption"
  | "client"
  | "court"
  | "count"
  | "credit_card"
  | "date"
  | "distinctive_quote"
  | "docket_number"
  | "duration"
  | "email"
  | "expert"
  | "government_id"
  | "judge"
  | "law_firm"
  | "legal_matter"
  | "location"
  | "measurement"
  | "organization"
  | "opposing_party"
  | "party"
  | "percentage"
  | "person"
  | "phone"
  | "product"
  | "project"
  | "private_key"
  | "secret_token"
  | "time"
  | "transaction"
  | "unique_code"
  | "url"
  | "witness";

export type RiskBand = "low" | "medium" | "high" | "critical";
export type ScrubDisposition = "transformed" | "review_required" | "insufficient_deidentification";
export type ReplacementProfile = "semantic_tokens" | "readable_synthetic" | "confidentiality_first";

export interface KnownEntity {
  /** Stable only inside the local matter/session. Never send this ID to a model. */
  id: string;
  kind: EntityKind;
  /** Every spelling or alias that should receive the same placeholder. */
  values: string[];
}

export interface ScrubOptions {
  knownEntities?: KnownEntity[];
  /** Kinds intentionally retained. Production policy should rarely use this. */
  preserveKinds?: EntityKind[];
  /** Selects semantic tokens, format-preserving test values, or confidentiality-first generic placeholders. */
  replacementProfile?: ReplacementProfile;
}

export interface VaultEntry {
  placeholder: string;
  kind: EntityKind;
  /** Sensitive. Keep on-device and destroy with the session. */
  originals: string[];
}

export interface TransformationSummary {
  placeholder: string;
  kind: EntityKind;
  occurrences: number;
}

export type ResidualSignalKind =
  | "distinctive_quotation"
  | "legal_context_without_dictionary"
  | "narrative_detail_density"
  | "possible_proper_name"
  | "structured_identifier_remaining";

export interface ResidualSignal {
  kind: ResidualSignalKind;
  severity: Exclude<RiskBand, "critical"> | "critical";
  count: number;
  reason: string;
}

export interface ScrubReport {
  disposition: ScrubDisposition;
  riskBefore: RiskBand;
  riskAfter: RiskBand;
  requiresHumanReview: boolean;
  transformations: TransformationSummary[];
  residualSignals: ResidualSignal[];
  warnings: string[];
}

export interface ScrubResult {
  text: string;
  /** Sensitive reversal material, separated from the model-safe text and report. */
  vault: VaultEntry[];
  report: ScrubReport;
}

export interface ScrubSession {
  scrub(text: string): ScrubResult;
  restore(text: string): string;
  destroy(): void;
}

export interface RecognizedEntity {
  start: number;
  end: number;
  /** Sensitive source value; never include it in telemetry. */
  value: string;
  kind: EntityKind;
  confidence: number;
  recognizer: string;
}

export interface LocalEntityRecognizer {
  readonly name: string;
  recognize(text: string): Promise<RecognizedEntity[]>;
}

export interface RecognitionSummary {
  acceptedByKind: Partial<Record<EntityKind, number>>;
  reviewCandidatesByKind: Partial<Record<EntityKind, number>>;
  recognizers: string[];
  minimumConfidence: number;
}

export interface RecognizedScrubResult extends ScrubResult {
  recognition: RecognitionSummary;
}

export interface RecognitionOptions extends ScrubOptions {
  minimumConfidence?: number;
}

export type NarrativeSignalKind =
  | "document_reference"
  | "exact_structural_detail"
  | "jurisdiction_constellation"
  | "specialized_legal_issue"
  | "semantic_source_similarity"
  | "composite_fingerprint";

export interface NarrativeSignal {
  kind: NarrativeSignalKind;
  severity: Exclude<RiskBand, "critical">;
  count: number;
  /** Metadata-only explanation. Never include matched source text here. */
  reason: string;
}

export interface NarrativeFingerprintReport {
  score: number;
  risk: Exclude<RiskBand, "critical">;
  action: "allow" | "flag";
  signals: NarrativeSignal[];
  warnings: string[];
}

export interface LocalTextEmbedder {
  readonly name: string;
  /** Must execute inside the trusted local boundary. */
  embed(text: string): Promise<number[]>;
}

export interface NarrativeEmbeddingReference {
  /** Non-sensitive local category; do not expose a matter or document ID. */
  category: "known_source" | "matter_document" | "approved_template";
  vector: number[];
}

export interface SemanticNarrativeConfig {
  embedder: LocalTextEmbedder;
  references: NarrativeEmbeddingReference[];
  minimumSimilarity?: number;
}

export interface PromptProtectionOptions extends RecognitionOptions {
  semanticNarrative?: SemanticNarrativeConfig;
}

export type PromptProtectionAction = "sanitize" | "flag" | "block";

export interface PromptProtectionResult {
  action: PromptProtectionAction;
  sanitizedText: string;
  scrub: RecognizedScrubResult;
  narrative: NarrativeFingerprintReport;
  reasonCodes: Array<
    | "narrative_fingerprint"
    | "identifier_review_required"
    | "insufficient_deidentification"
    | "secrets_detected"
  >;
}

export type AiUseRule = "forbidden" | "deidentified_only" | "approved_tenants_only";
export type AssuranceState = "approved" | "unapproved" | "unknown";
export type ConsentState = "not_required" | "obtained" | "required_missing" | "unknown";

export interface MatterDisclosurePolicy {
  aiUse: AiUseRule;
  allowedServices: string[];
  maxResidualRisk: Exclude<RiskBand, "critical">;
  requireHumanReview: boolean;
  permitOriginalText: boolean;
  requireTrainingDisabled: boolean;
}

export interface DisclosureContext {
  service: string;
  tenant: AssuranceState;
  trainingOnInputs: "disabled" | "enabled" | "unknown";
  retention: AssuranceState;
  ethicalWall: "clear" | "conflict" | "unknown";
  clientConsent: ConsentState;
  humanReviewConfirmed: boolean;
}

export type DisclosureAction = "block" | "review" | "send_original" | "send_scrubbed";

export type DisclosureReasonCode =
  | "client_consent_missing"
  | "client_consent_unknown"
  | "deidentification_insufficient"
  | "deidentification_review_required"
  | "ethical_wall_conflict"
  | "ethical_wall_unknown"
  | "human_review_required"
  | "matter_forbids_ai"
  | "original_text_not_permitted"
  | "residual_risk_too_high"
  | "retention_not_approved"
  | "secrets_detected"
  | "service_not_allowed"
  | "tenant_not_approved"
  | "training_status_not_approved";

export interface DisclosureDecision {
  action: DisclosureAction;
  reasonCodes: DisclosureReasonCode[];
  /** Present only when the gate authorizes transmission. */
  modelBoundText?: string;
}
