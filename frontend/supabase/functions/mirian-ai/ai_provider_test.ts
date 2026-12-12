import {
  AI_CHAT_MODEL,
  AI_EMBEDDING_MODEL,
  createMirianAiProvider,
} from "../_shared/aiProvider.ts";

Deno.test("provider forwards bounded output and disables GLM reasoning for concise grounded answers", async () => {
  const previousFetch = globalThis.fetch;
  const captured: { payload?: Record<string, unknown> } = {};
  globalThis.fetch = (_input, init) => {
    captured.payload = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return Promise.resolve(Response.json({ choices: [{ message: { role: "assistant", content: "Resposta sintética" } }] }));
  };
  try {
    const provider = createMirianAiProvider({
      get: (name) => ({ CLOUDFLARE_ACCOUNT_ID: "c".repeat(32), CLOUDFLARE_API_TOKEN: "synthetic-test-token" } as Record<string, string>)[name],
    });
    await provider.client.chat.completions.create({
      model: provider.model,
      messages: [{ role: "user", content: "Pergunta sintética" }],
      max_completion_tokens: 250,
      temperature: 0,
      chat_template_kwargs: { enable_thinking: false },
    });
    if (captured.payload?.max_completion_tokens !== 250) throw new Error("Bounded completion token parameter was not forwarded.");
    if (captured.payload?.temperature !== 0) throw new Error("Deterministic low-temperature sampling must be forwarded for grounded requests.");
    if ((captured.payload?.chat_template_kwargs as { enable_thinking?: boolean } | undefined)?.enable_thinking !== false) {
      throw new Error("GLM thinking mode must be explicitly disabled to reserve completion tokens for the answer.");
    }
  } finally {
    globalThis.fetch = previousFetch;
  }
});

Deno.test("provider errors preserve HTTP status and exclude the response body", async () => {
  const previousFetch = globalThis.fetch;
  const responseBody = "private-provider-detail account=do-not-log";
  globalThis.fetch = () =>
    Promise.resolve(new Response(responseBody, { status: 503 }));

  try {
    const provider = createMirianAiProvider({
      get: (name) => ({
        MIRIAN_AI_PROVIDER: "cloudflare-workers-ai",
        CLOUDFLARE_ACCOUNT_ID: "a".repeat(32),
        CLOUDFLARE_API_TOKEN: "test-token-not-used-for-network",
        MIRIAN_AI_MODEL: AI_CHAT_MODEL,
        MIRIAN_AI_EMBEDDING_MODEL: AI_EMBEDDING_MODEL,
      } as Record<string, string>)[name],
    });

    let caught: unknown;
    try {
      await provider.client.chat.completions.create({
        model: provider.model,
        messages: [{ role: "user", content: "synthetic test" }],
      });
    } catch (error) {
      caught = error;
    }

    if (!(caught instanceof Error)) {
      throw new Error("Expected a provider HTTP error.");
    }
    if ((caught as Error & { status?: number }).status !== 503) {
      throw new Error("The safe provider HTTP status must be preserved.");
    }
    if (caught.message.includes(responseBody)) {
      throw new Error("Provider response content must not escape in errors.");
    }
    if (!caught.message.includes("HTTP 503")) {
      throw new Error("The sanitized error must retain its HTTP status.");
    }
  } finally {
    globalThis.fetch = previousFetch;
  }
});

Deno.test("provider quota errors remain classifiable by status without body parsing", async () => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = () =>
    Promise.resolve(new Response("private quota account detail", { status: 429 }));
  try {
    const provider = createMirianAiProvider({
      get: (name) => ({
        CLOUDFLARE_ACCOUNT_ID: "b".repeat(32),
        CLOUDFLARE_API_TOKEN: "test-token-not-used-for-network",
      } as Record<string, string>)[name],
    });
    try {
      await provider.client.embeddings.create({
        model: provider.embeddingModel,
        input: "synthetic test",
      });
      throw new Error("Expected a quota response to reject.");
    } catch (error) {
      if (!(error instanceof Error)) throw new Error("Expected Error.", {cause:error});
      if ((error as Error & { status?: number }).status !== 429) {
        throw new Error("HTTP 429 must remain available to the quota guard.", {cause:error});
      }
      if (error.message.includes("private quota account detail")) {
        throw new Error("Quota response details must remain private.", {cause:error});
      }
    }
  } finally {
    globalThis.fetch = previousFetch;
  }
});
