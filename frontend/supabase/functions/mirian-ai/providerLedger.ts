import { type SupabaseClient } from "@supabase/supabase-js";
import { type MirianAiProvider } from "../_shared/aiProvider.ts";
import { MIN_KNOWLEDGE_SIMILARITY, MIRIAN_AI_KNOWLEDGE_REVISION } from "../_shared/knowledge.ts";
import { isDefiniteNonBillableProviderRejection } from "../_shared/ledgerLifecycle.ts";
import {
  isRetryableProviderError,
  MirianAiExecutionGuard,
  MirianAiExecutionLimitError,
} from "../_shared/executionGuard.ts";
import { READ_ONLY_REAL_DATA_TEST, RULES_ONLY } from "./runtime.ts";

export async function writeAudit(
  client: SupabaseClient,
  requestId: string,
  actorId: string,
  eventType: "chat" | "tool" | "action",
  toolName: string | null,
  outcome: "proposed" | "succeeded" | "failed" | "denied",
  entityId?: string | null,
) {
  if (READ_ONLY_REAL_DATA_TEST) return;
  await client.from("mirian_ai_operation_logs").insert({
    request_id: requestId,
    actor_user_id: actorId,
    event_type: eventType,
    tool_name: toolName,
    outcome,
    entity_id: entityId ?? null,
  });
}

export function hashText(value: string) {
  return crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)).then((
    digest,
  ) =>
    [...new Uint8Array(digest)].map((byte) =>
      byte.toString(16).padStart(2, "0")
    ).join("")
  );
}

export function providerRequestId(response: unknown): string | null {
  if (!response || typeof response !== "object") return null;
  const record = response as Record<string, unknown>;
  const value = record._request_id ?? record.request_id;
  return typeof value === "string" && /^[A-Za-z0-9._:-]{1,128}$/.test(value)
    ? value
    : null;
}

function providerFailureMetadata(error: unknown) {
  const record = error && typeof error === "object"
    ? error as { status?: unknown; code?: unknown; name?: unknown }
    : {};
  const status = typeof record.status === "number" && Number.isFinite(record.status)
    ? record.status
    : null;
  const code = typeof record.code === "string" && /^[A-Za-z0-9_.:-]{1,64}$/.test(record.code)
    ? record.code
    : null;
  const errorClass = typeof record.name === "string" && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(record.name)
    ? record.name
    : "Error";
  return { error_class: errorClass, error_status: status, error_code: code };
}

export function logProviderCall(details: {
  callId: string;
  commandId: string;
  kind: "llm" | "embedding";
  model: string;
  reservationId: string | null;
  providerId: string | null;
  startedAt: number;
  estimatedNeurons: number;
  settledLedgerNeurons: number | null;
  ledgerMeasurement: "embedding-input-estimate" | "chat-token-formula";
  outcome: "settled" | "error";
  providerReturned: boolean;
  error?: unknown;
}) {
  const event = {
    provider_call_id: details.callId,
    command_id: details.commandId,
    call_kind: details.kind,
    model: details.model,
    reservation_id: details.reservationId,
    provider_request_id: details.providerId,
    started_at: new Date(details.startedAt).toISOString(),
    completed_at: new Date().toISOString(),
    latency_ms: Math.max(0, Date.now() - details.startedAt),
    estimated_neurons: details.estimatedNeurons,
    settled_ledger_neurons: details.settledLedgerNeurons,
    ledger_measurement: details.ledgerMeasurement,
    outcome: details.outcome,
    provider_returned: details.providerReturned,
    ...(details.error === undefined ? {} : providerFailureMetadata(details.error)),
  };
  console.info(
    details.outcome === "settled"
      ? "MIRIAN_AI_PROVIDER_CALL_SETTLED"
      : "MIRIAN_AI_PROVIDER_CALL_FAILED",
    JSON.stringify(event),
  );
}

export async function logKnowledgeRetrieval(
  commandId: string,
  query: string,
  isAdmin: boolean,
  provider: MirianAiProvider,
  candidates: Array<{
    title: string;
    similarity: number;
    source_key: string;
    audience: string;
    is_current: boolean;
  }>,
  acceptedTitles: Set<string>,
  cacheHit: boolean,
) {
  console.info("MIRIAN_AI_RAG_RETRIEVAL", JSON.stringify({
    command_id: commandId,
    audience_scope: isAdmin ? "admin" : "client",
    query_sha256: await hashText(query),
    embedding_model: provider.embeddingModel,
    embedding_dimensions: provider.embeddingDimensions,
    top_k: 5,
    minimum_similarity: MIN_KNOWLEDGE_SIMILARITY,
    cache_hit: cacheHit,
    source_revision: MIRIAN_AI_KNOWLEDGE_REVISION,
    candidate_count: candidates.length,
    candidates: await Promise.all(candidates.map(async (item) => ({
      candidate_id_sha256: await hashText(`${item.source_key}\n${item.audience}\n${item.title}`),
      source_key_sha256: await hashText(item.source_key),
      title_sha256: await hashText(item.title),
      audience: item.audience,
      source_revision: item.source_key === "mirian-ai-core"
        ? MIRIAN_AI_KNOWLEDGE_REVISION
        : null,
      freshness_state: item.is_current ? "current" : "stale",
      is_current: item.is_current,
      similarity: Number(item.similarity.toFixed(4)),
      accepted: acceptedTitles.has(item.title),
      used: acceptedTitles.has(item.title),
    }))),
  }));
}

