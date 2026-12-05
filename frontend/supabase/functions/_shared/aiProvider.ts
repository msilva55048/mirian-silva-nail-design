export const AI_PROVIDER_NAME = "cloudflare-workers-ai" as const;
export const AI_CHAT_MODEL = "@cf/zai-org/glm-4.7-flash";
export const AI_EMBEDDING_MODEL = "@cf/baai/bge-m3";
export const AI_EMBEDDING_DIMENSIONS = 1024;
export const AI_NEURON_DAILY_HARD_LIMIT = 10_000;
export const AI_NEURON_DAILY_SOFT_LIMIT = 7_000;
export const AI_NEURON_INPUT_PER_MILLION = 5_500;
export const AI_NEURON_OUTPUT_PER_MILLION = 36_400;
export const AI_NEURON_EMBEDDING_PER_MILLION = 1_075;
export const AI_COMMAND_OUTPUT_TOKENS = 250;

export type ChatMessage =
  | { role: "system" | "user"; content: string }
  | {
    role: "assistant";
    content: string | null;
    tool_calls?: Array<{
      id: string;
      type: "function";
      function: { name: string; arguments: string };
    }>;
  }
  | { role: "tool"; tool_call_id: string; content: string };

export type ChatTool = {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};

type ChatRequest = {
  model: string;
  messages: ChatMessage[];
  tools?: ChatTool[];
  tool_choice?: "auto";
  store?: boolean;
  max_tokens?: number;
};

type ChatResponse = {
  choices: Array<{ message: Extract<ChatMessage, { role: "assistant" }> }>;
  usage?: { prompt_tokens: number; completion_tokens: number } | null;
};

type EmbeddingResponse = { data: Array<{ embedding: number[] }> };

type CloudflareClient = {
  chat: {
    completions: {
      create(request: ChatRequest, options?: { signal?: AbortSignal }): Promise<ChatResponse>;
    };
  };
  embeddings: {
    create(
      request: { model: string; input: string },
      options?: { signal?: AbortSignal },
    ): Promise<EmbeddingResponse>;
  };
};

export type MirianAiProvider = {
  name: typeof AI_PROVIDER_NAME;
  client: CloudflareClient;
  model: typeof AI_CHAT_MODEL;
  embeddingModel: typeof AI_EMBEDDING_MODEL;
  embeddingDimensions: typeof AI_EMBEDDING_DIMENSIONS;
};

type Environment = { get(name: string): string | undefined };

export type CloudflareFailureKind =
  | "daily_quota"
  | "capacity"
  | "rate_limit"
  | "authentication"
  | "upstream"
  | "request";

export function parseCloudflareErrorCode(detail: string): number | null {
  try {
    const body = JSON.parse(detail) as {
      code?: unknown;
      errors?: Array<{ code?: unknown }>;
    };
    const candidates = [
      ...(Array.isArray(body.errors) ? body.errors.map((error) => error?.code) : []),
      body.code,
    ];
    for (const value of candidates) {
      const code = typeof value === "number"
        ? value
        : typeof value === "string" && /^\d+$/.test(value)
        ? Number(value)
        : null;
      if (code !== null && Number.isSafeInteger(code)) return code;
    }
  } catch {
    // Non-JSON provider error bodies are intentionally not retained or logged.
  }
  return null;
}

export function classifyCloudflareFailure(
  status: number,
  cloudflareErrorCode: number | null,
): CloudflareFailureKind {
  if (cloudflareErrorCode === 3036) return "daily_quota";
  if (cloudflareErrorCode === 3040) return "capacity";
  if (status === 429) return "rate_limit";
  if (status === 401 || status === 403) return "authentication";
  if (status >= 500) return "upstream";
  return "request";
}

