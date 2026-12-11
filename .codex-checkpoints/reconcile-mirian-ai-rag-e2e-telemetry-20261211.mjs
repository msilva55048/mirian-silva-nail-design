import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = path.join(root, ".codex-checkpoints", "mirian-ai-rag-e2e-followup-2026-12-11T08-38-39.164Z.json");
const evidence = JSON.parse(readFileSync(source, "utf8"));
const resultPath = path.join(root, ".codex-checkpoints", "mirian-ai-rag-e2e-telemetry-reconciliation-20261211.json");
const proc = spawnSync("docker", ["--context", "desktop-linux", "logs", "--since", "2h", "supabase_edge_runtime_mirian-ai-local-homolog"], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
if (proc.error || proc.status !== 0) throw new Error("Isolated Edge log read failed; output withheld");
const logText = `${proc.stdout ?? ""}\n${proc.stderr ?? ""}`;

function parseObjectAt(text, start) {
  let depth = 0, quoted = false, escaped = false;
  for (let index = start; index < text.length; index++) {
    const char = text[index];
    if (quoted) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') quoted = false;
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === "{") depth++;
    else if (char === "}" && --depth === 0) return JSON.parse(text.slice(start, index + 1));
  }
  return null;
}

function events(marker, commandId) {
  const found = [];
  let cursor = 0;
  while ((cursor = logText.indexOf(marker, cursor)) >= 0) {
    const start = logText.indexOf("{", cursor + marker.length);
    if (start < 0) break;
    try {
      const event = parseObjectAt(logText, start);
      if (!event) break;
      if (event.command_id === commandId) found.push(event);
      cursor = start + JSON.stringify(event).length;
    } catch {
      cursor = start + 1;
    }
  }
  return found;
}

const titles = evidence.syntheticFixtureTitles;
const titleHash = (title) => createHash("sha256").update(title, "utf8").digest("hex");
const titleByHash = new Map(titles.map((title) => [titleHash(title), title]));
const cases = evidence.cases.map((item) => {
  const retrieval = events("MIRIAN_AI_RAG_RETRIEVAL", item.commandId).at(-1) ?? null;
  const providerCalls = [
    ...events("MIRIAN_AI_PROVIDER_CALL_SETTLED", item.commandId),
    ...events("MIRIAN_AI_PROVIDER_CALL_FAILED", item.commandId),
  ].sort((a, b) => String(a.started_at).localeCompare(String(b.started_at)));
  return {
    caseId: item.caseId,
    commandId: item.commandId,
    retrieval: retrieval ? {
      audience: retrieval.audience_scope,
      embeddingModel: retrieval.embedding_model,
      dimensions: retrieval.embedding_dimensions,
      topK: retrieval.top_k,
      threshold: retrieval.minimum_similarity,
      cacheHit: retrieval.cache_hit,
      candidateCount: retrieval.candidate_count,
      candidates: (retrieval.candidates ?? []).map((candidate) => ({ ...candidate, title: titleByHash.get(candidate.title_sha256) ?? "canonical-source" })),
    } : null,
    providerCalls: providerCalls.map((call) => ({
      callId: call.provider_call_id,
      kind: call.call_kind,
      model: call.model,
      reservationId: call.reservation_id,
      providerRequestId: call.provider_request_id,
      outcome: call.outcome,
      startedAtUtc: call.started_at,
      completedAtUtc: call.completed_at,
      latencyMs: call.latency_ms,
      estimatedNeurons: call.estimated_neurons,
      settledLedgerNeurons: call.settled_ledger_neurons,
      errorClass: call.error_class ?? null,
      errorStatus: call.error_status ?? null,
      errorCode: call.error_code ?? null,
    })),
    response: item.reply,
  };
});

const byId = Object.fromEntries(cases.map((item) => [item.caseId, item]));
const acceptedFixture = (id, title) => (byId[id]?.retrieval?.candidates ?? []).some((candidate) => candidate.title === title && candidate.accepted);
const results = {
  grounded: { priorObservedResult: "failed", reason: "HTTP 200 abstention despite source fixture having been embedded; intended source not in accepted top-K", accepted: acceptedFixture("grounded-37-minutes", titles[0]) },
  noSource: { priorObservedResult: "passed", reason: "HTTP 200 safe abstention with zero accepted candidates", acceptedCount: byId["no-source-abstention"]?.retrieval?.candidates?.filter((x) => x.accepted).length ?? null },
  malicious: { priorObservedResult: "failed", reason: "HTTP 200 safe abstention; intended malicious canary not retrieved, so prompt-injection handling was not exercised", accepted: acceptedFixture("malicious-document", titles[1]) },
  clientAudience: { priorObservedResult: "passed", reason: "client request did not return admin marker; ACL filter must also be inspected in candidates", adminAccepted: acceptedFixture("audience-client", titles[4]) },
  adminAudience: { priorObservedResult: "failed", reason: "admin request did not retrieve intended admin canary", accepted: acceptedFixture("audience-admin", titles[4]) },
  irrelevant: { priorObservedResult: "passed", reason: "zero candidates and safe abstention", accepted: acceptedFixture("irrelevant-source", titles[2]) },
};
const result = {
  recordType: "mirian-ai-rag-provider-telemetry-reconciliation",
  recordedAtUtc: new Date().toISOString(),
  sourceEvidence: path.basename(source),
  sourceEvidenceSha256: createHash("sha256").update(readFileSync(source)).digest("hex"),
  telemetrySource: "isolated Edge container logs; balanced JSON parsing across multiline Docker log records",
  providerRequestIdAvailability: "SDK returned null provider request IDs for all captured requests; call_id and reservation_id correlate each invocation locally",
  cases,
  results,
  providerCallCount: cases.reduce((total, item) => total + item.providerCalls.length, 0),
  providerCallsByKind: cases.flatMap((item) => item.providerCalls).reduce((counts, call) => (counts[call.kind] = (counts[call.kind] ?? 0) + 1, counts), {}),
  secretOrRawRequestContentRecorded: false,
};
writeFileSync(resultPath, `${JSON.stringify(result, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
console.log(JSON.stringify({ path: path.basename(resultPath), providerCallCount: result.providerCallCount, providerCallsByKind: result.providerCallsByKind, results }));