export async function reserveExecutionBudget(
  client: SupabaseClient,
  ledgerClient: SupabaseClient,
  guard: MirianAiExecutionGuard,
  kind: "llm" | "embedding" | "tool" | "rag",
  neurons: number,
  retry = false,
) {
  if (READ_ONLY_REAL_DATA_TEST) {
    if (kind !== "tool") throw new Error("Read-only real-data test blocks provider and ledger operations.");
    guard.assertActive();
    return null;
  }
  // Modo por regras não chama IA: não há gasto para reservar, só os limites em memória.
  if (RULES_ONLY && kind === "tool" && neurons === 0) {
    guard.assertActive();
    return null;
  }
  if (kind === "llm" || kind === "embedding") {
    const { data: circuit, error: circuitError } = await client.rpc(
      "mirian_ai_provider_circuit_gate",
    );
    if (circuitError || !circuit?.allowed) {
      throw new MirianAiExecutionLimitError(
        "provider-circuit-open",
        "O circuito de proteção do provedor está aberto ou indisponível. Nenhuma chamada foi feita.",
      );
    }
  }
  if (kind === "llm") guard.reserveChatCall(neurons, retry);
  else if (kind === "embedding") guard.reserveEmbeddingCall(neurons, retry);
  else if (kind === "rag") guard.reserveRagQuery();
  guard.assertActive();
  const { data, error } = await ledgerClient.rpc("reserve_mirian_ai_execution_internal", {
    p_command_id: guard.commandId,
    p_reserve_neurons: neurons,
    p_call_kind: kind,
    p_is_retry: retry,
  });
  if (error) {
    throw new MirianAiExecutionLimitError(
      "execution-ledger-unavailable",
      "Não foi possível confirmar o ledger de orçamento e execução. Bloqueei novas chamadas por segurança.",
    );
  }
  if (!data?.allowed) {
    const messages: Record<string, string> = {
      daily_neuron_budget_exhausted:
        "O limite preventivo diário de 7.000 Neurons foi atingido. Nenhuma chamada foi enviada ao provedor.",
      daily_reset_window:
        "Aguarde a renovação UTC da franquia antes de iniciar outra chamada. Nenhuma requisição foi enviada ao provedor.",
      command_neuron_budget_exhausted:
        "Este comando atingiu o limite preventivo de 250 Neurons. Separe o pedido em comandos menores; nenhuma nova chamada foi feita.",
      llm_call_limit:
        "Este comando atingiu o limite de cinco chamadas ao modelo. Parei sem chamar novamente a IA.",
      tool_execution_limit:
        "Este comando atingiu o limite de dez execuções de ferramentas. Parei sem executar outra operação.",
      rag_query_limit: "Este comando atingiu o limite de duas consultas RAG.",
      embedding_call_limit:
        "Este comando atingiu o limite seguro de indexações e embeddings.",
      retry_limit:
        "A tentativa transitória já foi repetida uma vez. Parei sem nova chamada.",
      command_missing_or_expired:
        "O comando expirou ou foi cancelado. Nenhuma nova chamada foi feita.",
    };
    const reason = String(data?.reason ?? "execution-budget-denied");
    throw new MirianAiExecutionLimitError(
      reason,
      messages[reason] ??
        "O limite de execução foi atingido. Parei sem novas chamadas.",
    );
  }
  return data.reservation_id ? String(data.reservation_id) : null;
}

export async function settleNeuronBudget(
  ledgerClient: SupabaseClient,
  reservationId: string | null,
  actualNeurons: number,
) {
  if (!reservationId) return;
  const { data, error } = await ledgerClient.rpc("settle_mirian_ai_execution_internal", {
    p_reservation_id: reservationId,
    p_actual_neurons: actualNeurons,
  });
  if (error || data !== true) {
    console.error("Mirian IA: falha ao liquidar reserva da franquia gratuita.");
    throw new Error("A liquidação do ledger não foi confirmada; mantive a reserva integral por segurança.");
  }
}

async function releaseRejectedNeuronBudget(
  ledgerClient: SupabaseClient,
  reservationId: string | null,
  status: number,
) {
  if (!reservationId || !isDefiniteNonBillableProviderRejection(status)) {
    return true;
  }
  const { data, error } = await ledgerClient.rpc("release_mirian_ai_execution_internal", {
    p_reservation_id: reservationId,
  });
  if (error || data !== true) {
    console.error("Mirian IA: falha ao liberar reserva após rejeição explícita do provider.");
    return false;
  }
  return true;
}

export function isFreeQuotaError(error: unknown) {
  if (!error || typeof error !== "object") return false;
  const item = error as { status?: unknown; message?: unknown };
  return item.status === 429 ||
    /quota|neurons|free allocation|rate limit|limite gratuito/i.test(
      String(item.message ?? ""),
    );
}

export function freeQuotaError() {
  return new Error(
    "O limite gratuito diário da Mirian IA foi atingido ou está temporariamente indisponível. Nenhum provedor pago será utilizado. Tente novamente após a renovação da franquia.",
  );
}

export async function recordProviderFailure(
  client: SupabaseClient,
  ledgerClient: SupabaseClient,
  error: unknown,
  reservationId: string | null,
) {
  const status = error && typeof error === "object"
    ? Number((error as { status?: unknown }).status)
    : 0;
  const failureClass = isFreeQuotaError(error)
    ? "quota"
    : status === 401 || status === 403
    ? "authentication"
    : isRetryableProviderError(error)
    ? "transient"
    : "permanent";
  // A failure to persist circuit state cannot authorize a retry; the active invocation still fails closed.
  try {
    const { error: ledgerError } = await client.rpc(
      "record_mirian_ai_provider_failure",
      {
        p_failure_class: failureClass,
      },
    );
    if (ledgerError) return false;
    return await releaseRejectedNeuronBudget(ledgerClient, reservationId, status);
  } catch {
    return false;
  }
}
