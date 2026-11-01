import { afterEach, describe, expect, it, vi } from "vitest";
import { suggestGeneralizedPromptInBackground } from "../src/local-generalizer";
import { localModelClient } from "../src/local-model-client";

const privatePrompt = "I represent Michael Anderson, DOB 14/03/1985, currently residing at 42 Park Avenue, Manhattan, New York. His employer is Sterling Financial Group. His personal email is michael.anderson85@example.com. Identify potential defence strategies.";

afterEach(() => vi.restoreAllMocks());

describe("local generalization", () => {
  it("sends the untouched source to the model without deterministic substitutions", async () => {
    vi.spyOn(localModelClient, "availability").mockResolvedValue("available");
    const chat = vi.spyOn(localModelClient, "chat")
      .mockResolvedValueOnce("I represent John Doe, who resides in New York. His employer is Company A. His personal email is <email>. Identify potential defence strategies.")
      .mockResolvedValueOnce("PASS");

    const result = await suggestGeneralizedPromptInBackground(privatePrompt);
    expect(result.status).toBe("ready");
    expect(chat).toHaveBeenCalledTimes(2);
    const messages = chat.mock.calls[0]?.[0] ?? [];
    expect(messages.at(-1)?.content).toContain(privatePrompt);
    expect(messages.at(-1)?.content).toContain("42 Park Avenue");
    expect(messages.at(-1)?.content).toContain("Sterling Financial Group");
    expect(messages.at(-1)?.content).not.toContain("LEGAL_JURISDICTION");
    expect(result.text).toContain("John Doe");
    expect(result.text).toContain("Company A");
  });

  it("reports validation failure without returning a replacement", async () => {
    vi.spyOn(localModelClient, "availability").mockResolvedValue("available");
    vi.spyOn(localModelClient, "chat")
      .mockResolvedValueOnce("Prepare a generic legal assessment.")
      .mockResolvedValueOnce("FAIL: The rewrite drops the requested defence analysis and material facts.");

    const result = await suggestGeneralizedPromptInBackground(privatePrompt);
    expect(result.status).toBe("error");
    expect(result.text).toBeUndefined();
    expect(result.message).toContain("drops the requested defence analysis");
  });

  it("rejects retained direct identifiers without modifying the rewrite", async () => {
    const source = "I represent a client, DOB 14/03/1985, residing at 42 Park Avenue. Employee ID is SF-29481 and the account ends in 4821.";
    vi.spyOn(localModelClient, "availability").mockResolvedValue("available");
    const chat = vi.spyOn(localModelClient, "chat").mockResolvedValue(
      "I represent a client, DOB 14/03/1985, residing at 42 Park Avenue. Employee ID is SF-29481 and the account ends in 4821.",
    );

    const result = await suggestGeneralizedPromptInBackground(source);
    expect(result.status).toBe("error");
    expect(result.text).toBeUndefined();
    expect(result.message).toContain("street address");
    expect(result.message).toContain("labeled identifier");
    expect(chat).toHaveBeenCalledOnce();
  });

  it("collapses immediately repeated model sentences", async () => {
    vi.spyOn(localModelClient, "availability").mockResolvedValue("available");
    vi.spyOn(localModelClient, "chat")
      .mockResolvedValueOnce("Prepare a legal risk assessment. Prepare a legal risk assessment.")
      .mockResolvedValueOnce("PASS");

    const result = await suggestGeneralizedPromptInBackground("Prepare a legal risk assessment for a private matter.");
    expect(result.text).toBe("Prepare a legal risk assessment.");
  });
});
