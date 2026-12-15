import { describe, expect, it } from "vitest";
import { defaultPolicy } from "@confidentiality-guard/policy-engine";
import { evaluateGuard } from "../src/guard";
import { parsePolicy } from "../src/policy-editor";
import { describeReview, serviceFromHost } from "../src/review";

const chatgpt = { service: "chatgpt", host: "chatgpt.com", path: "/" };
describe("review language", () => {
  it("distinguishes a credential, a regulated identifier and a destination rule", async () => {
    const credential = await evaluateGuard(defaultPolicy, chatgpt, "-----BEGIN PRIVATE KEY-----");
    const id = await evaluateGuard(defaultPolicy, chatgpt, "My Social Security number is 123-45-6789.");
    const policy = await evaluateGuard({ ...defaultPolicy, defaultDecision: "block" }, chatgpt, "Review a public contract.");
    expect(describeReview(credential).reason).toContain("credential");
    expect(describeReview(id).reason).toContain("regulated");
    expect(describeReview(policy).reason).toContain("policy");
    expect([credential, id, policy].every(result => !result.canOverride)).toBe(true);
  });
  it("describes combinations of facts without repeating the supplied prompt", async () => {
    const evaluation = await evaluateGuard(defaultPolicy, chatgpt,
      "Review the attached report covering 23 interviews in Warsaw, Prague, Budapest and Vienna concerning an employee whistleblower allegation.");
    expect(evaluation.decision).toBe("flag");
    expect(describeReview(evaluation).reason).toContain("counts");
    expect(JSON.stringify(describeReview(evaluation))).not.toMatch(/Warsaw|Vienna|23/);
  });
  it("recognizes only covered hostnames and their subdomains", () => {
    expect(serviceFromHost("claude.ai")).toBe("claude");
    expect(serviceFromHost("claude.ai.example.org")).toBe("unknown");
    expect(serviceFromHost("app.claude.ai")).toBe("unknown");
    expect(serviceFromHost("chatgpt.com")).toBe("chatgpt");
    expect(serviceFromHost("app.clio.com")).toBe("clio");
    expect(serviceFromHost("app.harvey.ai")).toBe("harvey");
    expect(serviceFromHost("anotherchatgpt.com")).toBe("unknown");
    expect(serviceFromHost("clio.com.example.org")).toBe("unknown");
  });
});

describe("advanced settings", () => {
  it("preserves valid local policy settings", () => {
    expect(parsePolicy(JSON.stringify(defaultPolicy))).toEqual(defaultPolicy);
  });
  it.each([
    { defaultDecision: "pass" },
    { flagHandling: "ignore_all" },
    { rules: [{ ...defaultPolicy.rules[0], findingKinds: ["unknown"] }] },
    { rules: [{ ...defaultPolicy.rules[0], services: 1 }] },
    { rules: [{ ...defaultPolicy.rules[0], minimumSeverity: "red" }] },
  ])("rejects invalid fields before a save", patch => {
    expect(() => parsePolicy(JSON.stringify({ ...defaultPolicy, ...patch }))).toThrow();
  });
});
