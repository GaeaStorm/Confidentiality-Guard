import type { Decision, FindingKind, Policy } from "@confidentiality-guard/policy-engine";
import type { NarrativeSignalKind, PromptProtectionAction } from "@confidentiality-guard/deidentification-engine";
import type { GuardDecision } from "./guard";
import type { GeneralizationSuggestion } from "./local-generalizer";
import type { LocalModelAvailability } from "./local-model-client";

export interface AuditEvent {
  id: string;
  timestamp: string;
  service: string;
  host: string;
  decision: Decision;
  guardDecision?: GuardDecision;
  protectionAction?: PromptProtectionAction;
  narrativeSignalKinds?: NarrativeSignalKind[];
  transformationKinds?: string[];
  findingKinds: FindingKind[];
  matchedRuleIds: string[];
  source: "paste" | "submit" | "keyboard" | "file";
}

export type Message =
  | { type: "GET_POLICY" }
  | { type: "GET_EVENTS" }
  | { type: "GET_LOCAL_MODEL_STATUS" }
  | { type: "START_LOCAL_MODEL" }
  | { type: "GENERALIZE_PROMPT"; source: string }
  | { type: "FIND_PDF_ENTITY_NAMES"; excerpt: string; brands?: boolean }
  | { type: "AUDIT_EVENT"; event: AuditEvent }
  | { type: "SAVE_POLICY"; policy: Policy };

export type Response =
  | { ok: true; policy: Policy; managed: boolean }
  | { ok: true; events: AuditEvent[] }
  | { ok: true; availability: LocalModelAvailability }
  | { ok: true; suggestion: GeneralizationSuggestion }
  | { ok: true; groups: string[][] }
  | { ok: true }
  | { ok: false; error: string };

export type TabMessage = { type: "GET_TAB_STATUS" } | { type: "SET_PERSONAL_MODE"; enabled: boolean };
export type TabStatus =
  | { active: false }
  | { active: true; service: string; personal: boolean; canPause: boolean };
