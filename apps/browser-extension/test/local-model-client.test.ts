import { describe, expect, it, vi } from "vitest";
import { AutomaticLocalModelClient, LocalModelClient, NativeModelClient, type LocalModelTransport } from "../src/local-model-client";

describe("LocalModelClient", () => {
  it("discovers the loaded model and sends an OpenAI-compatible chat request", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [{ id: "qwen-local" }] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: "A safer rewrite" } }] }), { status: 200 }));
    const client = new LocalModelClient({ fetch });

    await expect(client.chat([{ role: "user", content: "Rewrite this" }])).resolves.toBe("A safer rewrite");
    expect(fetch).toHaveBeenNthCalledWith(1, "http://127.0.0.1:8080/v1/models", expect.any(Object));
    expect(fetch).toHaveBeenNthCalledWith(2, "http://127.0.0.1:8080/v1/chat/completions", expect.objectContaining({ method: "POST" }));
    const request = fetch.mock.calls[1]?.[1] as RequestInit;
    expect(JSON.parse(request.body as string)).toMatchObject({
      model: "default_model",
      max_tokens: 384,
      repetition_penalty: 1.1,
      stream: false,
    });
  });

  it("reports unavailable instead of falling back to a network model", async () => {
    const client = new LocalModelClient({ fetch: vi.fn().mockRejectedValue(new Error("connection refused")) });
    await expect(client.availability()).resolves.toBe("unavailable");
  });

  it("prefers the automatically launched native helper", async () => {
    const native: LocalModelTransport = {
      availability: vi.fn().mockResolvedValue("available"),
      chat: vi.fn().mockResolvedValue("Native rewrite"),
    };
    const fallback: LocalModelTransport = {
      availability: vi.fn().mockResolvedValue("available"),
      chat: vi.fn().mockResolvedValue("HTTP rewrite"),
    };
    const client = new AutomaticLocalModelClient(native, fallback);

    await expect(client.availability()).resolves.toBe("available");
    await expect(client.chat([{ role: "user", content: "Rewrite" }])).resolves.toBe("Native rewrite");
    expect(fallback.availability).not.toHaveBeenCalled();
    expect(fallback.chat).not.toHaveBeenCalled();
  });

  it("keeps localhost only as a development fallback", async () => {
    const native: LocalModelTransport = {
      availability: vi.fn().mockResolvedValue("unavailable"),
      chat: vi.fn().mockRejectedValue(new Error("host missing")),
    };
    const fallback: LocalModelTransport = {
      availability: vi.fn().mockResolvedValue("available"),
      chat: vi.fn().mockResolvedValue("HTTP rewrite"),
    };
    const client = new AutomaticLocalModelClient(native, fallback);

    await expect(client.availability()).resolves.toBe("available");
    await expect(client.chat([{ role: "user", content: "Rewrite" }])).resolves.toBe("HTTP rewrite");
  });

  it("waits for actual native model readiness and shares concurrent start requests", async () => {
    const onMessage = { addListener: vi.fn<(listener: (message: object) => void) => void>() };
    const postMessage = vi.fn();
    const connectNative = vi.fn(() => ({ postMessage, onMessage, onDisconnect: { addListener: vi.fn() } }));
    vi.stubGlobal("chrome", { runtime: { connectNative } });
    try {
      const client = new NativeModelClient();
      const first = client.start();
      expect(client.start()).toBe(first);
      expect(postMessage).toHaveBeenCalledExactlyOnceWith({ id: 1, type: "load" });
      const respond = onMessage.addListener.mock.calls[0]![0];
      respond({ id: 1, ok: true, loaded: false });
      await expect(first).rejects.toThrow("did not confirm");

      const retry = client.start();
      respond({ id: 2, ok: true, loaded: true });
      await expect(retry).resolves.toBeUndefined();
      expect(connectNative).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
