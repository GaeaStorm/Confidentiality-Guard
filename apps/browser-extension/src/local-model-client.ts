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

export const localModelClient = new LocalModelClient();
