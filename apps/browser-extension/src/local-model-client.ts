export type LocalModelAvailability = "available" | "unavailable";

export interface LocalChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

interface ModelListResponse {
  data?: Array<{ id?: string }>;
}

interface ChatCompletionResponse {
  choices?: Array<{ message?: { content?: string } }>;
}

export interface LocalModelClientOptions {
  baseUrl?: string;
  fetch?: typeof fetch;
}

export interface LocalModelTransport {
  availability(): Promise<LocalModelAvailability>;
  chat(messages: LocalChatMessage[]): Promise<string>;
}

const DEFAULT_BASE_URL = "http://127.0.0.1:8080";

const parseResponse = async <T>(response: Response): Promise<T> => {
  if (!response.ok) throw new Error(`Local model server returned HTTP ${response.status}.`);
  return await response.json() as T;
};

export class LocalModelClient {
  readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: LocalModelClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, "");
    this.fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
  }

  private async getModelId(): Promise<string> {
    const response = await this.fetchImpl(`${this.baseUrl}/v1/models`, {
      method: "GET",
      cache: "no-store",
    });
    const body = await parseResponse<ModelListResponse>(response);
    const modelId = body.data?.find((model) => model.id)?.id;
    if (!modelId) throw new Error("The local model server did not report a loaded model.");
    return modelId;
  }

  async availability(): Promise<LocalModelAvailability> {
    try {
      await this.getModelId();
      return "available";
    } catch {
      return "unavailable";
    }
  }

  async chat(messages: LocalChatMessage[]): Promise<string> {
    await this.getModelId();
    const response = await this.fetchImpl(`${this.baseUrl}/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        // MLX-LM maps this alias to the model configured by the local launch script.
        model: "default_model",
        messages,
        temperature: 0.2,
        max_tokens: 384,
        repetition_penalty: 1.1,
        stream: false,
      }),
    });
    const body = await parseResponse<ChatCompletionResponse>(response);
    const text = body.choices?.[0]?.message?.content?.trim();
    if (!text) throw new Error("The local model did not return text.");
    return text;
  }
}

interface NativeHostResponse {
  id?: number;
  ok?: boolean;
  loaded?: boolean;
  text?: string;
  error?: string;
}

interface PendingNativeRequest {
  resolve: (response: NativeHostResponse) => void;
  reject: (error: Error) => void;
  timeout: ReturnType<typeof setTimeout>;
}

const NATIVE_HOST_NAME = "com.confidentiality_guard.model";

/** Chrome starts this host on demand; no localhost listener or desktop launch is required. */
export class NativeModelClient implements LocalModelTransport {
  private port: chrome.runtime.Port | undefined;
  private nextId = 1;
  private starting: Promise<void> | undefined;
  private readonly pending = new Map<number, PendingNativeRequest>();

  private connect(): chrome.runtime.Port {
    if (this.port) return this.port;
    if (typeof chrome === "undefined" || typeof chrome.runtime?.connectNative !== "function") {
      throw new Error("Native model messaging is unavailable.");
    }
    const port = chrome.runtime.connectNative(NATIVE_HOST_NAME);
    port.onMessage.addListener((message: NativeHostResponse) => {
      if (typeof message?.id !== "number") return;
      const request = this.pending.get(message.id);
      if (!request) return;
      clearTimeout(request.timeout);
      this.pending.delete(message.id);
      if (message.ok !== true) request.reject(new Error(message.error ?? "The local model helper returned an error."));
      else request.resolve(message);
    });
    port.onDisconnect.addListener(() => {
      const detail = chrome.runtime.lastError?.message ?? "";
      const message = /not found|forbidden|not registered/i.test(detail)
        ? "Install or register the Confidentiality Guard helper for this browser once, then try again."
        : "The local model helper disconnected. Try starting it again.";
      this.port = undefined;
      for (const request of this.pending.values()) {
        clearTimeout(request.timeout);
        request.reject(new Error(message));
      }
      this.pending.clear();
    });
    this.port = port;
    return port;
  }

  private request(payload: object, timeoutMs: number): Promise<NativeHostResponse> {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      const timeout = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("The native model host timed out."));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timeout });
      try {
        this.connect().postMessage({ id, ...payload });
      } catch (error) {
        clearTimeout(timeout);
        this.pending.delete(id);
        reject(error instanceof Error ? error : new Error("Unable to start the native model host."));
      }
    });
  }

  async availability(): Promise<LocalModelAvailability> {
    try {
      await this.request({ type: "ping" }, 5_000);
      return "available";
    } catch {
      return "unavailable";
    }
  }

  start(): Promise<void> {
    this.starting ??= this.request({ type: "load" }, 120_000).then((response) => {
      if (response.loaded !== true) throw new Error("The local model helper did not confirm that the model loaded.");
    }).finally(() => {
      this.starting = undefined;
    });
    return this.starting;
  }

  async chat(messages: LocalChatMessage[]): Promise<string> {
    const response = await this.request({
      type: "chat",
      messages,
      temperature: 0.2,
      max_tokens: 384,
      repetition_penalty: 1.1,
    }, 180_000);
    if (!response.text?.trim()) throw new Error("The native model host returned no text.");
    return response.text.trim();
  }
}

export class AutomaticLocalModelClient implements LocalModelTransport {
  constructor(
    private readonly nativeClient: LocalModelTransport = new NativeModelClient(),
    private readonly developmentFallback: LocalModelTransport = new LocalModelClient(),
  ) {}

  async availability(): Promise<LocalModelAvailability> {
    if (await this.nativeClient.availability() === "available") return "available";
    return this.developmentFallback.availability();
  }

  async chat(messages: LocalChatMessage[]): Promise<string> {
    try {
      return await this.nativeClient.chat(messages);
    } catch {
      return this.developmentFallback.chat(messages);
    }
  }
}

export const nativeModelClient = new NativeModelClient();
export const localModelClient: LocalModelTransport = new AutomaticLocalModelClient(nativeModelClient);
