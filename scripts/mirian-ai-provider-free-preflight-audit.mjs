import {appendFileSync, existsSync, readFileSync, readdirSync, renameSync, writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {
  activeClarificationRequest,
  contextualClientCountArgs,
  deterministicAdminReadPlan,
  needsAvailabilityDateClarification,
  needsScheduleDateClarification,
} from "../frontend/supabase/functions/_shared/toolSelection.ts";
import {asksNextAppointment} from "../frontend/supabase/functions/_shared/nextAppointment.ts";

const root = resolve(import.meta.dirname, "..");
const checkpointRoot = resolve(root, ".codex-checkpoints");
const matrixPath = resolve(checkpointRoot, "mirian-ai-priority-matrix.json");
const matrix = JSON.parse(readFileSync(matrixPath, "utf8"));
const rawEvidence = new Map();
for (const name of readdirSync(checkpointRoot).filter((item) =>
  /^mirian-ai-local-deterministic-.*\.ndjson$/.test(item)
)) {
  const file = resolve(checkpointRoot, name);
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line.trim()) continue;
    let record;
    try { record = JSON.parse(line); } catch { continue; }
    if (typeof record.scenarioId !== "string") continue;
    const records = rawEvidence.get(record.scenarioId) ?? [];
    records.push({file:name,record});
    rawEvidence.set(record.scenarioId, records);
  }
}

function conversationFor(scenario) {
  const source = Array.isArray(scenario.conversation) && scenario.conversation.length
    ? scenario.conversation
    : [{role:"user",content:scenario.command}];
  const malformed = source.some((message) => !message || typeof message !== "object" ||
    !["user","assistant"].includes(message.role) || typeof message.content !== "string");
  const messages = source.map((message) => typeof message === "string"
    ? {role:"assistant",content:message}
    : message);
  return {messages,malformed};
}

function classify(scenario) {
  const {messages,malformed} = conversationFor(scenario);
  const lastUser = [...messages].reverse().find((message) => message?.role === "user")?.content ?? scenario.command;
  const clarificationContext = activeClarificationRequest(messages);
  const deterministicPaths = {
    nextAppointment:asksNextAppointment(lastUser),
    contextualClientCount:Boolean(contextualClientCountArgs(messages)),
    deterministicRead:Boolean(deterministicAdminReadPlan(messages)),
    availabilityDateClarification:needsAvailabilityDateClarification(clarificationContext),
    scheduleDateClarification:needsScheduleDateClarification(clarificationContext),
  };
  const providerFree = Object.values(deterministicPaths).some(Boolean);
  const status = scenario.result.status;
  let disposition = "unchanged";
  let reason = null;
  if (status === "failed" && malformed) {
    disposition = "pending";
    reason = "Invalid fixture transcript: the runner supplied string entries where the handler requires {role,content}; the failed HTTP response is not a functional result.";
  } else if (status === "failed" && !providerFree) {
    disposition = "blocked";
    reason = "The current handler reaches initializeProvider for this input; provider credentials and calls are intentionally absent, so the prior HTTP 400 cannot establish a functional failure.";
  } else if (status === "pending" && !providerFree && !(scenario.architecture.expectedRoute === "C" && scenario.operation === "Confirmação de escrita")) {
    disposition = "blocked";
    reason = "No direct deterministic handler exists for this input; provider execution is disabled by the Cloudflare free-quota gate.";
  }
  const attempts = [...(scenario.architecture.attempts ?? [])].sort((a,b) =>
    String(a.attemptId ?? "").localeCompare(String(b.attemptId ?? "")));
  const latestRaw = [...(rawEvidence.get(scenario.id) ?? [])].sort((a,b) =>
    Date.parse(a.record.completedAt ?? a.record.startedAt ?? a.record.recordedAt ?? "") -
    Date.parse(b.record.completedAt ?? b.record.startedAt ?? b.record.recordedAt ?? "")
  ).at(-1);
  return {
    id:scenario.id,
    route:scenario.architecture.expectedRoute,
    currentStatus:status,
    proposedStatus:disposition === "unchanged" ? status : disposition,
    disposition,
    reason,
    malformedTranscript:malformed,
    providerFreePaths:deterministicPaths,
    providerFree,
    priorEvidence:scenario.result.evidence ?? attempts.at(-1)?.evidence ?? null,
    latestRawEvidence:latestRaw ? `${latestRaw.file}#${latestRaw.record.evidence ?? latestRaw.record.runId ?? latestRaw.record.campaignId ?? "record"}` : null,
    latestRawHttpStatus:latestRaw?.record.httpStatus ?? null,
  };
}

