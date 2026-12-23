import { type SupabaseClient } from "@supabase/supabase-js";
import { estimateEmbeddingNeurons, type MirianAiProvider } from "../_shared/aiProvider.ts";
import {
  filterKnowledgeMatches,
  isKnowledgeSourceCurrent,
  knowledgeEvidenceText,
  MIRIAN_AI_KNOWLEDGE,
  MIRIAN_AI_KNOWLEDGE_REVISION,
} from "../_shared/knowledge.ts";
import {
  invokeWithTransientRetry,
  MIRIAN_AI_EXECUTION_LIMITS,
  MirianAiExecutionGuard,
  MirianAiExecutionLimitError,
} from "../_shared/executionGuard.ts";
import {
  freeQuotaError,
  hashText,
  isFreeQuotaError,
  logKnowledgeRetrieval,
  logProviderCall,
  providerRequestId,
  recordProviderFailure,
  reserveExecutionBudget,
  settleNeuronBudget,
} from "./providerLedger.ts";

const embeddingCache = new Map<string, number[]>();
const knowledgeCache = new Map<
  string,
  {
    expiresAt: number;
    items: Array<{ title: string; content: string; similarity: number }>;
    traceCandidates: Array<{
      title: string;
      similarity: number;
      source_key: string;
      audience: string;
      is_current: boolean;
    }>;
  }
>();

async function callEmbedding(
  client: SupabaseClient,
  ledgerClient: SupabaseClient,
  provider: MirianAiProvider,
  input: string,
  guard: MirianAiExecutionGuard,
) {
  if (input.length > MIRIAN_AI_EXECUTION_LIMITS.maxContextCharacters) {
    throw new MirianAiExecutionLimitError(
      "embedding-input-too-large",
      "O conteúdo para embedding excedeu o limite seguro de tamanho.",
    );
  }
  const estimate = estimateEmbeddingNeurons(
    new TextEncoder().encode(input).length,
  );
  let reservation: string | null = null;
  try {
    return await invokeWithTransientRetry({
      guard,
      reserve: async (retry) => {
        reservation = await reserveExecutionBudget(
          client,
          ledgerClient,
          guard,
          "embedding",
          estimate,
          retry,
        );
      },
      invoke: async (signal) => {
        const callId = crypto.randomUUID();
        const startedAt = Date.now();
        let providerReturned = false;
        let providerId: string | null = null;
        // If transport fails, the reservation remains untouched; uncertain
        // provider charges are never refunded.
        try {
          const response = await provider.client.embeddings.create({
            model: provider.embeddingModel,
            input,
          }, { signal });
          providerReturned = true;
          providerId = providerRequestId(response);
          await settleNeuronBudget(ledgerClient, reservation, estimate);
          logProviderCall({
            callId,
            commandId: guard.commandId,
            kind: "embedding",
            model: provider.embeddingModel,
            reservationId: reservation,
            providerId,
            startedAt,
            estimatedNeurons: estimate,
            settledLedgerNeurons: estimate,
            ledgerMeasurement: "embedding-input-estimate",
            outcome: "settled",
            providerReturned,
          });
          return response;
        } catch (error) {
          logProviderCall({
            callId,
            commandId: guard.commandId,
            kind: "embedding",
            model: provider.embeddingModel,
            reservationId: reservation,
            providerId,
            startedAt,
            estimatedNeurons: estimate,
            settledLedgerNeurons: null,
            ledgerMeasurement: "embedding-input-estimate",
            outcome: "error",
            providerReturned,
            error,
          });
          throw error;
        }
      },
      onFailure: (error) => recordProviderFailure(client, ledgerClient, error, reservation),
    });
  } catch (error) {
    if (isFreeQuotaError(error)) throw freeQuotaError();
    throw error;
  }
}

