import { describe, expect, it } from "vitest";
import { defaultPolicy } from "@confidentiality-guard/policy-engine";
import { evaluateGuard } from "../src/guard";
import { parsePolicy } from "../src/policy-editor";
import { describeReview, revisionParts, riskBreakdown, serviceFromHost } from "../src/review";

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

describe("contextual review", () => {
  it("explains an exact count, linked locations and subject without repeating the draft", async () => {
    const source = "Review the attached report covering 23 interviews in Warsaw, Prague, Budapest and Vienna concerning an employee whistleblower allegation. Witness Jordan Rivera can help.";
    const result = await evaluateGuard(defaultPolicy, chatgpt, source);
    const rows = riskBreakdown(result, source);
    expect(rows.map(row => row.label)).toEqual(expect.arrayContaining(["4 named locations", "Exact interview count", "Whistleblower context"]));
    expect(JSON.stringify(rows)).not.toMatch(/23|Warsaw|Prague|Budapest|Vienna|Jordan|Rivera/);
    result.protection.narrative.signals.push(...result.protection.narrative.signals);
    expect(riskBreakdown(result, source)).toEqual(rows);
    result.protection.narrative.signals = [];
    expect(riskBreakdown(result, source)).toEqual([]);
  });

  it("counts distinct places in a different list without guessing at further risks", async () => {
    const source = "Review the attached report covering 15 interviews in Madrid, Lisbon, and Oslo concerning an employee whistleblower allegation.";
    const result = await evaluateGuard(defaultPolicy, chatgpt, source);
    expect(riskBreakdown(result, source).map(row => row.label)).toContain("3 named locations");
    const generic = "Review the attached report covering 7 questions for our client.";
    const simple = await evaluateGuard(defaultPolicy, chatgpt, generic);
    expect(riskBreakdown(simple, generic).map(row => row.label)).toEqual(["Exact count", "Document reference"]);
  });

  it("uses the detector's distinct jurisdiction count rather than counting mentions", async () => {
    const source = "Review our client's contract covering Ireland, Singapore, Canada and Ireland.";
    const result = await evaluateGuard(defaultPolicy, chatgpt, source);
    expect(riskBreakdown(result, source).map(row => row.label)).toContain("3 jurisdictions");
  });
});

describe("editable revisions", () => {
  it("keeps each identifier replacement together, including phone punctuation", async () => {
    const source = "Witness Jordan Rivera can be reached at (212) 555-0198. SSN 123-45-6789.";
    const result = await evaluateGuard(defaultPolicy, chatgpt, source);
    const revision = result.protection.sanitizedText;
    const parts = revisionParts(source, revision, result);
    expect(parts.filter(part => part.changed).map(part => part.text)).toEqual(["<name1>", "(000) 000-0001", "000-00-0001"]);
    expect(parts.map(part => part.text).join("")).toBe(revision);
    expect(JSON.stringify(parts)).not.toMatch(/Jordan|Rivera|123-45/);
  });

  it("isolates a generalized phrase without pulling adjacent whitespace into it", () => {
    const source = "Review interviews in Warsaw, Prague, Budapest and Vienna before Friday.";
    const revision = "Review interviews in multiple European cities before Friday.";
    expect(revisionParts(source, revision)).toEqual([
      { text: "Review interviews in ", changed: false },
      { text: "multiple European cities", changed: true },
      { text: " before Friday.", changed: false },
    ]);
  });

  it.each(["", " \n\t ", "Résumé\n🔐 <client>\t訴訟", " A  long\nrewrite…  "])("preserves every revised character in %j", revision => {
    const parts = revisionParts("Original text", revision);
    expect(parts.map(part => part.text).join("")).toBe(revision);
    expect(parts.every(part => part.text.length > 0)).toBe(true);
    expect(revisionParts(revision, revision).every(part => !part.changed)).toBe(true);
  });
});