/** Cloudflare-only adapter. Unsupported provider/model values fail closed; no billing fallback exists. */
export function createMirianAiProvider(env: Environment): MirianAiProvider {
  const provider = env.get("MIRIAN_AI_PROVIDER") || AI_PROVIDER_NAME;
  if (provider !== AI_PROVIDER_NAME) {
    throw new Error(
      "O Mirian AI está configurado para usar somente a franquia gratuita da Cloudflare.",
    );
  }

  const accountId = env.get("CLOUDFLARE_ACCOUNT_ID")?.trim();
  const apiToken = env.get("CLOUDFLARE_API_TOKEN")?.trim();
  if (!accountId || !/^[a-f0-9]{32}$/i.test(accountId)) {
    throw new Error(
      "Configure o ID da conta Cloudflare no segredo CLOUDFLARE_ACCOUNT_ID.",
    );
  }
  if (!apiToken) {
    throw new Error(
      "Configure o token Cloudflare no segredo CLOUDFLARE_API_TOKEN.",
    );
  }

  const configuredModel = env.get("MIRIAN_AI_MODEL");
  const configuredEmbedding = env.get("MIRIAN_AI_EMBEDDING_MODEL");
  if (configuredModel && configuredModel !== AI_CHAT_MODEL) {
    throw new Error(
      "O modelo configurado não pertence à lista gratuita aprovada para a Mirian AI.",
    );
  }
  if (configuredEmbedding && configuredEmbedding !== AI_EMBEDDING_MODEL) {
    throw new Error(
      "O modelo de embeddings configurado não pertence à lista gratuita aprovada para a Mirian AI.",
    );
  }

  return {
    name: AI_PROVIDER_NAME,
    client: createCloudflareClient(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1`,
      apiToken,
    ),
    model: AI_CHAT_MODEL,
    embeddingModel: AI_EMBEDDING_MODEL,
    embeddingDimensions: AI_EMBEDDING_DIMENSIONS,
  };
}

function createCloudflareClient(
  baseUrl: string,
  apiToken: string,
): CloudflareClient {
  async function request<T>(path: string, body: unknown, commandSignal?: AbortSignal): Promise<T> {
    const timeoutSignal = AbortSignal.timeout(45_000);
    const signal = commandSignal
      ? AbortSignal.any([commandSignal, timeoutSignal])
      : timeoutSignal;
    let response: Response;
    try {
      response = await fetch(`${baseUrl}/${path}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal,
      });
    } catch (error) {
      const candidate = error && typeof error === "object"
        ? error as { name?: unknown; code?: unknown }
        : {};
      if (candidate.name === "AbortError" || candidate.name === "TimeoutError") {
        throw error;
      }
      const knownNetworkCodes = new Set([
        "ECONNRESET", "ECONNREFUSED", "EPIPE", "ETIMEDOUT",
        "UND_ERR_CONNECT_TIMEOUT",
      ]);
      const networkCode = knownNetworkCodes.has(String(candidate.code ?? ""))
        ? String(candidate.code)
        : null;
      const errorName = ["TypeError", "Error", "DOMException"].includes(
        String(candidate.name),
      )
        ? String(candidate.name)
        : "Error";
      console.error("MIRIAN_AI_PROVIDER_FAILURE " + JSON.stringify({
        failureKind: "communication",
        errorName,
        networkCode,
      }));
      throw Object.assign(new Error("Cloudflare Workers AI communication failure."), {
        cloudflareFailureKind: "communication",
        code: networkCode,
      });
    }
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      const cloudflareErrorCode = parseCloudflareErrorCode(detail);
      const failureKind = classifyCloudflareFailure(response.status, cloudflareErrorCode);
      console.error("MIRIAN_AI_PROVIDER_FAILURE " + JSON.stringify({
        httpStatus: response.status,
        cloudflareErrorCode,
        failureKind,
      }));
      throw Object.assign(
        new Error(`Cloudflare Workers AI ${failureKind} (HTTP ${response.status}${cloudflareErrorCode === null ? "" : `, code ${cloudflareErrorCode}`}).`),
        {
          status: response.status,
          cloudflareErrorCode,
          cloudflareFailureKind: failureKind,
        },
      );
    }
    return await response.json() as T;
  }

  return {
    chat: {
      completions: {
        create: (input, options) => request<ChatResponse>("chat/completions", input, options?.signal),
      },
    },
    embeddings: {
      create: (input, options) => request<EmbeddingResponse>("embeddings", input, options?.signal),
    },
  };
}

/** Conservative account-budget reservation based on request size and Cloudflare's published neuron rates. */
export function estimateChatNeurons(
  inputCharacters: number,
  maxOutputTokens = 900,
) {
  const estimatedInputTokens = Math.ceil(inputCharacters / 2);
  const paddedInput = estimatedInputTokens * 2;
  const paddedOutput = maxOutputTokens * 2;
  return Math.ceil(
    (paddedInput * AI_NEURON_INPUT_PER_MILLION +
      paddedOutput * AI_NEURON_OUTPUT_PER_MILLION) / 1_000_000,
  );
}

export function estimateEmbeddingNeurons(inputCharacters: number) {
  const estimatedInputTokens = Math.ceil(inputCharacters / 2);
  return Math.max(
    1,
    Math.ceil(
      (estimatedInputTokens * 2 * AI_NEURON_EMBEDDING_PER_MILLION) / 1_000_000,
    ),
  );
}

export function actualChatNeurons(
  promptTokens: number,
  completionTokens: number,
) {
  return Math.ceil(
    (promptTokens * AI_NEURON_INPUT_PER_MILLION +
      completionTokens * AI_NEURON_OUTPUT_PER_MILLION) / 1_000_000,
  );
}