export async function syncKnowledgeIndex(
  client: SupabaseClient,
  ledgerClient: SupabaseClient,
  provider: MirianAiProvider,
  isAdmin: boolean,
  guard: MirianAiExecutionGuard,
) {
  if (!isAdmin) return;
  const sourceKey = "mirian-ai-core";
  const { data: existing, error: readError } = await client
    .from("mirian_ai_knowledge_chunks")
    .select("chunk_index,content_hash,embedding_model,is_current")
    .eq("source_key", sourceKey);
  if (readError) throw readError;

  const model = provider.embeddingModel;
  const rows: Array<Record<string, unknown>> = [];
  let embeddingLimitError: MirianAiExecutionLimitError | null = null;
  for (let index = 0; index < MIRIAN_AI_KNOWLEDGE.length; index += 1) {
    const item = MIRIAN_AI_KNOWLEDGE[index];
    const contentHash = await hashText(
      `${MIRIAN_AI_KNOWLEDGE_REVISION}\n${item.audience}\n${item.title}\n${item.content}`,
    );
    const found = (existing ?? []).find((row) => row.chunk_index === index);
    if (found?.content_hash === contentHash && found.embedding_model === model) {
      if (found.is_current !== isKnowledgeSourceCurrent(item)) {
        const { error } = await client.from("mirian_ai_knowledge_chunks")
          .update({
            is_current: isKnowledgeSourceCurrent(item),
            updated_at: new Date().toISOString(),
          })
          .eq("source_key", sourceKey)
          .eq("chunk_index", index);
        if (error) throw error;
      }
      continue;
    }
    let embedded;
    try {
      embedded = await callEmbedding(client, ledgerClient, provider, item.content, guard);
    } catch (error) {
      if (
        error instanceof MirianAiExecutionLimitError &&
        error.code === "embedding-call-limit"
      ) {
        embeddingLimitError = error;
        break;
      }
      throw error;
    }
    const values = embedded.data[0]?.embedding;
    if (!values || values.length !== provider.embeddingDimensions) {
      throw new Error(
        "O modelo BGE-M3 retornou dimensões inesperadas; a indexação foi interrompida.",
      );
    }
    rows.push({
      source_key: sourceKey,
      chunk_index: index,
      audience: item.audience,
      title: item.title,
      content: knowledgeEvidenceText(item.content),
      content_hash: contentHash,
      embedding_model: model,
      is_current: isKnowledgeSourceCurrent(item),
      embedding: JSON.stringify(values),
      updated_at: new Date().toISOString(),
    });
  }
  if (rows.length) {
    const { error } = await client.from("mirian_ai_knowledge_chunks").upsert(
      rows,
      { onConflict: "source_key,chunk_index" },
    );
    if (error) throw error;
  }
  if (embeddingLimitError) {
    const indexedThrough = rows.length
      ? Number(rows.at(-1)?.chunk_index)
      : (existing ?? []).reduce((max, row) => Math.max(max, Number(row.chunk_index)), -1);
    console.info("MIRIAN_AI_KNOWLEDGE_INDEX_PROGRESS", JSON.stringify({
      command_id: guard.commandId,
      newly_indexed_chunks: rows.length,
      indexed_through: indexedThrough,
      total_chunks: MIRIAN_AI_KNOWLEDGE.length,
      reason: "embedding-call-limit",
    }));
    // Persist completed embeddings before returning the per-command limit.
    // A retry can resume from content hashes without paying to re-embed them.
    throw embeddingLimitError;
  }
  if ((existing ?? []).length > MIRIAN_AI_KNOWLEDGE.length) {
    const { error } = await client.from("mirian_ai_knowledge_chunks").delete()
      .eq("source_key", sourceKey)
      .gte("chunk_index", MIRIAN_AI_KNOWLEDGE.length);
    if (error) throw error;
  }
}

export async function retrieveKnowledge(
  client: SupabaseClient,
  ledgerClient: SupabaseClient,
  provider: MirianAiProvider,
  query: string,
  isAdmin: boolean,
  guard: MirianAiExecutionGuard,
) {
  const cacheKey = `${provider.name}:${MIRIAN_AI_KNOWLEDGE_REVISION}:${
    isAdmin ? "admin" : "client"
  }:${query}`;
  const cached = knowledgeCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    await logKnowledgeRetrieval(
      guard.commandId,
      query,
      isAdmin,
      provider,
      cached.traceCandidates,
      new Set(cached.items.map((item) => item.title)),
      true,
    );
    return cached.items;
  }
  const embeddingKey =
    `${provider.name}:${MIRIAN_AI_KNOWLEDGE_REVISION}:${query}`;
  let vector = embeddingCache.get(embeddingKey);
  if (!vector) {
    const embedded = await callEmbedding(client, ledgerClient, provider, query, guard);
    vector = embedded.data[0]?.embedding;
    if (!vector || vector.length !== provider.embeddingDimensions) {
      throw new Error("O modelo BGE-M3 retornou dimensões inesperadas.");
    }
    if (embeddingCache.size >= 32) embeddingCache.clear();
    embeddingCache.set(embeddingKey, vector);
  }
  await reserveExecutionBudget(client, ledgerClient, guard, "rag", 0);
  const { data, error } = await client.rpc("search_mirian_ai_knowledge", {
    p_query_embedding: JSON.stringify(vector),
    p_match_count: 5,
  });
  if (error) throw error;
  const candidates: Array<{
    title: string;
    content: string;
    similarity: number;
    source_key: string;
    audience: string;
    is_current: boolean;
  }> = (data ?? []).map((
    row: {
      title: string;
      content: string;
      similarity: number;
      source_key: string;
      audience: string;
    },
  ) => ({
    title: row.title,
    content: row.content,
    similarity: row.similarity,
    source_key: row.source_key,
    audience: row.audience,
    // search_mirian_ai_knowledge filters `is_current` in SQL before returning rows.
    is_current: true,
  }));
  const items: Array<{ title: string; content: string; similarity: number }> =
    filterKnowledgeMatches(candidates, undefined, query);
  await logKnowledgeRetrieval(
    guard.commandId,
    query,
    isAdmin,
    provider,
    candidates,
    new Set(items.map((item) => item.title)),
    false,
  );
  if (knowledgeCache.size >= 32) knowledgeCache.clear();
  const traceCandidates = candidates.map(({title,similarity,source_key,audience,is_current}) =>
    ({title,similarity,source_key,audience,is_current})
  );
  knowledgeCache.set(cacheKey, { expiresAt: Date.now() + 5 * 60_000, items, traceCandidates });
  return items;
}