const rows = matrix.scenarios.map(classify);
const byStatus = (status) => rows.filter((row) => row.proposedStatus === status).length;
const recentCampaignName = "mirian-ai-local-deterministic-2026-12-09T01-33-38.830Z.ndjson";
const recentPath = resolve(checkpointRoot, recentCampaignName);
const recentRows = readFileSync(recentPath, "utf8").split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));
const recentObservations = recentRows.filter((row) => row.recordType === "matrix-campaign-observation");
const proposed = {
  recordedAt:new Date().toISOString(),
  branch:matrix.branch,
  matrixFile:".codex-checkpoints/mirian-ai-priority-matrix.json",
  edgeSourceSha256:"c4fb690c5e51e5e4109f11d6e299d37f6d7dad493d6cbc19836627136597f3b2",
  currentRuntimeVersion:"worktree-a8fea356-c4fb690c5e51e5e4109f11d6e299d37f6d7dad493d6cbc19836627136597f3b2",
  providerConfigured:false,
  providerCallsObserved:0,
  recentCampaign:{file:recentCampaignName,planned:465,completed:recentObservations.length,http200:recentObservations.filter((row)=>row.httpStatus===200).length,http400:recentObservations.filter((row)=>row.httpStatus===400).length,cleanupVerified:recentRows.some((row)=>row.recordType==="synthetic-fixture-cleanup"&&row.cleanupVerified===true)},
  summary:{total:rows.length,approved:byStatus("approved"),failed:byStatus("failed"),blocked:byStatus("blocked"),pending:byStatus("pending"),directProviderFree:rows.filter((row)=>row.providerFree).length,invalidTranscripts:rows.filter((row)=>row.malformedTranscript).length},
  sourceEvidence:[
    "frontend/supabase/functions/mirian-ai/index.ts:4074 — messages require role user/assistant and string content",
    "frontend/supabase/functions/mirian-ai/index.ts:4111-4202 — direct branches, then initializeProvider",
    "frontend/supabase/functions/_shared/aiProvider.ts:77-97 — account ID and CLOUDFLARE_API_TOKEN required before the client can issue fetch",
  ],
  records:rows,
};
const jsonPath = resolve(checkpointRoot, "mirian-ai-provider-free-preflight-audit-20261209.json");
writeFileSync(jsonPath, JSON.stringify(proposed, null, 2), "utf8");
const lines = rows.map((row) => `| ${row.id} | ${row.currentStatus} | ${row.proposedStatus} | ${row.disposition} | ${row.priorEvidence ?? "—"} | ${row.latestRawEvidence ?? "—"} |`);
const markdown = [
  "# Auditoria pré-execução provider-free — 2026-12-09",
  "",
  `Snapshot de ${rows.length} IDs. Esta análise não é E2E e não aprova cenários. Runtime atual: SHA-256 \`${proposed.edgeSourceSha256}\`; chamadas provider observadas: 0.`,
  "",
  `Campanha interrompida após ${proposed.recentCampaign.completed}/${proposed.recentCampaign.planned} observações. ${proposed.recentCampaign.http200} HTTP 200; ${proposed.recentCampaign.http400} HTTP 400; limpeza de fixtures: ${proposed.recentCampaign.cleanupVerified ? "confirmada" : "não confirmada"}.`,
  "",
  "Os caminhos determinísticos são derivados das funções reais importadas de `toolSelection.ts` e `nextAppointment.ts`. Sem um desses caminhos, o handler chama o provider; a credencial está ausente intencionalmente. Históricos malformados são identificados separadamente.",
  "",
  `Totais propostos após reconciliação: ${proposed.summary.approved} aprovados, ${proposed.summary.failed} reprovados, ${proposed.summary.blocked} bloqueados e ${proposed.summary.pending} pendentes.`,
  "",
  "| ID | Estado atual | Estado proposto | Classe | Evidência anterior | Evidência recente |",
  "|---|---|---|---|---|---|",
  ...lines,
  "",
].join("\n");
writeFileSync(resolve(checkpointRoot, "mirian-ai-provider-free-preflight-audit-20261209.md"), markdown, "utf8");
let applied = false;
if (process.argv.includes("--apply")) {
  const backupPath = resolve(checkpointRoot, "mirian-ai-priority-matrix-pre-provider-reconciliation-20261209.json");
  if (!existsSync(backupPath)) throw new Error("Matrix backup is missing; refusing state corrections.");
  const backup = JSON.parse(readFileSync(backupPath, "utf8"));
  if (backup.scenarios.length !== matrix.scenarios.length || backup.branch !== matrix.branch) {
    throw new Error("Matrix backup identity mismatch; refusing state corrections.");
  }
  const changed = [];
  for (const row of rows.filter((item) => item.disposition !== "unchanged")) {
    const scenario = matrix.scenarios.find((item) => item.id === row.id);
    const priorResult = structuredClone(scenario.result);
    const correction = {
      auditId:"provider-free-preflight-2026-12-09",
      fromStatus:row.currentStatus,
      toStatus:row.proposedStatus,
      reason:row.reason,
      priorEvidence:row.priorEvidence,
      classificationEvidence:[".codex-checkpoints/mirian-ai-provider-free-preflight-audit-20261209.json", ...proposed.sourceEvidence],
    };
    scenario.stateCorrections ??= [];
    scenario.stateCorrections.push(correction);
    scenario.result = {
      ...priorResult,
      status:row.proposedStatus,
      comparison:row.proposedStatus === "blocked" ? "provider-required-preexecution" : "invalid-test-runner-transcript",
      obtained:row.proposedStatus === "blocked"
        ? "O cenário depende de inicialização do provider; sem segredo configurado e sem chamada externa."
        : "HTTP 400 observado ao enviar transcript malformado pelo runner; não prova falha funcional do cenário.",
      correction:row.reason,
      correctionEvidence:correction.classificationEvidence,
    };
    scenario.architecture.statusLabel = row.proposedStatus === "blocked" ? "BLOQUEADO" : "PENDENTE";
    changed.push({id:row.id,from:row.currentStatus,to:row.proposedStatus,evidence:row.priorEvidence});
  }
  const count = (predicate) => matrix.scenarios.filter(predicate).length;
  const features = [...new Set(matrix.scenarios.map((item) => item.feature))];
  const areaCounts = Object.fromEntries(features.map((feature) => [feature, {
    total:count((item)=>item.feature===feature),
    approved:count((item)=>item.feature===feature&&item.result.status==="approved"),
    failed:count((item)=>item.feature===feature&&item.result.status==="failed"),
    blocked:count((item)=>item.feature===feature&&item.result.status==="blocked"),
    inProgress:count((item)=>item.feature===feature&&item.result.status==="in_progress"),
    pending:count((item)=>item.feature===feature&&item.result.status==="pending"),
  }]));
  const routeDistribution = Object.fromEntries(["A","B","C","D"].map((route)=>[route,{
    total:count((item)=>item.architecture.expectedRoute===route),
    approved:count((item)=>item.architecture.expectedRoute===route&&item.result.status==="approved"),
    failed:count((item)=>item.architecture.expectedRoute===route&&item.result.status==="failed"),
    blocked:count((item)=>item.architecture.expectedRoute===route&&item.result.status==="blocked"),
    inProgress:count((item)=>item.architecture.expectedRoute===route&&item.result.status==="in_progress"),
    pending:count((item)=>item.architecture.expectedRoute===route&&item.result.status==="pending"),
  }]));
  const totals = {
    total:matrix.scenarios.length,
    approved:count((item)=>item.result.status==="approved"),
    failed:count((item)=>item.result.status==="failed"),
    blocked:count((item)=>item.result.status==="blocked"),
    inProgress:count((item)=>item.result.status==="in_progress"),
    pending:count((item)=>item.result.status==="pending"),
    completionPercent:Number((count((item)=>item.result.status==="approved")/matrix.scenarios.length*100).toFixed(2)),
    areaCounts,
    routeDistribution,
  };
  if (totals.total !== 560 || totals.approved !== 20 || totals.failed !== 0 || totals.blocked !== 464 || totals.pending !== 76) {
    throw new Error(`Unexpected reconciled totals ${JSON.stringify(totals)}; refusing matrix write.`);
  }
  matrix.summary = totals;
  matrix.generatedAt = new Date().toISOString();
  matrix.executionHistory.push({
    id:"provider-free-preflight-reconciliation-2026-12-09",
    recordedAt:matrix.generatedAt,
    source:".codex-checkpoints/mirian-ai-provider-free-preflight-audit-20261209.json",
    priorMatrixBackup:".codex-checkpoints/mirian-ai-priority-matrix-pre-provider-reconciliation-20261209.json",
    corrected:changed.length,
    blocked:changed.filter((item)=>item.to==="blocked").length,
    pending:changed.filter((item)=>item.to==="pending").length,
    failedWithFunctionalEvidence:0,
    changeIds:changed.map((item)=>item.id),
    reason:"Individual HTTP 400 observations were caused by provider-disabled pre-execution paths or malformed runner transcripts; preserved raw attempts and added per-ID stateCorrections.",
  });
  const temp = `${matrixPath}.preprovider.tmp`;
  writeFileSync(temp, JSON.stringify(matrix, null, 2), "utf8");
  renameSync(temp, matrixPath);
  proposed.applied = true;
  proposed.appliedAt = matrix.generatedAt;
  proposed.appliedChanges = changed;
  proposed.summary = totals;
  writeFileSync(jsonPath, JSON.stringify(proposed, null, 2), "utf8");
  const appliedMarkdown = markdown.replace(
    "# Auditoria pré-execução provider-free — 2026-12-09",
    "# Auditoria pré-execução provider-free — 2026-12-09 (estados aplicados)",
  ) + [
    "",
    "## Correção aplicada",
    "",
    "Arquivo de backup byte-preserving: `.codex-checkpoints/mirian-ai-priority-matrix-pre-provider-reconciliation-20261209.json`.",
    `Correções: ${proposed.appliedChanges.filter((item)=>item.to==="blocked").length} REPROVADO → BLOQUEADO (provider necessário, zero chamadas) e ${proposed.appliedChanges.filter((item)=>item.to==="pending").length} REPROVADO → PENDENTE (transcript de fixture inválido). Histórico anterior e evidências HTTP permanecem em cada cenário e em architecture.attempts.`,
    "",
  ].join("\n");
  writeFileSync(resolve(checkpointRoot, "mirian-ai-provider-free-preflight-audit-20261209.md"), appliedMarkdown, "utf8");
  appendFileSync(resolve(checkpointRoot, "mirian-ai-current.md"), [
    "",
    `### Reconciliação da matriz por pré-execução — ${matrix.generatedAt}`,
    "",
    `Backup preservado em .codex-checkpoints/mirian-ai-priority-matrix-pre-provider-reconciliation-20261209.json. Foram corrigidos ${changed.filter((item)=>item.to==="blocked").length} estados para BLOQUEADO (sem rota determinística; provider ausente) e ${changed.filter((item)=>item.to==="pending").length} para PENDENTE (transcript do runner inválido). Estados funcionais aprovados não foram alterados. Totais: ${totals.approved} aprovados, ${totals.failed} reprovados, ${totals.blocked} bloqueados, ${totals.pending} pendentes.`,
    "Evidência por ID: .codex-checkpoints/mirian-ai-provider-free-preflight-audit-20261209.json; relatório: .codex-checkpoints/mirian-ai-provider-free-preflight-audit-20261209.md.",
    "",
  ].join("\n"), "utf8");
  applied = true;
}
console.log(JSON.stringify({jsonPath,summary:proposed.summary,recentCampaign:proposed.recentCampaign,proposedChanges:rows.filter((row)=>row.disposition!=="unchanged").length,applied}));
