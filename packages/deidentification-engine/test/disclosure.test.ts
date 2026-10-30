import { describe, expect, it } from "vitest";
import {
  defaultMatterDisclosurePolicy,
  evaluateDisclosure,
  scrubText,
  type DisclosureContext,
  type MatterDisclosurePolicy,
} from "../src/index";

const entities = [{ id: "client", kind: "client" as const, values: ["Acme"] }];
const context: DisclosureContext = {
  service: "harvey",
  tenant: "approved",
  trainingOnInputs: "disabled",
  retention: "approved",
  ethicalWall: "clear",
  clientConsent: "not_required",
  humanReviewConfirmed: true,
};
const policy: MatterDisclosurePolicy = {
  ...defaultMatterDisclosurePolicy,
  allowedServices: ["harvey"],
};

describe("disclosure gate", () => {
  it("sends only scrubbed text under a deidentified-only matter policy", () => {
    const original = "Acme requests a generic contract summary.";
    const scrubbed = scrubText(original, { knownEntities: entities });
    const decision = evaluateDisclosure(original, scrubbed, policy, context);
    expect(decision.action).toBe("send_scrubbed");
    expect(decision.modelBoundText).toContain("[CLIENT_1]");
    expect(decision.modelBoundText).not.toContain("Acme");
  });

  it("blocks a service that the matter did not authorize", () => {
    const original = "Acme requests a generic contract summary.";
    const decision = evaluateDisclosure(original, scrubText(original, { knownEntities: entities }), policy, {
      ...context,
      service: "chatgpt",
    });
    expect(decision).toMatchObject({ action: "block", reasonCodes: ["service_not_allowed"] });
  });

  it("blocks secrets instead of treating replacement as sufficient", () => {
    const original = "Acme key is -----BEGIN PRIVATE KEY-----";
    const decision = evaluateDisclosure(original, scrubText(original, { knownEntities: entities }), policy, context);
    expect(decision.action).toBe("block");
    expect(decision.reasonCodes).toContain("secrets_detected");
  });

  it("requires human review when configured", () => {
    const original = "Acme requests a generic contract summary.";
    const decision = evaluateDisclosure(original, scrubText(original, { knownEntities: entities }), policy, {
      ...context,
      humanReviewConfirmed: false,
    });
    expect(decision).toMatchObject({ action: "review", reasonCodes: ["human_review_required"] });
  });

  it("blocks original text unless the tenant and policy explicitly permit it", () => {
    const originalPolicy: MatterDisclosurePolicy = {
      ...policy,
      aiUse: "approved_tenants_only",
      permitOriginalText: true,
    };
    const original = "Acme requests a generic contract summary.";
    const scrubbed = scrubText(original, { knownEntities: entities });
    expect(evaluateDisclosure(original, scrubbed, originalPolicy, context).action).toBe("send_original");
    expect(evaluateDisclosure(original, scrubbed, originalPolicy, { ...context, tenant: "unknown" }).action).toBe("block");
  });

  it("blocks an ethical-wall conflict regardless of successful scrubbing", () => {
    const original = "Acme requests a generic contract summary.";
    const decision = evaluateDisclosure(original, scrubText(original, { knownEntities: entities }), policy, {
      ...context,
      ethicalWall: "conflict",
    });
    expect(decision.action).toBe("block");
    expect(decision.reasonCodes).toContain("ethical_wall_conflict");
  });
});
