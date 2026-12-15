import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultPolicy, resolveLocalPolicy, type Policy } from "@confidentiality-guard/policy-engine";
import { evaluateGuard } from "../src/guard";
import { suggestGeneralizedPrompt } from "../src/local-generalizer";
import { passingPromptCases } from "./pass-prompts";

const destination = { service: "chatgpt", host: "chatgpt.com", path: "/" };

afterEach(() => vi.unstubAllGlobals());

describe("combined prompt guard", () => {
  it("offers local sanitization instead of blocking replaceable identifiers", async () => {
    const result = await evaluateGuard(
      defaultPolicy,
      destination,
      "Witness Jordan Rivera can be reached at (212) 555-0198. SSN 123-45-6789.",
    );
    expect(result.decision).toBe("sanitize");
    expect(result.canOverride).toBe(true);
    expect(result.protection.sanitizedText).toContain("<name1>");
    expect(result.protection.sanitizedText).toContain("000-00-0001");
  });

  it("allows the trusted synthetic identifier replacements on a second pass", async () => {
    const firstPass = await evaluateGuard(
      defaultPolicy,
      destination,
      "Witness Jordan Rivera can be reached at (212) 555-0198. SSN 123-45-6789.",
    );
    const secondPass = await evaluateGuard(defaultPolicy, destination, firstPass.protection.sanitizedText);
    expect(firstPass.decision).toBe("sanitize");
    expect(secondPass.decision).toBe("allow");
  });

  it("flags a matter fingerprint even when no person is named", async () => {
    const result = await evaluateGuard(
      defaultPolicy,
      destination,
      "Review the attached questionnaire with 14 questions for offices in Bermuda, Jersey, Guernsey, the Cayman Islands, the British Virgin Islands, and the Isle of Man. Assess whether an Irish company can conduct management activities locally without taxation under the offshore structure.",
    );
    expect(result.decision).toBe("flag");
    expect(result.canOverride).toBe(true);
  });

  it("allows detailed personal conversation without treating it as confidential work", async () => {
    const result = await evaluateGuard(
      defaultPolicy,
      destination,
      "I met Sarah Thompson at a birthday dinner in Brooklyn last Thursday. I am embarrassed because I told her I feel lonely after my breakup and now I want help writing a thoughtful personal message.",
    );
    expect(result.decision).toBe("allow");
  });

  it("keeps hard identifier blocking active for personal conversation", async () => {
    const result = await evaluateGuard(
      defaultPolicy,
      destination,
      "This is personal: my Social Security number is 123-45-6789.",
    );
    expect(result.decision).toBe("block");
    expect(result.canOverride).toBe(false);
  });

  it("blocks credentials", async () => {
    const result = await evaluateGuard(defaultPolicy, destination, "-----BEGIN PRIVATE KEY-----");
    expect(result.decision).toBe("block");
  });

  it("allows an ordinary public-information prompt", async () => {
    const result = await evaluateGuard(defaultPolicy, destination, "Summarize this public press release.");
    expect(result.decision).toBe("allow");
  });

  it.each(passingPromptCases)("allows generic legal work: $id", async ({ text }) => {
    const result = await evaluateGuard(defaultPolicy, destination, text);
    expect(result.decision, JSON.stringify({
      reasonCodes: result.protection.reasonCodes,
      narrative: result.protection.narrative,
      recognition: result.protection.scrub.recognition,
      transformations: result.protection.scrub.report.transformations,
      residualSignals: result.protection.scrub.report.residualSignals,
      policy: result.policy,
    }, null, 2)).toBe("allow");
  });

  it("does not let an invented-facts disclaimer override a distinctive matter pattern", async () => {
    const result = await evaluateGuard(
      defaultPolicy,
      destination,
      "Using invented facts, review the attached questionnaire with 14 questions for offices in Bermuda, Jersey, Guernsey, the Cayman Islands, the British Virgin Islands, and the Isle of Man. Assess whether an Irish company can conduct management activities locally without taxation.",
    );
    expect(result.decision).toBe("flag");
  });

  it("flags non-public source material even when the requested task is only editing", async () => {
    const result = await evaluateGuard(
      defaultPolicy,
      destination,
      "Here is a paragraph from a sealed order. Rewrite it in plain English without changing the legal meaning.",
    );
    expect(result.decision).toBe("flag");
  });

  it("offers anonymization for flagged prompts that also contain identifiers", async () => {
    const source = "My 17-year-old client Jordan Rivera asks me to review the attached questionnaire with 14 questions for offices in Bermuda, Jersey, Guernsey, the Cayman Islands, the British Virgin Islands, and the Isle of Man. Assess whether an Irish company can conduct management activities locally without taxation.";
    const result = await evaluateGuard(defaultPolicy, destination, source);
    expect(result.decision).toBe("flag");
    expect(result.protection.scrub.report.transformations.length).toBeGreaterThan(0);
    expect(result.protection.sanitizedText).not.toBe(source);
  });

  it("allows flagged prompts to continue only when policy permits ignoring flags", async () => {
    const source = "Review the attached questionnaire with 14 questions for offices in Bermuda, Jersey, Guernsey, the Cayman Islands, the British Virgin Islands, and the Isle of Man. Assess whether an Irish company can conduct management activities locally without taxation.";
    const mustAdjust = await evaluateGuard({ ...defaultPolicy, flagHandling: "must_adjust" }, destination, source);
    const canIgnore = await evaluateGuard({ ...defaultPolicy, flagHandling: "can_ignore" }, destination, source);
    expect(mustAdjust.decision).toBe("flag");
    expect(mustAdjust.canOverride).toBe(false);
    expect(canIgnore.decision).toBe("flag");
    expect(canIgnore.canOverride).toBe(true);
  });

  it("never lets the flag override setting bypass a hard block", async () => {
    const result = await evaluateGuard(
      { ...defaultPolicy, flagHandling: "can_ignore" },
      destination,
      "-----BEGIN PRIVATE KEY-----",
    );
    expect(result.decision).toBe("block");
    expect(result.canOverride).toBe(false);
  });

  it("does not use a remote fallback when the local model is unavailable", async () => {
    vi.stubGlobal("chrome", { runtime: { sendMessage: vi.fn(async () => ({ ok: true, suggestion: {
      status: "unavailable",
      message: "Install or repair the local model helper, then try again.",
    } })) } });
    const suggestion = await suggestGeneralizedPrompt("Private source prompt");
    expect(suggestion.status).toBe("unavailable");
    expect(suggestion.text).toBeUndefined();
  });

  it("uses the open-weight model through the extension background service", async () => {
    const sendMessage = vi.fn(async () => ({ ok: true, suggestion: {
      status: "ready",
      text: "Analyze tax-residency and management risks for a hypothetical company operating across multiple offshore jurisdictions.",
      message: "Generated by the open-weight model running on this device.",
    } }));
    vi.stubGlobal("chrome", { runtime: { sendMessage } });
    const suggestion = await suggestGeneralizedPrompt("Private source prompt");
    expect(suggestion.status).toBe("ready");
    expect(suggestion.text).toContain("hypothetical company");
    expect(sendMessage).toHaveBeenCalledWith({ type: "GENERALIZE_PROMPT", source: "Private source prompt" });
  });
});

