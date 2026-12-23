export const MIRIAN_AI_EXECUTION_LIMITS = Object.freeze({
  dailyNeurons: 7_000,
  commandNeurons: 250,
  llmCalls: 5,
  toolExecutions: 10,
  ragQueries: 2,
  embeddingCalls: 12,
  retries: 1,
  timeoutMs: 45_000,
  maxContextCharacters: 12_000,
  maxOutputTokens: 250,
});

export type ExecutionMeterKind = "llm" | "embedding" | "tool" | "rag";

export class MirianAiExecutionLimitError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "MirianAiExecutionLimitError";
    this.code = code;
  }
}

type ExecutionGuardOptions = {
  commandId: string;
  signal?: AbortSignal;
  now?: () => number;
  setTimer?: typeof setTimeout;
  clearTimer?: typeof clearTimeout;
};

function canonicalize(value: unknown): unknown {
  if (typeof value === "string") {
    return value.normalize("NFC").trim()
      .toLocaleLowerCase("pt-BR");
  }
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, canonicalize(item)]),
    );
  }
  return value;
}

export function canonicalToolCallKey(name: string, args: unknown) {
  return `${name}:${JSON.stringify(canonicalize(args))}`;
}

export function parseToolArguments(value: unknown): Record<string, unknown> {
  if (typeof value !== "string" || value.length > 8_000) {
    throw new MirianAiExecutionLimitError(
      "malformed-tool-arguments",
      "Recebi uma resposta de ferramenta inválida. Parei sem executar a ação.",
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new MirianAiExecutionLimitError(
      "malformed-tool-arguments",
      "Recebi uma resposta de ferramenta inválida. Parei sem executar a ação.",
    );
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new MirianAiExecutionLimitError(
      "malformed-tool-arguments",
      "Recebi uma resposta de ferramenta inválida. Parei sem executar a ação.",
    );
  }
  return parsed as Record<string, unknown>;
}

export function assertModelContextSize(
  characters: number,
  maximum = MIRIAN_AI_EXECUTION_LIMITS.maxContextCharacters,
) {
  if (
    !Number.isSafeInteger(characters) || characters < 0 || characters > maximum
  ) {
    throw new MirianAiExecutionLimitError(
      "model-context-too-large",
      "O contexto ultrapassou o limite seguro de tamanho. Reduza o histórico ou divida o pedido; nenhuma chamada adicional foi feita.",
    );
  }
}

/** Per-invocation stop conditions; durable counters are reserved by the database meter callback. */
export class MirianAiExecutionGuard {
  readonly commandId: string;
  readonly signal: AbortSignal;
  private readonly controller = new AbortController();
  private readonly startedAt: number;
  private readonly deadline: number;
  private readonly now: () => number;
  private readonly clearTimer: typeof clearTimeout;
  private timer: ReturnType<typeof setTimeout>;
  private chatCalls = 0;
  private embeddingCalls = 0;
  private toolExecutions = 0;
  private ragQueries = 0;
  private retries = 0;
  private reservedNeurons = 0;
  private readonly seenToolCalls = new Set<string>();

  constructor(
    {
      commandId,
      signal,
      now = Date.now,
      // Deno's timer functions validate their receiver. Calling these later
      // as instance methods would otherwise bind `this` to the guard and throw
      // `TypeError: Illegal invocation` while finalizing every request.
      setTimer = globalThis.setTimeout.bind(globalThis),
      clearTimer = globalThis.clearTimeout.bind(globalThis),
    }: ExecutionGuardOptions,
  ) {
    this.commandId = commandId;
    this.now = now;
    this.clearTimer = clearTimer;
    this.startedAt = now();
    this.deadline = this.startedAt + MIRIAN_AI_EXECUTION_LIMITS.timeoutMs;
    this.signal = this.controller.signal;
    this.timer = setTimer(
      () => this.controller.abort("command-timeout"),
      MIRIAN_AI_EXECUTION_LIMITS.timeoutMs,
    );
    if (signal?.aborted) {
      this.controller.abort(signal.reason ?? "user-cancelled");
    } else {signal?.addEventListener("abort", () =>
        this.controller.abort(signal.reason ?? "user-cancelled"), {
        once: true,
      });}
  }

  close() {
    try {
      this.clearTimer(this.timer);
    } catch {
      // Timer cleanup must never replace the original response or error.
    }
  }

  get remainingMs() {
    return Math.max(0, this.deadline - this.now());
  }

  get snapshot() {
    return {
      commandId: this.commandId,
      elapsedMs: Math.max(0, this.now() - this.startedAt),
      remainingMs: this.remainingMs,
      chatCalls: this.chatCalls,
      embeddingCalls: this.embeddingCalls,
      toolExecutions: this.toolExecutions,
      ragQueries: this.ragQueries,
      retries: this.retries,
      reservedNeurons: this.reservedNeurons,
    };
  }

  assertActive() {
    if (this.signal.aborted) {
      const timedOut = this.signal.reason === "command-timeout" ||
        this.remainingMs === 0;
      throw new MirianAiExecutionLimitError(
        timedOut ? "command-timeout" : "command-cancelled",
        timedOut
          ? "O comando atingiu o limite de 45 segundos. Não executei novas chamadas."
          : "O comando foi cancelado. Não executei novas chamadas.",
      );
    }
    if (this.remainingMs <= 0) {
      this.controller.abort("command-timeout");
      throw new MirianAiExecutionLimitError(
        "command-timeout",
        "O comando atingiu o limite de 45 segundos. Não executei novas chamadas.",
      );
    }
  }

  private reserveNeurons(neurons: number) {
    this.assertActive();
    if (!Number.isSafeInteger(neurons) || neurons < 0) {
      throw new MirianAiExecutionLimitError(
        "invalid-neuron-estimate",
        "O orçamento não pôde ser validado. A chamada foi bloqueada.",
      );
    }
    if (
      this.reservedNeurons + neurons > MIRIAN_AI_EXECUTION_LIMITS.commandNeurons
    ) {
      throw new MirianAiExecutionLimitError(
        "command-neuron-budget-exhausted",
        "Este comando atingiu o limite preventivo de 250 Neurons. Separe o pedido em comandos menores; nenhuma nova chamada à IA foi feita.",
      );
    }
    this.reservedNeurons += neurons;
  }

  reserveChatCall(neurons: number, retry = false) {
    this.assertActive();
    if (retry) this.reserveRetry();
    if (this.chatCalls >= MIRIAN_AI_EXECUTION_LIMITS.llmCalls) {
      throw new MirianAiExecutionLimitError(
        "llm-call-limit",
        "Este comando atingiu o limite de cinco chamadas ao modelo. Parei sem chamar novamente a IA.",
      );
    }
    this.reserveNeurons(neurons);
    this.chatCalls += 1;
  }

  reserveEmbeddingCall(neurons: number, retry = false) {
    this.assertActive();
    if (retry) this.reserveRetry();
    if (this.embeddingCalls >= MIRIAN_AI_EXECUTION_LIMITS.embeddingCalls) {
      throw new MirianAiExecutionLimitError(
        "embedding-call-limit",
        "Este comando atingiu o limite seguro de indexações e embeddings.",
      );
    }
    this.reserveNeurons(neurons);
    this.embeddingCalls += 1;
  }

  reserveRetry() {
    this.assertActive();
    if (this.retries >= MIRIAN_AI_EXECUTION_LIMITS.retries) {
      throw new MirianAiExecutionLimitError(
        "retry-limit",
        "A tentativa transitória já foi repetida uma vez. Parei sem nova chamada.",
      );
    }
    this.retries += 1;
  }

  reserveTool(name: string, args: unknown) {
    this.assertActive();
    const key = canonicalToolCallKey(name, args);
    if (this.seenToolCalls.has(key)) {
      throw new MirianAiExecutionLimitError(
        "repeated-tool-call",
        "Detectei uma ferramenta repetida com os mesmos argumentos. Parei para evitar um ciclo.",
      );
    }
    if (this.toolExecutions >= MIRIAN_AI_EXECUTION_LIMITS.toolExecutions) {
      throw new MirianAiExecutionLimitError(
        "tool-execution-limit",
        "Este comando atingiu o limite de dez execuções de ferramentas. Parei sem executar outra operação.",
      );
    }
    this.seenToolCalls.add(key);
    this.toolExecutions += 1;
    return key;
  }

  reserveRagQuery() {
    this.assertActive();
    if (this.ragQueries >= MIRIAN_AI_EXECUTION_LIMITS.ragQueries) {
      throw new MirianAiExecutionLimitError(
        "rag-query-limit",
        "Este comando atingiu o limite de duas consultas RAG.",
      );
    }
    this.ragQueries += 1;
  }
}

export function isRetryableProviderError(error: unknown) {
  if (!error || typeof error !== "object") return false;
  const candidate = error as {
    status?: unknown;
    name?: unknown;
    message?: unknown;
    code?: unknown;
  };
  if (candidate.name === "AbortError" || candidate.name === "TimeoutError") {
    return false;
  }
  if (
    candidate.status === 401 || candidate.status === 403 ||
    candidate.status === 429
  ) return false;
  if (
    /quota|neurons|free allocation|authentication|unauthorized|forbidden|billing/i
      .test(String(candidate.message ?? ""))
  ) return false;
  if (typeof candidate.status === "number") {
    return candidate.status === 408 || candidate.status === 425 ||
      candidate.status >= 500;
  }
  return [
    "ECONNRESET",
    "ECONNREFUSED",
    "EPIPE",
    "ETIMEDOUT",
    "UND_ERR_CONNECT_TIMEOUT",
  ].includes(String(candidate.code ?? ""));
}

/** One retry at most, and only after the persistent meter reserves the retry before the provider call. */
export async function invokeWithTransientRetry<T>({
  guard,
  reserve,
  invoke,
  onFailure,
}: {
  guard: MirianAiExecutionGuard;
  reserve: (retry: boolean) => Promise<void>;
  invoke: (signal: AbortSignal) => Promise<T>;
  onFailure?: (error: unknown) => Promise<boolean | void>;
}): Promise<T> {
  let retry = false;
  while (true) {
    guard.assertActive();
    await reserve(retry);
    try {
      return await invoke(guard.signal);
    } catch (error) {
      const failureRecorded = await onFailure?.(error);
      if (
        retry || !isRetryableProviderError(error) || failureRecorded === false
      ) throw error;
      retry = true;
    }
  }
}
