import { describe, expect, it } from "vitest";
import { defaultPolicy, detectFindings, evaluatePolicy } from "../src/index";

const destination = (service: string, host = `${service}.example.com`) => ({ service, host, path: "/" });

describe("detectors", () => {
  it("detects privileged text without returning the source text", () => {
    const findings = detectFindings("PRIVILEGED AND CONFIDENTIAL — matter no. A-1234");
    expect(findings.map((finding) => finding.kind)).toEqual(["attorney_client", "confidential_marker", "legal_matter"]);
    expect(JSON.stringify(findings)).not.toContain("A-1234");
  });

  it("does not treat a doctrinal privilege question as a confidentiality marking", () => {
    const findings = detectFindings("Explain the scope of attorney-client privilege in federal court.");
    expect(findings.some((finding) => finding.kind === "attorney_client")).toBe(false);
  });

  it("detects sealed and attorneys-eyes-only material", () => {
    expect(detectFindings("Rewrite this sealed order.").some((finding) => finding.kind === "confidential_marker")).toBe(true);
    expect(detectFindings("ATTORNEYS' EYES ONLY").some((finding) => finding.kind === "confidential_marker")).toBe(true);
  });

  it("validates payment cards with Luhn", () => {
    expect(detectFindings("4111 1111 1111 1111").some((finding) => finding.kind === "credit_card")).toBe(true);
    expect(detectFindings("4111 1111 1111 1112").some((finding) => finding.kind === "credit_card")).toBe(false);
  });
});

describe("policy", () => {
  it("blocks regulated data sent to ChatGPT", () => {
    const findings = detectFindings("SSN: 123-45-6789");
    expect(evaluatePolicy(defaultPolicy, destination("chatgpt", "chatgpt.com"), findings).decision).toBe("block");
  });

  it("warns for privileged text in Harvey", () => {
    const findings = detectFindings("This is attorney-client privileged.");
    expect(evaluatePolicy(defaultPolicy, destination("harvey", "app.harvey.ai"), findings).decision).toBe("warn");
  });

  it("always blocks private keys", () => {
    const findings = detectFindings("-----BEGIN PRIVATE KEY-----");
    expect(evaluatePolicy(defaultPolicy, destination("clio", "app.clio.com"), findings).decision).toBe("block");
  });
});