describe("Claude destination", () => {
  const claude = { service: "claude", host: "claude.ai", path: "/new" };

  it("reviews work identifiers locally and rechecks the revised draft", async () => {
    const result = await evaluateGuard(defaultPolicy, claude, "Witness Jordan Rivera can be reached at (212) 555-0198.");
    expect(result.decision).toBe("sanitize");
    expect(result.policy.destination.service).toBe("claude");
    expect(result.protection.sanitizedText).not.toContain("Jordan Rivera");
    expect((await evaluateGuard(defaultPolicy, claude, result.protection.sanitizedText)).decision).toBe("allow");
  });

  it.each([
    ["SSN 123-45-6789", "block-regulated-data-in-claude"],
    ["-----BEGIN PRIVATE KEY-----", "block-secrets-everywhere"],
  ])("enforces hard blocks outside a work context (%s)", async (source, ruleId) => {
    const result = await evaluateGuard(defaultPolicy, claude, source);
    expect(result.decision).toBe("block");
    expect(result.canOverride).toBe(false);
    expect(result.policy.matchedRuleIds).toEqual([ruleId]);
  });

  it("applies Claude-specific warnings without changing the ChatGPT personal heuristic", async () => {
    const source = "Internal use only. Please rephrase this.";
    const result = await evaluateGuard({ ...defaultPolicy, flagHandling: "must_adjust" }, claude, source);
    expect(result.decision).toBe("flag");
    expect(result.canOverride).toBe(false);
    expect(result.policy.matchedRuleIds).toEqual(["warn-confidential-claude"]);
    expect((await evaluateGuard(defaultPolicy, destination, source)).decision).toBe("allow");
  });

  it("respects separate custom rules for Claude and ChatGPT", async () => {
    const policy: Policy = {
      ...defaultPolicy,
      rules: [{ id: "review-claude", description: "Review all Claude prompts", services: ["claude"], decision: "warn" }],
    };
    const source = "Summarize the public filing.";
    expect((await evaluateGuard(policy, claude, source)).decision).toBe("flag");
    expect((await evaluateGuard(policy, destination, source)).decision).toBe("allow");
  });

  it("extends only previous local defaults and retains the user's warning preference", async () => {
    const previous: Policy = {
      ...defaultPolicy,
      flagHandling: "must_adjust",
      rules: defaultPolicy.rules.filter(rule => !rule.services?.includes("claude")),
    };
    const saved = JSON.stringify(previous);
    const current = resolveLocalPolicy(previous);
    expect(JSON.stringify(previous)).toBe(saved);
    expect(current.flagHandling).toBe("must_adjust");
    expect((await evaluateGuard(current, claude, "SSN 123-45-6789")).decision).toBe("block");
    const custom: Policy = { ...previous, rules: previous.rules.map(rule => ({ ...rule, hosts: ["example.com"] })) };
    expect(resolveLocalPolicy(custom)).toBe(custom);
  });
});
